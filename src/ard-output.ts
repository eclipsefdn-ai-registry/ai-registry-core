// The registry as an ARD manifest (Agentic Resource Discovery, draft v0.91,
// ards-project/ard-spec), served at /.well-known/ard.json. A preview built to
// get the ARD maintainers' feedback: identifiers and types may still change
// once they answer, and the docs page (/docs/ard) says so.
//
// Pure: consolidation passes the finished output in and writes what comes
// back.

import { deriveRepoNamespace } from "./marketplace-source.js";
import type {
  AgentEntry,
  ConsolidatedOutput,
  McpEntry,
  PluginEntry,
  SandboxEntry,
  SkillEntry,
} from "./consolidate.js";

const SITE_URL = "https://ai.open-vsx.org/";
const SITE_DOMAIN = "ai.open-vsx.org";
const MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io/v0.1";

export const ARD_CONTEXT = [
  "https://agenticresourcediscovery.org/context/v1",
  { "ai-registry": "https://ai.open-vsx.org/vocab#" },
] as const;

export const ARD_TYPES = {
  a2aAgent: "application/a2a-agent-card+json",
  mcp: "application/ai-registry.mcp-server+json",
  skill: "application/ai-registry.skill+json",
  plugin: "application/ai-registry.plugin+json",
  sandboxTool: "application/ai-registry.sandbox-tool+json",
  sandboxFeature: "application/ai-registry.sandbox-feature+json",
} as const;

// The approval type, as the URN's <kind>.
type ArdKind = "mcp" | "skill" | "plugin" | "agent" | "sandbox";

interface ArdApproval {
  organization: string;
  date: string;
  inferred?: true;
  // the organization whose approval this one was copied from by trust
  viaTrust?: string;
}

type ArdSource =
  | {
      repository: string;
      path?: string;
      commit?: string;
      pinned?: boolean;
      contentHash: string;
    }
  | { image: string; digest: string; contentHash: string }
  | { contentHash: string };

export interface ArdEntry {
  "@context": typeof ARD_CONTEXT;
  identifier: string;
  displayName: string;
  type: string;
  url: string;
  description: string;
  version?: string;
  // a plugin's keywords from its manifest; nothing else has any yet
  tags?: string[];
  "ai-registry:registryId": string;
  "ai-registry:page": string;
  "ai-registry:approvals": ArdApproval[];
  "ai-registry:source"?: ArdSource;
  "ai-registry:mcpRegistryVerified"?: boolean;
  "ai-registry:isAgentPlugin"?: boolean;
}

interface ArdManifest {
  entries: ArdEntry[];
}

// --- Identifiers ---

