import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  parseSkillFrontmatter,
  computeContentHash,
  isGlobPattern,
  discoverSkillPaths,
  resolveSkillPaths,
  expandSkillEntry,
  skillCloneKey,
  fetchSkillMetadata,
  enrichSkillMetadata,
} from "./skill-source.js";
import { remoteBranchesLookup } from "./git-source.js";
import type { SkillEntry } from "./consolidate.js";

// --- parseSkillFrontmatter ---

describe("parseSkillFrontmatter", () => {
  it("extracts name and description from single-line frontmatter", () => {
    const content = `---
name: my-skill
description: A skill that does something useful.
---

# My Skill
Instructions here.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "my-skill");
    assert.equal(result.description, "A skill that does something useful.");
  });

  it("extracts multi-line description with > syntax", () => {
    const content = `---
name: complex-skill
description: >
  A skill that does
  something across
  multiple lines.
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "complex-skill");
    // YAML > (folded, clip) keeps a trailing newline
    assert.equal(
      result.description,
      "A skill that does something across multiple lines.\n",
    );
  });

  it("returns empty strings when frontmatter is missing", () => {
    const content = "# No frontmatter\nJust markdown.";
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "");
    assert.equal(result.description, "");
  });

  it("returns empty strings when fields are missing", () => {
    const content = `---
other: value
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "");
    assert.equal(result.description, "");
  });

  it("handles name without description", () => {
    const content = `---
name: name-only
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "name-only");
    assert.equal(result.description, "");
  });

  it("extracts multi-line description with >- syntax", () => {
    const content = `---
name: folded-strip
description: >-
  A skill that does
  something across
  multiple lines.
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "folded-strip");
    assert.equal(
      result.description,
      "A skill that does something across multiple lines.",
    );
  });

  it("extracts multi-line description with |- syntax", () => {
    const content = `---
name: literal-strip
description: |-
  Line one.
  Line two.
  Line three.
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "literal-strip");
    assert.equal(result.description, "Line one.\nLine two.\nLine three.");
  });

  // A SKILL.md comes from a source repository; gray-matter's default
  // javascript engine would run its frontmatter through eval.
  it("never evaluates JavaScript frontmatter", () => {
    const g = globalThis as { __frontmatterProbe?: boolean };
    delete g.__frontmatterProbe;
    for (const lang of ["js", "javascript", "JS", " js ", "js\r"]) {
      const content = `---${lang}
{ name: (globalThis.__frontmatterProbe = true, "probe"), description: "x" }
---

Body.`;
      assert.deepEqual(parseSkillFrontmatter(content), {
        name: "",
        description: "",
      });
    }
    assert.equal(g.__frontmatterProbe, undefined);
  });

  it("reads frontmatter that names YAML explicitly", () => {
    const content = `---yaml
name: explicit
description: Named YAML.
---

Body.`;
    assert.deepEqual(parseSkillFrontmatter(content), {
      name: "explicit",
      description: "Named YAML.",
    });
  });

  it("handles description with special characters and markdown", () => {
    const content = `---
name: special-chars
description: >-
  **TRIGGER: about to populate \`AskUserQuestion\` options.**
  Use "quotes" and 'single quotes' and em-dashes — freely.
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "special-chars");
    assert.ok(result.description.includes("**TRIGGER:"));
    assert.ok(result.description.includes("`AskUserQuestion`"));
    assert.ok(result.description.includes("—"));
  });

  it("handles quoted description values", () => {
    const content = `---
name: quoted
description: "A description with: colons and # hashes"
---

Body.`;
    const result = parseSkillFrontmatter(content);
    assert.equal(result.name, "quoted");
    assert.equal(result.description, "A description with: colons and # hashes");
  });
});

// --- computeContentHash ---

describe("computeContentHash", () => {
  function makeTmpSkill(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "skill-test-"));
    for (const [name, content] of Object.entries(files)) {
      const filePath = join(dir, name);
      mkdirSync(join(filePath, ".."), { recursive: true });
      writeFileSync(filePath, content);
    }
    return dir;
  }

  it("produces a deterministic hash", () => {
    const dir = makeTmpSkill({ "SKILL.md": "# Skill\nContent." });
    try {
      const hash1 = computeContentHash(dir);
      const hash2 = computeContentHash(dir);
      assert.equal(hash1, hash2);
      assert.equal(hash1.length, 12);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("changes when file content changes", () => {
    const dir1 = makeTmpSkill({ "SKILL.md": "Version 1" });
    const dir2 = makeTmpSkill({ "SKILL.md": "Version 2" });
    try {
      const hash1 = computeContentHash(dir1);
      const hash2 = computeContentHash(dir2);
      assert.notEqual(hash1, hash2);
    } finally {
      rmSync(dir1, { recursive: true });
      rmSync(dir2, { recursive: true });
    }
  });

  it("changes when a file is added", () => {
    const dir1 = makeTmpSkill({ "SKILL.md": "Content" });
    const dir2 = makeTmpSkill({
      "SKILL.md": "Content",
      "scripts/helper.py": "print('hi')",
    });
    try {
      const hash1 = computeContentHash(dir1);
      const hash2 = computeContentHash(dir2);
      assert.notEqual(hash1, hash2);
    } finally {
      rmSync(dir1, { recursive: true });
      rmSync(dir2, { recursive: true });
    }
  });

  it("ignores hidden files", () => {
    const dir1 = makeTmpSkill({ "SKILL.md": "Content" });
    const dir2 = makeTmpSkill({
      "SKILL.md": "Content",
      ".hidden": "secret",
    });
    try {
      const hash1 = computeContentHash(dir1);
      const hash2 = computeContentHash(dir2);
      assert.equal(hash1, hash2);
    } finally {
      rmSync(dir1, { recursive: true });
      rmSync(dir2, { recursive: true });
    }
  });
});

// --- isGlobPattern ---

describe("isGlobPattern", () => {
  it('recognizes "*" as a glob', () => {
    assert.equal(isGlobPattern("*"), true);
  });

  it('recognizes "skills/*" as a glob', () => {
    assert.equal(isGlobPattern("skills/*"), true);
  });

  it('recognizes "a/b/c/*" as a glob', () => {
    assert.equal(isGlobPattern("a/b/c/*"), true);
  });

  it("does not treat normal paths as globs", () => {
    assert.equal(isGlobPattern("skills/foo"), false);
  });

  it("does not treat mid-path wildcards as globs", () => {
    assert.equal(isGlobPattern("*/foo"), false);
  });
});

// --- discoverSkillPaths ---

describe("discoverSkillPaths", () => {
  function makeGitRepoWithSkills(
    skills: string[],
    nonSkills: string[] = [],
  ): string {
    const dir = mkdtempSync(join(tmpdir(), "discover-test-"));
    execSync("git init", { cwd: dir, stdio: "pipe" });
    execSync('git config user.email "test@test.com"', {
      cwd: dir,
      stdio: "pipe",
    });
    execSync('git config user.name "Test"', { cwd: dir, stdio: "pipe" });

    // Create skill folders with SKILL.md
    for (const skill of skills) {
      const skillDir = join(dir, skill);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, "SKILL.md"),
        `---\nname: ${skill.split("/").pop()}\n---\nContent`,
      );
    }

    // Create non-skill folders (no SKILL.md)
    for (const ns of nonSkills) {
      const nsDir = join(dir, ns);
      mkdirSync(nsDir, { recursive: true });
      writeFileSync(join(nsDir, "README.md"), "Not a skill");
    }

    execSync("git add -A && git commit -m init", { cwd: dir, stdio: "pipe" });
    return dir;
  }

  it("discovers skill folders under a prefix", () => {
    const dir = makeGitRepoWithSkills(
      ["skills/alpha", "skills/beta"],
      ["skills/not-a-skill"],
    );
    try {
      const paths = discoverSkillPaths(dir, "skills/*");
      assert.deepEqual(paths, ["skills/alpha", "skills/beta"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("discovers skill folders at repo root with *", () => {
    const dir = makeGitRepoWithSkills(["alpha", "beta"], ["gamma"]);
    try {
      const paths = discoverSkillPaths(dir, "*");
      assert.deepEqual(paths, ["alpha", "beta"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("returns empty array when no skills found", () => {
    const dir = makeGitRepoWithSkills([], ["skills/not-a-skill"]);
    try {
      const paths = discoverSkillPaths(dir, "skills/*");
      assert.deepEqual(paths, []);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("skips hidden directories", () => {
    const dir = makeGitRepoWithSkills(["skills/visible", "skills/.hidden"]);
    try {
      const paths = discoverSkillPaths(dir, "skills/*");
      assert.deepEqual(paths, ["skills/visible"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("returns sorted results", () => {
    const dir = makeGitRepoWithSkills([
      "skills/zeta",
      "skills/alpha",
      "skills/mu",
    ]);
    try {
      const paths = discoverSkillPaths(dir, "skills/*");
      assert.deepEqual(paths, ["skills/alpha", "skills/mu", "skills/zeta"]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

// --- resolveSkillPaths ---

describe("resolveSkillPaths", () => {
  function setup(
    sourceUrl: string,
    skills: string[],
    nonSkills: string[] = [],
    ref?: string,
  ): { tmpDir: string } {
    const tmpDir = mkdtempSync(join(tmpdir(), "resolve-test-"));
    const cloneDir = join(tmpDir, `skill-${skillCloneKey(sourceUrl, ref)}`);
    mkdirSync(cloneDir, { recursive: true });
    execSync("git init", { cwd: cloneDir, stdio: "pipe" });
    execSync('git config user.email "test@test.com"', {
      cwd: cloneDir,
      stdio: "pipe",
    });
    execSync('git config user.name "Test"', {
      cwd: cloneDir,
      stdio: "pipe",
    });

    for (const skill of skills) {
      const skillDir = join(cloneDir, skill);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, "SKILL.md"),
        `---\nname: ${skill.split("/").pop()}\n---\nContent`,
      );
    }
    for (const ns of nonSkills) {
      const nsDir = join(cloneDir, ns);
      mkdirSync(nsDir, { recursive: true });
      writeFileSync(join(nsDir, "README.md"), "Not a skill");
    }

    execSync("git add -A && git commit -m init", {
      cwd: cloneDir,
      stdio: "pipe",
    });
    return { tmpDir };
  }

  it("expands a single glob string", () => {
    const url = "https://example.test/resolve-single-glob.git";
    const { tmpDir } = setup(url, ["skills/alpha", "skills/beta"]);
    try {
      const { resolved, warnings } = resolveSkillPaths(url, "skills/*", tmpDir);
      assert.deepEqual(resolved, ["skills/alpha", "skills/beta"]);
      assert.deepEqual(warnings, []);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("expands glob in an array", () => {
    const url = "https://example.test/resolve-array-glob.git";
    const { tmpDir } = setup(url, [
      "engineering/a",
      "engineering/b",
      "productivity/c",
    ]);
    try {
      const { resolved, warnings } = resolveSkillPaths(
        url,
        ["engineering/*", "productivity/*"],
        tmpDir,
      );
      assert.deepEqual(resolved, [
        "engineering/a",
        "engineering/b",
        "productivity/c",
      ]);
      assert.deepEqual(warnings, []);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("returns literal paths as-is without cloning", () => {
    const url = "https://example.test/resolve-literals.git";
    const tmpDir = mkdtempSync(join(tmpdir(), "resolve-noglob-"));
    try {
      const { resolved, warnings } = resolveSkillPaths(
        url,
        ["skills/foo", "skills/bar"],
        tmpDir,
      );
      assert.deepEqual(resolved, ["skills/foo", "skills/bar"]);
      assert.deepEqual(warnings, []);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("returns a single literal string as-is", () => {
    const url = "https://example.test/resolve-single-literal.git";
    const tmpDir = mkdtempSync(join(tmpdir(), "resolve-lit-"));
    try {
      const { resolved, warnings } = resolveSkillPaths(
        url,
        "skills/foo",
        tmpDir,
      );
      assert.deepEqual(resolved, ["skills/foo"]);
      assert.deepEqual(warnings, []);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("mixes globs and literal paths", () => {
    const url = "https://example.test/resolve-mixed.git";
    const { tmpDir } = setup(url, ["engineering/a", "engineering/b"]);
    try {
      const { resolved, warnings } = resolveSkillPaths(
        url,
        ["engineering/*", "misc/keep"],
        tmpDir,
      );
      assert.deepEqual(resolved, [
        "engineering/a",
        "engineering/b",
        "misc/keep",
      ]);
      assert.deepEqual(warnings, []);
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("warns when a glob matches nothing", () => {
    const url = "https://example.test/resolve-empty-glob.git";
    const { tmpDir } = setup(url, ["engineering/a"]);
    try {
      const { resolved, warnings } = resolveSkillPaths(
        url,
        ["engineering/*", "empty/*"],
        tmpDir,
      );
      assert.deepEqual(resolved, ["engineering/a"]);
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0].includes("empty/*"));
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("deduplicates and warns", () => {
    const url = "https://example.test/resolve-dedup.git";
    const { tmpDir } = setup(url, ["skills/alpha", "skills/beta"]);
    try {
      const { resolved, warnings } = resolveSkillPaths(
        url,
        ["skills/*", "skills/alpha"],
        tmpDir,
      );
      assert.deepEqual(resolved, ["skills/alpha", "skills/beta"]);
      assert.ok(warnings.some((w) => w.includes("duplicate")));
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });
});

// --- expandSkillEntry ---

describe("expandSkillEntry", () => {
  /**
   * Sets up a tmpDir containing a pre-populated clone directory at the path
   * `expandSkillEntry` will compute from `sourceUrl`. This lets us exercise
   * the glob/array logic without an actual `git clone`.
   */
  function setup(
    sourceUrl: string,
    skills: string[],
    nonSkills: string[] = [],
    ref?: string,
    existingTmpDir?: string,
  ): { tmpDir: string } {
    const tmpDir =
      existingTmpDir ?? mkdtempSync(join(tmpdir(), "expand-test-"));
    const cloneDir = join(tmpDir, `skill-${skillCloneKey(sourceUrl, ref)}`);
    mkdirSync(cloneDir, { recursive: true });
    execSync("git init", { cwd: cloneDir, stdio: "pipe" });
    execSync('git config user.email "test@test.com"', {
      cwd: cloneDir,
      stdio: "pipe",
    });
    execSync('git config user.name "Test"', {
      cwd: cloneDir,
      stdio: "pipe",
    });

    for (const skill of skills) {
      const skillDir = join(cloneDir, skill);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, "SKILL.md"),
        `---\nname: ${skill.split("/").pop()}\n---\nContent`,
      );
    }
    for (const ns of nonSkills) {
      const nsDir = join(cloneDir, ns);
      mkdirSync(nsDir, { recursive: true });
      writeFileSync(join(nsDir, "README.md"), "Not a skill");
    }

    execSync("git add -A && git commit -m init", {
      cwd: cloneDir,
      stdio: "pipe",
    });
    return { tmpDir };
  }

  function makeEntry(
    sourceUrl: string,
    path: string | string[] | undefined,
    skillId = "io.example",
    ref?: string,
  ): SkillEntry {
    const source: SkillEntry["source"] = { url: sourceUrl, path };
    if (ref !== undefined) source.ref = ref;
    return {
      skillId,
      name: "",
      description: "",
      source,
      contentHash: "",
      approvals: [],
    };
  }

  it("expands a single glob in an array", () => {
    const url = "https://example.test/single-glob.git";
    const { tmpDir } = setup(url, ["skills/alpha", "skills/beta"]);
    try {
      const result = expandSkillEntry(makeEntry(url, ["skills/*"]), tmpDir);
      assert.deepEqual(
        result.map((e) => e.skillId),
        ["io.example/alpha", "io.example/beta"],
      );
      assert.deepEqual(
        result.map((e) => e.source.path),
        ["skills/alpha", "skills/beta"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("expands multiple globs in an array", () => {
    const url = "https://example.test/multi-glob.git";
    const { tmpDir } = setup(url, [
      "engineering/a",
      "engineering/b",
      "productivity/c",
      "productivity/d",
    ]);
    try {
      const result = expandSkillEntry(
        makeEntry(url, ["engineering/*", "productivity/*"]),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.skillId),
        ["io.example/a", "io.example/b", "io.example/c", "io.example/d"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("mixes globs and literal paths in an array", () => {
    const url = "https://example.test/mixed.git";
    const { tmpDir } = setup(url, [
      "engineering/a",
      "engineering/b",
      "productivity/keep",
      "productivity/skip",
    ]);
    try {
      const result = expandSkillEntry(
        makeEntry(url, ["engineering/*", "productivity/keep"]),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.skillId),
        ["io.example/a", "io.example/b", "io.example/keep"],
      );
      assert.deepEqual(
        result.map((e) => e.source.path),
        ["engineering/a", "engineering/b", "productivity/keep"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("deduplicates when a glob result overlaps with a literal path", () => {
    const url = "https://example.test/dedup.git";
    const { tmpDir } = setup(url, ["skills/alpha", "skills/beta"]);
    try {
      const result = expandSkillEntry(
        makeEntry(url, ["skills/*", "skills/alpha"]),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.skillId),
        ["io.example/alpha", "io.example/beta"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("continues when one glob in an array matches nothing", () => {
    const url = "https://example.test/partial-match.git";
    const { tmpDir } = setup(url, ["engineering/a"]);
    try {
      const result = expandSkillEntry(
        makeEntry(url, ["engineering/*", "productivity/*"]),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.skillId),
        ["io.example/a"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("does not require a clone when the array has no globs", () => {
    const url = "https://example.test/no-glob.git";
    // No setup() call — the clone dir does not exist. Since there are no
    // globs, expandSkillEntry must not attempt to clone.
    const tmpDir = mkdtempSync(join(tmpdir(), "expand-noglob-"));
    try {
      const result = expandSkillEntry(
        makeEntry(url, ["skills/foo", "skills/bar"]),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.skillId),
        ["io.example/foo", "io.example/bar"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("returns the entry unchanged when path is a literal string", () => {
    const entry = makeEntry(
      "https://example.test/literal.git",
      "skills/foo",
      "io.example/foo",
    );
    const tmpDir = mkdtempSync(join(tmpdir(), "expand-literal-"));
    try {
      const result = expandSkillEntry(entry, tmpDir);
      assert.equal(result.length, 1);
      assert.equal(result[0].skillId, "io.example/foo");
      assert.equal(result[0].source.path, "skills/foo");
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("preserves source.ref on every entry a glob expands into", () => {
    const url = "https://example.test/ref-preserved.git";
    const { tmpDir } = setup(
      url,
      ["skills/alpha", "skills/beta"],
      [],
      "v1.0.0",
    );
    try {
      const result = expandSkillEntry(
        makeEntry(url, "skills/*", "io.example", "v1.0.0"),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.source.ref),
        ["v1.0.0", "v1.0.0"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });

  it("expands a glob against the pinned ref, not the default branch", () => {
    const url = "https://example.test/ref-glob.git";
    // Two distinct pre-populated clones, keyed by skillCloneKey: one at no
    // ref (the "default branch" clone) with one set of skill folders, one
    // at "v2.0.0" with a different set — proving expandSkillEntry discovers
    // against the ref-specific clone, not whichever one happens to exist.
    const { tmpDir } = setup(url, ["skills/on-default"]);
    setup(url, ["skills/on-v2"], [], "v2.0.0", tmpDir);
    try {
      const result = expandSkillEntry(
        makeEntry(url, "skills/*", "io.example", "v2.0.0"),
        tmpDir,
      );
      assert.deepEqual(
        result.map((e) => e.source.path),
        ["skills/on-v2"],
      );
    } finally {
      rmSync(tmpDir, { recursive: true });
    }
  });
});

// --- skillCloneKey ---

describe("skillCloneKey", () => {
  it("produces different keys for different refs of the same repo", () => {
    const a = skillCloneKey("https://example.test/repo.git", "v1.0.0");
    const b = skillCloneKey("https://example.test/repo.git", "v2.0.0");
    assert.notEqual(a, b);
  });

  it("produces different keys for different repos with the same ref", () => {
    const a = skillCloneKey("https://example.test/repo-a.git", "v1.0.0");
    const b = skillCloneKey("https://example.test/repo-b.git", "v1.0.0");
    assert.notEqual(a, b);
  });

  it("produces the same key when ref is omitted vs explicitly undefined", () => {
    const a = skillCloneKey("https://example.test/repo.git");
    const b = skillCloneKey("https://example.test/repo.git", undefined);
    assert.equal(a, b);
  });
});

// --- Source repository helpers for the fetchSkillMetadata tests ---

function initSourceRepo(sourceDir: string): void {
  execSync("git init -b main", { cwd: sourceDir, stdio: "pipe" });
  execSync('git config user.email "test@test.com"', {
    cwd: sourceDir,
    stdio: "pipe",
  });
  execSync('git config user.name "Test"', {
    cwd: sourceDir,
    stdio: "pipe",
  });
}

function commitAll(sourceDir: string, message: string): string {
  execSync(`git add -A && git commit -m ${message}`, {
    cwd: sourceDir,
    stdio: "pipe",
  });
  return execSync("git rev-parse HEAD", { cwd: sourceDir, stdio: "pipe" })
    .toString()
    .trim();
}

function writeSkill(sourceDir: string, path: string, name: string): void {
  mkdirSync(join(sourceDir, path), { recursive: true });
  writeFileSync(
    join(sourceDir, path, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${name}.\n---\n`,
  );
}

