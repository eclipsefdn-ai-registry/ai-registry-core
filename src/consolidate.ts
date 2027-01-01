import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { validateVendorFiles } from "./validate.js";
import {
  lookupServers,
  type McpRegistryStatus,
  registryStatusWarning,
  type ServerLookupResult,
} from "./anthropic-registry.js";
import { annotate } from "./annotate.js";
import {
  byEstablished,
  leftOutLookup,
  leftOutMessage,
  sameSource,
  settleDuplicateIds,
  settleRivals,
  SourceRivals,
  type LeftOutApproval,
  type SourceKind,
} from "./source-conflicts.js";
import { enrichSkillMetadata } from "./skill-source.js";
import {
  enrichPluginMetadata,
  type ContainedSkill,
  type ContainedMcpServer,
  type RepositoryMarketplaceFile,
} from "./plugin-source.js";
import { enrichAgentMetadata } from "./agent-source.js";
import {
  fetchMarketplaceEntries,
  derivePluginIdFromSource,
} from "./marketplace-source.js";
import {
  buildMarketplace,
  buildOrgMarketplaces,
  type MarketplaceFile,
  type PublishedMarketplace,
} from "./marketplace-output.js";
import { buildApmPolicy, renderApmPolicy } from "./apm-policy-output.js";
import { buildArdManifest } from "./ard-output.js";
import { enrichSandboxExtensions, type SandboxKind } from "./sandbox-source.js";
import { enrichDockerKits, type DockerKitKind } from "./docker-kit-source.js";
import { authenticatedRepoUrl, remoteBranchesLookup } from "./git-source.js";
import {
  deriveToolConfig,
  toolServerKey,
} from "./mcp-config-templates/registry.js";
import type { GenericMcpConfig } from "./mcp-config-templates/types.js";
import { groupCollidingServers, type KeyedServer } from "./server-key.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// --- Types ---

interface VendorEntry {
  id: string;
  repo: string;
}

interface OrganizationData {
  id: string;
  name: string;
  description: string;
  website: string;
  color?: string;
  inferred?: boolean;
  tools?: {
    id: string;
    name: string;
    skillInstallUrlPrefix?: string;
    mcpInstallUrlPrefix?: string;
    pluginInstallUrlPrefix?: string;
    agentInstallUrlPrefix?: string;
  }[];
  trusts?: {
    org: string;
    artifactTypes: {
      skills?: Record<string, never>;
      mcp?: Record<string, never>;
      plugins?: Record<string, never>;
      agents?: Record<string, never>;
      sandboxExtensions?: Record<string, never>;
    };
  }[];
}

// Shared shape for all five trust-entry lists (skill, mcp, plugin, agent,
// sandbox extension).
// Kept as one type rather than one per artifact type since none of them add
// artifact-specific fields — the distinction lives in which list an entry
// ends up in, not in the entry's shape.
export interface TrustEntry {
  org: string;
  trustedOrg: string;
}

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
  skillInstallUrlPrefix?: string;
  mcpInstallUrlPrefix?: string;
  pluginInstallUrlPrefix?: string;
  agentInstallUrlPrefix?: string;
}

export interface InstallConfig {
  tool: string;
  installUrl?: string;
  openVsxUrl?: string;
  // "derived" means: resolve via the tool's registered transform function.
  // Prefers this approval's own root config when present; falls through to
  // another vendor's (newest by date) only when this approval has none at
  // all. If the config that's used — own or fallen-through — can't be
  // represented by the tool's transform (e.g. oauth, or 2+ headers), the
  // card is dropped rather than retried against a different vendor's
  // config: publishing a connection built from another vendor's stated
  // requirements when this approval's own couldn't be honored would show
  // details this approval never claimed. Always resolved to a concrete
  // object, or stripped back to the fields above, before the final output
  // is written — see resolveMcpCrossVendorConfigs.
  config?: Record<string, unknown> | "derived";
  // Vendor-written setup text. An MCP entry whose config is derived, and
  // which gave none (or an empty one), gets the notes of the generic config
  // it was derived from: they explain that config's placeholders, and a
  // tool's page shows installConfigs alone, never the generic config they
  // would otherwise sit beside.
  instructions?: string;
}

export interface VendorMcpMetadata {
  name: string;
  description: string;
}

export interface ApprovalData {
  serverId: string;
  date: string;
  // Informational: the MCP registry version the organization reviewed. What
  // runs is decided by config and installConfigs, which nothing ties to it,
  // and consolidation never fills it in when an approval leaves it out.
  version?: string;
  config?: GenericMcpConfig;
  installConfigs?: InstallConfig[];
  metadata?: VendorMcpMetadata;
  selfPublished?: boolean;
}

export interface Approval {
  organizationId: string;
  date: string;
  // only what the approval file gave, see ApprovalData
  version?: string;
  configHash: string;
  installConfigs: InstallConfig[];
  // installConfigs is always present in output (defaults to [])
  metadata?: VendorMcpMetadata;
  selfPublished?: boolean;
  genericConfig?: GenericMcpConfig;
  // present only on trust-derived approvals; holds the id of the
  // organization that actually filed the approval
  viaTrust?: string;
}

export interface McpEntry {
  serverId: string;
  name: string;
  description: string;
  latestVersion?: string;
  // false when the server isn't in the MCP registry, or its latest version
  // was deleted there
  mcpRegistryVerified: boolean;
  // the registry's status of the latest version, absent when the server isn't
  // in the registry, the registry gave no status this feed knows, or the feed
  // predates it
  mcpRegistry?: McpRegistryStatus;
  approvals: Approval[];
  publisherClaimedBy?: string;
  // organization id of the single approval claiming to be the publisher
}

export interface SkillInstallConfig {
  tool: string;
  installUrl?: string;
}

export interface SkillApprovalData {
  skillId: string;
  date: string;
  source: { url: string; path?: string | string[]; ref?: string };
  installConfigs?: SkillInstallConfig[];
}

export interface SkillApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: SkillInstallConfig[];
  // installConfigs is always present in output (defaults to [])
  viaTrust?: string;
  // present only on trust-derived approvals; holds the id of the
  // organization that actually filed the approval
}

export interface SkillEntry {
  skillId: string;
  name: string;
  description: string;
  // commit is output only, set at enrichment: the commit contentHash was
  // computed at, whether or not ref pinned one. pinned is output only too:
  // whether ref names a fixed point, a tag or a full commit SHA, rather than
  // a branch (see sourcePinned in git-source.ts). Same on PluginEntry and
  // SandboxExtensionEntry.
  source: {
    url: string;
    path?: string | string[];
    ref?: string;
    commit?: string;
    pinned?: boolean;
  };
  contentHash: string;
  // Output only, set at enrichment: what the source ships at this entry's
  // path now, as a commit and the hash of the path there, taken at the tip of
  // the ref's own branch for a branch ref and of the default branch otherwise.
  // Equal to source.commit and contentHash unless ref pins a tag or commit
  // the default branch has since moved off, and absent when that couldn't be
  // found out. Behind means latestHash !== contentHash. Comparing commits
  // says nothing, since the commit moves whenever anything in the repository
  // does. Same on PluginEntry and SandboxExtensionEntry.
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

export interface PluginApprovalData {
  pluginId: string;
  date: string;
  source: { url: string; path?: string; ref?: string };
  installConfigs?: PluginInstallConfig[];
}

export interface PluginApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: PluginInstallConfig[];
  // installConfigs is always present in output (defaults to [])
  viaTrust?: string;
  // present only on trust-derived approvals; holds the id of the
  // organization that actually filed the approval
  sourcedFrom?: { marketplaceUrl: string; format: string };
  // present only when this approval was produced by fanning out a
  // marketplaces/*.json approval, rather than a hand-authored plugins/*.json
  // file — see marketplace-source.ts
}

