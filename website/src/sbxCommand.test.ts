import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dockerHubUrl, sbxRunCommand } from "./sbxCommand";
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
