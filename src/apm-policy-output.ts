import { stringify } from "yaml";
import type {
  McpEntry,
  Organization,
  PluginEntry,
  SkillEntry,
} from "./consolidate.js";
import type { MarketplaceFile } from "./marketplace-output.js";

// Builds the APM policy the registry publishes per organization, next to its
// marketplace file (see marketplace-output.ts). APM (github.com/microsoft/apm)
// installs skills, plugins and MCP servers and enforces an apm-policy.yml at
// install (`apm install --policy <url>`) and in CI (`apm audit --ci --policy
// <url>`), but has no notion of who approved anything. This turns one
// organization's approvals into the allow lists of such a policy.
//
// Like the marketplace file, this is a tool-specific rendering that lives
// outside the website because it has to exist at a URL. Everything it writes
// was checked against APM 0.42.0; what each list does and doesn't achieve
// there is in the header of the file itself (see HEADER below).

// --- Types ---

export interface ApmPolicy {
  name: string;
  version: string;
  enforcement: "block";
  // Every list is always written, an empty one included: to APM a missing
  // list is no opinion and an empty one allows nothing, and an organization
  // that approved no MCP server has not approved every MCP server.
  marketplace: { allow: string[] };
  dependencies: { allow: string[] };
  // self_defined comes first so it is read before a long allow list. It is
  // "deny" or absent, never APM's other values: see selfDefinedDeny.
  mcp: { self_defined?: "deny"; allow: string[] };
}

export type ApmPolicyOrg = Pick<Organization, "id" | "name" | "inferred">;

export interface ApmPolicyEntries {
  mcp: readonly Pick<McpEntry, "serverId" | "approvals">[];
  skills: readonly Pick<SkillEntry, "skillId" | "source" | "approvals">[];
  plugins: readonly Pick<
    PluginEntry,
    | "pluginId"
    | "source"
    | "approvals"
    | "isAgentPlugin"
    | "containedMcpServers"
  >[];
}

// --- Constants ---

const SITE_URL = "https://ai.open-vsx.org/";

// APM's policy has no field for its own schema version; this is the version
// of the policy as a document, which APM requires and only displays.
const POLICY_VERSION = "1.0.0";

// The owner segment APM gives a marketplace dependency declared in apm.yml as
// `{ name, marketplace }` when `apm audit` matches it against
// dependencies.allow: `<host>/_marketplace/<marketplaceName>/<entryName>`.
// The host there is GITHUB_HOST or github.com, whatever host the plugin lives
// on, so the pattern is written without one: a hostless pattern matches on
// any host.
const MARKETPLACE_OWNER = "_marketplace";

// Characters APM's shell-style matching treats as a wildcard. A source that
// carries one would allow more than the path that was approved, so it gets no
// pattern.
const GLOB_RE = /[*?[\]]/;

// --- Pattern derivation ---

/**
 * The `host/owner/repo[/path]` pattern APM matches a git dependency against,
 * or undefined when the source can't be written as one: a URL that isn't
 * http(s), or a URL or path carrying a wildcard character.
 *
 * Case is kept as written. APM compares owner and repository
 * case-insensitively on github.com only, and the path case-sensitively
 * everywhere. A pattern is exact: it covers neither a folder inside the path
 * nor, for an artifact at the repository root, any folder of the repository.
 */
export function apmDependencyPattern(
  url: string,
  path?: string,
): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return undefined;
  }

  const repo = parsed.pathname
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
  if (!repo) return undefined;

  // "." and "" both mean the repository root.
  const subPath = (path ?? "")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+|\/+$/g, "");
  const segments = [parsed.host, repo];
  if (subPath && subPath !== ".") segments.push(subPath);

  const pattern = segments.join("/");
  return GLOB_RE.test(pattern) ? undefined : pattern;
}

function approvedBy(
  entry: { approvals: readonly { organizationId: string }[] },
  orgId: string,
): boolean {
  return entry.approvals.some((a) => a.organizationId === orgId);
}