export interface PluginEntry {
  pluginId: string;
  name: string;
  description: string;
  version?: string;
  author?: string;
  homepage?: string;
  keywords?: string[];
  // see SkillEntry
  source: {
    url: string;
    path?: string;
    ref?: string;
    commit?: string;
    pinned?: boolean;
  };
  contentHash: string;
  // see SkillEntry
  latestCommit?: string;
  latestHash?: string;
  containedSkills: ContainedSkill[];
  containedMcpServers: ContainedMcpServer[];
  // Output only, set at enrichment: whether the Plugin conforms to the Agent
  // Plugins specification (agent-plugins.org), checked against the schemas
  // bundled in schemas/agent-plugins/ (see agent-plugin-conformance.ts). A
  // non-conforming Plugin stays in the registry. agentPluginIssues gives one
  // readable message per failed check, and is omitted when there are none.
  // Both are absent in feeds that predate them, which reads as unknown.
  isAgentPlugin?: boolean;
  agentPluginIssues?: string[];
  // Output only, set just before writing: one record per per-organization
  // marketplace the registry publishes that lists this plugin, read off the
  // files themselves (see publishOrgMarketplaces), so it never names an entry
  // that was left out. Empty when none does; absent in feeds that predate it,
  // which reads as unknown.
  publishedMarketplaces?: PublishedMarketplace[];
  // Output only, set at enrichment: one record per known marketplace file
  // (KNOWN_MARKETPLACE_FILE_PATHS) present in the repository at
  // source.commit. entryName is set only when the file has a local or
  // relative-path entry resolving to this plugin's path, and marketplaceName
  // is absent when the file can't be parsed. pluginRoot is the file's
  // metadata.pluginRoot as written, when it sets one, and plays no part in
  // entryName: what it changes differs by tool. Raw facts about files, not about
  // tools, so a tool's rules can change on the website alone. Absent in feeds
  // that predate it, which reads as unknown.
  marketplaceFiles?: RepositoryMarketplaceFile[];
  // Output only, set at enrichment: which of MCP_CONFIG_FILE_PATHS
  // (`.mcp.json`, and `.claude-plugin/plugin.json` when it declares
  // mcpServers) the plugin directory has at source.commit, relative to the
  // plugin. Facts about files, not tools: Claude Code reads a plugin's MCP
  // servers only from these, never from mcp.json, and the website draws that
  // conclusion. Absent in feeds that predate it, which reads as unknown.
  mcpConfigFiles?: string[];
  approvals: PluginApproval[];
}

export interface AgentInstallConfig {
  tool: string;
  installUrl?: string;
  config?: Record<string, unknown>;
  instructions?: string;
}

export interface AgentApprovalData {
  agentId: string;
  date: string;
  source: { url: string };
  installConfigs?: AgentInstallConfig[];
}

export interface MarketplaceApprovalData {
  date: string;
  source: { url: string; format: string; path?: string };
}

export interface PendingMarketplace {
  organizationId: string;
  data: MarketplaceApprovalData;
}

export interface AgentApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: AgentInstallConfig[];
  viaTrust?: string;
  // present only on trust-derived approvals; holds the id of the
  // organization that actually filed the approval
}

export interface AgentEntry {
  agentId: string;
  name: string;
  description: string;
  source: { url: string };
  contentHash: string;
  approvals: AgentApproval[];
}

// The format an image approval names. An approval without one is an Eclipse
// Enclave approval of a git repository, and so is every entry it publishes:
// Enclave entries carry no format at all, so their published shape is the
// same as before Docker kits existed.
export type SandboxFormat = "docker-kit-v3";

export interface GitSandboxSource {
  url: string;
  ref?: string;
}

// A published Docker Sandbox Kit image on Docker Hub, and the tag to resolve.
export interface ImageSandboxSource {
  image: string;
  tag: string;
}

export type SandboxExtensionApprovalData =
  | {
      sandboxExtensionId: string;
      date: string;
      format?: undefined;
      source: GitSandboxSource;
      installConfigs?: SandboxExtensionInstallConfig[];
    }
  | {
      sandboxExtensionId: string;
      date: string;
      format: SandboxFormat;
      source: ImageSandboxSource;
      installConfigs?: SandboxExtensionInstallConfig[];
    };

// Names a tool that runs the extension, and nothing else: the enclave and sbx
// commands are built by the website, so there is no installUrl.
export interface SandboxExtensionInstallConfig {
  tool: string;
}

export interface SandboxExtensionApproval {
  organizationId: string;
  date: string;
  configHash: string;
  installConfigs: SandboxExtensionInstallConfig[];
  // installConfigs is always present in output (defaults to [])
  viaTrust?: string;
  // present only on trust-derived approvals; holds the id of the
  // organization that actually filed the approval
}

// One approved repository, before it has been expanded into the individual
// extensions inside it. Approvals accumulate here across vendors so that a
// repository two organizations approved is still cloned once and expands into
// entries carrying both approvals — mirroring how a skill entry accumulates
// approvals before its glob is expanded.
export interface PendingSandboxExtension {
  sandboxExtensionId: string;
  format?: undefined;
  source: GitSandboxSource;
  approvals: SandboxExtensionApproval[];
}

// One approved kit image, before its descriptor has been read. Unlike a
// repository it yields exactly one entry, under the approval's own id.
export interface PendingDockerKit {
  sandboxExtensionId: string;
  format: SandboxFormat;
  source: ImageSandboxSource;
  approvals: SandboxExtensionApproval[];
}

export type PendingSandboxApproval = PendingSandboxExtension | PendingDockerKit;

// Published shape of one sandbox extension. An approval's installConfigs only
// name the tools that run it (Enclave for these, Docker Sandboxes for a kit),
// which lists the entry in those tools' files; the install command itself is
// derived by the website from `source` and `kind`.
export interface SandboxExtensionEntry {
  sandboxExtensionId: string;
  // always absent: see SandboxFormat
  format?: undefined;
  kind: SandboxKind;
  // display title: the spec's displayName, falling back to its name
  name: string;
  // the spec's own name — the identity Enclave addresses the extension by,
  // and what `enclave add --name` matches on
  extensionName: string;
  description: string;
  // see SkillEntry
  source: {
    url: string;
    path: string;
    ref?: string;
    commit?: string;
    pinned?: boolean;
  };
  contentHash: string;
  // see SkillEntry
  latestCommit?: string;
  latestHash?: string;
  approvals: SandboxExtensionApproval[];
}

// Published shape of one Docker Sandbox Kit approved by image. Everything
// about the kit comes from the v3 descriptor in the image index's
// vnd.docker.sandbox.kit.descriptor annotation, and the index digest is both
// what was approved and what users run.
export interface DockerKitEntry {
  // the approval's own id: an image approval publishes one entry
  sandboxExtensionId: string;
  format: SandboxFormat;
  // workloads are published with the sandbox tools, mixins with the features
  kind: DockerKitKind;
  // display title: the descriptor's displayName, falling back to extensionName
  name: string;
  // the kit's name, the image repository's last path segment (claude in
  // docker.io/sbx/claude)
  extensionName: string;
  description: string;
  version?: string;
  // the descriptor's requires, as written
  requires?: string[];
  // digest is the image index's, resolved from tag during consolidation. A tag
  // is followed like a branch, so pinned is always false.
  source: {
    image: string;
    tag: string;
    digest: string;
    pinned: false;
  };
  // the index digest
  contentHash: string;
  // Always equal to contentHash: the approval follows its tag, and the tag
  // was just resolved, so a kit approved by tag is never behind. There is no
  // latestCommit, since there is no git.
  latestHash: string;
  approvals: SandboxExtensionApproval[];
}

export type SandboxEntry = SandboxExtensionEntry | DockerKitEntry;

export interface ConsolidatedOutput {
  organizations: Organization[];
  tools: Tool[];
  mcp: McpEntry[];
  skills: SkillEntry[];
  plugins: PluginEntry[];
  agents: AgentEntry[];
  sandboxTools: SandboxEntry[];
  sandboxFeatures: SandboxEntry[];
}

// Approvals set aside while collecting because they name a different source
// for an id than the entry already has, per artifact type. Settled once every
// approval of that type is in (see source-conflicts.ts).
export interface Rivals {
  skills: SourceRivals<SkillEntry["source"], SkillApproval>;
  plugins: SourceRivals<PluginEntry["source"], PluginApproval>;
  agents: SourceRivals<AgentEntry["source"], AgentApproval>;
  sandboxExtensions: SourceRivals<SandboxOrigin, SandboxExtensionApproval>;
}

export function emptyRivals(): Rivals {
  return {
    skills: new SourceRivals(),
    plugins: new SourceRivals(),
    agents: new SourceRivals(),
    sandboxExtensions: new SourceRivals(),
  };
}

// --- Pure logic (testable) ---

export function addOrganization(
  orgData: OrganizationData,
  output: ConsolidatedOutput,
  skillTrusts: TrustEntry[] = [],
  mcpTrusts: TrustEntry[] = [],
  pluginTrusts: TrustEntry[] = [],
  agentTrusts: TrustEntry[] = [],
  sandboxExtensionTrusts: TrustEntry[] = [],
): void {
  const { tools: orgTools = [], trusts = [], ...orgMeta } = orgData;
  output.organizations.push(orgMeta);

  for (const tool of orgTools) {
    output.tools.push({
      id: tool.id,
      name: tool.name,
      organizationId: orgData.id,
      skillInstallUrlPrefix: tool.skillInstallUrlPrefix,
      mcpInstallUrlPrefix: tool.mcpInstallUrlPrefix,
      pluginInstallUrlPrefix: tool.pluginInstallUrlPrefix,
      agentInstallUrlPrefix: tool.agentInstallUrlPrefix,
    });
  }

  for (const trust of trusts) {
    if (trust.artifactTypes.skills) {
      skillTrusts.push({ org: orgData.id, trustedOrg: trust.org });
    }
    if (trust.artifactTypes.mcp) {
      mcpTrusts.push({ org: orgData.id, trustedOrg: trust.org });
    }
    if (trust.artifactTypes.plugins) {
      pluginTrusts.push({ org: orgData.id, trustedOrg: trust.org });
    }
    if (trust.artifactTypes.agents) {
      agentTrusts.push({ org: orgData.id, trustedOrg: trust.org });
    }
    if (trust.artifactTypes.sandboxExtensions) {
      sandboxExtensionTrusts.push({ org: orgData.id, trustedOrg: trust.org });
    }
  }
}

