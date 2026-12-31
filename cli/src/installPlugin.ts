import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import {
  claudeCodeBlocked,
  claudeCodeCandidates,
  type ClaudeCodeContext,
  orgMarketplaceLocation,
} from "./claudeCodePlan.js";
import { sourceTreeUrl } from "./cliSource.js";
import { approvalLines, field, organizationNamer } from "./describeSkill.js";
import {
  approvalGate,
  confirmInstall,
  type InstallContext,
} from "./install.js";
import {
  listedTools,
  type ActionResult,
  planTools,
  TOOL_LABELS,
  TOOLS,
  type Action,
  type PlanContext,
  type PlannedTool,
  type ToolId,
  type ToolPlan,
} from "./pluginTools.js";
import { readText } from "./files.js";
import { chooseTools, selectable } from "./toolMenu.js";
import { isUrlRegistry, loadPluginsFeed } from "./registry.js";
import type { Deps } from "./run.js";
import { snapshotFor, storeRoot, type Snapshot } from "./snapshotStore.js";
import type { Plugin, PluginsFeed, PublishedMarketplace } from "./types.js";
import { PLUGIN_LOCATIONS } from "./vscodeSettings.js";

export interface PluginInstallOptions {
  tools: ToolId[];
  yes?: boolean;
}

type Status =
  | "installed"
  | "already installed"
  | "manual step needed"
  | "unavailable"
  | "failed";

interface ToolResult {
  tool: ToolId;
  status: Status;
  // what follows the status on its line, and any lines under it
  detail: string;
  more: string[];
}

/**
 * `install plugin <id>`: installs one approved plugin, at its approved commit,
 * into each requested Tool. Describes the plugin and checks the guardrail
 * before anything else, probes and plans each Tool (without --tool, every
 * listed Tool, then asks which on a terminal), asks once for everything
 * that will run, runs it, and reports one line per Tool. Resolves to 0 only
 * when every requested Tool ends installed or already installed.
 */
export async function installPlugin(
  id: string,
  options: PluginInstallOptions,
  context: InstallContext,
  deps: Deps,
): Promise<number> {
  const { registry } = context;
  let feed: PluginsFeed;
  try {
    feed = await loadPluginsFeed(registry);
  } catch (error) {
    deps.printErr((error as Error).message);
    return 1;
  }
  // Exact match only: a near miss installed in its place would be something
  // nobody asked for.
  const plugin = feed.plugins.find((p) => p.pluginId === id);
  if (!plugin) {
    deps.printErr(`No plugin with id ${id} in the registry at ${registry}.`);
    return 1;
  }
  const orgName = organizationNamer(await context.organizations);
  for (const line of describePlugin(plugin, orgName)) deps.printErr(line);
  if (!approvalGate(plugin.approvals, context.guardrail, orgName, deps)) {
    return 1;
  }
  // No Tool is ever picked for the user: one nobody named could get a plugin
  // nobody asked it to have. Without --tool, the user picks from a menu, which
  // takes a terminal and someone at it.
  const menu = !options.tools.length;
  if (menu && (!deps.isTTY || options.yes)) {
    deps.printErr(
      `Not installing: say which Tools to install it into with --tool (${TOOLS.join(", ")}).`,
    );
    return 1;
  }

  const listed = listedTools(plugin);
  // The menu offers every listed Tool, planned, so it can mark the ones that
  // won't simply install.
  const requested = menu ? listed : options.tools;
  const root = storeRoot(deps.env, deps.homeDir);
  const claudeCodeContext = async (
    listing: PublishedMarketplace | undefined,
  ): Promise<ClaudeCodeContext> => ({
    listing,
    requireApprovalFrom: context.guardrail.requireApprovalFrom,
    orgName,
    registry,
    storeRoot: root,
    // A local registry's marketplace is copied, so it is read here.
    ...(listing && !isUrlRegistry(registry)
      ? {
          localFile: await readText(
            orgMarketplaceLocation(registry, listing.orgId),
          ),
        }
      : {}),
  });
  const candidates = claudeCodeCandidates(
    plugin,
    context.guardrail.requireApprovalFrom,
  );
  const snapshot = snapshotFor(root, plugin, randomBytes(4).toString("hex"));
  const probe = await deps.probe(
    requested.filter((tool) => listed.includes(tool)),
    snapshot?.stored,
  );
  // Claude Code is planned with the first organization's marketplace until
  // it is known to be picked: only then is anyone asked for another.
  let planContext: PlanContext = {
    snapshot,
    claudeCode: await claudeCodeContext(candidates[0]),
  };
  let planned = planTools(plugin, requested, probe, planContext);
  // The menu is skipped when no Tool can be picked: the report then says why
  // each listed Tool can't install it.
  if (menu && planned.some(({ plan }) => selectable(plan))) {
    planned = await chooseTools(planned, deps);
    if (!planned.length) {
      deps.printErr("Nothing was installed.");
      return 1;
    }
  }
  if (
    listed.includes("claude-code") &&
    planned.some(({ tool }) => tool === "claude-code")
  ) {
    const listing = await pickClaudeCodeListing(
      plugin,
      candidates,
      context,
      options,
      orgName,
      deps,
    );
    if (listing === null) {
      deps.printErr("Nothing was installed.");
      return 1;
    }
    if (listing !== candidates[0]) {
      planContext = {
        ...planContext,
        claudeCode: await claudeCodeContext(listing),
      };
      planned = planTools(
        plugin,
        planned.map(({ tool }) => tool),
        probe,
        planContext,
      );
    }
  }

  if (planned.some(({ plan }) => actionsOf(plan).length)) {
    for (const line of confirmationLines(planned)) deps.printErr(line);
    if (!(await confirmInstall(options.yes, deps))) return 1;
  }

  const runner = new Runner(deps);
  const results: ToolResult[] = [];
  for (const { tool, plan } of planned) {
    results.push(await carryOut(tool, plan, runner));
  }
  await runner.finish();
  for (const line of reportLines(results)) deps.printErr(line);
  return results.every(
    (r) => r.status === "installed" || r.status === "already installed",
  )
    ? 0
    : 1;
}