// Sorted by code unit rather than locale, so two runs on different machines
// produce the same file.
function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// --- Policy ---

/**
 * One organization's policy, or undefined when it would allow nothing: a
 * policy with three empty lists blocks every install, which is no use to
 * whoever pointed APM at it. consolidate.ts publishes the answer as
 * orgs/<id>.json's hasApmPolicy.
 *
 * Which approvals count follows marketplace-output.ts: every approval on an
 * entry, trust-derived ones included, since an approval that named a
 * different source from the one fetched was already left off the entry at
 * consolidation (see source-conflicts.ts). An inferred organization gets a
 * policy as it gets a marketplace, and the header says it lists rather than
 * approves.
 *
 * `marketplace` is the organization's own published marketplace file, absent
 * when it has none. The marketplace patterns are read off it rather than
 * rebuilt from the plugins, so the policy can't name an entry the file left
 * out.
 */
export function buildApmPolicy(
  org: ApmPolicyOrg,
  entries: ApmPolicyEntries,
  marketplace?: MarketplaceFile,
): ApmPolicy | undefined {
  const name = `ai-registry-${org.id}`;
  const dependencies: string[] = [];
  const mcp: string[] = [];
  // Whether mcp.self_defined can be "deny". With it APM refuses a server a
  // project defines itself, so an approved name can't be pointed at another
  // URL or command. It also counts the server a plugin outside the Agent
  // Plugins format brings as self-defined, and refuses that plugin whatever
  // mcp.allow says. So an organization that approved such a plugin keeps
  // APM's default, which lets it through with a warning.
  let selfDefinedDeny = true;

  const addSource = (id: string, url: string, path?: string): void => {
    const pattern = apmDependencyPattern(url, path);
    if (pattern) {
      dependencies.push(pattern);
      return;
    }
    // Skipped with a warning rather than throwing, for the reason
    // buildMarketplace gives: this runs while the API is being written.
    console.warn(
      `  WARNING: "${id}" has a source APM can't match exactly — left out of "${name}" APM policy`,
    );
  };

  for (const skill of entries.skills) {
    if (!approvedBy(skill, org.id)) continue;
    const { url, path } = skill.source;
    // One entry per path after consolidation's expansion; an array is still
    // what the type allows.
    for (const p of Array.isArray(path) ? path : [path]) {
      addSource(skill.skillId, url, p);
    }
  }

  for (const plugin of entries.plugins) {
    if (!approvedBy(plugin, org.id)) continue;
    addSource(plugin.pluginId, plugin.source.url, plugin.source.path);

    // APM copies an Agent Plugin whole and never sees its MCP servers, so
    // their names would only widen the list. Any other plugin has its servers
    // matched by name, and is refused unless each is allowed. A missing
    // verdict means unknown, so those names go in too.
    if (plugin.isAgentPlugin !== true) {
      for (const server of plugin.containedMcpServers) {
        mcp.push(server.name);
        selfDefinedDeny = false;
      }
    }
  }

  for (const entry of marketplace?.plugins ?? []) {
    dependencies.push(
      `${MARKETPLACE_OWNER}/${marketplace!.name}/${entry.name}`,
    );
  }

  for (const server of entries.mcp) {
    if (approvedBy(server, org.id)) mcp.push(server.serverId);
  }

  const policy: ApmPolicy = {
    name,
    version: POLICY_VERSION,
    enforcement: "block",
    marketplace: {
      // A scheme is ignored by APM, and the documented form has none.
      allow: marketplace
        ? [
            `${SITE_URL.replace(/^https?:\/\//, "")}api/v1/orgs/${org.id}/marketplace.json`,
          ]
        : [],
    },
    dependencies: { allow: sortedUnique(dependencies) },
    mcp: {
      ...(selfDefinedDeny ? { self_defined: "deny" as const } : {}),
      allow: sortedUnique(mcp),
    },
  };

  const empty =
    policy.marketplace.allow.length === 0 &&
    policy.dependencies.allow.length === 0 &&
    policy.mcp.allow.length === 0;
  return empty ? undefined : policy;
}

