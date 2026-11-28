import { useAuth } from "@clerk/react";
import { useNavigate } from "@tanstack/react-router";

export type T3ConnectAccountPageUrl = "mobile-clients" | "t3-connect" | "t3-chat";

/** Opens Settings › Account, scrolled to the given section (the top without one). */
export function useT3ConnectAccountPage(): {
  readonly open: ((page?: T3ConnectAccountPageUrl) => void) | null;
} {
  const navigate = useNavigate();
  const { isSignedIn } = useAuth();

  const open = (page?: T3ConnectAccountPageUrl) => {
    void navigate({
      to: "/settings/account",
      hash: page ?? "",
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: false },
    });
  };

  return { open: isSignedIn ? open : null };
}