/**
 * The organization whose published marketplace Claude Code installs from,
 * among the candidates (claudeCodeCandidates): the first the guardrail
 * accepts. With the guardrail off and several to choose from, the user picks
 * on a terminal, since subscribing to a marketplace is trusting its
 * organization; without one, or with --yes, it is the first. Nobody is asked
 * when Claude Code can't install the plugin anyway. Undefined when there is
 * none to pick, null when the input ended before an answer.
 */
async function pickClaudeCodeListing(
  plugin: Plugin,
  candidates: PublishedMarketplace[],
  context: InstallContext,
  options: PluginInstallOptions,
  orgName: (id: string) => string,
  deps: Pick<Deps, "isTTY" | "ask" | "printErr">,
): Promise<PublishedMarketplace | undefined | null> {
  if (
    candidates.length < 2 ||
    context.guardrail.requireApprovalFrom !== "off" ||
    !deps.isTTY ||
    options.yes ||
    claudeCodeBlocked(plugin)
  ) {
    return candidates[0];
  }
  deps.printErr(
    "Several organizations publish this plugin in their marketplace. Claude Code installs it from the one you pick:",
  );
  candidates.forEach(({ orgId, marketplaceName }, i) =>
    deps.printErr(
      `  ${i + 1}. ${orgName(orgId)} (${orgId}): ${marketplaceName}`,
    ),
  );
  for (;;) {
    const answer = await deps.ask(
      `Which organization's marketplace? [1-${candidates.length}, Enter for 1] `,
    );
    if (answer === undefined) return null;
    const picked = pickedIndex(answer, candidates.length);
    if (picked !== undefined) return candidates[picked];
    deps.printErr(`Answer with a number from 1 to ${candidates.length}.`);
  }
}

/**
 * The index an answer to a numbered question picks among `count` choices:
 * a number from 1, or nothing for the first. Undefined for anything else.
 */
export function pickedIndex(answer: string, count: number): number | undefined {
  const trimmed = answer.trim();
  if (!trimmed) return 0;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const picked = Number(trimmed);
  return picked >= 1 && picked <= count ? picked - 1 : undefined;
}

/**
 * What is about to be installed, printed before anything is: the plugin, its
 * source at the approved commit, the commit, and every approval behind it.
 */