// --- File ---

// What the policy does and doesn't achieve, as checked against APM 0.42.0.
// APM warns about an unknown top-level key, so none of this can be data.
function header(
  policy: ApmPolicy,
  org: ApmPolicyOrg,
  generatedAt: string,
): string[] {
  // The two forms of the MCP rules, by whether the policy refuses a server a
  // project defines itself (see selfDefinedDeny in buildApmPolicy).
  const mcpDoes =
    policy.mcp.self_defined === "deny"
      ? [
          "- blocks an MCP server whose name isn't listed, and one a project",
          "  defines itself, under a listed name or not (mcp.self_defined: deny).",
          "  A plugin that brings its own server is refused, unless it is an",
          "  Agent Plugin (below).",
        ]
      : [
          "- blocks an MCP server whose name isn't listed, and refuses a plugin",
          "  that brings one, unless the plugin is an Agent Plugin (below).",
        ];
  const mcpDoesNot =
    policy.mcp.self_defined === "deny"
      ? [
          "- check which registry an MCP server comes from. A listed name passes",
          "  whichever registry answered the lookup.",
        ]
      : [
          "- check what an MCP server runs. Servers are matched by name, never by",
          "  URL or command. mcp.self_defined is left at APM's default, since",
          "  'deny' would refuse an approved plugin that brings its own server.",
        ];

  const basis = org.inferred
    ? [
        `Lists the skills, plugins and MCP servers listed for ${org.name} in the`,
        `registry, inferred from ${org.name}'s own published sources. This is`,
        `not an approval by ${org.name}.`,
      ]
    : [
        `Lists the skills, plugins and MCP servers ${org.name} approved in the`,
        "registry.",
      ];
  const url = `${SITE_URL}api/v1/orgs/${org.id}/apm-policy.yml`;

  return [
    `APM policy for ${org.name}, generated by the Eclipse AI Registry`,
    `(${SITE_URL}). Do not edit: it is rebuilt on every registry build.`,
    `Generated at ${generatedAt}.`,
    "",
    ...basis,
    "",
    `  apm install --policy ${url}`,
    `  apm audit --ci --policy ${url}`,
    "",
    "With this policy, APM (checked with 0.42.0):",
    "- blocks a skill or plugin at a path that isn't listed, even one from a",
    "  listed repository or inside a listed folder.",
    "- installs a plugin taken from this organization's marketplace at the",
    "  approved commit, and refuses packages from any other marketplace.",
    ...mcpDoes,
    "",
    "It does not:",
    "- pin a direct git install. A listed path passes at any revision, since",
    "  APM drops the ref before matching.",
    ...mcpDoesNot,
    "- see the MCP servers inside an Agent Plugin (agent-plugins.org). APM",
    "  copies such a plugin whole, with its servers, and matches none of",
    "  them against mcp.allow.",
    "",
    "An empty list allows nothing. The dependencies.allow entries under",
    `${MARKETPLACE_OWNER}/ are the names 'apm audit' gives packages installed from`,
    "the marketplace.",
  ];
}

/**
 * The policy as the file APM reads: a comment header, then the YAML. The
 * generation time goes in the header, where orgs/<id>.json carries it as
 * generatedAt, since APM warns about a top-level key it doesn't know.
 */
export function renderApmPolicy(
  policy: ApmPolicy,
  org: ApmPolicyOrg,
  generatedAt: string,
): string {
  const comment = header(policy, org, generatedAt)
    // An organization name is free text; a line break in one is flattened,
    // so nothing in it can end the comment and become YAML.
    .map((line) => line.replace(/[\r\n]+/g, " "))
    .map((line) => (line ? `# ${line}` : "#"))
    .join("\n");
  // lineWidth 0: a long pattern is never folded onto a second line.
  return `${comment}\n\n${stringify(policy, { lineWidth: 0 })}`;
}
