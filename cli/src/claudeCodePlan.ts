// Mirrors claudeCodeOptions in website/src/installCommand.ts by hand: the same
// published marketplace, its unavailable reasons and its MCP server warning,
// verbatim. Keep them in sync. Where the website shows one option per
// organization whose marketplace lists the plugin, the CLI installs from one,
// picked before planning (claudeCodeCandidates). Going further than the
// website, which can't see the user's machine, this reads the marketplaces
// and plugins Claude Code already has; the reasons given when one stands in
// the way are the CLI's own.
import { join } from "node:path";
import type { RequireApprovalFrom } from "./guardrail.js";
import type {
  Action,
  ClaudeCodeProbe,
  FileRead,
  ToolPlan,
} from "./pluginTools.js";
import { feedLocation, isUrlRegistry } from "./registry.js";
import type { Plugin, PublishedMarketplace } from "./types.js";

// As FULL_SHA in website/src/installCommand.ts: a published entry carries
// `sha` only when source.commit is a full SHA.
const FULL_SHA = /^[0-9a-f]{40}$/;

/** What planning Claude Code knows beyond the plugin and the probe. */
export interface ClaudeCodeContext {
  // the listing of the organization picked, among claudeCodeCandidates;
  // undefined when there are none
  listing?: PublishedMarketplace;
  requireApprovalFrom: RequireApprovalFrom;
  orgName: (id: string) => string;
  // the registry's base URL or local directory
  registry: string;
  // the Snapshot store's root, where a local registry's marketplace is copied
  storeRoot: string;
  // for a local registry, the picked organization's marketplace file as read
  // from it
  localFile?: FileRead;
}

/** A marketplace as `claude plugin marketplace list --json` lists it. */
export interface ClaudeMarketplace {
  name: string;
  // "url", "file", "directory", "github", ...
  source: string;
  // the location: `url` for a URL source, `path` for a file or folder
  url?: string;
  path?: string;
  repo?: string;
}

/** One install of a plugin in Claude Code's `installed_plugins.json`. */
export interface ClaudeInstall {
  scope?: string;
  gitCommitSha?: string;
}

/**
 * The listings Claude Code may install a plugin from: those of the
 * organizations the guardrail accepts, in the feed's order, or all of them
 * with the guardrail off. Subscribing to a marketplace is trusting its
 * organization, so it is one the user already trusts.
 */
export function claudeCodeCandidates(
  plugin: Pick<Plugin, "publishedMarketplaces">,
  requireApprovalFrom: RequireApprovalFrom,
): PublishedMarketplace[] {
  const listings = plugin.publishedMarketplaces ?? [];
  return requireApprovalFrom === "off"
    ? listings
    : listings.filter(({ orgId }) => requireApprovalFrom.includes(orgId));
}

/**
 * The website's reasons Claude Code can't install a plugin, whichever
 * organization is picked: no published marketplace lists it, or the feed
 * doesn't say, or there is no full commit for a published entry to pin.
 * Undefined when there are none.
 */
export function claudeCodeBlocked(
  plugin: Pick<Plugin, "source" | "publishedMarketplaces">,
): string | undefined {
  const listings = plugin.publishedMarketplaces;
  if (!listings) {
    return "The registry data doesn't record which published marketplaces list this plugin, and Claude Code installs an approved plugin through one.";
  }
  if (listings.length === 0) {
    return "No organization's published marketplace lists this plugin, and Claude Code installs an approved plugin through one.";
  }
  if (!FULL_SHA.test(plugin.source.commit ?? "")) {
    return "The registry has no full commit SHA recorded for this plugin, so a published marketplace entry can't pin Claude Code to the approved version.";
  }
  return undefined;
}

/**
 * Claude Code, through the marketplace the registry publishes for the picked
 * organization: add it, or update it when it is already added from the same
 * source, so a fresh approval is in Claude Code's copy of it, then install the
 * entry at user scope. The published entry pins `sha` to `source.commit`, so
 * this installs the approved commit whatever ref the approval names, and is
 * offered whether or not the plugin is an Agent Plugin.
 *
 * A URL registry's marketplace is added by its URL. A local registry's is
 * copied to `<store root>/marketplaces/<org>/.claude-plugin/marketplace.json`,
 * the one place Claude Code reads a local marketplace file from in full, and
 * added as that folder; the copy is written on every run, so it is the
 * registry's current file.
 *
 * Unavailable for the website's reasons, when the guardrail accepts none of
 * the organizations listing the plugin, and when a marketplace of that name is
 * added from another source, which is the user's to remove. With the plugin
 * installed at the approved commit, it is done. Installed at another commit,
 * or when that can't be told, it takes an uninstall first, since
 * `claude plugin install` leaves an installed plugin as it is. Without
 * `claude`, the two commands become steps for the user.
 */
