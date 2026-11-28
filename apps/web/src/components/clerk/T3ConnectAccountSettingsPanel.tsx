import { useAuth, useClerk } from "@clerk/react";
import { useLocation } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import { MessageSquareIcon, ServerIcon, SmartphoneIcon, UserRoundIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { SettingsPageContainer } from "../settings/settingsLayout";
import { Button } from "../ui/button";
import { ClerkUserProfileRow, ClerkUserProfileSection } from "./ClerkUserProfilePage";
import { MobileClientsUserProfilePage } from "./MobileClientsUserProfilePage";
import { T3ChatUserProfilePage } from "./T3ChatUserProfilePage";
import { T3ConnectAccountSection, T3ConnectUserProfilePage } from "./T3ConnectUserProfilePage";
import { useT3ConnectAuthPrompt } from "./useT3ConnectAuthPrompt";

const T3_CONNECT_ACCOUNT_PAGES = [
  {
    label: msg("Mobile clients"),
    url: "mobile-clients",
    icon: <SmartphoneIcon className="size-4" />,
    content: <MobileClientsUserProfilePage />,
  },
  {
    label: "T3 Connect",
    url: "t3-connect",
    icon: <ServerIcon className="size-4" />,
    content: <T3ConnectUserProfilePage />,
  },
  {
    label: "T3 Chat",
    url: "t3-chat",
    icon: <MessageSquareIcon className="size-4" />,
    content: <T3ChatUserProfilePage />,
  },
] as const;

// Clerk's account modal, laid flat into the page: no backdrop, card or close button, and its
// page list becomes a row of tabs above the content.
const embeddedAccountAppearance = {
  elements: {
    modalBackdrop:
      "relative inset-auto z-auto h-auto w-full items-start bg-transparent p-0 backdrop-blur-none animate-none",
    modalContent: "relative m-0 h-auto w-full max-w-none min-w-0 animate-none",
    modalCloseButton: "hidden",
    rootBox: "w-full",
    cardBox:
      "h-auto min-h-0 w-full max-w-none flex-col overflow-visible rounded-none border-0 bg-transparent shadow-none backdrop-blur-none",
    // Only the page buttons stay: Clerk's "Account" heading and "Secured by" line go.
    navbar:
      "h-auto w-full max-w-none flex-none gap-0 border-0 bg-transparent p-0 [&_h1]:hidden [&_p]:hidden [&_.cl-footerItem]:hidden [&>*]:h-auto [&>*]:w-full [&>*]:basis-auto [&>*]:gap-0 [&>*]:p-0",
    navbarButtons: "w-full flex-row flex-wrap gap-1",
    navbarButton: "w-auto shrink-0",
    footer: "hidden",
    header: "hidden",
    scrollBox:
      "h-auto min-h-0 w-full overflow-visible rounded-none border-0 bg-transparent shadow-none",
    pageScrollBox: "h-auto min-h-0 overflow-visible px-0 pt-6 pb-0",
    page: "min-h-0 w-full",
    profilePageContent: "w-full p-0",
  },
};

type PortalTargets = Readonly<Record<string, HTMLDivElement | undefined>>;

function startPathFor(hash: string): string {
  const page = hash.replace(/^#/, "");
  return T3_CONNECT_ACCOUNT_PAGES.some((candidate) => candidate.url === page) ? `/${page}` : "/";
}

/** Settings › Account: Clerk's account pages plus ours, shown in place inside Settings. */
function SignedInAccount() {
  const clerk = useClerk();
  const m = useMessages();
  const hash = useLocation({ select: (location) => location.hash });
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [targets, setTargets] = useState<PortalTargets>({});

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mounts Clerk's account panel into this page (its own router stays off the app URL) and closes it on leave
  useEffect(() => {
    if (container === null) return;
    const setTarget = (key: string, element: HTMLDivElement | undefined) =>
      setTargets((current) => ({ ...current, [key]: element }));
    clerk.openUserProfile({
      getContainer: () => container,
      __experimental_startPath: startPathFor(hash),
      appearance: embeddedAccountAppearance,
      customPages: T3_CONNECT_ACCOUNT_PAGES.map((page) => ({
        label: m(page.label),
        url: page.url,
        mount: (element: HTMLDivElement) => setTarget(`content:${page.url}`, element),
        unmount: () => setTarget(`content:${page.url}`, undefined),
        mountIcon: (element: HTMLDivElement) => setTarget(`icon:${page.url}`, element),
        unmountIcon: () => setTarget(`icon:${page.url}`, undefined),
      })),
    });
    return () => clerk.closeUserProfile();
  }, [clerk, container, hash, m]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clerk's panel is a modal underneath and marks the rest of the app inert; keep Settings usable around it
  useEffect(() => {
    const release = () => {
      for (const element of document.querySelectorAll("[data-floating-ui-inert]")) {
        element.removeAttribute("inert");
        element.removeAttribute("aria-hidden");
        element.removeAttribute("data-floating-ui-inert");
      }
    };
    release();
    const observer = new MutationObserver(release);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-floating-ui-inert"],
    });
    return () => observer.disconnect();
  }, []);

  const portals: ReactNode[] = T3_CONNECT_ACCOUNT_PAGES.flatMap((page) => {
    const content = targets[`content:${page.url}`];
    const icon = targets[`icon:${page.url}`];
    return [
      content ? createPortal(page.content, content, `content:${page.url}`) : null,
      icon ? createPortal(page.icon, icon, `icon:${page.url}`) : null,
    ];
  });

  return (
    <>
      <div ref={setContainer} data-account-settings-clerk="" />
      {portals}
      <T3ConnectAccountSection />
    </>
  );
}

export default function T3ConnectAccountSettingsPanel() {
  const { isLoaded, isSignedIn } = useAuth();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  const gt = useGT();

  if (!isLoaded) return null;

  return (
    <SettingsPageContainer>
      {isSignedIn ? (
        <SignedInAccount />
      ) : (
        <ClerkUserProfileSection title="T3 Connect">
          <ClerkUserProfileRow icon={<UserRoundIcon className="size-4" />}>
            <div className="flex items-center gap-4">
              <p className="min-w-0 flex-1 text-sm leading-4.5 text-muted-foreground">
                {gt("Sign in to reach your environments from anywhere.")}
              </p>
              <Button size="sm" onClick={openAuthPrompt}>
                <T>Sign in</T>
              </Button>
            </div>
          </ClerkUserProfileRow>
        </ClerkUserProfileSection>
      )}
    </SettingsPageContainer>
  );
}
