import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EXPECTED_DIR,
  consolidateFixtures,
  diffDirs,
} from "./consolidation-fixtures.js";

async function quietly(run: () => Promise<void>): Promise<void> {
  const { log, warn } = console;
  console.log = () => {};
  console.warn = () => {};
  try {
    await run();
  } finally {
    console.log = log;
    console.warn = warn;
  }
}

describe("consolidation snapshot", () => {
  it("matches fixtures/consolidation/expected/", async () => {
    const actualDir = mkdtempSync(join(tmpdir(), "ai-registry-fixtures-out-"));
    await quietly(() => consolidateFixtures(actualDir));
    try {
      assert.deepEqual(
        diffDirs(EXPECTED_DIR, actualDir),
        [],
        "The consolidation output differs from the committed snapshot. Run `npm run consolidate:fixtures -- --update` and commit the result.",
      );
    } finally {
      rmSync(actualDir, { recursive: true, force: true });
    }
  });

  // As in a git hook or `rebase --exec` running `npm run check`: the caller's
  // repository, index and configuration are in the environment.
  it("leaves the caller's repository alone and ignores its git configuration", async () => {
    const callerDir = mkdtempSync(join(tmpdir(), "ai-registry-caller-"));
    const actualDir = mkdtempSync(join(tmpdir(), "ai-registry-fixtures-out-"));
    const caller = (...args: string[]) =>
      execFileSync("git", args, { cwd: callerDir, encoding: "utf-8" });
    const names = [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_INDEX_FILE",
      "GIT_DEFAULT_HASH",
      "GIT_CONFIG_COUNT",
      "GIT_CONFIG_KEY_0",
      "GIT_CONFIG_VALUE_0",
    ];
    const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
    try {
      caller("init", "--quiet", "-b", "main");
      writeFileSync(join(callerDir, "staged.txt"), "staged\n");
      caller("add", "staged.txt");
      const index = join(callerDir, ".git", "index");
      const indexBefore = readFileSync(index);

      Object.assign(process.env, {
        GIT_DIR: join(callerDir, ".git"),
        GIT_WORK_TREE: callerDir,
        GIT_INDEX_FILE: index,
        GIT_DEFAULT_HASH: "sha256",
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "core.autocrlf",
        GIT_CONFIG_VALUE_0: "true",
      });
      try {
        await quietly(() => consolidateFixtures(actualDir));
        assert.equal(process.env.GIT_INDEX_FILE, index);
      } finally {
        for (const [name, value] of Object.entries(saved)) {
          if (value === undefined) delete process.env[name];
          else process.env[name] = value;
        }
      }

      assert.deepEqual(readFileSync(index), indexBefore);
      assert.equal(caller("for-each-ref"), "");
      assert.deepEqual(diffDirs(EXPECTED_DIR, actualDir), []);
    } finally {
      rmSync(callerDir, { recursive: true, force: true });
      rmSync(actualDir, { recursive: true, force: true });
    }
  });
});
