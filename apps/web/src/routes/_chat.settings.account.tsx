import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

import { hasCloudPublicConfig } from "../cloud/publicConfig";

// Clerk loads only where T3 Connect is configured.
const T3ConnectAccountSettingsPanel = lazy(
  () => import("../components/clerk/T3ConnectAccountSettingsPanel"),
);

function AccountSettingsRoute() {
  if (!hasCloudPublicConfig()) return null;
  return (
    <Suspense fallback={null}>
      <T3ConnectAccountSettingsPanel />
    </Suspense>
  );
}

export const Route = createFileRoute("/_chat/settings/account")({
  component: AccountSettingsRoute,
});