// --- fetchSkillMetadata with ref ---

describe("fetchSkillMetadata with ref", () => {
  it("checks out the pinned ref instead of the default branch", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-ref-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-ref-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "on-main");
      commitAll(sourceDir, "main");

      execSync("git checkout -b v1.0.0", { cwd: sourceDir, stdio: "pipe" });
      writeSkill(sourceDir, ".", "on-v1");
      commitAll(sourceDir, "v1");
      execSync("git checkout main", { cwd: sourceDir, stdio: "pipe" });

      const metadata = fetchSkillMetadata(
        `file://${sourceDir}`,
        undefined,
        tmpDir,
        "v1.0.0",
      );
      assert.equal(metadata.name, "on-v1");
      assert.equal(metadata.description, "on-v1.");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });

  it("checks out a full commit SHA", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-sha-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-sha-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "pinned-commit");
      const sha = commitAll(sourceDir, "pinned");
      writeSkill(sourceDir, ".", "on-main");
      commitAll(sourceDir, "main");

      const metadata = fetchSkillMetadata(
        `file://${sourceDir}`,
        undefined,
        tmpDir,
        sha,
      );
      assert.equal(metadata.name, "pinned-commit");
      assert.equal(metadata.description, "pinned-commit.");
      assert.equal(metadata.commit, sha);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });

  // The SHA is fetched after the default branch is cloned. If a failed fetch
  // left that clone behind, the first path would fail but the second would
  // reuse it, and be published under the SHA with the default branch's hash
  // and commit, and no warning.
  it("fails every path at a commit SHA that can't be checked out", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-bad-sha-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-bad-sha-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, "skills/a", "a");
      writeSkill(sourceDir, "skills/b", "b");
      commitAll(sourceDir, "main");

      const url = `file://${sourceDir}`;
      const missing = "0".repeat(40);
      assert.throws(
        () => fetchSkillMetadata(url, "skills/a", tmpDir, missing),
        /Failed to check out ref/,
      );
      assert.throws(
        () => fetchSkillMetadata(url, "skills/b", tmpDir, missing),
        /Failed to check out ref/,
      );
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });

  it("two refs of the same repo get independent clones", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-ref-cache-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-ref-cache-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "on-main");
      commitAll(sourceDir, "main");

      execSync("git checkout -b v1.0.0", { cwd: sourceDir, stdio: "pipe" });
      writeSkill(sourceDir, ".", "on-v1");
      commitAll(sourceDir, "v1");
      execSync("git checkout main", { cwd: sourceDir, stdio: "pipe" });

      const url = `file://${sourceDir}`;
      const onMain = fetchSkillMetadata(url, undefined, tmpDir, undefined);
      const onV1 = fetchSkillMetadata(url, undefined, tmpDir, "v1.0.0");
      assert.equal(onMain.name, "on-main");
      assert.equal(onV1.name, "on-v1");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });
});

