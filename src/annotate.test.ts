import { describe, it, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { annotate, workflowCommandMessage } from "./annotate.js";

afterEach(() => {
  mock.restoreAll();
});

describe("annotate", () => {
  it("escapes what would end or break a workflow command", () => {
    assert.equal(workflowCommandMessage("100%\r\nnext"), "100%25%0D%0Anext");
  });

  it("prints a warning annotation in GitHub Actions", () => {
    const logged: unknown[] = [];
    mock.method(console, "log", (line: unknown) => logged.push(line));
    const saved = process.env.GITHUB_ACTIONS;
    process.env.GITHUB_ACTIONS = "true";
    try {
      annotate("skill left out");
    } finally {
      if (saved === undefined) delete process.env.GITHUB_ACTIONS;
      else process.env.GITHUB_ACTIONS = saved;
    }
    assert.deepEqual(logged, ["::warning::skill left out"]);
  });

  it("prints an ordinary warning elsewhere", () => {
    const warned: unknown[] = [];
    mock.method(console, "warn", (line: unknown) => warned.push(line));
    const saved = process.env.GITHUB_ACTIONS;
    delete process.env.GITHUB_ACTIONS;
    try {
      annotate("skill left out");
    } finally {
      if (saved !== undefined) process.env.GITHUB_ACTIONS = saved;
    }
    assert.deepEqual(warned, ["  WARNING: skill left out"]);
  });
});
