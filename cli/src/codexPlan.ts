// Mirrors codexOption in website/src/installCommand.ts by hand: the same
// marketplace file, source and commands, and its unavailable reasons verbatim.
// Keep them in sync. Going further than the website, which can't see the
// user's machine, this reads the marketplaces Codex already has; the reason
// given when one stands in the way is the CLI's own.
import { parse as parseToml } from "smol-toml";
import { cliSource, isGitHubUrl } from "./cliSource.js";
import { isObject } from "./json.js";
import {
  type Action,
  type CommandProbe,
  type FileRead,
  FULL_SHA,
  type Probe,
  type ToolPlan,
} from "./pluginTools.js";
import { isShellSafe } from "./shellSafe.js";
import type { Plugin, RepositoryMarketplaceFile } from "./types.js";
import { atLeast, parseVersionLine, type Version } from "./version.js";

// The marketplace files Codex looks for in a repository, in its order. It
// reads the first one present and no other, whether or not that one lists the
// plugin.
const CODEX_MARKETPLACE_FILES = [
  ".agents/plugins/marketplace.json",
  ".agents/plugins/api_marketplace.json",
  ".claude-plugin/marketplace.json",
  ".cursor-plugin/marketplace.json",
];

// `codex plugin add` arrived in 0.131.0.
const MIN_CODEX: Version = [0, 131, 0];
export const MIN_CODEX_TEXT = MIN_CODEX.join(".");

/**
 * Codex, through the marketplace file in the plugin's own repository: add the
 * repository as a marketplace at `source.commit`, then the entry. `--ref` pins
 * the marketplace file, and the `local` entry inside it with it, so this
 * installs the approved commit whatever ref the approval names. Codex fetches
 * the commit itself, so there is no snapshot and no need for git.
 *
 * Codex keeps one marketplace per name, and `marketplace add` fails for a
 * name already added any other way. So a marketplace of that name in Codex's
 * config (`marketplaces`, read by parseCodexMarketplaces) decides the first
 * step: added from the same source at the approved commit, there is none;
 * pinned to another full SHA, the pin is moved by removing and adding it
 * again, putting the old pin back if the add fails; at a branch, with no ref,
 * or from another source, it is the user's to remove, and Codex is
 * unavailable. Marketplaces nobody could read count as not added, leaving it
 * to `marketplace add` to fail.
 *
 * Unavailable for the website's reasons too. When `codex` is missing, too old
 * for `plugin add`, or prints a version this can't read, the commands become
 * steps for the user. Codex records no commit for an installed plugin, so a
 * plan is never `done`: `plugin add` runs every time, replacing its copy, and
 * a failure there leaves the marketplace added.
 */
export function planCodex(
  plugin: Pick<Plugin, "source" | "marketplaceFiles">,
  probe: Pick<Probe, "codex" | "codexMarketplaces">,
): ToolPlan {
  const codex = probe.codex ?? { found: false };
  const marketplaces = probe.codexMarketplaces ?? {};
  const unavailable = (reason: string): ToolPlan => ({
    kind: "unavailable",
    reason,
  });
  const { commit, url } = plugin.source;
  if (!commit) {
    return unavailable(
      "The registry has no commit recorded for this plugin, so Codex can't be pointed at the approved version.",
    );
  }
  if (!plugin.marketplaceFiles) {
    return unavailable(
      "The registry data doesn't record this repository's marketplace files, and Codex installs a plugin through one.",
    );
  }
  const file = firstFound(plugin.marketplaceFiles, CODEX_MARKETPLACE_FILES);
  if (!file) {
    return unavailable(
      "Codex installs a plugin through a marketplace file in its repository, and this repository has none of the ones Codex reads.",
    );
  }
  if (!file.entryName || !file.marketplaceName) {
    return unavailable(
      `Codex reads \`${file.path}\` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.`,
    );
  }

  const source = isGitHubUrl(url) ? cliSource(url) : url;
  const name = file.marketplaceName;
  const entry = `${file.entryName}@${name}`;
  if (!isShellSafe(source) || !isShellSafe(entry)) {
    return unavailable(
      "The command for Codex would contain a name or URL with characters that aren't safe to paste into a shell.",
    );
  }
  const marketplaceAdd = (ref: string): string[] => [
    "codex",
    "plugin",
    "marketplace",
    "add",
    source,
    "--ref",
    ref,
  ];
  const pluginAdd: Command = { argv: ["codex", "plugin", "add", entry] };

  const notes: string[] = [];
  let commands: Command[];
  const added = Object.hasOwn(marketplaces, name)
    ? marketplaces[name]
    : undefined;
  if (!added) {
    commands = [{ argv: marketplaceAdd(commit) }, pluginAdd];
  } else {
    const pin = pinOf(added, source);
    if ("conflict" in pin) {
      return unavailable(
        `The Codex marketplace \`${name}\` is already added ${pin.conflict}; run \`codex plugin marketplace remove ${name}\` first.`,
      );
    }
    const old = pin.sha;
    if (old.toLowerCase() === commit.toLowerCase()) {
      notes.push(
        `The Codex marketplace \`${name}\` is already added at the approved commit, so only the plugin is installed.`,
      );
      commands = [pluginAdd];
    } else {
      notes.push(
        `Moves the Codex marketplace \`${name}\` from \`${old}\` to the approved commit.`,
      );
      commands = [
        { argv: ["codex", "plugin", "marketplace", "remove", name] },
        { argv: marketplaceAdd(commit), onFailure: marketplaceAdd(old) },
        pluginAdd,
      ];
    }
  }

  // A conflict above outranks a missing codex, as the website's reasons do.
  // A failed add's restore isn't a step, since whoever runs them sees the
  // failure.
  const hint = codexProblem(codex);
  if (hint) {
    return {
      kind: "manual",
      steps: commands.map(({ argv }) => argv.join(" ")),
      hint,
    };
  }
  return {
    kind: "run",
    actions: commands.map(
      ({ argv, onFailure }): Action => ({
        kind: "exec",
        argv,
        ...(onFailure
          ? { onFailure: [{ kind: "exec", argv: onFailure }] }
          : {}),
      }),
    ),
    notes,
    warnings: [],
    success: `Installed \`${entry}\` at the approved commit. Start a new Codex session to use it.`,
  };
}

