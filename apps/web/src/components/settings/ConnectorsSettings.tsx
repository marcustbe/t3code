import { PROVIDER_DISPLAY_NAMES, type ProviderDriverKind } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";

import { useEnvironmentQuery } from "../../state/query";
import { threadEnvironment } from "../../state/threads";
import type { EnvironmentPresentation } from "../../state/environments";
import { McpSignInAction } from "../chat/McpSignInAction";
import { useSearchableSetting } from "./settingsSearch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

export function ConnectorsSettingsPanel() {
  const setting = useSearchableSetting();
  const { environment } = useSettingsScope();
  return (
    <SettingsPageContainer>
      {environment?.connection.phase === "connected" ? (
        <EnvironmentMcpSignIns key={environment.environmentId} environment={environment} />
      ) : (
        <SettingsSection {...setting("mcp-sign-ins")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            <T>Connect an environment to see its agents' MCP servers.</T>
          </p>
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function EnvironmentMcpSignIns({ environment }: { readonly environment: EnvironmentPresentation }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const messages = useMessages();
  const environmentId = environment.environmentId;
  const query = useEnvironmentQuery(
    threadEnvironment.mcpSignInList({ environmentId, input: {} }),
    messages,
  );
  const servers = query.data?.servers ?? [];
  return (
    <SettingsSection {...setting("mcp-sign-ins")}>
      <p className="px-3 py-2.5 text-xs text-muted-foreground">
        <T>
          MCP servers your agents use that need a sign-in show here, not in your chats. Sign in, or
          remove a server you don't use from the agent's own settings, for Claude with{" "}
          <code>claude mcp remove &lt;name&gt; -s user</code>.
        </T>
      </p>
      {query.error !== null && servers.length === 0 ? (
        <p role="alert" className="px-3 py-2.5 text-sm text-destructive-foreground">
          {query.error}
        </p>
      ) : servers.length === 0 ? (
        <p className="px-3 py-2.5 text-sm text-muted-foreground">
          {query.isPending ? (
            <T>Checking…</T>
          ) : (
            <T>No MCP servers need a sign-in. Agents report them when a session starts.</T>
          )}
        </p>
      ) : (
        servers.map((entry) => (
          <SettingsRow
            key={entry.server}
            title={entry.server}
            description={gt("{agent} MCP server, needs a sign-in", {
              agent: PROVIDER_DISPLAY_NAMES[entry.driver as ProviderDriverKind] ?? entry.driver,
            })}
            control={
              <McpSignInAction
                environmentId={environmentId}
                threadId={entry.threadId}
                providerThreadId={entry.providerThreadId}
                server={entry.server}
                noticeAt={Date.parse(entry.reportedAt)}
                appearance="button"
              />
            }
          />
        ))
      )}
    </SettingsSection>
  );
}