// Finds the first element of `list` matching `predicate`, or creates one via
// `seed()`, appends it, and returns it — the shared find-or-create shape
// behind addApproval/addSkillApproval/addPluginApproval/addAgentApproval.
// `created` tells the caller whether this is a brand-new entry (some callers
// use that to gate a source-conflict warning that only makes sense once a
// prior approval already exists).
export function findOrCreate<E>(
  list: E[],
  predicate: (e: E) => boolean,
  seed: () => E,
): { entry: E; created: boolean } {
  const existing = list.find(predicate);
  if (existing) return { entry: existing, created: false };
  const entry = seed();
  list.push(entry);
  return { entry, created: true };
}

// Shared sha256-of-JSON config hash used by every approval type to detect
// when a vendor's approval content changes between runs.
export function configHashOf(approvalData: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(approvalData))
    .digest("hex")
    .slice(0, 12);
}

export function addApproval(
  approvalData: ApprovalData,
  organizationId: string,
  output: ConsolidatedOutput,
): void {
  const { entry: mcpEntry } = findOrCreate(
    output.mcp,
    (m) => m.serverId === approvalData.serverId,
    () => ({
      serverId: approvalData.serverId,
      name: approvalData.serverId,
      description: "",
      mcpRegistryVerified: false,
      approvals: [],
    }),
  );

  const configHash = configHashOf(approvalData);

  const resolvedMcpConfigs = (approvalData.installConfigs ?? []).map((cfg) => {
    let resolved: InstallConfig = cfg;

    if (!resolved.installUrl) {
      const tool = output.tools.find((t) => t.id === cfg.tool);
      if (tool?.mcpInstallUrlPrefix) {
        resolved = {
          ...resolved,
          installUrl: tool.mcpInstallUrlPrefix + approvalData.serverId,
        };
      }
    }

    return resolved;
  });

  const approval: Approval = {
    organizationId,
    date: approvalData.date,
    configHash,
    installConfigs: resolvedMcpConfigs,
  };
  if (approvalData.version) {
    approval.version = approvalData.version;
  }
  if (approvalData.metadata) {
    approval.metadata = approvalData.metadata;
  }
  if (approvalData.selfPublished) {
    approval.selfPublished = approvalData.selfPublished;
  }
  if (approvalData.config) {
    approval.genericConfig = approvalData.config;
  }
  mcpEntry.approvals.push(approval);
}

export function enrichWithRegistryData(
  entry: McpEntry,
  result: ServerLookupResult,
): void {
  entry.name = result.name;
  entry.description = result.description;
  entry.latestVersion = result.latestVersion;
  entry.mcpRegistryVerified = result.verified;
  if (result.registry) entry.mcpRegistry = result.registry;
  // latestVersion stays on the entry and is not copied into approvals that
  // gave no version: that would read as each of them naming a version it
  // never named, and the config, not the version, decides what runs.
}

// preferOrg lets a caller make an approval's own organization win over a
// newer submission from a different vendor — used when deriving a config
// for that same approval, so a vendor's own stated connection info is never
// second-guessed by someone else's (possibly stale, possibly wrong) config
// for the same server.
export function pickWinningGenericConfig(
  candidates: Approval[],
  serverId: string,
  preferOrg?: string,
): GenericMcpConfig | undefined {
  if (candidates.length <= 1) return candidates[0]?.genericConfig;

  if (preferOrg) {
    const own = candidates.find((c) => c.organizationId === preferOrg);
    if (own) return own.genericConfig;
  }

  const distinctOrgs = new Set(candidates.map((c) => c.organizationId));
  const winner = [...candidates].sort((a, b) =>
    b.date.localeCompare(a.date),
  )[0];
  console.warn(
    `  WARNING: multiple generic configs for MCP server "${serverId}" from ${[...distinctOrgs].join(", ")} — using ${winner.organizationId}'s (newest by date)`,
  );
  return winner.genericConfig;
}

// cfg with its config derived from generic by the tool's registered transform,
// and generic's notes as its instructions if it gave none (an empty string
// counts as none). Undefined when there's no generic config or the transform
// can't represent it. Shared by resolveMcpCrossVendorConfigs and
// resolveMcpTrust, so a derived entry gets the same server key and
// instructions either way.
function deriveInstallConfig(
  cfg: InstallConfig,
  generic: GenericMcpConfig | undefined,
  serverId: string,
): InstallConfig | undefined {
  const derived = generic && deriveToolConfig(cfg.tool, serverId, generic);
  if (!derived) return undefined;
  const resolved: InstallConfig = { ...cfg, config: derived };
  if (!resolved.instructions && generic.notes) {
    resolved.instructions = generic.notes;
  }
  return resolved;
}

// Resolves any installConfigs entry still marked config: "derived" — i.e.
// entries whose own approval had no usable root config — by looking across
// every vendor's contribution for the same serverId. Must run after every
// vendor has been collected, so each entry's approvals reflect all of them.
export function resolveMcpCrossVendorConfigs(output: ConsolidatedOutput): void {
  for (const entry of output.mcp) {
    const candidates = entry.approvals.filter((a) => a.genericConfig);

    for (const approval of entry.approvals) {
      approval.installConfigs = approval.installConfigs.map((cfg) => {
        if (cfg.config !== "derived") return cfg;

        const winner = pickWinningGenericConfig(
          candidates,
          entry.serverId,
          approval.organizationId,
        );
        const resolved = deriveInstallConfig(cfg, winner, entry.serverId);
        if (resolved) return resolved;

        console.warn(
          `  WARNING: could not derive config for tool "${cfg.tool}" on MCP server "${entry.serverId}" — no generic config available or the tool can't represent it`,
        );
        const { config: _drop, ...rest } = cfg;
        return rest;
      });
    }
  }
}

// One warning per server key that two or more published MCP servers share
// for one tool, since a client installing one would overwrite the other.
// Reads the key off each concrete config with toolServerKey, so it covers
// derived and hand-written ones alike, skips tools whose format core doesn't
// know, and must run after resolveMcpTrust and resolveMcpCrossVendorConfigs
// have turned every "derived" into one. Warns
// rather than fails, so one vendor's mistake doesn't break the published
// site; a vendor's own approvals colliding is caught by its validation.
export function findServerKeyCollisions(output: ConsolidatedOutput): string[] {
  const servers: KeyedServer[] = [];
  for (const entry of output.mcp) {
    for (const approval of entry.approvals) {
      for (const cfg of approval.installConfigs) {
        const key = toolServerKey(cfg.tool, cfg.config);
        if (key)
          servers.push({ tool: cfg.tool, key, serverId: entry.serverId });
      }
    }
  }
  return groupCollidingServers(servers).map(
    ({ tool, key, serverIds }) =>
      `server key "${key}" is used by more than one MCP server for tool "${tool}": ${serverIds.join(", ")} — installing one overwrites another`,
  );
}

/**
 * Resolve vendor-supplied fallback metadata (name/description) and publisher
 * claim status for an MCP entry.
 *
 * Precedence: Anthropic registry (already applied via enrichWithRegistryData)
 * > publisher-claimed metadata > earliest-dated vendor-suggested metadata.
 * The one exception is the name of a registry entry without a title, which
 * the registry names by its bare id: vendor metadata names it instead, while
 * the registry's description stays. A server the registry deleted is still
 * in the registry here.
 *
 * A server has one publisher, so when several organizations claim to be it,
 * the earliest claim (by date, then organization id) stands and the others
 * are dropped from their approvals, which stay. Returns the organizations
 * whose claims were dropped.
 */
export function resolveVendorMetadata(entry: McpEntry): string[] {
  const claims = entry.approvals
    .filter((a) => a.selfPublished)
    .sort(byEstablished);
  const dropped: string[] = [];
  for (const claim of claims.slice(1)) {
    if (claim.organizationId === claims[0].organizationId) continue;
    delete claim.selfPublished;
    dropped.push(claim.organizationId);
  }

  if (claims.length > 0) {
    entry.publisherClaimedBy = claims[0].organizationId;
  }

  // In the registry means found there, deleted included: a deleted server is
  // unverified, but the name and description the registry gave it still beat
  // vendor metadata. Only a found server has a latestVersion.
  const inRegistry = entry.latestVersion !== undefined;
  const untitled = inRegistry && entry.name === entry.serverId;
  if (inRegistry && !untitled) {
    return dropped;
  }

  const withMetadata = entry.approvals.filter((a) => a.metadata);
  if (withMetadata.length === 0) {
    return dropped;
  }

  const claimantWithMetadata = withMetadata.find((a) => a.selfPublished);
  const winner =
    claimantWithMetadata ?? [...withMetadata].sort(byEstablished)[0];

  entry.name = winner.metadata!.name;
  if (!untitled) {
    entry.description = winner.metadata!.description;
  }

  const distinctOrgs = new Set(withMetadata.map((a) => a.organizationId));
  console.log(
    `  Vendor metadata: ${entry.serverId} (from ${winner.organizationId})`,
  );
  if (distinctOrgs.size > 1) {
    console.warn(
      `  WARNING: multiple vendor metadata suggestions for "${entry.serverId}" — using ${winner.organizationId}'s`,
    );
  }
  return dropped;
}