export function describePlugin(
  plugin: Plugin,
  orgName: (id: string) => string,
): string[] {
  return [
    `${plugin.name} (${plugin.pluginId})`,
    field("Source", sourceTreeUrl(plugin.source)),
    field("Commit", plugin.source.commit ?? "none recorded"),
    ...approvalLines(plugin.approvals, orgName),
  ];
}

// The actions a plan runs: a manual plan's are the prep its steps rely on.
function actionsOf(plan: ToolPlan): Action[] {
  if (plan.kind === "run") return plan.actions;
  if (plan.kind === "manual") return plan.actions ?? [];
  return [];
}

/**
 * The one confirmation's text: the snapshot, if any Tool needs one, with where
 * it is fetched and whether it is kept; per Tool that will run something, its
 * commands, notes and warnings; then the Tools that won't, and why.
 */
export function confirmationLines(planned: PlannedTool[]): string[] {
  const lines: string[] = [];
  const fetches = planned.flatMap(({ plan }) =>
    actionsOf(plan).filter((action) => action.kind === "snapshot"),
  );
  if (fetches.length) {
    const { snapshot } = fetches[0]!;
    lines.push(`Fetch: ${describeAction(fetches[0]!).replace(/^fetch /, "")}`);
    lines.push(
      fetches.some((fetch) => fetch.keep)
        ? `  into ${snapshot.staging}, then kept at ${snapshot.stored}`
        : `  into ${snapshot.staging}, deleted once the install is over`,
    );
  }
  for (const { tool, plan } of planned) {
    // The fetch is listed once above, however many Tools use it.
    const actions = actionsOf(plan).filter(
      (action) => action.kind !== "snapshot",
    );
    if (!actions.length) continue;
    lines.push(`${TOOL_LABELS[tool]} will run:`);
    for (const action of actions) {
      lines.push(`  ${describeAction(action)}`);
      for (const undo of undoOf(action)) {
        lines.push(`    if it fails: ${describeAction(undo)}`);
      }
    }
    if (plan.kind === "run") {
      for (const note of plan.notes) lines.push(`  Note: ${note}`);
      for (const warning of plan.warnings) lines.push(`  Warning: ${warning}`);
    }
  }
  for (const { tool, plan } of planned) {
    if (plan.kind === "unavailable") {
      lines.push(`${TOOL_LABELS[tool]} can't install it: ${plan.reason}`);
    } else if (plan.kind === "done") {
      lines.push(`${TOOL_LABELS[tool]}: ${plan.message}`);
    }
  }
  return lines;
}

/** One action as the confirmation and the report show it. */
export function describeAction(action: Action): string {
  switch (action.kind) {
    case "exec":
      return action.argv.map(shellWord).join(" ");
    case "snapshot": {
      const { url, path, commit } = action.snapshot;
      return `fetch ${path ? `${path} from ` : ""}${url} at ${commit}`;
    }
    case "write-file":
      return `write ${action.path}`;
    case "edit-settings": {
      const removing = action.remove.length
        ? `, removing ${action.remove.map((key) => `"${key}"`).join(", ")}`
        : "";
      return `add "${action.add}": true to ${PLUGIN_LOCATIONS} in ${action.file}${removing}`;
    }
    case "remove":
      return `delete ${action.path}`;
    case "remove-if-empty":
      return `delete ${action.path} if it's empty`;
    case "move":
      return `move ${action.from} to ${action.to}`;
  }
}