export function planClaudeCode(
  plugin: Pick<
    Plugin,
    | "source"
    | "publishedMarketplaces"
    | "containedMcpServers"
    | "mcpConfigFiles"
  >,
  probe: { claudeCode?: ClaudeCodeProbe },
  { claudeCode: context }: { claudeCode?: ClaudeCodeContext },
): ToolPlan {
  const unavailable = (reason: string): ToolPlan => ({
    kind: "unavailable",
    reason,
  });
  const blocked = claudeCodeBlocked(plugin);
  if (blocked) return unavailable(blocked);
  const listings = plugin.publishedMarketplaces ?? [];
  const commit = plugin.source.commit ?? "";
  const listing = context?.listing;
  if (!context || !listing) {
    const orgName = context?.orgName ?? ((id: string) => id);
    const accepted = context?.requireApprovalFrom;
    return unavailable(
      `No organization the guardrail accepts${Array.isArray(accepted) ? ` (${accepted.join(", ")})` : ""} lists this plugin in its published marketplace, and Claude Code installs an approved plugin through one. It's listed by ${listings.map(({ orgId }) => `${orgName(orgId)} (${orgId})`).join(", ")}.`,
    );
  }

  const { orgId, marketplaceName: name, entryName } = listing;
  const org = context.orgName(orgId);
  const entry = `${entryName}@${name}`;
  const origin = marketplaceOrigin(context, orgId);
  if ("problem" in origin) return unavailable(origin.problem);
  // The copy the commands add a local registry's marketplace from.
  const copy: Action[] = origin.write ? [origin.write] : [];

  const add = ["claude", "plugin", "marketplace", "add", origin.source];
  const update = ["claude", "plugin", "marketplace", "update", name];
  const install = ["claude", "plugin", "install", entry];
  const claude = probe.claudeCode;
  if (!claude?.found) {
    return {
      kind: "manual",
      steps: [add.join(" "), install.join(" ")],
      hint: "`claude` wasn't found on PATH.",
      ...(copy.length ? { actions: copy } : {}),
    };
  }

  const notes = [`From ${org}'s published marketplace \`${name}\`.`];
  let marketplace: string[][];
  if (!claude.marketplaces) {
    // Adding one already added from the same source does nothing, so the
    // update after it is what refreshes it; from another source, the add
    // fails and says so.
    notes.push(
      "Couldn't read Claude Code's marketplaces, so it adds the marketplace and then updates it.",
    );
    marketplace = [add, update];
  } else {
    const added = claude.marketplaces.find((m) => m.name === name);
    if (!added) {
      marketplace = [add];
    } else if (origin.matches(added)) {
      marketplace = [update];
    } else {
      return unavailable(
        `The Claude Code marketplace \`${name}\` is already added from \`${describeSource(added)}\`; run \`claude plugin marketplace remove ${name}\` to use this registry.`,
      );
    }
  }

  // Without the installed plugins, a run could report as installed a plugin
  // `claude plugin install` left at another commit, and asking for a run
  // again would never get further, so every step is the user's.
  if (!claude.installed) {
    return {
      kind: "manual",
      steps: [
        ...marketplace.map((argv) => argv.join(" ")),
        `claude plugin uninstall ${entry}, if \`claude plugin list\` shows it installed`,
        install.join(" "),
      ],
      hint: `Couldn't read ${claude.installedFile} to tell whether \`${entry}\` is installed at another commit, and ${UNMOVED}`,
      ...(copy.length ? { actions: copy } : {}),
    };
  }
  const installed = installState(claude.installed, entry, commit);
  if (installed) return installed;

  return {
    kind: "run",
    actions: [
      ...copy,
      ...marketplace.map((argv): Action => ({ kind: "exec", argv })),
      // User scope, as `claude plugin install` defaults to, said outright.
      { kind: "exec", argv: [...install, "--scope", "user"] },
    ],
    notes,
    warnings: mcpConfigWarnings(plugin),
    success: `Installed \`${entry}\` from ${org}'s marketplace. It loads the next time Claude Code starts, or run \`/reload-plugins\` in a running session.`,
  };
}

/**
 * Where an organization's published marketplace is in a registry: its URL, or
 * its path in a local directory. Mirrors the path marketplaceCommand in
 * website/src/marketplaceCommand.ts adds a marketplace from: keep them in sync.
 */
export function orgMarketplaceLocation(
  registry: string,
  orgId: string,
): string {
  return feedLocation(
    registry,
    `orgs/${encodeURIComponent(orgId)}/marketplace.json`,
  );
}

// Where Claude Code adds the picked organization's marketplace from, with
// what tells a marketplace already added from there, and for a local registry
// the copy that makes it a folder Claude Code reads in full.
function marketplaceOrigin(
  context: ClaudeCodeContext,
  orgId: string,
):
  | {
      source: string;
      matches: (added: ClaudeMarketplace) => boolean;
      write?: Action;
    }
  | { problem: string } {
  const { registry } = context;
  const location = orgMarketplaceLocation(registry, orgId);
  if (isUrlRegistry(registry)) {
    const url = location;
    return {
      source: url,
      matches: (added) => added.source === "url" && added.url === url,
    };
  }
  const read = context.localFile ?? { kind: "missing" };
  if (read.kind !== "read") {
    const why = read.kind === "unreadable" ? ` (${read.error})` : "";
    return {
      problem: `Couldn't read \`${location}\`, ${context.orgName(orgId)}'s published marketplace, from the registry${why}.`,
    };
  }
  const folder = join(context.storeRoot, "marketplaces", orgId);
  const file = join(folder, ".claude-plugin", "marketplace.json");
  return {
    source: folder,
    matches: (added) =>
      (added.source === "directory" && added.path === folder) ||
      (added.source === "file" && added.path === file),
    write: { kind: "write-file", path: file, contents: read.text },
  };
}