interface HasInstallConfigs {
  installConfigs: { tool: string }[];
}

interface HasApprovals<A extends HasInstallConfigs> {
  approvals: A[];
}

// Filters entries to those with an approval targeting toolId, then strips
// other tools' installConfigs from what's left. The `as E` below is needed
// because TS can't verify a generic spread-and-override reproduces exactly
// E's shape — safe here since the only field touched, `approvals`, is
// pinned to A[] by the HasApprovals<A> constraint, so the override always
// produces an object structurally compatible with E.
function buildToolEntryView<
  A extends HasInstallConfigs,
  E extends HasApprovals<A>,
>(toolId: string, entries: E[]): E[] {
  return entries
    .filter((entry) =>
      entry.approvals.some((a) =>
        a.installConfigs.some((ic) => ic.tool === toolId),
      ),
    )
    .map(
      (entry) =>
        ({
          ...entry,
          approvals: entry.approvals.map((a) => ({
            ...a,
            installConfigs: a.installConfigs.filter((ic) => ic.tool === toolId),
          })),
        }) as E,
    );
}

export function buildToolView(toolId: string, servers: McpEntry[]): McpEntry[] {
  return buildToolEntryView(toolId, servers);
}

interface HasOrganizationId {
  organizationId: string;
}

// Unlike buildToolEntryView, install configs are never stripped: the org
// allowlist view is meant to show everything an org approved, including
// other orgs' approvals of the same artifact (e.g. "also approved by"), so
// filtering to the matching org's approvals alone would throw that context
// away for no benefit — nothing in installConfigs is org-specific.
//
// The constraint asks only for organizationId, unlike buildToolEntryView,
// since this function never reads installConfigs.
export function buildOrgEntryView<
  A extends HasOrganizationId,
  E extends { approvals: A[] },
>(orgId: string, entries: E[]): E[] {
  return entries.filter((entry) =>
    entry.approvals.some((a) => a.organizationId === orgId),
  );
}

export function addSkillApproval(
  approvalData: SkillApprovalData,
  organizationId: string,
  output: ConsolidatedOutput,
  rivals: Rivals,
): void {
  const { entry: skillEntry, created } = findOrCreate(
    output.skills,
    (s) => s.skillId === approvalData.skillId,
    () => ({
      skillId: approvalData.skillId,
      name: approvalData.skillId,
      description: "",
      source: approvalData.source,
      contentHash: "",
      approvals: [],
    }),
  );

  const approval: SkillApproval = {
    organizationId,
    date: approvalData.date,
    configHash: configHashOf(approvalData),
    installConfigs: approvalData.installConfigs ?? [],
  };
  if (!created && !sameSource(skillEntry.source, approvalData.source)) {
    rivals.skills.add(approvalData.skillId, approvalData.source, approval);
    return;
  }
  skillEntry.approvals.push(approval);
}

export function addPluginApproval(
  approvalData: PluginApprovalData,
  organizationId: string,
  output: ConsolidatedOutput,
  sourcedFrom: { marketplaceUrl: string; format: string } | undefined,
  rivals: Rivals,
): void {
  const { entry: pluginEntry, created } = findOrCreate(
    output.plugins,
    (p) => p.pluginId === approvalData.pluginId,
    () => ({
      pluginId: approvalData.pluginId,
      name: approvalData.pluginId,
      description: "",
      source: approvalData.source,
      contentHash: "",
      containedSkills: [],
      containedMcpServers: [],
      approvals: [],
    }),
  );
  const configHash = configHashOf(approvalData);

  // Plugin IDs never change after this point (no glob/multi-path expansion,
  // unlike skills), so the prefix can be resolved right here rather than in
  // a separate post-enrichment pass — mirroring addApproval's inline
  // resolvedMcpConfigs above rather than skills' resolveSkillInstallUrls.
  const resolvedInstallConfigs = (approvalData.installConfigs ?? []).map(
    (cfg) => {
      if (cfg.installUrl) return cfg;
      const tool = output.tools.find((t) => t.id === cfg.tool);
      if (tool?.pluginInstallUrlPrefix) {
        return {
          ...cfg,
          installUrl: tool.pluginInstallUrlPrefix + approvalData.pluginId,
        };
      }
      return cfg;
    },
  );

  const approval: PluginApproval = {
    organizationId,
    date: approvalData.date,
    configHash,
    installConfigs: resolvedInstallConfigs,
  };
  if (sourcedFrom) {
    approval.sourcedFrom = sourcedFrom;
  }
  if (!created && !sameSource(pluginEntry.source, approvalData.source)) {
    rivals.plugins.add(approvalData.pluginId, approvalData.source, approval);
    return;
  }
  pluginEntry.approvals.push(approval);
}

// Fans a marketplace approval out into ordinary plugin approvals — one
// addPluginApproval call per resolved entry, tagged with sourcedFrom so the
// provenance isn't lost. Must run before enrichPluginMetadata so fanned-out
// entries get their plugin.json fetched exactly like any hand-authored one.
export function expandMarketplaceApprovals(
  pending: PendingMarketplace[],
  output: ConsolidatedOutput,
  rivals: Rivals,
): void {
  if (pending.length === 0) return;

  const tmpDir = mkdtempSync(resolve(ROOT, ".tmp-marketplaces-"));

  try {
    for (const { organizationId, data } of pending) {
      const { url, format, path } = data.source;
      let entries: {
        name: string;
        resolved: { url: string; path?: string; ref?: string };
      }[];

      try {
        const result = fetchMarketplaceEntries(url, format, path, tmpDir);
        for (const w of result.warnings) {
          console.warn(`  WARNING: marketplace "${url}" — ${w}`);
        }
        entries = result.entries;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `  WARNING: marketplace "${url}" — could not resolve: ${message}`,
        );
        continue;
      }

      for (const { resolved } of entries) {
        try {
          const pluginId = derivePluginIdFromSource(resolved);
          const existing = output.plugins.find((p) => p.pluginId === pluginId);
          const approvedBySameOrg = [
            ...(existing?.approvals ?? []),
            ...rivals.plugins.get(pluginId).flatMap((r) => r.approvals),
          ].some((a) => a.organizationId === organizationId);
          if (approvedBySameOrg) {
            console.warn(
              `  WARNING: marketplace "${url}" — "${organizationId}" already has a direct approval for plugin "${pluginId}", skipping marketplace-derived duplicate`,
            );
            continue;
          }
          // Build the public source explicitly rather than passing `resolved`
          // through — it carries internal-only fields (e.g.
          // pathIsDescriptive, used solely by derivePluginIdFromSource above)
          // that must never reach PluginEntry.source / the published JSON.
          const source: { url: string; path?: string; ref?: string } = {
            url: resolved.url,
          };
          if (resolved.path !== undefined) source.path = resolved.path;
          if (resolved.ref !== undefined) source.ref = resolved.ref;
          addPluginApproval(
            { pluginId, date: data.date, source },
            organizationId,
            output,
            { marketplaceUrl: url, format },
            rivals,
          );
          console.log(`  Collected plugin (via marketplace): ${pluginId}`);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `  WARNING: marketplace "${url}" — could not derive pluginId, skipping entry: ${message}`,
          );
        }
      }
    }
  } finally {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true });
  }
}

export function buildToolPluginView(
  toolId: string,
  plugins: PluginEntry[],
): PluginEntry[] {
  return buildToolEntryView(toolId, plugins);
}

export function addAgentApproval(
  approvalData: AgentApprovalData,
  organizationId: string,
  output: ConsolidatedOutput,
  rivals: Rivals,
): void {
  const { entry: agentEntry, created } = findOrCreate(
    output.agents,
    (a) => a.agentId === approvalData.agentId,
    () => ({
      agentId: approvalData.agentId,
      name: approvalData.agentId,
      description: "",
      source: approvalData.source,
      contentHash: "",
      approvals: [],
    }),
  );

  const configHash = configHashOf(approvalData);

  const resolvedInstallConfigs = (approvalData.installConfigs ?? []).map(
    (cfg) => {
      if (cfg.installUrl) return cfg;
      const tool = output.tools.find((t) => t.id === cfg.tool);
      if (tool?.agentInstallUrlPrefix) {
        return {
          ...cfg,
          installUrl: tool.agentInstallUrlPrefix + approvalData.agentId,
        };
      }
      return cfg;
    },
  );

  const approval: AgentApproval = {
    organizationId,
    date: approvalData.date,
    configHash,
    installConfigs: resolvedInstallConfigs,
  };
  if (!created && !sameSource(agentEntry.source, approvalData.source)) {
    rivals.agents.add(approvalData.agentId, approvalData.source, approval);
    return;
  }
  agentEntry.approvals.push(approval);
}

