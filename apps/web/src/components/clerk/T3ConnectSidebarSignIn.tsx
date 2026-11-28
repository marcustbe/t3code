import { useAuth } from "@clerk/react";
import { useLocation } from "@tanstack/react-router";
import { T } from "gt-react";
import type { ReactNode } from "react";

import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { retryClerkLoad, useClerkLoadFailed } from "./clerkLoadFailure";
import { useT3ConnectAccountPage } from "./T3ConnectAccountPages";
import { useT3ConnectAuthPrompt } from "./useT3ConnectAuthPrompt";

/** Settings' "Account" section: the T3 Connect account, tiled like the other sections. */
export function T3ConnectSettingsAccountRow({ tile }: { tile: ReactNode }) {
  if (!hasCloudPublicConfig()) return null;

  return <ConfiguredT3ConnectSettingsAccountRow tile={tile} />;
}

function ConfiguredT3ConnectSettingsAccountRow({ tile }: { tile: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const loadFailed = useClerkLoadFailed();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  const accountPage = useT3ConnectAccountPage();
  const isAccountPage = useLocation({
    select: (location) => location.pathname === "/settings/account",
  });

  if (loadFailed) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton onClick={retryClerkLoad}>
            {tile}
            <span className="truncate">
              <T>Retry T3 Connect</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  if (!isLoaded) return null;

  if (!isSignedIn) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton onClick={openAuthPrompt}>
            {tile}
            <span className="truncate">
              <T>Account</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          aria-current={isAccountPage ? "page" : undefined}
          isActive={isAccountPage}
          onClick={() => accountPage.open?.()}
        >
          {tile}
          <span className="truncate">
            <T>Account</T>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
