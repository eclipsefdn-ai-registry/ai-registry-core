import { useState, useMemo } from "react";
import {
  useParams,
  useSearchParams,
  useLocation,
  Link,
} from "react-router-dom";
import { Search, ArrowLeft } from "lucide-react";
import { useOrgRegistryData } from "../hooks/useRegistryData";
import { ServerList } from "../components/ServerList";
import { ServerDetail } from "../components/ServerDetail";
import { SkillList } from "../components/SkillList";
import { SkillDetail } from "../components/SkillDetail";
import { PluginList } from "../components/PluginList";
import { PluginDetail } from "../components/PluginDetail";
import { AgentList } from "../components/AgentList";
import { AgentDetail } from "../components/AgentDetail";
import { SandboxExtensionList } from "../components/SandboxExtensionList";
import { SandboxExtensionDetail } from "../components/SandboxExtensionDetail";
import { TabButtons } from "../components/TabButtons";
import { InstallFromCli } from "../components/InstallFromCli";
import { UseWithApm } from "../components/UseWithApm";
import { marketplaceCommand } from "../marketplaceCommand";
import { apmSetup } from "../apmSetup";
import { NotFoundPage } from "./NotFoundPage";
import { sanitizeUrl, safeCssColor } from "../sanitize";
import { filterByNameDescId } from "../filterArtifacts";
import { INFERRED_DISCLAIMER } from "../orgBadge";

type Tab =
  | "servers"
  | "skills"
  | "plugins"
  | "agents"
  | "sandbox-tools"
  | "sandbox-features";

const TABS: readonly Tab[] = [
  "servers",
  "skills",
  "plugins",
  "agents",
  "sandbox-tools",
  "sandbox-features",
];

const SEARCH_LABELS: Record<Tab, string> = {
  servers: "MCP servers",
  skills: "skills",
  plugins: "plugins",
  agents: "agents",
  "sandbox-tools": "sandbox tool extensions",
  "sandbox-features": "sandbox feature extensions",
};