export function buildToolAgentView(
  toolId: string,
  agents: AgentEntry[],
): AgentEntry[] {
  return buildToolEntryView(toolId, agents);
}

// Collects one approved repository. Unlike the other add*Approval functions
// this doesn't create a published entry — a sandbox extension approval names a
// repository, and which entries come out of it isn't known until the source is
// read (see enrichSandboxExtensions). Approvals from several vendors for the
// same repository accumulate on one pending record so the repository is cloned
// once and every entry it yields carries all of them.
export function addSandboxExtensionApproval(
  approvalData: SandboxExtensionApprovalData,
  organizationId: string,
  pending: PendingSandboxApproval[],
  rivals: Rivals,
): void {
  const { entry, created } = findOrCreate<PendingSandboxApproval>(
    pending,
    (p) => p.sandboxExtensionId === approvalData.sandboxExtensionId,
    () => pendingSandboxApproval(approvalData),
  );

  const approval: SandboxExtensionApproval = {
    organizationId,
    date: approvalData.date,
    configHash: configHashOf(approvalData),
    installConfigs: (approvalData.installConfigs ?? []).map((ic) => ({
      tool: ic.tool,
    })),
  };
  const source = sandboxOrigin(approvalData);
  if (!created && !sameSource(sandboxOrigin(entry), source)) {
    rivals.sandboxExtensions.add(
      approvalData.sandboxExtensionId,
      source,
      approval,
    );
    return;
  }
  entry.approvals.push(approval);
}

// A pending record with no approvals yet, keeping the approval's format, so
// consolidation and vendor validation split approvals the same way.
export function pendingSandboxApproval(
  data: SandboxExtensionApprovalData,
): PendingSandboxApproval {
  return data.format === undefined
    ? {
        sandboxExtensionId: data.sandboxExtensionId,
        source: data.source,
        approvals: [],
      }
    : {
        sandboxExtensionId: data.sandboxExtensionId,
        format: data.format,
        source: data.source,
        approvals: [],
      };
}

// What a sandbox approval's source is compared by when settling conflicts.
// A kit image carries its format, so a git repository and an image never
// compare equal.
export type SandboxOrigin =
  | GitSandboxSource
  | (ImageSandboxSource & { format: SandboxFormat });

export function sandboxOrigin(
  p: PendingSandboxApproval | SandboxExtensionApprovalData,
): SandboxOrigin {
  return p.format === undefined
    ? {
        url: p.source.url,
        ...(p.source.ref !== undefined && { ref: p.source.ref }),
      }
    : { format: p.format, image: p.source.image, tag: p.source.tag };
}

// settleRivals over the pending sandbox approvals, which keep the format next
// to the source rather than in it: each record is rebuilt from the source that
// stands, so a kit image that wins over a repository gets its format back.
export function settleSandboxRivals(
  pending: PendingSandboxApproval[],
  rivals: Rivals["sandboxExtensions"],
): LeftOutApproval[] {
  const views = pending.map((p) => ({
    sandboxExtensionId: p.sandboxExtensionId,
    source: sandboxOrigin(p),
    approvals: p.approvals,
  }));
  const leftOut = settleRivals(views, (v) => v.sandboxExtensionId, rivals);
  views.forEach(({ sandboxExtensionId, source, approvals }, i) => {
    pending[i] =
      "image" in source
        ? {
            sandboxExtensionId,
            format: source.format,
            source: { image: source.image, tag: source.tag },
            approvals,
          }
        : { sandboxExtensionId, source, approvals };
  });
  return leftOut;
}

// Mirrors resolveSkillTrust: a derived approval is the delegating
// organization's name and its own tools against the trusted organization's
// date and hash, since an installConfig only names a tool. Runs over both
// published kinds, since one approval yields both and the trust flag that
// produced it doesn't distinguish them.
export function resolveSandboxExtensionTrust(
  output: ConsolidatedOutput,
  sandboxExtensionTrusts: TrustEntry[],
  leftOut: readonly LeftOutApproval[] = [],
): void {
  const isLeftOut = leftOutLookup(leftOut);
  for (const { org, trustedOrg } of sandboxExtensionTrusts) {
    const ownTools = output.tools.filter((t) => t.organizationId === org);
    for (const entry of [...output.sandboxTools, ...output.sandboxFeatures]) {
      const sourceApproval = entry.approvals.find(
        (a) => a.organizationId === trustedOrg && !a.viaTrust,
      );
      if (!sourceApproval) continue;
      if (entry.approvals.some((a) => a.organizationId === org)) continue;
      if (isLeftOut(entry.sandboxExtensionId, org, entry.source)) continue;

      entry.approvals.push({
        organizationId: org,
        date: sourceApproval.date,
        configHash: sourceApproval.configHash,
        installConfigs: ownTools.map((t) => ({ tool: t.id })),
        viaTrust: trustedOrg,
      });
    }
  }
}

export function buildToolSandboxView(
  toolId: string,
  entries: SandboxEntry[],
): SandboxEntry[] {
  return buildToolEntryView(toolId, entries);
}

// Splits trust entries (skill, mcp, plugin, or agent) into those referencing
// a registered vendor and those that don't. A vendor's own CI fails on an
// unknown trusted org before merge (see checkTrustedOrgIds in validate.ts);
// this is a defense-in-depth check for the shared consolidation build, which
// should stay up even if one vendor's reference is stale or CI was bypassed
// — so unknown entries are dropped rather than failing the whole build.
export function filterValidTrusts<T extends { trustedOrg: string }>(
  trusts: T[],
  vendorIds: Set<string>,
): { valid: T[]; unknown: T[] } {
  const valid: T[] = [];
  const unknown: T[] = [];
  for (const trust of trusts) {
    (vendorIds.has(trust.trustedOrg) ? valid : unknown).push(trust);
  }
  return { valid, unknown };
}

// Mirrors resolveSkillTrust structurally — see its comment for the general
// shape (single-hop only, skip if the trusting org already approved
// directly). The difference: a derived approval's installConfigs entries
// get real content (not just an auto-generated install URL), resolved via
// the same generic-config lookup resolveMcpCrossVendorConfigs uses, since an
// MCP install card needs a URL/command, not just a deep link.
export function resolveMcpTrust(
  output: ConsolidatedOutput,
  mcpTrusts: TrustEntry[],
): void {
  for (const { org, trustedOrg } of mcpTrusts) {
    const ownTools = output.tools.filter((t) => t.organizationId === org);
    for (const entry of output.mcp) {
      const sourceApproval = entry.approvals.find(
        (a) => a.organizationId === trustedOrg && !a.viaTrust,
      );
      if (!sourceApproval) continue;
      if (entry.approvals.some((a) => a.organizationId === org)) continue;

      const candidates = entry.approvals.filter((a) => a.genericConfig);
      const winner = pickWinningGenericConfig(
        candidates,
        entry.serverId,
        trustedOrg,
      );
      const installConfigs: InstallConfig[] = ownTools.map((tool) => {
        const installUrl = tool.mcpInstallUrlPrefix
          ? tool.mcpInstallUrlPrefix + entry.serverId
          : undefined;

        const cfg = deriveInstallConfig(
          { tool: tool.id },
          winner,
          entry.serverId,
        ) ?? {
          tool: tool.id,
        };
        if (installUrl) cfg.installUrl = installUrl;
        return cfg;
      });

      entry.approvals.push({
        organizationId: org,
        date: sourceApproval.date,
        configHash: sourceApproval.configHash,
        installConfigs,
        viaTrust: trustedOrg,
      });
    }
  }
}