// --- fetchSkillMetadata at the repository root ---

describe("fetchSkillMetadata at the repository root", () => {
  // A client fetching source.commit gets the full tree and hashes all of it,
  // so the published hash has to cover the same files — not just the
  // top-level ones a fresh sparse clone checks out.
  it("hashes the whole tree, including subdirectories", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-root-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-root-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "root");
      mkdirSync(join(sourceDir, "scripts"));
      writeFileSync(join(sourceDir, "scripts", "helper.py"), "print('hi')\n");
      commitAll(sourceDir, "root");

      const metadata = fetchSkillMetadata(
        `file://${sourceDir}`,
        undefined,
        tmpDir,
      );
      assert.equal(metadata.contentHash, computeContentHash(sourceDir));
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });

  // A root skill turns sparse checkout off in the clone every approval of
  // that repo shares, and `sparse-checkout add` refuses to run after that.
  it("still reads a path from the clone after a root skill", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-root-shared-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-root-shared-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "root");
      writeSkill(sourceDir, "skills/nested", "nested");
      commitAll(sourceDir, "both");

      const url = `file://${sourceDir}`;
      fetchSkillMetadata(url, undefined, tmpDir);
      const nested = fetchSkillMetadata(url, "skills/nested", tmpDir);
      assert.equal(nested.name, "nested");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });
});

