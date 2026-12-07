import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SBX_BUILT_IN_AGENTS,
  dockerHubUrl,
  sbxMixinCommand,
  sbxRunCommand,
} from "./sbxCommand";
import type { DockerKit } from "./types";

const DIGEST =
  "sha256:bb486f6e1e1b382d1b9c9a2175fed4df5c391c0d81695528a43e9a4ed7309f94";

function kit(over: Partial<DockerKit> = {}): DockerKit {
  return {
    sandboxExtensionId: "io.docker/sbx/shell",
    format: "docker-kit-v3",
    kind: "workload",
    name: "Shell",
    extensionName: "shell",
    description: "",
    source: {
      image: "docker.io/sbx/shell",
      tag: "latest",
      digest: DIGEST,
      pinned: false,
    },
    contentHash: DIGEST,
    latestHash: DIGEST,
    approvals: [],
    ...over,
  };
}

describe("sbxRunCommand", () => {
  // Pinned to the digest consolidation resolved, never the tag: the tag can
  // move on to a build nobody approved.
  it("runs a workload by the approved digest", () => {
    assert.equal(sbxRunCommand(kit()), `sbx run docker.io/sbx/shell@${DIGEST}`);
  });

  // A mixin is added to an agent with --kit (ticket 03), never run alone.
  it("has no command for a mixin", () => {
    assert.equal(sbxRunCommand(kit({ kind: "mixin" })), undefined);
  });

  // Both values reach a shell through copy and paste.
  it("builds nothing from a digest that isn't a sha256 digest", () => {
    for (const digest of ["latest", "sha256:abc", `${DIGEST}; rm -rf ~`]) {
      assert.equal(
        sbxRunCommand(kit({ source: { ...kit().source, digest } })),
        undefined,
        digest,
      );
    }
  });

  it("builds nothing from an image outside Docker Hub or with odd characters", () => {
    for (const image of [
      "ghcr.io/acme/kit",
      "docker.io/sbx/shell;rm",
      "docker.io/sbx/shell:latest",
      "docker.io/sbx/$(x)",
    ]) {
      assert.equal(
        sbxRunCommand(kit({ source: { ...kit().source, image } })),
        undefined,
        image,
      );
    }
  });
});

describe("sbxMixinCommand", () => {
  function mixin(requires?: string[], over: Partial<DockerKit> = {}) {
    return kit({
      sandboxExtensionId: "io.docker/sbx/claude-sessions",
      kind: "mixin",
      extensionName: "claude-sessions",
      source: {
        image: "docker.io/sbx/claude-sessions",
        tag: "latest",
        digest: DIGEST,
        pinned: false,
      },
      ...(requires ? { requires } : {}),
      ...over,
    });
  }

  // Verified on the host: the agent goes first, the mixin after --kit, by
  // the approved digest.
  it("puts the built-in agent the mixin requires before --kit", () => {
    assert.deepEqual(sbxMixinCommand(mixin(["claude"])), {
      command: `sbx run claude --kit docker.io/sbx/claude-sessions@${DIGEST}`,
      agent: "claude",
    });
  });

  it("finds the agent among other requirements", () => {
    assert.equal(
      sbxMixinCommand(mixin(["glibc >= 2.26", "codex"]))?.agent,
      "codex",
    );
  });

  it("takes the first built-in agent when several are required", () => {
    assert.equal(sbxMixinCommand(mixin(["codex", "claude"]))?.agent, "codex");
  });

  it("keeps the placeholder when nothing is required", () => {
    assert.deepEqual(sbxMixinCommand(mixin()), {
      command: `sbx run <agent> --kit docker.io/sbx/claude-sessions@${DIGEST}`,
    });
    assert.equal(sbxMixinCommand(mixin([]))?.agent, undefined);
  });

  // Only an exact built-in agent name is one: a version constraint, a
  // workload that isn't built in, or a near miss stays a placeholder.
  it("never takes a constrained or non-agent requirement as the agent", () => {
    for (const requirement of [
      "glibc >= 2.26",
      "pi",
      "claude >= 1.0",
      "Claude",
      " claude",
      "claude; rm -rf ~",
    ]) {
      const result = sbxMixinCommand(mixin([requirement]));
      assert.equal(result?.agent, undefined, requirement);
      assert.match(result?.command ?? "", /^sbx run <agent> --kit /);
    }
  });

  it("has no command for a workload", () => {
    assert.equal(sbxMixinCommand(kit()), undefined);
  });

  it("builds nothing from a digest or image it can't vouch for", () => {
    const base = mixin(["claude"]);
    assert.equal(
      sbxMixinCommand({
        ...base,
        source: { ...base.source, digest: "latest" },
      }),
      undefined,
    );
    assert.equal(
      sbxMixinCommand({
        ...base,
        source: { ...base.source, image: "ghcr.io/acme/kit" },
      }),
      undefined,
    );
  });

  it("lists sbx's built-in agents", () => {
    assert.deepEqual(SBX_BUILT_IN_AGENTS, [
      "claude",
      "codex",
      "copilot",
      "cursor",
      "devin",
      "docker-agent",
      "droid",
      "kiro",
      "opencode",
      "shell",
    ]);
  });
});

describe("dockerHubUrl", () => {
  it("links a Docker Hub image to its repository page", () => {
    assert.equal(
      dockerHubUrl("docker.io/sbx/claude-sessions"),
      "https://hub.docker.com/r/sbx/claude-sessions",
    );
  });

  it("links nothing for an image it can't vouch for", () => {
    assert.equal(dockerHubUrl("ghcr.io/acme/kit"), undefined);
  });
});
