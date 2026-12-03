// The menu `install plugin` shows on a terminal when no --tool is given: the
// Tools the plugin's verdict lists, as planned, for the user to pick from.
import type { Deps } from "./run.js";
import { TOOL_LABELS, type PlannedTool, type ToolPlan } from "./pluginTools.js";

/** What an answer to the menu picks among its numbered Tools, from 0. */
export type ToolChoice =
  // nothing: install nothing
  | { kind: "none" }
  | { kind: "picked"; indices: number[] }
  // a Tool that can't install
  | { kind: "unselectable"; index: number }
  | { kind: "invalid" };

/**
 * Reads an answer to the menu, whose items are selectable or not: numbers from
 * 1 separated by commas or spaces, `all` for every selectable item, or nothing.
 * Nothing is preselected, so `all` never picks one that can't install.
 */
export function parseToolChoice(
  answer: string,
  canPick: boolean[],
): ToolChoice {
  const trimmed = answer.trim();
  if (!trimmed) return { kind: "none" };
  if (trimmed.toLowerCase() === "all") {
    return {
      kind: "picked",
      indices: canPick.flatMap((ok, i) => (ok ? [i] : [])),
    };
  }
  const words = trimmed.split(/[\s,]+/).filter(Boolean);
  if (!words.length || words.some((word) => !/^\d+$/.test(word))) {
    return { kind: "invalid" };
  }
  const indices = [...new Set(words.map((word) => Number(word) - 1))].sort(
    (a, b) => a - b,
  );
  if (indices.some((i) => i < 0 || i >= canPick.length)) {
    return { kind: "invalid" };
  }
  const unselectable = indices.find((i) => !canPick[i]);
  if (unselectable !== undefined) {
    return { kind: "unselectable", index: unselectable };
  }
  return { kind: "picked", indices };
}

/** Whether a Tool can be picked: any plan but an unavailable one. */
export function selectable(plan: ToolPlan): boolean {
  return plan.kind !== "unavailable";
}

/**
 * The menu: every planned Tool numbered in the order planned, with what its
 * plan says where picking it won't simply install it.
 */
export function menuLines(planned: PlannedTool[]): string[] {
  return [
    "Install it into which Tools?",
    ...planned.map(
      ({ tool, plan }, i) => `  ${i + 1}. ${TOOL_LABELS[tool]}${mark(plan)}`,
    ),
  ];
}

function mark(plan: ToolPlan): string {
  switch (plan.kind) {
    case "run":
      return "";
    case "manual":
      return " (manual step needed)";
    case "done":
      return " (already installed)";
    case "unavailable":
      return ` (${cantInstall(plan.reason)})`;
  }
}

function cantInstall(reason: string): string {
  return `can't install it: ${reason}`;
}

/**
 * Shows the menu and asks until the answer can be read. Resolves to the Tools
 * picked, in the order planned, or to none when the answer is empty or the
 * input ends first.
 */
export async function chooseTools(
  planned: PlannedTool[],
  deps: Pick<Deps, "ask" | "printErr">,
): Promise<PlannedTool[]> {
  for (const line of menuLines(planned)) deps.printErr(line);
  const canPick = planned.map(({ plan }) => selectable(plan));
  for (;;) {
    const answer = await deps.ask(
      `Numbers separated by spaces or commas, or all; Enter for none: `,
    );
    if (answer === undefined) return [];
    const choice = parseToolChoice(answer, canPick);
    switch (choice.kind) {
      case "none":
        return [];
      case "picked":
        return choice.indices.map((i) => planned[i]!);
      case "unselectable": {
        // Only an unavailable plan is unselectable.
        const { tool, plan } = planned[choice.index]!;
        const { reason } = plan as { reason: string };
        deps.printErr(
          `${TOOL_LABELS[tool]} ${cantInstall(reason)} Pick another.`,
        );
        continue;
      }
      case "invalid":
        deps.printErr(
          `Answer with numbers from 1 to ${planned.length}, or all.`,
        );
    }
  }
}