// Resolve trust delegations into derived skill approvals. Must run after
// enrichSkillMetadata so that trust matches against final, expanded
// skillIds, and before resolveSkillInstallUrls so install URL generation
// fills in installUrl for the derived installConfigs below, the same way it
// does for direct approvals. Single-hop only: only directly-filed approvals
// (no viaTrust) are used as a trust source, so trust never chains through
// another organization's trust-derived approvals.
//
// A derived approval gets an installConfig entry for each tool the trusting
// organization itself provides, so trusting an organization actually makes
// the skill installable through the trusting organization's own tools —
// otherwise trust would only add a name to the approvals list without ever
// surfacing in a tool-specific view.
//
// If the trusting org already has its own direct approval for the skill, no
// derived approval is added: the website keys badges and counts approvals
// by organizationId, so a second entry for the same org would render as a
// duplicate badge (React key collision) and an inflated approval count. The
// org's own direct judgment already covers it — there's nothing a
// trust-derived copy would add.
export function resolveSkillTrust(
  output: ConsolidatedOutput,
  skillTrusts: TrustEntry[],
  leftOut: readonly LeftOutApproval[] = [],
): void {
  const isLeftOut = leftOutLookup(leftOut);
  for (const { org, trustedOrg } of skillTrusts) {
    const ownTools = output.tools.filter((t) => t.organizationId === org);
    for (const skill of output.skills) {
      const sourceApproval = skill.approvals.find(
        (a) => a.organizationId === trustedOrg && !a.viaTrust,
      );
      if (!sourceApproval) continue;
      if (skill.approvals.some((a) => a.organizationId === org)) continue;
      if (isLeftOut(skill.skillId, org, skill.source)) continue;

      skill.approvals.push({
        organizationId: org,
        date: sourceApproval.date,
        configHash: sourceApproval.configHash,
        installConfigs: ownTools.map((t) => ({ tool: t.id })),
        viaTrust: trustedOrg,
      });
    }
  }
}

// Resolve auto-generated skill install URLs against the final (possibly
// glob-expanded) skillId. Must run after enrichSkillMetadata so that expanded
// entries like "io.example/foo" get URLs matching their expanded skillId
// rather than the base approval skillId.
export function resolveSkillInstallUrls(output: ConsolidatedOutput): void {
  for (const skill of output.skills) {
    for (const approval of skill.approvals) {
      approval.installConfigs = approval.installConfigs.map((cfg) => {
        if (cfg.installUrl) return cfg;
        const tool = output.tools.find((t) => t.id === cfg.tool);
        if (tool?.skillInstallUrlPrefix) {
          return {
            ...cfg,
            installUrl: tool.skillInstallUrlPrefix + skill.skillId,
          };
        }
        return cfg;
      });
    }
  }
}

// Mirrors resolveSkillTrust structurally (single-hop only, skip if the
// trusting org already approved directly). The difference: since plugin IDs
// never expand (unlike skills' glob/multi-path handling) and there's no
// separate resolvePluginInstallUrls pass, the derived approval's installUrl
// is computed inline here rather than in a later pass.
export function resolvePluginTrust(
  output: ConsolidatedOutput,
  pluginTrusts: TrustEntry[],
  leftOut: readonly LeftOutApproval[] = [],
): void {
  const isLeftOut = leftOutLookup(leftOut);
  for (const { org, trustedOrg } of pluginTrusts) {
    const ownTools = output.tools.filter((t) => t.organizationId === org);
    for (const plugin of output.plugins) {
      const sourceApproval = plugin.approvals.find(
        (a) => a.organizationId === trustedOrg && !a.viaTrust,
      );
      if (!sourceApproval) continue;
      if (plugin.approvals.some((a) => a.organizationId === org)) continue;
      if (isLeftOut(plugin.pluginId, org, plugin.source)) continue;

      plugin.approvals.push({
        organizationId: org,
        date: sourceApproval.date,
        configHash: sourceApproval.configHash,
        installConfigs: ownTools.map((tool) => {
          const cfg: PluginInstallConfig = { tool: tool.id };
          if (tool.pluginInstallUrlPrefix) {
            cfg.installUrl = tool.pluginInstallUrlPrefix + plugin.pluginId;
          }
          return cfg;
        }),
        viaTrust: trustedOrg,
      });
    }
  }
}

// Mirrors resolvePluginTrust exactly — see its comment for why installUrl is
// computed inline rather than in a later pass (agent IDs never expand
// either, and there's no separate resolveAgentInstallUrls pass).
export function resolveAgentTrust(
  output: ConsolidatedOutput,
  agentTrusts: TrustEntry[],
  leftOut: readonly LeftOutApproval[] = [],
): void {
  const isLeftOut = leftOutLookup(leftOut);
  for (const { org, trustedOrg } of agentTrusts) {
    const ownTools = output.tools.filter((t) => t.organizationId === org);
    for (const agent of output.agents) {
      const sourceApproval = agent.approvals.find(
        (a) => a.organizationId === trustedOrg && !a.viaTrust,
      );
      if (!sourceApproval) continue;
      if (agent.approvals.some((a) => a.organizationId === org)) continue;
      if (isLeftOut(agent.agentId, org, agent.source)) continue;

      agent.approvals.push({
        organizationId: org,
        date: sourceApproval.date,
        configHash: sourceApproval.configHash,
        installConfigs: ownTools.map((tool) => {
          const cfg: AgentInstallConfig = { tool: tool.id };
          if (tool.agentInstallUrlPrefix) {
            cfg.installUrl = tool.agentInstallUrlPrefix + agent.agentId;
          }
          return cfg;
        }),
        viaTrust: trustedOrg,
      });
    }
  }
}

export function buildToolSkillView(
  toolId: string,
  skills: SkillEntry[],
): SkillEntry[] {
  return buildToolEntryView(toolId, skills);
}

// --- Step 1: Collect vendor data (I/O + validation, no network) ---

function loadAndValidateVendors(vendorsFile: string): VendorEntry[] {
  const vendors = JSON.parse(
    readFileSync(vendorsFile, "utf-8"),
  ) as VendorEntry[];

  const seenIds = new Set<string>();
  const seenRepos = new Set<string>();
  for (const v of vendors) {
    if (seenIds.has(v.id)) {
      throw new Error(`Duplicate vendor ID in vendors.json: "${v.id}"`);
    }
    if (seenRepos.has(v.repo)) {
      throw new Error(`Duplicate repo URL in vendors.json: "${v.repo}"`);
    }
    seenIds.add(v.id);
    seenRepos.add(v.repo);
  }

  return vendors;
}

function cloneOrUseLocal(vendor: VendorEntry, tmpDir: string): string {
  const localBase = process.env.LOCAL_VENDORS_DIR;
  if (localBase) {
    const localPath = resolve(localBase, `ai-registry-${vendor.id}`);
    if (existsSync(localPath)) {
      console.log(`  Using local path: ${localPath}`);
      return localPath;
    }
  }

  const dest = join(tmpDir, vendor.id);
  const repoUrl = authenticatedRepoUrl(vendor.repo);
  console.log(`  Cloning ${vendor.repo}...`);
  try {
    execSync(`git clone --depth 1 ${repoUrl} ${dest}`, { stdio: "pipe" });
  } catch {
    throw new Error(`Failed to clone ${vendor.repo}`);
  }
  return dest;
}

function collectVendorData(
  vendorId: string,
  vendorPath: string,
  output: ConsolidatedOutput,
  skillTrusts: TrustEntry[],
  mcpTrusts: TrustEntry[],
  pluginTrusts: TrustEntry[],
  agentTrusts: TrustEntry[],
  sandboxExtensionTrusts: TrustEntry[],
  pendingMarketplaces: PendingMarketplace[],
  pendingSandboxExtensions: PendingSandboxApproval[],
  rivals: Rivals,
): void {
  const result = validateVendorFiles(vendorPath, vendorId);

  if (!result.valid) {
    throw new Error(
      `[${vendorId}] Validation failed:\n${result.errors.map((e) => `    - ${e}`).join("\n")}`,
    );
  }

  for (const w of result.warnings) {
    console.warn(`  WARNING [${vendorId}]: ${w}`);
  }

  addOrganization(
    result.organization!.raw as OrganizationData,
    output,
    skillTrusts,
    mcpTrusts,
    pluginTrusts,
    agentTrusts,
    sandboxExtensionTrusts,
  );

  for (const { data } of result.approvals) {
    addApproval(data, vendorId, output);
    console.log(`  Collected MCP: ${data.serverId}`);
  }

  for (const { data } of result.skillApprovals) {
    addSkillApproval(data as SkillApprovalData, vendorId, output, rivals);
    console.log(`  Collected skill: ${data.skillId}`);
  }

  for (const { data } of result.pluginApprovals) {
    addPluginApproval(
      data as PluginApprovalData,
      vendorId,
      output,
      undefined,
      rivals,
    );
    console.log(`  Collected plugin: ${data.pluginId}`);
  }

  for (const { data } of result.agentApprovals) {
    addAgentApproval(data as AgentApprovalData, vendorId, output, rivals);
    console.log(`  Collected agent: ${data.agentId}`);
  }

  for (const { data } of result.marketplaceApprovals) {
    pendingMarketplaces.push({
      organizationId: vendorId,
      data: data as MarketplaceApprovalData,
    });
    console.log(`  Collected marketplace: ${data.source.url}`);
  }

  for (const { data } of result.sandboxExtensionApprovals) {
    addSandboxExtensionApproval(
      data as SandboxExtensionApprovalData,
      vendorId,
      pendingSandboxExtensions,
      rivals,
    );
    console.log(`  Collected sandbox extensions: ${data.sandboxExtensionId}`);
  }
}