// --- fetchSkillMetadata commit ---

describe("fetchSkillMetadata commit", () => {
  it("reports the default branch's commit when no ref is set", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-commit-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-commit-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "tracked");
      const head = commitAll(sourceDir, "main");

      const metadata = fetchSkillMetadata(
        `file://${sourceDir}`,
        undefined,
        tmpDir,
      );
      assert.equal(metadata.commit, head);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });

  it("reports the tagged commit for an annotated tag, not the tag object", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-commit-tag-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-commit-tag-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, ".", "tagged");
      const tagged = commitAll(sourceDir, "tagged");
      execSync('git tag -a v1.0.0 -m "v1.0.0"', {
        cwd: sourceDir,
        stdio: "pipe",
      });
      writeSkill(sourceDir, ".", "later");
      commitAll(sourceDir, "later");

      const metadata = fetchSkillMetadata(
        `file://${sourceDir}`,
        undefined,
        tmpDir,
        "v1.0.0",
      );
      assert.equal(metadata.name, "tagged");
      assert.equal(metadata.commit, tagged);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });

  // Several paths read from one clone all carry the commit that clone was
  // taken at, even if the source moves on between reads. That is correct:
  // each path was hashed at that commit. Resolving the commit per entry
  // against the remote would publish a commit the hash wasn't computed at.
  it("gives every path read from one clone the clone's commit", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "skill-commit-shared-test-"));
    const sourceDir = mkdtempSync(join(tmpdir(), "skill-commit-shared-src-"));
    try {
      initSourceRepo(sourceDir);
      writeSkill(sourceDir, "skills/a", "a");
      writeSkill(sourceDir, "skills/b", "b");
      const cloned = commitAll(sourceDir, "both");

      const url = `file://${sourceDir}`;
      const a = fetchSkillMetadata(url, "skills/a", tmpDir);

      writeSkill(sourceDir, "skills/b", "b-moved");
      commitAll(sourceDir, "moved");

      const b = fetchSkillMetadata(url, "skills/b", tmpDir);
      assert.equal(a.commit, cloned);
      assert.equal(b.commit, cloned);
      assert.equal(b.name, "b");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
      rmSync(sourceDir, { recursive: true, force: true });
    }
  });
});