export function OrgPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const { data, error, loading, notFound } = useOrgRegistryData(orgId!);
  const [search, setSearch] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  // A link can name the tab to open (`?tab=plugins`, as the plugin page's link
  // to the "Use with APM" block does). It is applied once per navigation, so
  // the tabs still switch afterwards and the choice outlives the parameter.
  const linkedTab = TABS.find((key) => key === searchParams.get("tab"));
  const { key: locationKey } = useLocation();
  const [tab, setTab] = useState<Tab>(linkedTab ?? "servers");
  const [appliedLink, setAppliedLink] = useState(locationKey);
  if (linkedTab && appliedLink !== locationKey) {
    setAppliedLink(locationKey);
    setTab(linkedTab);
  }
  const selectedServerId = searchParams.get("server") ?? undefined;
  const selectedSkillId = searchParams.get("skill") ?? undefined;
  const selectedPluginId = searchParams.get("plugin") ?? undefined;
  const selectedAgentId = searchParams.get("agent") ?? undefined;
  const selectedSandboxToolId = searchParams.get("sandboxTool") ?? undefined;
  const selectedSandboxFeatureId =
    searchParams.get("sandboxFeature") ?? undefined;

  const filteredServers = useMemo(() => {
    if (!data) return [];
    return filterByNameDescId(data.mcp, search, (s) => s.serverId);
  }, [data, search]);

  const filteredSkills = useMemo(() => {
    if (!data) return [];
    return filterByNameDescId(data.skills ?? [], search, (s) => s.skillId);
  }, [data, search]);

  const filteredPlugins = useMemo(() => {
    if (!data) return [];
    return filterByNameDescId(data.plugins ?? [], search, (p) => p.pluginId);
  }, [data, search]);

  const filteredAgents = useMemo(() => {
    if (!data) return [];
    return filterByNameDescId(data.agents ?? [], search, (a) => a.agentId);
  }, [data, search]);

  const filteredSandboxTools = useMemo(() => {
    if (!data) return [];
    return filterByNameDescId(
      data.sandboxTools ?? [],
      search,
      (e) => e.sandboxExtensionId,
    );
  }, [data, search]);

  const filteredSandboxFeatures = useMemo(() => {
    if (!data) return [];
    return filterByNameDescId(
      data.sandboxFeatures ?? [],
      search,
      (e) => e.sandboxExtensionId,
    );
  }, [data, search]);

  if (notFound) return <NotFoundPage />;
  if (error) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        Failed to load data: {error}
      </div>
    );
  }
  if (loading || !data) {
    return (
      <div className="text-center py-12 text-muted-foreground">Loading...</div>
    );
  }

  const org = data.organizations.find((o) => o.id === orgId);
  const getOrg = (id: string) => data.organizations.find((o) => o.id === id);
  const getTool = (id: string) => data.tools.find((t) => t.id === id);

  const selectedServer = selectedServerId
    ? data.mcp.find((s) => s.serverId === selectedServerId)
    : undefined;

  const selectedSkill = selectedSkillId
    ? (data.skills ?? []).find((s) => s.skillId === selectedSkillId)
    : undefined;

  const selectedPlugin = selectedPluginId
    ? (data.plugins ?? []).find((p) => p.pluginId === selectedPluginId)
    : undefined;

  const selectedAgent = selectedAgentId
    ? (data.agents ?? []).find((a) => a.agentId === selectedAgentId)
    : undefined;

  const selectedSandboxExtension = selectedSandboxToolId
    ? (data.sandboxTools ?? []).find(
        (e) => e.sandboxExtensionId === selectedSandboxToolId,
      )
    : selectedSandboxFeatureId
      ? (data.sandboxFeatures ?? []).find(
          (e) => e.sandboxExtensionId === selectedSandboxFeatureId,
        )
      : undefined;

  if (selectedServer) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        <ServerDetail
          server={selectedServer}
          getOrg={getOrg}
          getTool={getTool}
          onBack={() => setSearchParams({})}
        />
      </div>
    );
  }

  if (selectedSkill) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        <SkillDetail
          skill={selectedSkill}
          getOrg={getOrg}
          getTool={getTool}
          onBack={() => setSearchParams({})}
          generatedAt={data.generatedAt}
        />
      </div>
    );
  }

  if (selectedPlugin) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        <PluginDetail
          plugin={selectedPlugin}
          getOrg={getOrg}
          getTool={getTool}
          onBack={() => setSearchParams({})}
          generatedAt={data.generatedAt}
        />
      </div>
    );
  }

  if (selectedAgent) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        <AgentDetail
          agent={selectedAgent}
          getOrg={getOrg}
          getTool={getTool}
          onBack={() => setSearchParams({})}
        />
      </div>
    );
  }

  if (selectedSandboxExtension) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8">
        <SandboxExtensionDetail
          extension={selectedSandboxExtension}
          getOrg={getOrg}
          getTool={getTool}
          onBack={() => setSearchParams({})}
          generatedAt={data.generatedAt}
        />
      </div>
    );
  }

  const siteBaseUrl = new URL(import.meta.env.BASE_URL, window.location.origin)
    .href;
  // From every plugin, not the search's matches: the example shouldn't change
  // or vanish while the reader types.
  const apm = apmSetup(siteBaseUrl, orgId!, data, data.plugins ?? []);

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "servers", label: "MCP Servers", count: filteredServers.length },
    { key: "skills", label: "Skills", count: filteredSkills.length },
    { key: "plugins", label: "Plugins", count: filteredPlugins.length },
    { key: "agents", label: "Agents", count: filteredAgents.length },
    {
      key: "sandbox-tools",
      label: "Sandbox Tools",
      count: filteredSandboxTools.length,
    },
    {
      key: "sandbox-features",
      label: "Sandbox Features",
      count: filteredSandboxFeatures.length,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="mb-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-4"
        >
          <ArrowLeft className="h-4 w-4" />
          All organizations
        </Link>
        <div className="flex items-center gap-3 mt-3">
          {org?.color && (
            <span
              className="w-5 h-5 rounded-full shrink-0"
              style={{ backgroundColor: safeCssColor(org?.color) }}
            />
          )}
          <h1 className="text-2xl font-bold">{org?.name ?? orgId}</h1>
          {org?.inferred && (
            <span
              className="inline-flex text-xs px-2 py-0.5 rounded-full border border-dashed border-border bg-background cursor-help"
              title={INFERRED_DISCLAIMER}
            >
              Inferred
            </span>
          )}
        </div>
        {org?.description && (
          <p className="text-muted-foreground mt-1">{org.description}</p>
        )}
        {sanitizeUrl(org?.website) && (
          <a
            href={sanitizeUrl(org?.website)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-primary hover:underline"
          >
            {org?.website}
          </a>
        )}
        <p className="text-muted-foreground mt-1">
          Showing artifacts {org?.inferred ? "listed for" : "approved by"}{" "}
          {org?.name ?? orgId}
        </p>
      </div>

      <div className="mb-6">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
          <input
            type="text"
            placeholder={`Search ${SEARCH_LABELS[tab]} ${org?.inferred ? "listed for" : "approved by"} ${org?.name ?? orgId}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-12 h-12 text-base bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring/50 placeholder:text-muted-foreground"
          />
        </div>
      </div>

      {/* Tabs. Six of them since sandbox extensions were added, which is more
          than fits a phone-width row — TabButtons wraps rather than clipping. */}
      <div className="mb-8 border-b border-border">
        <TabButtons tabs={tabs} active={tab} onSelect={setTab} />
      </div>

      {/* Tab content */}
      {tab === "servers" && (
        <ServerList
          servers={filteredServers}
          getOrg={getOrg}
          onSelect={(id) => setSearchParams({ server: id })}
        />
      )}

      {tab === "skills" && (
        <SkillList
          skills={filteredSkills}
          getOrg={getOrg}
          onSelect={(id) => setSearchParams({ skill: id })}
        />
      )}

      {tab === "plugins" && (
        <>
          {/* Consolidation says whether it wrote the file, rather than this
              guessing from the plugin list: an organization can list plugins
              whose every entry was left out of its marketplace. */}
          {data.hasMarketplace && (
            <div className="mb-8">
              <InstallFromCli
                label="Add in Claude Code"
                command={marketplaceCommand(siteBaseUrl, orgId)}
                note={`Installs any plugin ${org?.name ?? orgId} approved, at the commit the registry verified. Claude Code only: other tools read a marketplace from a git repository.`}
              />
            </div>
          )}
          {apm && (
            <div className="mb-8">
              <UseWithApm
                setup={apm}
                orgName={org?.name ?? orgId!}
                inferred={org?.inferred}
              />
            </div>
          )}
          <PluginList
            plugins={filteredPlugins}
            getOrg={getOrg}
            onSelect={(id) => setSearchParams({ plugin: id })}
          />
        </>
      )}

      {tab === "agents" && (
        <AgentList
          agents={filteredAgents}
          getOrg={getOrg}
          onSelect={(id) => setSearchParams({ agent: id })}
        />
      )}

      {tab === "sandbox-tools" && (
        <SandboxExtensionList
          extensions={filteredSandboxTools}
          emptyLabel="No sandbox tool extensions found."
          getOrg={getOrg}
          onSelect={(id) => setSearchParams({ sandboxTool: id })}
        />
      )}

      {tab === "sandbox-features" && (
        <SandboxExtensionList
          extensions={filteredSandboxFeatures}
          emptyLabel="No sandbox feature extensions found."
          getOrg={getOrg}
          onSelect={(id) => setSearchParams({ sandboxFeature: id })}
        />
      )}
    </div>
  );
}