// Annotates each left-out approval and hands the list on, for trust.
function annotateLeftOut(
  kind: SourceKind,
  leftOut: LeftOutApproval[],
): LeftOutApproval[] {
  for (const approval of leftOut) annotate(leftOutMessage(kind, approval));
  return leftOut;
}

// --- Step 2: Enrich with Anthropic registry metadata (network, can fail systemically) ---

async function enrichRegistryMetadata(
  output: ConsolidatedOutput,
): Promise<void> {
  console.log("Enriching with Anthropic MCP registry metadata...\n");

  const results = await lookupServers(
    output.mcp.map((entry) => entry.serverId),
  );

  for (let i = 0; i < output.mcp.length; i++) {
    const entry = output.mcp[i];
    const result = results[i];
    if (result) {
      enrichWithRegistryData(entry, result);
      console.log(
        `  ${result.verified ? "Verified" : "Deleted"}: ${entry.serverId}`,
      );
      console.log(`    Name: ${result.name}`);
      console.log(`    Description: ${result.description}`);
      const statusWarning = registryStatusWarning(result.registry);
      if (statusWarning) {
        annotate(`MCP server "${entry.serverId}" ${statusWarning}`);
      }
    } else {
      console.log(
        `  Not found: ${entry.serverId} (mcpRegistryVerified: false)`,
      );
    }
  }
}

// --- Step 3: Write output files ---

function writeJson(filePath: string, data: unknown): void {
  writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n");
}

/**
 * Builds the per-organization marketplace files and records on each plugin
 * entry the ones that list it, as publishedMarketplaces. Returns the files,
 * keyed by organization id, for writeOutput to write; an organization whose
 * file would list nothing has none.
 *
 * One builder produces both, so an entry and the files can't disagree.
 */
export function publishOrgMarketplaces(
  output: ConsolidatedOutput,
): Map<string, MarketplaceFile> {
  const { files, listings } = buildOrgMarketplaces(
    output.plugins,
    output.organizations,
  );
  for (const plugin of output.plugins) {
    plugin.publishedMarketplaces = listings.get(plugin.pluginId) ?? [];
  }
  return files;
}

// Every file goes through `write`, which stamps it with generatedAt: the time
// this run started, before any source was read. That is what dates the
// latestCommit/latestHash values in it. A client reading only
// tools/<id>.json needs the date as much as one reading all.json, so no file
// is left without it.
function writeOutput(
  output: ConsolidatedOutput,
  generatedAt: string,
  outputDir: string,
  wellKnownDir: string,
  siteUrl: string | undefined,
): void {
  mkdirSync(outputDir, { recursive: true });

  const write = (filePath: string, data: object): void => {
    writeJson(filePath, { generatedAt, ...data });
    console.log(`Written: ${filePath}`);
  };

  // The marketplace files are the one exception to the rule above. Their schema
  // is Anthropic's, where an unknown top-level key is a validation warning, so
  // they carry no generatedAt: extending someone else's contract to satisfy
  // ours is the wrong trade. See marketplace-output.ts.
  const writeMarketplace = (filePath: string, data: MarketplaceFile): void => {
    writeJson(filePath, data);
    console.log(`Written: ${filePath}`);
  };

  // Built before any file is written, since every file that carries plugin
  // entries carries their publishedMarketplaces.
  const orgMarketplaces = publishOrgMarketplaces(output);

  write(resolve(outputDir, "all.json"), output);

  write(resolve(outputDir, "organizations.json"), {
    organizations: output.organizations,
    tools: output.tools,
  });

  write(resolve(outputDir, "mcp.json"), { mcp: output.mcp });
  write(resolve(outputDir, "skills.json"), { skills: output.skills });
  write(resolve(outputDir, "plugins.json"), { plugins: output.plugins });
  write(resolve(outputDir, "agents.json"), { agents: output.agents });
  write(resolve(outputDir, "sandbox-tools.json"), {
    sandboxTools: output.sandboxTools,
  });
  write(resolve(outputDir, "sandbox-features.json"), {
    sandboxFeatures: output.sandboxFeatures,
  });

  const toolsDir = resolve(outputDir, "tools");
  mkdirSync(toolsDir, { recursive: true });

  for (const tool of output.tools) {
    write(resolve(toolsDir, `${tool.id}.json`), {
      mcp: buildToolView(tool.id, output.mcp),
      skills: buildToolSkillView(tool.id, output.skills),
      plugins: buildToolPluginView(tool.id, output.plugins),
      agents: buildToolAgentView(tool.id, output.agents),
      sandboxTools: buildToolSandboxView(tool.id, output.sandboxTools),
      sandboxFeatures: buildToolSandboxView(tool.id, output.sandboxFeatures),
    });
  }

  const orgsDir = resolve(outputDir, "orgs");
  mkdirSync(orgsDir, { recursive: true });

  for (const org of output.organizations) {
    // An organization can list plugins and still get no file (see
    // publishOrgMarketplaces), so orgs/<id>.json says whether it exists.
    const marketplace = orgMarketplaces.get(org.id);
    const hasMarketplace = marketplace !== undefined;
    // Undefined when it would allow nothing, which orgs/<id>.json says too.
    const apmPolicy = buildApmPolicy(org, output, hasMarketplace, siteUrl);

    write(resolve(orgsDir, `${org.id}.json`), {
      mcp: buildOrgEntryView(org.id, output.mcp),
      skills: buildOrgEntryView(org.id, output.skills),
      plugins: buildOrgEntryView(org.id, output.plugins),
      agents: buildOrgEntryView(org.id, output.agents),
      sandboxTools: buildOrgEntryView(org.id, output.sandboxTools),
      sandboxFeatures: buildOrgEntryView(org.id, output.sandboxFeatures),
      hasMarketplace,
      hasApmPolicy: apmPolicy !== undefined,
    });

    // orgs/<id>/marketplace.json, orgs/<id>/apm-policy.yml and orgs/<id>.json
    // sit side by side.
    if (!marketplace && !apmPolicy) continue;
    const orgDir = resolve(orgsDir, org.id);
    mkdirSync(orgDir, { recursive: true });
    if (marketplace) {
      writeMarketplace(resolve(orgDir, "marketplace.json"), marketplace);
    }
    if (apmPolicy) {
      // YAML, so it can't go through `write`: the generation time is in its
      // header comment instead. See apm-policy-output.ts.
      const policyPath = resolve(orgDir, "apm-policy.yml");
      writeFileSync(
        policyPath,
        renderApmPolicy(apmPolicy, org, generatedAt, siteUrl),
      );
      console.log(`Written: ${policyPath}`);
    }
  }

  writeMarketplace(
    resolve(outputDir, "marketplace.json"),
    buildMarketplace(
      output.plugins,
      undefined,
      output.organizations.filter((o) => o.inferred).map((o) => o.id),
    ),
  );

  // Served at /.well-known/ard.json, outside the API, so it has a directory of
  // its own; website:prepare copies it into place.
  const { manifest: ard, duplicates } = buildArdManifest(output);
  for (const { registryId, identifier } of duplicates) {
    annotate(
      `"${registryId}" left out of ard.json: its ARD identifier ${identifier} is already taken by another entry`,
    );
  }
  mkdirSync(wellKnownDir, { recursive: true });
  write(resolve(wellKnownDir, "ard.json"), ard);

  console.log(`\n  Organizations: ${output.organizations.length}`);
  console.log(`  Tools: ${output.tools.length}`);
  console.log(`  MCP servers: ${output.mcp.length}`);
  console.log(`  Skills: ${output.skills.length}`);
  console.log(`  Plugins: ${output.plugins.length}`);
  console.log(`  Agents: ${output.agents.length}`);
  console.log(`  Sandbox tool extensions: ${output.sandboxTools.length}`);
  console.log(`  Sandbox feature extensions: ${output.sandboxFeatures.length}`);
}

// --- Main ---

export interface ConsolidateOptions {
  vendorsFile?: string;
  outputDir?: string;
  wellKnownDir?: string;
  generatedAt?: string;
  // The base URL this build is served at, when that isn't production: the
  // published APM policies name their marketplace file under it. See
  // DEFAULT_SITE_URL in apm-policy-output.ts.
  siteUrl?: string;
}