// Quotes an argument the way a POSIX shell would need it, so a printed
// command can be copied and run.
function shellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word)
    ? word
    : `'${word.replace(/'/g, `'\\''`)}'`;
}

/**
 * Carries out the actions of every Tool in a run. The snapshot is fetched once,
 * however many Tools ask for it, and a Tool that asks after a failed fetch
 * gets the same failure. The first Tool that keeps it has it moved into the
 * store before its next action, so that nothing points at the store before
 * the folder is there; a failed move fails that Tool like a failed fetch.
 * That relies on a Tool that reads the staging folder (Kiro) running before
 * one that keeps it (VS Code), as TOOLS orders them. `finish` deletes the
 * staging folder when nothing moved it, whether the installs succeeded or not,
 * and then the plugin's folder in the store if that left it empty.
 */
class Runner {
  private fetch?: { snapshot: Snapshot; result: Promise<ActionResult> };
  private kept?: Promise<ActionResult>;

  constructor(private readonly deps: Pick<Deps, "execute" | "printErr">) {}

  execute(action: Action): Promise<ActionResult> {
    if (action.kind !== "snapshot") return this.announce(action);
    const { snapshot } = action;
    this.fetch ??= { snapshot, result: this.announce(action) };
    if (!action.keep) return this.fetch.result;
    this.kept ??= this.fetch.result.then(async (fetched) => {
      if (!fetched.ok) return fetched;
      const move: Action = {
        kind: "move",
        from: snapshot.staging,
        to: snapshot.stored,
      };
      const moved = await this.announce(move);
      return moved.ok
        ? moved
        : {
            ok: false,
            error: `Couldn't ${describeAction(move)}.\n${moved.error}`,
          };
    });
    return this.kept;
  }

  private announce(action: Action): Promise<ActionResult> {
    this.deps.printErr(`Running: ${describeAction(action)}`);
    return this.deps.execute(action);
  }

  // The plugin's folder in the store goes too once nothing is left in it,
  // so a run that keeps no snapshot leaves nothing behind. Anything still in
  // it, such as a kept snapshot or another run's staging folder, keeps it.
  async finish(): Promise<void> {
    if (!this.fetch || (await this.kept)?.ok) return;
    const { staging } = this.fetch.snapshot;
    if (await this.cleanUp({ kind: "remove", path: staging })) {
      await this.cleanUp({ kind: "remove-if-empty", path: dirname(staging) });
    }
  }

  private async cleanUp(action: Action): Promise<boolean> {
    const outcome = await this.deps.execute(action);
    if (!outcome.ok) {
      this.deps.printErr(
        `Couldn't ${describeAction(action)}: ${outcome.error.trim()}`,
      );
    }
    return outcome.ok;
  }
}

// Carries out one Tool's plan. A failed action stops this Tool's remaining
// actions, never the next Tool's.
async function carryOut(
  tool: ToolId,
  plan: ToolPlan,
  runner: Runner,
): Promise<ToolResult> {
  const result = (status: Status, detail: string, more: string[] = []) => ({
    tool,
    status,
    detail,
    more,
  });
  if (plan.kind === "unavailable") return result("unavailable", plan.reason);
  if (plan.kind === "done") return result("already installed", plan.message);

  for (const action of actionsOf(plan)) {
    const outcome = await runner.execute(action);
    if (outcome.ok) continue;
    return result("failed", `\`${describeAction(action)}\` failed.`, [
      ...errorLines(outcome.error),
      ...(await undoLines(undoOf(action), runner)),
    ]);
  }

  if (plan.kind === "manual") {
    return result(
      "manual step needed",
      plan.hint ?? "",
      plan.steps.map((step, i) => `${i + 1}. ${step}`),
    );
  }
  return result("installed", plan.success);
}

// Runs the actions that put back what a failed one's Tool undid, once,
// stopping at the first that fails, and says how that went: with the command
// to run by hand when it failed, since the Tool may be left without what it
// had before.
async function undoLines(undo: Action[], runner: Runner): Promise<string[]> {
  for (const action of undo) {
    const outcome = await runner.execute(action);
    if (outcome.ok) continue;
    const left = undo.slice(undo.indexOf(action));
    return [
      `Putting back what it replaced failed too; run ${commandList(left)} to do it by hand.`,
      ...errorLines(outcome.error).map((line) => `  ${line}`),
    ];
  }
  return undo.length
    ? [`Put back what it replaced with ${commandList(undo)}.`]
    : [];
}

// What puts back what an action undid, should it fail.
function undoOf(action: Action): Action[] {
  return action.kind === "exec" ? (action.onFailure ?? []) : [];
}

function commandList(actions: Action[]): string {
  return actions.map((a) => `\`${describeAction(a)}\``).join(", then ");
}

function errorLines(error: string): string[] {
  return error
    .trimEnd()
    .split(/\r?\n/)
    .filter((line) => line.trim());
}

/** One line per requested Tool, with any steps or errors indented under it. */
function reportLines(results: ToolResult[]): string[] {
  return results.flatMap(({ tool, status, detail, more }) => [
    `${TOOL_LABELS[tool]}: ${status}${detail ? `. ${detail}` : ""}`,
    ...more.map((line) => `  ${line}`),
  ]);
}