// --- enrichSkillMetadata latestCommit and latestHash ---

describe("enrichSkillMetadata latest", () => {
  // One source serves every case. skills/a, skills/b and skills/c are tagged
  // v1.0.0 (annotated, so the pin resolves through a tag object), with a
  // develop branch at the same commit. Then main moves on: skills/b is
  // edited, skills/c deleted, and skills/a left alone.
  let sourceDir: string;
  let url: string;
  let tagged: string;
  let tip: string;

  before(() => {
    sourceDir = mkdtempSync(join(tmpdir(), "skill-latest-src-"));
    url = `file://${sourceDir}`;
    initSourceRepo(sourceDir);
    writeSkill(sourceDir, "skills/a", "a");
    writeSkill(sourceDir, "skills/b", "b");
    writeSkill(sourceDir, "skills/c", "c");
    tagged = commitAll(sourceDir, "v1");
    execSync('git tag -a v1.0.0 -m "v1.0.0"', {
      cwd: sourceDir,
      stdio: "pipe",
    });
    execSync("git branch develop", { cwd: sourceDir, stdio: "pipe" });
    writeSkill(sourceDir, "skills/b", "b-edited");
    rmSync(join(sourceDir, "skills/c"), { recursive: true });
    tip = commitAll(sourceDir, "moved");
  });

  after(() => {
    rmSync(sourceDir, { recursive: true, force: true });
  });

  function entry(path: string, ref?: string): SkillEntry {
    const source: SkillEntry["source"] = { url, path };
    if (ref !== undefined) source.ref = ref;
    return {
      skillId: `io.example/${path.split("/").pop()}`,
      name: "",
      description: "",
      source,
      contentHash: "",
      approvals: [],
    };
  }

  function enrichOne(e: SkillEntry): SkillEntry {
    const [enriched] = enrichSkillMetadata([e], remoteBranchesLookup());
    assert.ok(enriched, `${e.skillId} was not published`);
    return enriched;
  }

  // The repository's tip moved, so latestCommit differs from source.commit.
  // That says nothing about this skill: its own folder is what counts.
  it("keeps the hash of a pinned skill whose folder didn't change", () => {
    const a = enrichOne(entry("skills/a", "v1.0.0"));
    assert.equal(a.source.commit, tagged);
    assert.equal(a.latestCommit, tip);
    assert.equal(a.latestHash, a.contentHash);
  });

  it("publishes a different hash for a pinned skill whose folder changed", () => {
    const b = enrichOne(entry("skills/b", "v1.0.0"));
    assert.equal(b.latestCommit, tip);
    assert.notEqual(b.latestHash, b.contentHash);
    // The source's working tree is main's tip, so this is the default
    // branch's hash of the folder.
    assert.equal(b.latestHash, computeContentHash(join(sourceDir, "skills/b")));
  });

  // skills/b differs between develop and main, so a checkout of the default
  // branch would show up as a latestHash different from contentHash.
  it("gives a branch-tracking skill its resolved values, with no default-branch checkout", () => {
    const b = enrichOne(entry("skills/b", "develop"));
    assert.equal(b.source.commit, tagged);
    assert.equal(b.latestCommit, b.source.commit);
    assert.equal(b.latestHash, b.contentHash);
  });

  it("gives a skill with no ref its resolved values", () => {
    const a = enrichOne(entry("skills/a"));
    assert.equal(a.source.commit, tip);
    assert.equal(a.latestCommit, tip);
    assert.equal(a.latestHash, a.contentHash);
  });

  // What was approved is still what was approved. Only the comparison is
  // unknown, so the entry stays and the two fields go.
  it("keeps a pinned skill the default branch no longer has, without latest", () => {
    const c = enrichOne(entry("skills/c", "v1.0.0"));
    assert.equal(c.source.commit, tagged);
    assert.equal(c.latestCommit, undefined);
    assert.equal(c.latestHash, undefined);
  });

  it("leaves latest unset when no lookup is given", () => {
    const [a] = enrichSkillMetadata([entry("skills/a", "v1.0.0")]);
    assert.equal(a.latestCommit, undefined);
    assert.equal(a.latestHash, undefined);
  });
});

