import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PlannedTool } from "./pluginTools.js";
import { menuLines, parseToolChoice } from "./toolMenu.js";

describe("parseToolChoice", () => {
  // Four Tools, the last of which can't install.
  const selectable = [true, true, true, false];
  for (const [answer, expected] of [
    ["", { kind: "none" }],
    ["   ", { kind: "none" }],
    ["2", { kind: "picked", indices: [1] }],
    [" 3,1 ", { kind: "picked", indices: [0, 2] }],
    ["1 2", { kind: "picked", indices: [0, 1] }],
    ["1, 1", { kind: "picked", indices: [0] }],
    ["all", { kind: "picked", indices: [0, 1, 2] }],
    [" ALL ", { kind: "picked", indices: [0, 1, 2] }],
    ["4", { kind: "unselectable", index: 3 }],
    ["1,4", { kind: "unselectable", index: 3 }],
    ["0", { kind: "invalid" }],
    ["5", { kind: "invalid" }],
    ["1.5", { kind: "invalid" }],
    ["codex", { kind: "invalid" }],
    ["all 1", { kind: "invalid" }],
    [",", { kind: "invalid" }],
  ] as const) {
    it(`reads ${JSON.stringify(answer)} as ${JSON.stringify(expected)}`, () => {
      assert.deepEqual(parseToolChoice(answer, selectable), expected);
    });
  }
});

describe("menuLines", () => {
  it("numbers every Tool, marking manual, done and unavailable ones", () => {
    const planned: PlannedTool[] = [
      {
        tool: "kiro",
        plan: {
          kind: "run",
          actions: [],
          notes: [],
          warnings: [],
          success: "",
        },
      },
      { tool: "claude-code", plan: { kind: "manual", steps: [] } },
      { tool: "codex", plan: { kind: "done", message: "" } },
      { tool: "vscode", plan: { kind: "unavailable", reason: "No `code`." } },
    ];
    assert.deepEqual(menuLines(planned), [
      "Install it into which Tools?",
      "  1. Kiro",
      "  2. Claude Code (manual step needed)",
      "  3. Codex (already installed)",
      "  4. VS Code (can't install it: No `code`.)",
    ]);
  });
});
