import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  parseSandboxSpec,
  discoverSandboxExtensions,
  fetchSandboxExtensionMetadata,
  sandboxCloneKey,
  enrichSandboxExtensions,
  KIND_DIRS,
  type DiscoveredExtension,
} from "./sandbox-source.js";
import { computeContentHash } from "./skill-source.js";
import {
  remoteBranchesLookup,
  type RemoteBranchesLookup,
} from "./git-source.js";
import type { SandboxExtensionEntry } from "./consolidate.js";

// --- parseSandboxSpec ---

describe("parseSandboxSpec", () => {
  it("reads the fields consolidation publishes", () => {
    const spec = parseSandboxSpec(
      `schemaVersion: "1"
kind: sandbox
name: dsh
displayName: DeepSeek Harness
description: "Experimental: DeepSeek Harness (dsh) agent"
sandbox:
  configDir: .dsh
`,
      "spec.yaml",
    );
    assert.deepEqual(spec, {
      name: "dsh",
      displayName: "DeepSeek Harness",
      description: "Experimental: DeepSeek Harness (dsh) agent",
      kind: "sandbox",
    });
  });

  it("reads a mixin", () => {
    const spec = parseSandboxSpec(
      "kind: mixin\nname: github-cli\n",
      "spec.yaml",
    );
    assert.equal(spec.kind, "mixin");
    assert.equal(spec.name, "github-cli");
  });

  it("parses spec.json as JSON", () => {
    const spec = parseSandboxSpec(
      '{"kind":"mixin","name":"playwright","description":"Browser automation"}',
      "spec.json",
    );
    assert.equal(spec.kind, "mixin");
    assert.equal(spec.name, "playwright");
    assert.equal(spec.description, "Browser automation");
  });

  it("leaves displayName undefined rather than empty when absent", () => {
    const spec = parseSandboxSpec("kind: sandbox\nname: dsh\n", "spec.yaml");
    assert.equal(spec.displayName, undefined);
  });

  // An unrecognised kind must not fall through to the kind its directory
  // implies — that would publish an entry whose install verb the spec never
  // agreed to.
  it("rejects an unknown kind rather than guessing", () => {
    const spec = parseSandboxSpec("kind: plugin\nname: foo\n", "spec.yaml");
    assert.equal(spec.kind, undefined);
  });

  it("treats non-string scalars as absent", () => {
    const spec = parseSandboxSpec("kind: sandbox\nname: 42\n", "spec.yaml");
    assert.equal(spec.name, "");
  });

  it("returns empty fields for a document that isn't a mapping", () => {
    const spec = parseSandboxSpec("- one\n- two\n", "spec.yaml");
    assert.deepEqual(spec, {
      name: "",
      displayName: undefined,
      description: "",
      kind: undefined,
    });
  });

  it("throws on malformed YAML so the caller can skip the extension", () => {
    assert.throws(() => parseSandboxSpec("kind: [unclosed\n", "spec.yaml"));
  });
});

// --- sandboxCloneKey ---

describe("sandboxCloneKey", () => {
  it("separates the same repository at two refs", () => {
    const url = "https://github.com/acme/kits.git";
    assert.notEqual(sandboxCloneKey(url), sandboxCloneKey(url, "v1.2.0"));
    assert.notEqual(
      sandboxCloneKey(url, "main"),
      sandboxCloneKey(url, "v1.2.0"),
    );
  });

  it("is stable for the same inputs", () => {
    assert.equal(
      sandboxCloneKey("https://github.com/acme/kits.git", "v1"),
      sandboxCloneKey("https://github.com/acme/kits.git", "v1"),
    );
  });
});

// --- test repository helper ---

interface RepoExtension {
  path: string;
  spec?: string;
  specFile?: string;
  extraFiles?: Record<string, string>;
}