function describeSource(added: ClaudeMarketplace): string {
  return added.url ?? added.path ?? added.repo ?? added.source;
}

const UNMOVED = "`claude plugin install` doesn't move an installed plugin.";

// Done, or the uninstall the user has to run first, when the entry is
// installed at user scope; undefined when it isn't installed there.
function installState(
  installed: Record<string, ClaudeInstall[]>,
  entry: string,
  commit: string,
): ToolPlan | undefined {
  // Only the user scope, the one this installs at; project and local scope
  // installs belong to a project.
  const installs = (installed[entry] ?? []).filter(
    ({ scope }) => scope === undefined || scope === "user",
  );
  if (!installs.length) return undefined;
  const elsewhere = installs.filter(
    ({ gitCommitSha }) => gitCommitSha?.toLowerCase() !== commit.toLowerCase(),
  );
  if (!elsewhere.length) {
    return {
      kind: "done",
      message: `\`${entry}\` is already installed at the approved commit.`,
    };
  }
  const at = elsewhere[0].gitCommitSha;
  return {
    kind: "manual",
    steps: [`claude plugin uninstall ${entry}`, "Run this install again."],
    hint: at
      ? `\`${entry}\` is installed at \`${at}\`, not the approved commit, and ${UNMOVED}`
      : `\`${entry}\` is installed, but Claude Code doesn't say at which commit, and ${UNMOVED}`,
  };
}

// Mirrors mcpConfigWarnings in website/src/installCommand.ts, wording and all.
// Claude Code reads a plugin's servers only from `.mcp.json` and from
// `mcpServers` in `.claude-plugin/plugin.json`. A feed that predates
// `mcpConfigFiles` gets no warning.
function mcpConfigWarnings(
  plugin: Pick<Plugin, "containedMcpServers" | "mcpConfigFiles">,
): string[] {
  if (!plugin.mcpConfigFiles || plugin.mcpConfigFiles.length > 0) return [];
  const names = plugin.containedMcpServers.map((server) => server.name);
  if (names.length === 0) return [];
  const quoted = names.map((name) => `\`${name}\``);
  const servers =
    quoted.length === 1
      ? `the MCP server ${quoted[0]} won't`
      : `the MCP servers ${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)} won't`;
  return [
    "Claude Code reads a plugin's MCP servers only from `.mcp.json` or `mcpServers` in `.claude-plugin/plugin.json`, and this plugin has neither, so " +
      servers +
      " be available there.",
  ];
}

/**
 * The marketplaces in `claude plugin marketplace list --json`'s output, each
 * with its name, source kind and location. Undefined when the output isn't a
 * JSON list, which reads as unknown.
 */
export function parseClaudeMarketplaces(
  output: string,
): ClaudeMarketplace[] | undefined {
  let data: unknown;
  try {
    data = JSON.parse(output);
  } catch {
    return undefined;
  }
  if (!Array.isArray(data)) return undefined;
  return data.flatMap((item: unknown): ClaudeMarketplace[] => {
    if (!isObject(item)) return [];
    const { name, source } = item;
    if (typeof name !== "string" || typeof source !== "string") return [];
    const marketplace: ClaudeMarketplace = { name, source };
    for (const key of ["url", "path", "repo"] as const) {
      if (typeof item[key] === "string") marketplace[key] = item[key];
    }
    return [marketplace];
  });
}

/**
 * The installs in Claude Code's `plugins/installed_plugins.json`
 * (`{"plugins": {"<entry>@<marketplace>": [{scope, gitCommitSha, ...}]}}`),
 * by plugin. A missing file has none; one that can't be read or isn't of that
 * shape is undefined, which reads as unknown.
 */
export function parseClaudeInstalled(
  file: FileRead,
): Record<string, ClaudeInstall[]> | undefined {
  if (file.kind === "missing") return {};
  if (file.kind === "unreadable") return undefined;
  let data: unknown;
  try {
    data = JSON.parse(file.text);
  } catch {
    return undefined;
  }
  if (!isObject(data) || !isObject(data.plugins)) return undefined;
  const result: Record<string, ClaudeInstall[]> = {};
  for (const [key, installs] of Object.entries(data.plugins)) {
    if (!Array.isArray(installs)) continue;
    result[key] = installs.flatMap((install: unknown): ClaudeInstall[] => {
      if (!isObject(install)) return [];
      const kept: ClaudeInstall = {};
      if (typeof install.scope === "string") kept.scope = install.scope;
      if (typeof install.gitCommitSha === "string") {
        kept.gitCommitSha = install.gitCommitSha;
      }
      return [kept];
    });
  }
  return result;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