// A command Codex runs, and the one that puts back what it undid should it
// fail.
interface Command {
  argv: string[];
  onFailure?: string[];
}

// The full SHA a marketplace already added under the plugin's marketplace name
// is pinned to, when it can be moved to the approved commit: from the same
// source, pinned to a full SHA. Otherwise why not, as the end of "is already
// added ...": one on a branch or with no ref follows its branch, which the
// user may want, and one from another source is somebody else's.
function pinOf(
  added: CodexMarketplace,
  source: string,
): { sha: string } | { conflict: string } {
  if (added.source === undefined) return { conflict: "from another source" };
  if (!sameSource(added.source, source)) {
    return { conflict: `from \`${added.source}\`` };
  }
  if (added.ref === undefined) {
    return { conflict: `from \`${added.source}\` with no ref` };
  }
  // Codex keeps the ref as given, in either case.
  if (!FULL_SHA.test(added.ref.toLowerCase()))
    return { conflict: `at \`${added.ref}\`` };
  return { sha: added.ref };
}

// `owner/repo` and its github.com URL, with or without `.git`, are one source.
function sameSource(a: string, b: string): boolean {
  return cliSource(a) === cliSource(b);
}

/** A marketplace in Codex's config, as `marketplace add` recorded it. */
export interface CodexMarketplace {
  source?: string;
  ref?: string;
}

/**
 * The marketplaces in Codex's `config.toml`, by name: each
 * `[marketplaces.<name>]` table's `source` and `ref`. A file that is missing,
 * unreadable or not TOML has none, as far as this can tell.
 */
export function parseCodexMarketplaces(
  config: FileRead,
): Record<string, CodexMarketplace> {
  if (config.kind !== "read") return {};
  let parsed: unknown;
  try {
    parsed = parseToml(config.text);
  } catch {
    return {};
  }
  const tables = (parsed as { marketplaces?: unknown }).marketplaces;
  if (!isObject(tables)) return {};
  const result: Record<string, CodexMarketplace> = {};
  for (const [name, table] of Object.entries(tables)) {
    if (!isObject(table)) continue;
    const marketplace: CodexMarketplace = {};
    if (typeof table.source === "string") marketplace.source = table.source;
    if (typeof table.ref === "string") marketplace.ref = table.ref;
    result[name] = marketplace;
  }
  return result;
}

// Why this CLI can't run codex itself, or undefined when it can.
function codexProblem(codex: CommandProbe): string | undefined {
  if (!codex.found) return "`codex` wasn't found on PATH.";
  const version = parseVersionLine(codex.output, "codex-cli");
  if (!version)
    return "Couldn't read the Codex version from `codex --version`.";
  if (!atLeast(version, MIN_CODEX)) {
    return `Upgrade Codex to ${MIN_CODEX_TEXT} or later, and this CLI runs these for you.`;
  }
  return undefined;
}

// The marketplace file of a repository a tool reads: the first one present of
// the paths it looks for, in its order.
function firstFound(
  files: RepositoryMarketplaceFile[],
  paths: string[],
): RepositoryMarketplaceFile | undefined {
  return paths
    .map((path) => files.find((file) => file.path === path))
    .find((file) => file !== undefined);
}