function makeKitRepo(extensions: RepoExtension[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sandbox-test-"));
  execSync("git init", { cwd: dir, stdio: "pipe" });
  execSync('git config user.email "test@test.com"', {
    cwd: dir,
    stdio: "pipe",
  });
  execSync('git config user.name "Test"', { cwd: dir, stdio: "pipe" });

  for (const extension of extensions) {
    const extensionDir = join(dir, extension.path);
    mkdirSync(extensionDir, { recursive: true });
    if (extension.spec !== undefined) {
      writeFileSync(
        join(extensionDir, extension.specFile ?? "spec.yaml"),
        extension.spec,
      );
    }
    for (const [name, content] of Object.entries(extension.extraFiles ?? {})) {
      writeFileSync(join(extensionDir, name), content);
    }
  }

  execSync("git add -A && git commit -m init", { cwd: dir, stdio: "pipe" });
  return dir;
}

function spec(kind: string, name: string, extra = ""): string {
  return `schemaVersion: "1"\nkind: ${kind}\nname: ${name}\n${extra}`;
}

// --- discoverSandboxExtensions ---

describe("discoverSandboxExtensions", () => {
  it("finds extensions under both prefixes and fixes the kind from the prefix", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "features/github-cli", spec: spec("mixin", "github-cli") },
    ]);
    try {
      const { discovered, warnings } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => [d.path, d.kind, d.specFile]),
        [
          ["features/github-cli", "mixin", "spec.yaml"],
          ["tools/openclaw", "sandbox", "spec.yaml"],
        ],
      );
      assert.deepEqual(warnings, []);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("accepts spec.json as well as spec.yaml", () => {
    const dir = makeKitRepo([
      {
        path: "tools/dsh",
        specFile: "spec.json",
        spec: '{"kind":"sandbox","name":"dsh"}',
      },
    ]);
    try {
      const { discovered } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => d.specFile),
        ["spec.json"],
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("ignores directories with no spec document", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "tools/docs", extraFiles: { "README.md": "not an extension" } },
    ]);
    try {
      const { discovered } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => d.path),
        ["tools/openclaw"],
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("skips hidden directories", () => {
    const dir = makeKitRepo([
      { path: "tools/visible", spec: spec("sandbox", "visible") },
      { path: "tools/.staging", spec: spec("sandbox", ".staging") },
    ]);
    try {
      const { discovered } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => d.path),
        ["tools/visible"],
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("returns nothing for a repository laid out some other way", () => {
    const dir = makeKitRepo([
      { path: "extensions/openclaw", spec: spec("sandbox", "openclaw") },
    ]);
    try {
      const { discovered } = discoverSandboxExtensions(dir);
      assert.deepEqual(discovered, []);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  // A spec outside the two published prefixes is still visible to
  // `enclave add`, where two extensions sharing a name is a hard error — so
  // the published --name command can fail on a repository we published
  // nothing wrong from.
  it("warns about spec documents outside the published prefixes", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "experimental/openclaw", spec: spec("sandbox", "openclaw") },
    ]);
    try {
      const { discovered, warnings } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => d.path),
        ["tools/openclaw"],
      );
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /experimental\/openclaw\/spec\.yaml/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  // A spec one level deeper starts with a published prefix but is published by
  // nothing, so a prefix test would let it through — it reproduces the exact
  // duplicate-name hazard the warning exists to catch.
  it("warns about a spec nested below a published prefix", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "tools/kit/openclaw", spec: spec("sandbox", "openclaw") },
    ]);
    try {
      const { discovered, warnings } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => d.path),
        ["tools/openclaw"],
      );
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /tools\/kit\/openclaw\/spec\.yaml/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("warns about a spec at the repository root", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: ".", spec: spec("sandbox", "root") },
    ]);
    try {
      const { warnings } = discoverSandboxExtensions(dir);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /spec\.yaml/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  // Discovery skips it, so nothing publishes it — but `enclave add` still
  // sees it, which is what the warning is for.
  it("warns about a spec in a hidden directory under a prefix", () => {
    const dir = makeKitRepo([
      { path: "tools/visible", spec: spec("sandbox", "visible") },
      { path: "tools/.staging", spec: spec("sandbox", ".staging") },
    ]);
    try {
      const { discovered, warnings } = discoverSandboxExtensions(dir);
      assert.deepEqual(
        discovered.map((d) => d.path),
        ["tools/visible"],
      );
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /tools\/\.staging\/spec\.yaml/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("does not warn when every spec sits under a published prefix", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "features/github-cli", spec: spec("mixin", "github-cli") },
    ]);
    try {
      assert.deepEqual(discoverSandboxExtensions(dir).warnings, []);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("maps the two prefixes to the two kinds", () => {
    assert.deepEqual(KIND_DIRS, { tools: "sandbox", features: "mixin" });
  });
});

// --- fetchSandboxExtensionMetadata ---

describe("fetchSandboxExtensionMetadata", () => {
  function discovered(
    path: string,
    kind: "sandbox" | "mixin",
    specFile = "spec.yaml",
  ): DiscoveredExtension {
    return { path, kind, specFile };
  }

  it("publishes displayName as the title and the spec name as the identity", () => {
    const dir = makeKitRepo([
      {
        path: "tools/dsh",
        spec: spec(
          "sandbox",
          "dsh",
          "displayName: DeepSeek Harness\ndescription: An agent\n",
        ),
      },
    ]);
    try {
      const metadata = fetchSandboxExtensionMetadata(
        dir,
        discovered("tools/dsh", "sandbox"),
      );
      assert.equal(metadata.name, "DeepSeek Harness");
      assert.equal(metadata.extensionName, "dsh");
      assert.equal(metadata.description, "An agent");
      assert.equal(metadata.kind, "sandbox");
      assert.match(metadata.contentHash, /^[0-9a-f]{12}$/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("falls back to the spec name when there is no displayName", () => {
    const dir = makeKitRepo([
      { path: "features/gh", spec: spec("mixin", "gh") },
    ]);
    try {
      const metadata = fetchSandboxExtensionMetadata(
        dir,
        discovered("features/gh", "mixin"),
      );
      assert.equal(metadata.name, "gh");
      assert.equal(metadata.extensionName, "gh");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("hashes the extension directory, not the repository", () => {
    const dir = makeKitRepo([
      {
        path: "tools/a",
        spec: spec("sandbox", "a"),
        extraFiles: { "install.sh": "echo one" },
      },
      {
        path: "tools/b",
        spec: spec("sandbox", "b"),
        extraFiles: { "install.sh": "echo two" },
      },
    ]);
    try {
      const a = fetchSandboxExtensionMetadata(
        dir,
        discovered("tools/a", "sandbox"),
      );
      const b = fetchSandboxExtensionMetadata(
        dir,
        discovered("tools/b", "sandbox"),
      );
      assert.notEqual(a.contentHash, b.contentHash);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("rejects a kind that contradicts its directory", () => {
    const dir = makeKitRepo([{ path: "tools/gh", spec: spec("mixin", "gh") }]);
    try {
      assert.throws(
        () =>
          fetchSandboxExtensionMetadata(dir, discovered("tools/gh", "sandbox")),
        /declares kind "mixin" but sits under a "sandbox" directory/,
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("rejects an unknown kind", () => {
    const dir = makeKitRepo([{ path: "tools/gh", spec: spec("plugin", "gh") }]);
    try {
      assert.throws(
        () =>
          fetchSandboxExtensionMetadata(dir, discovered("tools/gh", "sandbox")),
        /declares no valid kind/,
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  // Enclave's own rule, and the reason the last path segment is usable as the
  // `--name` argument the published command carries.
  it("rejects a spec name that disagrees with its directory", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "claw") },
    ]);
    try {
      assert.throws(
        () =>
          fetchSandboxExtensionMetadata(
            dir,
            discovered("tools/openclaw", "sandbox"),
          ),
        /declares name "claw" but sits in directory "openclaw"/,
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("reports a malformed spec rather than throwing a parser error", () => {
    const dir = makeKitRepo([{ path: "tools/gh", spec: "kind: [unclosed\n" }]);
    try {
      assert.throws(
        () =>
          fetchSandboxExtensionMetadata(dir, discovered("tools/gh", "sandbox")),
        /could not parse tools\/gh\/spec\.yaml/,
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("refuses a path escaping the cloned repository", () => {
    const dir = makeKitRepo([
      { path: "tools/gh", spec: spec("sandbox", "gh") },
    ]);
    try {
      assert.throws(
        () =>
          fetchSandboxExtensionMetadata(
            dir,
            discovered("tools/../../elsewhere", "sandbox"),
          ),
        /escapes the cloned repository|Failed to check out/,
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

// --- enrichSandboxExtensions ---

describe("enrichSandboxExtensions", () => {
  // One approval, one clone, several published entries: all of them carry
  // the commit that clone was taken at, which is the commit each was hashed at.
  it("gives every extension from one repository the clone's commit", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "features/github-cli", spec: spec("mixin", "github-cli") },
    ]);
    try {
      const head = execSync("git rev-parse HEAD", { cwd: dir, stdio: "pipe" })
        .toString()
        .trim();
      const { sandboxTools, sandboxFeatures } = enrichSandboxExtensions([
        {
          sandboxExtensionId: "io.github.acme/kits",
          source: { url: `file://${dir}` },
          approvals: [],
        },
      ]);
      assert.equal(sandboxTools.length, 1);
      assert.equal(sandboxFeatures.length, 1);
      assert.equal(sandboxTools[0].source.commit, head);
      assert.equal(sandboxFeatures[0].source.commit, head);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("enrichSandboxExtensions — installConfigs", () => {
  it("carries a git approval's installConfigs onto every extension", () => {
    const dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "features/github-cli", spec: spec("mixin", "github-cli") },
    ]);
    try {
      const { sandboxTools, sandboxFeatures } = enrichSandboxExtensions([
        {
          sandboxExtensionId: "io.github.acme/kits",
          source: { url: `file://${dir}` },
          approvals: [
            {
              organizationId: "acme",
              date: "2026-09-09",
              configHash: "h",
              installConfigs: [{ tool: "enclave" }],
            },
          ],
        },
      ]);
      for (const entry of [...sandboxTools, ...sandboxFeatures]) {
        assert.deepEqual(entry.approvals[0].installConfigs, [
          { tool: "enclave" },
        ]);
      }
      assert.equal(sandboxTools.length + sandboxFeatures.length, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// --- enrichSandboxExtensions latestCommit and latestHash ---

describe("enrichSandboxExtensions latest", () => {
  // Three extensions tagged v1.0.0. Then the default branch moves on:
  // features/github-cli gains a file, tools/gone is deleted, and
  // tools/openclaw is left alone.
  let dir: string;
  let url: string;
  let tagged: string;
  let tip: string;

  const git = (command: string) =>
    execSync(`git ${command}`, { cwd: dir, stdio: "pipe" }).toString().trim();

  before(() => {
    dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "tools/gone", spec: spec("sandbox", "gone") },
      { path: "features/github-cli", spec: spec("mixin", "github-cli") },
    ]);
    url = `file://${dir}`;
    tagged = git("rev-parse HEAD");
    git("tag v1.0.0");
    writeFileSync(join(dir, "features", "github-cli", "install.sh"), "gh\n");
    rmSync(join(dir, "tools", "gone"), { recursive: true });
    git("add -A");
    git("commit -m moved");
    tip = git("rev-parse HEAD");
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function enrich(ref?: string, withLookup = true): SandboxExtensionEntry[] {
    const source: { url: string; ref?: string } = { url };
    if (ref !== undefined) source.ref = ref;
    const { sandboxTools, sandboxFeatures } = enrichSandboxExtensions(
      [{ sandboxExtensionId: "io.github.acme/kits", source, approvals: [] }],
      withLookup ? remoteBranchesLookup() : undefined,
    );
    return [...sandboxTools, ...sandboxFeatures];
  }

  function byPath(entries: SandboxExtensionEntry[], path: string) {
    const found = entries.find((e) => e.source.path === path);
    assert.ok(found, `${path} was not published`);
    return found;
  }

  it("compares each pinned extension's own directory, not the repository", () => {
    const entries = enrich("v1.0.0");

    const openclaw = byPath(entries, "tools/openclaw");
    assert.equal(openclaw.source.commit, tagged);
    assert.equal(openclaw.latestCommit, tip);
    assert.equal(openclaw.latestHash, openclaw.contentHash);

    const githubCli = byPath(entries, "features/github-cli");
    assert.equal(githubCli.latestCommit, tip);
    assert.notEqual(githubCli.latestHash, githubCli.contentHash);
    assert.equal(
      githubCli.latestHash,
      computeContentHash(join(dir, "features", "github-cli")),
    );
  });

  // Still published, since that is what the approval covered at v1.0.0.
  // There is just nothing on the default branch to compare it with.
  it("keeps an extension the default branch no longer has, without latest", () => {
    const gone = byPath(enrich("v1.0.0"), "tools/gone");
    assert.equal(gone.source.commit, tagged);
    assert.equal(gone.latestCommit, undefined);
    assert.equal(gone.latestHash, undefined);
  });

  it("gives an approval with no ref its resolved values", () => {
    const entries = enrich();
    assert.equal(entries.length, 2);
    for (const entry of entries) {
      assert.equal(entry.latestCommit, tip);
      assert.equal(entry.latestHash, entry.contentHash);
    }
  });

  it("leaves latest unset when no lookup is given", () => {
    for (const entry of enrich("v1.0.0", false)) {
      assert.equal(entry.latestCommit, undefined);
      assert.equal(entry.latestHash, undefined);
    }
  });
});

// --- enrichSandboxExtensions pinned ---

describe("enrichSandboxExtensions pinned", () => {
  let dir: string;
  let url: string;

  before(() => {
    dir = makeKitRepo([
      { path: "tools/openclaw", spec: spec("sandbox", "openclaw") },
      { path: "features/github-cli", spec: spec("mixin", "github-cli") },
    ]);
    url = `file://${dir}`;
    execSync("git tag v1.0.0", { cwd: dir, stdio: "pipe" });
    execSync("git branch develop", { cwd: dir, stdio: "pipe" });
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function enrich(
    ref: string,
    lookup: RemoteBranchesLookup = remoteBranchesLookup(),
  ): SandboxExtensionEntry[] {
    const { sandboxTools, sandboxFeatures } = enrichSandboxExtensions(
      [
        {
          sandboxExtensionId: "io.github.acme/kits",
          source: { url, ref },
          approvals: [],
        },
      ],
      lookup,
    );
    return [...sandboxTools, ...sandboxFeatures];
  }

  it("says every extension of a repository approved at a tag is pinned", () => {
    assert.deepEqual(
      enrich("v1.0.0").map((e) => [e.source.path, e.source.pinned]),
      [
        ["tools/openclaw", true],
        ["features/github-cli", true],
      ],
    );
  });

  it("says every extension of a repository approved at a branch is not pinned", () => {
    assert.deepEqual(
      enrich("develop").map((e) => e.source.pinned),
      [false, false],
    );
  });

  // Without the branches, v1.0.0 could be either. The extensions are still
  // what was approved, so only the classification goes.
  it("leaves pinned out for a named ref when the branches can't be listed", () => {
    const entries = enrich("v1.0.0", () => {
      throw new Error("the remote can't be listed");
    });
    assert.equal(entries.length, 2);
    for (const entry of entries) assert.equal(entry.source.pinned, undefined);
  });
});
