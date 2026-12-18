// cli/src/types.ts mirrors the Skill, Plugin and Organization parts of this
// file by hand: change both.

export interface Organization {
  id: string;
  name: string;
  description: string;
  website: string;
  color?: string;
  inferred?: boolean;
}

export interface Tool {
  id: string;
  name: string;
  organizationId: string;
}

export interface InstallConfig {
  tool: string;
  installUrl?: string;
  openVsxUrl?: string;
  config?: Record<string, unknown>;
  instructions?: string;
}

// Mirrors GenericMcpConfig only as far as the website reads it: the
// connection fields are printed as JSON and nothing more, notes is shown as
// text, and serverKey names the key a client stores the server under.
export type GenericConfig = Record<string, unknown> & {
  notes?: string;
  serverKey?: string;
};

export interface Approval {
  organizationId: string;
  date: string;
  // Informational: the MCP registry version the organization reviewed, and
  // only when the approval file gave one. What runs is set by the configs.
  version?: string;
  configHash: string;
  installConfigs: InstallConfig[];
  genericConfig?: GenericConfig;
  viaTrust?: string;
}

export interface McpServer {
  serverId: string;
  name: string;
  description: string;
  latestVersion?: string;
  mcpRegistryVerified: boolean;
  // The registry's status of the latest version; absent when the server isn't
  // in the registry, the registry gave no status this feed knows, or the feed
  // predates it. Mirrors McpRegistryStatus in
  // src/anthropic-registry.ts.
  mcpRegistry?: {
    status: "active" | "deprecated" | "deleted";
    message?: string;
  };
  approvals: Approval[];
  publisherClaimedBy?: string;
}

export interface SkillInstallConfig {
  tool: string;
  installUrl?: string;
}

export interface SkillApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: SkillInstallConfig[];
  viaTrust?: string;
}

export interface Skill {
  skillId: string;
  name: string;
  description: string;
  // pinned says whether ref names a fixed point, a tag or a full commit SHA,
  // rather than a branch, and is false with no ref. Absent in feeds that
  // predate it and when consolidation couldn't list the source's branches,
  // which reads as unknown rather than false: a named ref could be either.
  // It describes the ref above, which is one organization's when approvals
  // name different sources. Same on Plugin and SandboxExtension.
  source: {
    url: string;
    path?: string;
    ref?: string;
    commit?: string;
    pinned?: boolean;
  };
  contentHash: string;
  // What the source ships at this path now: the tip of the ref's own branch
  // for a branch ref, of the default branch otherwise. Equal to source.commit
  // and contentHash unless the ref pins a tag or commit the default branch has
  // moved off, and absent when consolidation couldn't find out. Behind means
  // latestHash !== contentHash, and only when latestHash is present. Never
  // compare the commits. Same on Plugin and SandboxExtension.
  latestCommit?: string;
  latestHash?: string;
  approvals: SkillApproval[];
}

export interface PluginInstallConfig {
  tool: string;
  installUrl?: string;
  config?: Record<string, unknown>;
  instructions?: string;
}

export interface PluginApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: PluginInstallConfig[];
  viaTrust?: string;
  sourcedFrom?: { marketplaceUrl: string; format: string };
}

export interface ContainedSkill {
  name: string;
  description: string;
  path: string;
}

export interface ContainedMcpServer {
  name: string;
  transport: string;
  // Set when the server's config references `${PLUGIN_DATA}`, which not every
  // tool expands. Absent otherwise, and in feeds that predate it.
  usesPluginData?: true;
}

export interface Plugin {
  pluginId: string;
  name: string;
  description: string;
  version?: string;
  author?: string;
  homepage?: string;
  keywords?: string[];
  // see Skill
  source: {
    url: string;
    path?: string;
    ref?: string;
    commit?: string;
    pinned?: boolean;
  };
  contentHash: string;
  // see Skill
  latestCommit?: string;
  latestHash?: string;
  containedSkills: ContainedSkill[];
  containedMcpServers: ContainedMcpServer[];
  // Whether the plugin conforms to the Agent Plugins specification
  // (agent-plugins.org), and if not, one readable message per failed check.
  // agentPluginIssues is omitted for an Agent Plugin. Both are absent in feeds
  // that predate them, which reads as unknown, never as "not an Agent Plugin".
  isAgentPlugin?: boolean;
  agentPluginIssues?: string[];
  // The per-organization marketplaces the registry publishes that list this
  // plugin, one record each, read off the files themselves so none names an
  // entry that was left out. Empty when none does; absent in feeds that
  // predate it, which reads as unknown.
  publishedMarketplaces?: PublishedMarketplace[];
  // One record per known marketplace file present in the plugin's repository
  // at source.commit. entryName is set only when the file has a local or
  // relative-path entry for this plugin's path; marketplaceName is absent when
  // the file can't be parsed. Facts about files, not tools: which tool reads
  // which file, and in what order, lives in installCommand.ts. Absent in feeds
  // that predate it, which reads as unknown.
  marketplaceFiles?: RepositoryMarketplaceFile[];
  // Which of `.mcp.json`, and `.claude-plugin/plugin.json` when it declares
  // mcpServers, the plugin directory has at source.commit, relative to the
  // plugin. Facts about files, not tools: that Claude Code reads MCP servers
  // only from these lives in installCommand.ts. Absent in feeds that predate
  // it, which reads as unknown.
  mcpConfigFiles?: string[];
  approvals: PluginApproval[];
}