// --- enrichSkillMetadata pinned ---

describe("enrichSkillMetadata pinned", () => {
  let sourceDir: string;
  let url: string;
  let commit: string;
  let releaseTip: string;

  before(() => {
    sourceDir = mkdtempSync(join(tmpdir(), "skill-pinned-src-"));
    url = `file://${sourceDir}`;
    initSourceRepo(sourceDir);
    writeSkill(sourceDir, "skills/a", "a");
    writeSkill(sourceDir, "skills/b", "b");
    commit = commitAll(sourceDir, "v1");
    execSync("git tag v1.0.0", { cwd: sourceDir, stdio: "pipe" });
    execSync("git branch develop", { cwd: sourceDir, stdio: "pipe" });
    // release is a tag here and a branch one commit ahead of it.
    execSync("git tag release && git checkout -q -b release", {
      cwd: sourceDir,
      stdio: "pipe",
    });
    writeSkill(sourceDir, "skills/a", "a-on-release");
    releaseTip = commitAll(sourceDir, "release");
    execSync("git checkout -q main", { cwd: sourceDir, stdio: "pipe" });
  });

  after(() => {
    rmSync(sourceDir, { recursive: true, force: true });
  });

  const unlistable = () => {
    throw new Error("the remote can't be listed");
  };

  function entry(path: string, ref?: string): SkillEntry {
    const source: SkillEntry["source"] = { url, path };
    if (ref !== undefined) source.ref = ref;
    return {
      skillId: `io.example/${path.split("/").pop()}`,
      name: "",
      description: "",
      source,
      contentHash: "",
      approvals: [],
    };
  }

  it("says a skill approved at a tag is pinned", () => {
    const [a] = enrichSkillMetadata(
      [entry("skills/a", "v1.0.0")],
      remoteBranchesLookup(),
    );
    assert.equal(a.source.pinned, true);
  });

  it("says a skill approved at a branch is not pinned", () => {
    const [a] = enrichSkillMetadata(
      [entry("skills/a", "develop")],
      remoteBranchesLookup(),
    );
    assert.equal(a.source.pinned, false);
  });

  // A skill with no ref follows the default branch, which needs no branch
  // listing to know, so a remote that can't be listed doesn't change it.
  it("says a skill with no ref is not pinned, without listing branches", () => {
    const [a] = enrichSkillMetadata([entry("skills/a")], unlistable);
    assert.ok(a, "the skill was not published");
    assert.equal(a.source.pinned, false);
  });

  // A full SHA is a fixed point by its form alone. The failed lookup costs it
  // only the latest fields, as it does for any entry.
  it("says a skill approved at a commit SHA is pinned, without listing branches", () => {
    const [a] = enrichSkillMetadata([entry("skills/a", commit)], unlistable);
    assert.ok(a, "the skill was not published");
    assert.equal(a.source.pinned, true);
    assert.equal(a.latestHash, undefined);
  });

  // Without the branches, v1.0.0 could be either. The skill is still what was
  // approved, so only the classification goes.
  it("leaves pinned out for a named ref when the branches can't be listed", () => {
    const [a] = enrichSkillMetadata([entry("skills/a", "v1.0.0")], unlistable);
    assert.ok(a, "the skill was not published");
    assert.equal(a.source.pinned, undefined);
  });

  // Vendor validation passes no lookup and publishes nothing.
  it("leaves pinned out when no lookup is given", () => {
    const [a] = enrichSkillMetadata([entry("skills/a", "v1.0.0")]);
    assert.equal(a.source.pinned, undefined);
  });

  // git clone --branch looks in refs/heads/ before refs/tags/, so the branch is
  // what was checked out and hashed, and what the entry follows.
  it("says a skill approved at a name that is both a branch and a tag is not pinned", () => {
    const [a] = enrichSkillMetadata(
      [entry("skills/a", "release")],
      remoteBranchesLookup(),
    );
    assert.equal(a.source.commit, releaseTip);
    assert.equal(a.source.pinned, false);
  });

  it("says every skill a glob expands into is pinned", () => {
    const skills = enrichSkillMetadata(
      [entry("skills/*", "v1.0.0")],
      remoteBranchesLookup(),
    );
    assert.deepEqual(
      skills.map((s) => [s.source.path, s.source.pinned]),
      [
        ["skills/a", true],
        ["skills/b", true],
      ],
    );
  });
});
