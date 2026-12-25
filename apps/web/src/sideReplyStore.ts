import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { msg } from "gt-react";

import { m } from "./i18n/messages";
import { resolveStorage } from "./lib/storage";

/**
 * Messages sent while the agent works, answered beside the turn (Claude's side question). They
 * reach the turn only when steered, so the conversation and the server never hold them; this
 * client keeps them per thread.
 */
export interface SideReplyEntry {
  readonly id: string;
  readonly question: string;
  readonly status: "asking" | "answered" | "failed";
  readonly response: string | null;
  readonly error: string | null;
  /** What the reply proposes passing on to the turn, when the question asked for that. */
  readonly proposal: string | null;
  /** Which texts went into the turn. */
  readonly steered: { readonly question: boolean; readonly proposal: boolean };
  readonly createdAt: string;
}

const MAX_ENTRIES_PER_THREAD = 30;

interface SideReplyStoreState {
  threads: Record<string, ReadonlyArray<SideReplyEntry>>;
  add: (threadKey: string, entry: SideReplyEntry) => void;
  update: (threadKey: string, id: string, patch: Partial<SideReplyEntry>) => void;
  remove: (threadKey: string, id: string) => void;
  clear: (threadKey: string) => void;
}

export const useSideReplyStore = create<SideReplyStoreState>()(
  persist(
    (set) => ({
      threads: {},
      add: (threadKey, entry) =>
        set((state) => ({
          threads: {
            ...state.threads,
            [threadKey]: [...(state.threads[threadKey] ?? []), entry].slice(
              -MAX_ENTRIES_PER_THREAD,
            ),
          },
        })),
      update: (threadKey, id, patch) =>
        set((state) => {
          const entries = state.threads[threadKey];
          if (!entries) return state;
          return {
            threads: {
              ...state.threads,
              [threadKey]: entries.map((entry) =>
                entry.id === id ? { ...entry, ...patch } : entry,
              ),
            },
          };
        }),
      remove: (threadKey, id) =>
        set((state) => {
          const entries = (state.threads[threadKey] ?? []).filter((entry) => entry.id !== id);
          const { [threadKey]: _removed, ...rest } = state.threads;
          return { threads: entries.length > 0 ? { ...rest, [threadKey]: entries } : rest };
        }),
      clear: (threadKey) =>
        set((state) => {
          const { [threadKey]: _removed, ...rest } = state.threads;
          return { threads: rest };
        }),
    }),
    {
      name: "ghost:side-replies:v1",
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      // A reload cannot finish a question in flight.
      merge: (persisted, current) => {
        const threads = (persisted as Partial<SideReplyStoreState> | undefined)?.threads ?? {};
        return {
          ...current,
          threads: Object.fromEntries(
            Object.entries(threads).map(([key, entries]) => [
              key,
              entries.map((entry) =>
                entry.status === "asking"
                  ? {
                      ...entry,
                      status: "failed" as const,
                      error: m(msg("Interrupted by a reload.")),
                    }
                  : entry,
              ),
            ]),
          ),
        };
      },
      partialize: (state) => ({ threads: state.threads }),
    },
  ),
);

const STEER_LINE = /^\s*STEER:\s*(.+?)\s*$/m;

/** Asked of the side reply so a request to pass something on comes back as text to steer with. */
export const SIDE_REPLY_STEER_NOTE =
  "\n\n(Note from the app, not the user: if the user wants something passed on to the main task, " +
  'end your reply with one line that starts with "STEER:" and holds that instruction, written to ' +
  "the main task. The app shows that line as a button the user clicks to send it, so do not say " +
  "you cannot reach the main task. Otherwise leave that line out.)";

export function splitSideReplyProposal(response: string): {
  readonly text: string;
  readonly proposal: string | null;
} {
  const match = STEER_LINE.exec(response);
  if (!match) return { text: response.trim(), proposal: null };
  return {
    text: (response.slice(0, match.index) + response.slice(match.index + match[0].length)).trim(),
    proposal: match[1]!.trim() || null,
  };
}
