import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enclaveCommand } from "./enclaveCommand";
import type { SandboxExtension } from "./types";

const COMMIT = "2df10e2a9c4b7e1f3d5a6b8c0e2f4a6b8c0d1e3f";

function extension(over: Partial<SandboxExtension> = {}): SandboxExtension {
  return {
    sandboxExtensionId:
      "io.github.eclipse-enclave/enclave-extensions/tools/openclaw",
    kind: "sandbox",
    name: "OpenClaw",
    extensionName: "openclaw",
    description: "",
    source: {
      url: "https://github.com/eclipse-enclave/enclave-extensions.git",
      path: "tools/openclaw",
    },
    contentHash: "645c8a89f1a6",
    approvals: [],
    ...over,
  };
}

describe("enclaveCommand", () => {
  // The verb carries the kind: `tools add` looks only for kind: sandbox,
  // `features add` only for kind: mixin. There is no --type argument.
  it("uses the tools verb for a tool extension", () => {
    assert.equal(
      enclaveCommand(extension()),
      "enclave tools add eclipse-enclave/enclave-extensions --name openclaw",
    );
  });

  it("uses the features verb for a feature extension", () => {
    assert.equal(
      enclaveCommand(
        extension({
          kind: "mixin",
          extensionName: "github-cli",
          source: {
            url: "https://github.com/acme/kits.git",
            path: "features/github-cli",
          },
        }),
      ),
      "enclave features add acme/kits --name github-cli",
    );
  });

  // A published pin the copy-paste command discarded would be worse than no
  // pin: the page would show a release and install a branch.
  it("passes through an approved ref", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: {
            url: "https://github.com/acme/kits.git",
            path: "tools/openclaw",
            ref: "v1.2.0",
          },
        }),
      ),
      "enclave tools add acme/kits --name openclaw --ref v1.2.0",
    );
  });

  // enclave update follows a tag that has been moved, but never re-checks a
  // commit, so a pin goes over as the commit that was hashed.
  it("installs the commit that was hashed for a pinned tag", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: {
            url: "https://github.com/acme/kits.git",
            path: "tools/openclaw",
            ref: "v1.2.0",
            commit: COMMIT,
            pinned: true,
          },
        }),
      ),
      `enclave tools add acme/kits --name openclaw --ref ${COMMIT}`,
    );
  });

  // As given, so enclave records the branch and update keeps following it.
  it("passes a tracked branch as given", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: {
            url: "https://github.com/acme/kits.git",
            path: "tools/openclaw",
            ref: "release-1.x",
            commit: COMMIT,
            pinned: false,
          },
        }),
      ),
      "enclave tools add acme/kits --name openclaw --ref release-1.x",
    );
  });

  it("falls back to the ref for a pin in a feed without source.commit", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: {
            url: "https://github.com/acme/kits.git",
            path: "tools/openclaw",
            ref: "v1.2.0",
            pinned: true,
          },
        }),
      ),
      "enclave tools add acme/kits --name openclaw --ref v1.2.0",
    );
  });

  it("names the extension by its spec name, not its display title", () => {
    const command = enclaveCommand(
      extension({ name: "DeepSeek Harness", extensionName: "dsh" }),
    );
    assert.match(command!, /--name dsh$/);
  });

  // The name is a directory in the source repository, and a `;` is valid in a
  // URL.
  it("builds nothing when the name or the URL isn't safe to paste", () => {
    assert.equal(
      enclaveCommand(extension({ extensionName: "openclaw; echo more" })),
      undefined,
    );
    assert.equal(
      enclaveCommand(
        extension({
          source: { url: "https://github.com/acme/kits;echo", path: "tools/a" },
        }),
      ),
      undefined,
    );
  });

  it("accepts a URL with no .git suffix", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: { url: "https://github.com/acme/kits", path: "tools/a" },
        }),
      ),
      "enclave tools add acme/kits --name openclaw",
    );
  });

  it("accepts a trailing slash", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: { url: "https://github.com/acme/kits/", path: "tools/a" },
        }),
      ),
      "enclave tools add acme/kits --name openclaw",
    );
  });

  // The shorthand assumes https://github.com. Emitting it for another host
  // would print a command naming a GitHub repository that may not exist.
  it("builds nothing for a non-GitHub source", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: {
            url: "https://gitlab.com/acme/kits.git",
            path: "features/foo",
          },
        }),
      ),
      undefined,
    );
  });

  it("accepts a trailing slash after a .git suffix", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: { url: "https://github.com/acme/kits.git/", path: "tools/a" },
        }),
      ),
      "enclave tools add acme/kits --name openclaw",
    );
  });

  // Enclave accepts an scp-style remote as a source, but not as the shorthand
  // this box prints — and `source.url` is a uri in the schema, so it should
  // not arrive here in the first place.
  it("builds nothing for an ssh-style remote", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: { url: "git@github.com:acme/kits.git", path: "tools/a" },
        }),
      ),
      undefined,
    );
  });

  // The shorthand is exactly two segments, so a nested-group path can't be
  // expressed by it at all.
  it("builds nothing for a URL with more than two path segments", () => {
    assert.equal(
      enclaveCommand(
        extension({
          source: {
            url: "https://example.com/group/sub/kits.git",
            path: "tools/a",
          },
        }),
      ),
      undefined,
    );
  });
});

// A Docker kit approved by image has no repository for Enclave to add.
describe("enclaveCommand — Docker kits", () => {
  it("builds nothing for a kit approved by image", () => {
    const digest = `sha256:${"c".repeat(64)}`;
    assert.equal(
      enclaveCommand({
        sandboxExtensionId: "io.docker/sbx/shell",
        format: "docker-kit-v3",
        kind: "workload",
        name: "Shell",
        extensionName: "shell",
        description: "",
        source: {
          image: "docker.io/sbx/shell",
          tag: "latest",
          digest,
          pinned: false,
        },
        contentHash: digest,
        latestHash: digest,
        approvals: [],
      }),
      undefined,
    );
  });
});