export async function main({
  vendorsFile = resolve(ROOT, "vendors.json"),
  outputDir = resolve(ROOT, "dist/api/v1"),
  wellKnownDir = resolve(ROOT, "dist/.well-known"),
  generatedAt = new Date().toISOString(),
  siteUrl,
}: ConsolidateOptions = {}): Promise<void> {
  console.log("=== AI Registry Consolidation ===\n");

  const vendors = loadAndValidateVendors(vendorsFile);
  const output: ConsolidatedOutput = {
    organizations: [],
    tools: [],
    mcp: [],
    skills: [],
    plugins: [],
    agents: [],
    sandboxTools: [],
    sandboxFeatures: [],
  };
  const skillTrusts: TrustEntry[] = [];
  const mcpTrusts: TrustEntry[] = [];
  const pluginTrusts: TrustEntry[] = [];
  const agentTrusts: TrustEntry[] = [];
  const sandboxExtensionTrusts: TrustEntry[] = [];
  const pendingMarketplaces: PendingMarketplace[] = [];
  const rivals = emptyRivals();
  const pendingSandboxExtensions: PendingSandboxApproval[] = [];

  // Step 1: Collect all vendor data (fails build on any error)
  const tmpDir = mkdtempSync(resolve(ROOT, ".tmp-vendors-"));

  try {
    for (const vendor of vendors) {
      console.log(`Processing vendor: ${vendor.id}`);
      const vendorPath = cloneOrUseLocal(vendor, tmpDir);
      collectVendorData(
        vendor.id,
        vendorPath,
        output,
        skillTrusts,
        mcpTrusts,
        pluginTrusts,
        agentTrusts,
        sandboxExtensionTrusts,
        pendingMarketplaces,
        pendingSandboxExtensions,
        rivals,
      );
      console.log();
    }
  } finally {
    if (existsSync(tmpDir)) {
      rmSync(tmpDir, { recursive: true });
    }
  }

  // Verify no duplicate tool IDs across vendors
  const seenToolIds = new Set<string>();
  for (const tool of output.tools) {
    if (seenToolIds.has(tool.id)) {
      throw new Error(`Duplicate tool ID across vendors: "${tool.id}"`);
    }
    seenToolIds.add(tool.id);
  }

  // Drop (with a warning) any trust entry referencing an unregistered org,
  // rather than failing the whole build — a vendor's own CI already hard-
  // fails on this before merge (see checkTrustedOrgIds in validate.ts)
  const vendorIds = new Set(vendors.map((v) => v.id));
  const { valid: validSkillTrusts, unknown: unknownSkillTrusts } =
    filterValidTrusts(skillTrusts, vendorIds);
  for (const { org, trustedOrg } of unknownSkillTrusts) {
    console.warn(
      `  WARNING: organization.json for "${org}" trusts unknown organization "${trustedOrg}" — skipping`,
    );
  }

  const { valid: validMcpTrusts, unknown: unknownMcpTrusts } =
    filterValidTrusts(mcpTrusts, vendorIds);
  for (const { org, trustedOrg } of unknownMcpTrusts) {
    console.warn(
      `  WARNING: organization.json for "${org}" trusts unknown organization "${trustedOrg}" for MCP — skipping`,
    );
  }

  const { valid: validPluginTrusts, unknown: unknownPluginTrusts } =
    filterValidTrusts(pluginTrusts, vendorIds);
  for (const { org, trustedOrg } of unknownPluginTrusts) {
    console.warn(
      `  WARNING: organization.json for "${org}" trusts unknown organization "${trustedOrg}" for plugins — skipping`,
    );
  }

  const { valid: validAgentTrusts, unknown: unknownAgentTrusts } =
    filterValidTrusts(agentTrusts, vendorIds);
  for (const { org, trustedOrg } of unknownAgentTrusts) {
    console.warn(
      `  WARNING: organization.json for "${org}" trusts unknown organization "${trustedOrg}" for agents — skipping`,
    );
  }

  const {
    valid: validSandboxExtensionTrusts,
    unknown: unknownSandboxExtensionTrusts,
  } = filterValidTrusts(sandboxExtensionTrusts, vendorIds);
  for (const { org, trustedOrg } of unknownSandboxExtensionTrusts) {
    console.warn(
      `  WARNING: organization.json for "${org}" trusts unknown organization "${trustedOrg}" for sandbox extensions — skipping`,
    );
  }

  // Step 2a: Enrich MCP with Anthropic registry (fails build on registry errors)
  await enrichRegistryMetadata(output);

  // Step 2a2: Resolve vendor-supplied fallback metadata + publisher claim
  // (the earliest claim stands when several organizations claim one server)
  for (const entry of output.mcp) {
    for (const org of resolveVendorMetadata(entry)) {
      annotate(
        `MCP server "${entry.serverId}": dropped "${org}"'s publisher claim, since "${entry.publisherClaimedBy}" claimed it first`,
      );
    }
  }

  // Resolve MCP trust delegations, then handle any remaining explicit
  // "derived" requests via cross-vendor lookup
  resolveMcpTrust(output, validMcpTrusts);
  resolveMcpCrossVendorConfigs(output);
  for (const w of findServerKeyCollisions(output)) {
    console.warn(`  WARNING: ${w}`);
  }

  // Shared by the skill, plugin and sandbox extension steps below, so a
  // repository referenced by more than one of them is listed with a single
  // ls-remote. Each step uses it to record latestCommit/latestHash, what the
  // source's default branch ships now.
  const remote = remoteBranchesLookup();

  // Every approval of a type is in by now, except plugins fanned out of
  // marketplaces: settle the ids approved with different sources, before
  // enrichment reads the source and trust copies approvals. What is left out
  // goes to trust too, which would otherwise put it back.
  const skillsLeftOut = annotateLeftOut(
    "skill",
    settleRivals(output.skills, (e) => e.skillId, rivals.skills),
  );
  const agentsLeftOut = annotateLeftOut(
    "agent",
    settleRivals(output.agents, (e) => e.agentId, rivals.agents),
  );
  const sandboxLeftOut = annotateLeftOut(
    "sandbox extension",
    settleSandboxRivals(pendingSandboxExtensions, rivals.sandboxExtensions),
  );

  // Step 2b: Enrich skills with source metadata (expands multi-path, skips unreachable sources)
  const skills = settleDuplicateIds(
    enrichSkillMetadata(output.skills, remote),
    (e) => e.skillId,
  );
  output.skills = skills.entries;
  skillsLeftOut.push(...annotateLeftOut("skill", skills.leftOut));

  // Resolve trust delegations into derived skill approvals
  resolveSkillTrust(output, validSkillTrusts, skillsLeftOut);

  // Resolve auto-generated install URLs against the final (expanded) skillIds
  resolveSkillInstallUrls(output);

  // Step 2c-pre: Expand marketplace approvals into plugin approvals (network:
  // fetches and parses each approved marketplace file), then settle plugins
  expandMarketplaceApprovals(pendingMarketplaces, output, rivals);
  const pluginsLeftOut = annotateLeftOut(
    "plugin",
    settleRivals(output.plugins, (e) => e.pluginId, rivals.plugins),
  );

  // Step 2c: Enrich plugins with source metadata (skips unreachable sources)
  output.plugins = enrichPluginMetadata(output.plugins, remote);

  // Resolve trust delegations into derived plugin approvals
  resolvePluginTrust(output, validPluginTrusts, pluginsLeftOut);

  // Step 2d: Enrich agents with source metadata (skips unreachable sources)
  output.agents = await enrichAgentMetadata(output.agents);

  // Resolve trust delegations into derived agent approvals
  resolveAgentTrust(output, validAgentTrusts, agentsLeftOut);

  // Step 2e: Expand each approved repository into its individual sandbox
  // extensions, split by kind (network, skips a repository or a single
  // extension on error). An expanded id is <approval id>/<tools|features>/
  // <name>, and approval ids are unique once rivals are settled, so no two
  // entries share one.
  const { sandboxTools, sandboxFeatures } = enrichSandboxExtensions(
    pendingSandboxExtensions.filter((p) => p.format === undefined),
    remote,
  );
  // Kits approved by image: no git, one Docker Hub read per image (network,
  // skips an image on error). Workloads go with the tools, mixins with the
  // features, the way Enclave publishes its two kinds.
  const { workloads, mixins } = await enrichDockerKits(
    pendingSandboxExtensions.filter((p) => p.format === "docker-kit-v3"),
  );
  output.sandboxTools = [...sandboxTools, ...workloads];
  output.sandboxFeatures = [...sandboxFeatures, ...mixins];

  // Resolve trust delegations into derived sandbox extension approvals. Must
  // run after expansion so trust matches against the final, per-extension ids
  // rather than the repository prefix the approval named, which the left-out
  // lookup matches as a prefix.
  resolveSandboxExtensionTrust(
    output,
    validSandboxExtensionTrusts,
    sandboxLeftOut,
  );

  // Step 3: Write output
  output.mcp.sort((a, b) => a.serverId.localeCompare(b.serverId));
  output.skills.sort((a, b) => a.skillId.localeCompare(b.skillId));
  output.plugins.sort((a, b) => a.pluginId.localeCompare(b.pluginId));
  output.agents.sort((a, b) => a.agentId.localeCompare(b.agentId));
  output.sandboxTools.sort((a, b) =>
    a.sandboxExtensionId.localeCompare(b.sandboxExtensionId),
  );
  output.sandboxFeatures.sort((a, b) =>
    a.sandboxExtensionId.localeCompare(b.sandboxExtensionId),
  );
  writeOutput(output, generatedAt, outputDir, wellKnownDir, siteUrl);
}