// What the URN grammar allows in <name> and <kind> unescaped (ard-entry
// schema, Appendix C). Everything else, ":" included, is percent-encoded.
const URN_NAME_CHAR = /[A-Za-z0-9._~!$&'()*+,;=@/-]/;

function encodeUrnPart(value: string): string {
  let out = "";
  for (const char of value) {
    if (URN_NAME_CHAR.test(char)) {
      out += char;
      continue;
    }
    out += encodeURIComponent(char);
  }
  return out;
}

export function ardUrn(publisher: string, name: string, kind: ArdKind): string {
  return `urn:air:${publisher}:${encodeUrnPart(name)}:${kind}`;
}

function splitId(id: string): { namespace: string; rest: string } | undefined {
  const slash = id.indexOf("/");
  if (slash <= 0 || slash === id.length - 1) return undefined;
  return { namespace: id.slice(0, slash), rest: id.slice(slash + 1) };
}

const PUBLISHER_RE = /^[a-z0-9.-]+$/;

export interface PublisherName {
  publisher: string;
  name: string;
}

// The domain a reverse-domain namespace names: com.atlassian -> atlassian.com.
function namespaceDomain(namespace: string): string | undefined {
  const domain = namespace.split(".").reverse().join(".").toLowerCase();
  return domain.includes(".") && PUBLISHER_RE.test(domain) ? domain : undefined;
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url.trim()).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

/**
 * Rule 1, an MCP server verified by the MCP registry: its namespace is one the
 * registry checked. io.github.<user> is github.com with the user leading the
 * name; any other namespace is its domain, with the rest of the ID as the
 * name.
 */
export function mcpPublisher(serverId: string): PublisherName | undefined {
  const parts = splitId(serverId);
  if (!parts) return undefined;
  const { namespace, rest } = parts;
  if (namespace.startsWith("io.github.")) {
    const user = namespace.slice("io.github.".length).toLowerCase();
    if (!user || user.includes(".")) return undefined;
    return { publisher: "github.com", name: `${user}/${rest}` };
  }
  const publisher = namespaceDomain(namespace);
  return publisher ? { publisher, name: rest } : undefined;
}

/**
 * Rule 2, a URL on the namespace's own domain: one of the URLs given (an MCP
 * server's remote URL, an agent card, a Docker kit's image) is on the domain
 * the ID's namespace names, or a subdomain of it. The publisher is that
 * domain and the name is the rest of the ID. io.github.* namespaces never
 * match: they name a GitHub account, not a domain.
 */
export function namespaceUrlPublisher(
  id: string,
  urls: (string | undefined)[],
): PublisherName | undefined {
  const parts = splitId(id);
  if (!parts || parts.namespace.startsWith("io.github.")) return undefined;
  const domain = namespaceDomain(parts.namespace);
  if (!domain) return undefined;
  const onDomain = urls.some((url) => {
    const host = url === undefined ? undefined : hostOf(url);
    return host === domain || (host?.endsWith(`.${domain}`) ?? false);
  });
  return onDomain ? { publisher: domain, name: parts.rest } : undefined;
}

/**
 * Rule 3, a git source: the repository's host is the publisher. When the ID
 * namespace is the one the repository derives (deriveRepoNamespace, compared
 * case-insensitively: io.github.<owner> for github.com/<owner>/...), the
 * owner leads the name; otherwise the whole repository path does, which keeps
 * it apart from the owner's other repositories. Both lowercased, as hosts
 * treat them. An ID without a "/" backs nothing: the repository path alone
 * can be another entry's owner/name (github.com:nvidia/cccl is both
 * io.github.nvidia-cccl from NVIDIA/cccl and io.github.nvidia/cccl).
 */
export function repoPublisher(
  id: string,
  repositoryUrl: string,
): PublisherName | undefined {
  const parts = splitId(id);
  if (!parts) return undefined;
  let namespace: string;
  let url: URL;
  try {
    namespace = deriveRepoNamespace(repositoryUrl).namespace;
    url = new URL(repositoryUrl.trim());
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!PUBLISHER_RE.test(host)) return undefined;
  const segments = url.pathname
    .replace(/\.git\/?$/, "")
    .split("/")
    .filter((s) => s.length > 0)
    .map((s) => s.toLowerCase());
  const prefix =
    parts.namespace.toLowerCase() === namespace
      ? segments[0]
      : segments.join("/");
  return { publisher: host, name: `${prefix}/${parts.rest}` };
}

function identifierFor(
  registryId: string,
  kind: ArdKind,
  derived: PublisherName | undefined,
): string {
  return derived
    ? ardUrn(derived.publisher, derived.name, kind)
    : ardUrn(SITE_DOMAIN, registryId, kind);
}

// --- URLs ---

function normalizeRepoUrl(url: string): string {
  return url.replace(/\/+$/, "").replace(/\.git$/, "");
}

// Same rule as website/src/cliSource.ts sourceTreeUrl.
function sourceTreeUrl(source: {
  url: string;
  path?: string;
  ref?: string;
  commit?: string;
}): string {
  const base = normalizeRepoUrl(source.url);
  const revision = source.commit ?? source.ref;
  if (revision === undefined && !source.path) return base;
  const path = source.path
    ? `/${source.path.split("/").map(encodeURIComponent).join("/")}`
    : "";
  return `${base}/tree/${revision ?? "HEAD"}${path}`;
}

// The entry's page on the website, which selects it by query parameter.
function pageUrl(param: string, id: string): string {
  return `${SITE_URL}?${new URLSearchParams({ [param]: id })}`;
}

function dockerHubUrl(image: string): string {
  return `https://hub.docker.com/r/${image.replace(/^docker\.io\//, "")}`;
}

// --- Approvals ---

function approvalFields(
  approvals: { organizationId: string; date: string; viaTrust?: string }[],
  inferredOrgs: Set<string>,
): Pick<ArdEntry, "ai-registry:approvals"> {
  return {
    "ai-registry:approvals": approvals.map((a) => ({
      organization: a.organizationId,
      date: a.date,
      ...(inferredOrgs.has(a.organizationId) && { inferred: true as const }),
      ...(a.viaTrust !== undefined && { viaTrust: a.viaTrust }),
    })),
  };
}

function gitSource(
  source: {
    url: string;
    path?: string | string[];
    commit?: string;
    pinned?: boolean;
  },
  contentHash: string,
): ArdSource {
  return {
    repository: normalizeRepoUrl(source.url),
    ...(typeof source.path === "string" && { path: source.path }),
    ...(source.commit !== undefined && { commit: source.commit }),
    ...(source.pinned !== undefined && { pinned: source.pinned }),
    contentHash,
  };
}

// Keywords come straight from the manifest, so they're trimmed and each
// published once.
function tagFields(keywords: string[] | undefined): Pick<ArdEntry, "tags"> {
  const tags = [
    ...new Set((keywords ?? []).map((k) => k.trim()).filter((k) => k)),
  ];
  return tags.length > 0 ? { tags } : {};
}

// --- Entries ---

type Common = Pick<ArdEntry, "@context">;
const COMMON: Common = { "@context": ARD_CONTEXT };

function mcpEntry(entry: McpEntry, inferred: Set<string>): ArdEntry {
  const page = pageUrl("server", entry.serverId);
  return {
    ...COMMON,
    identifier: identifierFor(
      entry.serverId,
      "mcp",
      entry.mcpRegistryVerified
        ? mcpPublisher(entry.serverId)
        : namespaceUrlPublisher(
            entry.serverId,
            entry.approvals.map((a) =>
              a.genericConfig && "url" in a.genericConfig
                ? a.genericConfig.url
                : undefined,
            ),
          ),
    ),
    displayName: entry.name,
    type: ARD_TYPES.mcp,
    url: entry.mcpRegistryVerified
      ? `${MCP_REGISTRY_URL}/servers/${encodeURIComponent(entry.serverId)}/versions/latest`
      : page,
    description: entry.description,
    ...(entry.latestVersion !== undefined && { version: entry.latestVersion }),
    "ai-registry:registryId": entry.serverId,
    "ai-registry:page": page,
    ...approvalFields(entry.approvals, inferred),
    "ai-registry:mcpRegistryVerified": entry.mcpRegistryVerified,
  };
}

function singlePath(path: string | string[] | undefined): string | undefined {
  return typeof path === "string" ? path : undefined;
}

function skillEntry(entry: SkillEntry, inferred: Set<string>): ArdEntry {
  return {
    ...COMMON,
    identifier: identifierFor(
      entry.skillId,
      "skill",
      repoPublisher(entry.skillId, entry.source.url),
    ),
    // A skill at the repository root with no name in its frontmatter has an
    // empty name, which ARD rejects.
    displayName: entry.name || entry.skillId,
    type: ARD_TYPES.skill,
    url: sourceTreeUrl({
      ...entry.source,
      path: singlePath(entry.source.path),
    }),
    description: entry.description,
    "ai-registry:registryId": entry.skillId,
    "ai-registry:page": pageUrl("skill", entry.skillId),
    ...approvalFields(entry.approvals, inferred),
    "ai-registry:source": gitSource(entry.source, entry.contentHash),
  };
}

function pluginEntry(entry: PluginEntry, inferred: Set<string>): ArdEntry {
  return {
    ...COMMON,
    identifier: identifierFor(
      entry.pluginId,
      "plugin",
      repoPublisher(entry.pluginId, entry.source.url),
    ),
    displayName: entry.name,
    type: ARD_TYPES.plugin,
    url: sourceTreeUrl(entry.source),
    description: entry.description,
    ...(entry.version !== undefined && { version: entry.version }),
    ...tagFields(entry.keywords),
    "ai-registry:registryId": entry.pluginId,
    "ai-registry:page": pageUrl("plugin", entry.pluginId),
    ...approvalFields(entry.approvals, inferred),
    "ai-registry:source": gitSource(entry.source, entry.contentHash),
    ...(entry.isAgentPlugin !== undefined && {
      "ai-registry:isAgentPlugin": entry.isAgentPlugin,
    }),
  };
}

function agentEntry(entry: AgentEntry, inferred: Set<string>): ArdEntry {
  return {
    ...COMMON,
    identifier: identifierFor(
      entry.agentId,
      "agent",
      namespaceUrlPublisher(entry.agentId, [entry.source.url]),
    ),
    displayName: entry.name,
    type: ARD_TYPES.a2aAgent,
    url: entry.source.url,
    description: entry.description,
    "ai-registry:registryId": entry.agentId,
    "ai-registry:page": pageUrl("agent", entry.agentId),
    ...approvalFields(entry.approvals, inferred),
    "ai-registry:source": { contentHash: entry.contentHash },
  };
}

function sandboxEntry(
  entry: SandboxEntry,
  list: "sandboxTool" | "sandboxFeature",
  inferred: Set<string>,
): ArdEntry {
  const id = entry.sandboxExtensionId;
  const common = {
    ...COMMON,
    displayName: entry.name,
    type: ARD_TYPES[list],
    description: entry.description,
    "ai-registry:registryId": id,
    "ai-registry:page": pageUrl(list, id),
    ...approvalFields(entry.approvals, inferred),
  };
  if (entry.format === "docker-kit-v3") {
    return {
      ...common,
      identifier: identifierFor(
        id,
        "sandbox",
        namespaceUrlPublisher(id, [`https://${entry.source.image}`]),
      ),
      url: dockerHubUrl(entry.source.image),
      ...(entry.version !== undefined && { version: entry.version }),
      "ai-registry:source": {
        image: entry.source.image,
        digest: entry.source.digest,
        contentHash: entry.contentHash,
      },
    };
  }
  return {
    ...common,
    identifier: identifierFor(
      id,
      "sandbox",
      repoPublisher(id, entry.source.url),
    ),
    url: sourceTreeUrl(entry.source),
    "ai-registry:source": gitSource(entry.source, entry.contentHash),
  };
}

/**
 * One ARD entry per published artifact. An identifier two entries would share
 * keeps the first and reports the second in `duplicates`, since
 * ARD identifiers have to be unique within a manifest.
 */
export function buildArdManifest(output: ConsolidatedOutput): {
  manifest: ArdManifest;
  duplicates: { registryId: string; identifier: string }[];
} {
  const inferred = new Set(
    output.organizations.filter((o) => o.inferred).map((o) => o.id),
  );
  const all = [
    ...output.mcp.map((e) => mcpEntry(e, inferred)),
    ...output.skills.map((e) => skillEntry(e, inferred)),
    ...output.plugins.map((e) => pluginEntry(e, inferred)),
    ...output.agents.map((e) => agentEntry(e, inferred)),
    ...output.sandboxTools.map((e) => sandboxEntry(e, "sandboxTool", inferred)),
    ...output.sandboxFeatures.map((e) =>
      sandboxEntry(e, "sandboxFeature", inferred),
    ),
  ];
  const seen = new Set<string>();
  const entries: ArdEntry[] = [];
  const duplicates: { registryId: string; identifier: string }[] = [];
  for (const entry of all) {
    if (seen.has(entry.identifier)) {
      duplicates.push({
        registryId: entry["ai-registry:registryId"],
        identifier: entry.identifier,
      });
      continue;
    }
    seen.add(entry.identifier);
    entries.push(entry);
  }
  return { manifest: { entries }, duplicates };
}