// A marketplace file in a plugin's repository, as consolidation read it.
// `pluginRoot` is the file's `metadata.pluginRoot` as written, when it sets
// one; `entryName` was matched without it.
export interface RepositoryMarketplaceFile {
  path: string;
  marketplaceName?: string;
  pluginRoot?: string;
  entryName?: string;
}

// Where a plugin is listed in an organization's published marketplace, which
// together make `claude plugin install <entryName>@<marketplaceName>`.
export interface PublishedMarketplace {
  orgId: string;
  marketplaceName: string;
  entryName: string;
}

export interface AgentInstallConfig {
  tool: string;
  installUrl?: string;
  config?: Record<string, unknown>;
  instructions?: string;
}

export interface AgentApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: AgentInstallConfig[];
  viaTrust?: string;
}

export interface Agent {
  agentId: string;
  name: string;
  description: string;
  source: { url: string };
  contentHash: string;
  approvals: AgentApproval[];
}

export type SandboxKind = "sandbox" | "mixin";

// installConfigs only name the tools that run the extension: there is no
// installUrl, since the enclave and sbx commands are built by the website.
export interface SandboxExtensionApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: { tool: string }[];
  viaTrust?: string;
}

// Mirrors SandboxFormat in src/consolidate.ts. An entry without a format is
// an Eclipse Enclave extension from a git repository.
export type SandboxFormat = "docker-kit-v3";

export type DockerKitKind = "workload" | "mixin";

export interface SandboxExtension {
  sandboxExtensionId: string;
  // always absent: see SandboxFormat
  format?: undefined;
  kind: SandboxKind;
  // display title: the spec's displayName, falling back to its name
  name: string;
  // the spec's own name — what `enclave add --name` matches on
  extensionName: string;
  description: string;
  // see Skill
  source: {
    url: string;
    path: string;
    ref?: string;
    commit?: string;
    pinned?: boolean;
  };
  contentHash: string;
  // see Skill
  latestCommit?: string;
  latestHash?: string;
  approvals: SandboxExtensionApproval[];
}

// A Docker Sandbox Kit approved by its published image. Everything about it
// comes from the kit's v3 descriptor in the image index; the index digest is
// what was approved and what `sbx` runs.
export interface DockerKit {
  // the approval's own id: an image approval publishes one kit
  sandboxExtensionId: string;
  format: SandboxFormat;
  // workloads are listed with the sandbox tools, mixins with the features
  kind: DockerKitKind;
  // display title: the descriptor's displayName, falling back to extensionName
  name: string;
  // the kit's name, the image repository's last path segment
  extensionName: string;
  description: string;
  version?: string;
  // the descriptor's requires, as written
  requires?: string[];
  // digest is what the tag resolved to in the consolidation run. A tag is
  // followed like a branch, so pinned is always false.
  source: {
    image: string;
    tag: string;
    digest: string;
    pinned: false;
  };
  // the index digest
  contentHash: string;
  // always equal to contentHash: a kit approved by tag is never behind
  latestHash: string;
  approvals: SandboxExtensionApproval[];
}

export type SandboxEntry = SandboxExtension | DockerKit;

export interface RegistryData {
  // When the consolidation run that wrote the data started. Every file
  // carries it (consolidate.ts stamps it in writeOutput, so it isn't part of
  // ConsolidatedOutput there), and it dates latestCommit/latestHash.
  generatedAt: string;
  organizations: Organization[];
  tools: Tool[];
  mcp: McpServer[];
  skills: Skill[];
  plugins: Plugin[];
  agents: Agent[];
  sandboxTools: SandboxEntry[];
  sandboxFeatures: SandboxEntry[];
  // Only orgs/<id>.json carries it: whether orgs/<id>/marketplace.json was
  // written. An organization can list plugins and still have none, when every
  // entry was left out of it (see src/marketplace-output.ts).
  hasMarketplace?: boolean;
  // Only orgs/<id>.json carries it: whether orgs/<id>/apm-policy.yml was
  // written, which needs the organization to have something to allow (see
  // src/apm-policy-output.ts). Absent in feeds that predate it.
  hasApmPolicy?: boolean;
}
