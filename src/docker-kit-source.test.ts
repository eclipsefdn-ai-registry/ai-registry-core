import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  KIT_DESCRIPTOR_ANNOTATION,
  dockerHubRepository,
  kitName,
  parseKitDescriptor,
  indexDigest,
  dockerKitEntry,
  registryTokenUrl,
  enrichDockerKits,
} from "./docker-kit-source.js";
import type { PendingDockerKit } from "./consolidate.js";

// Trimmed from docker.io/sbx/claude-sessions:latest's index (2026-12-07).
const SESSIONS_DESCRIPTOR = {
  schemaVersion: "3",
  displayName: "Claude host sessions",
  author: "Docker, Inc. https://docker.com",
  description: "Retain Claude session state on the host across sandbox removal",
  sourceUrl: "https://github.com/docker-hardened-images/definitions",
  version: "1.1.1",
  licenses: ["Apache-2.0"],
  kind: "mixin",
  requires: ["claude"],
};

// Trimmed from docker.io/sbx/shell:latest's index.
const SHELL_DESCRIPTOR = {
  schemaVersion: "3",
  displayName: "Shell",
  description: "A plain shell sandbox on DHI.",
  version: "1.1.0",
  kind: "workload",
  provides: ["bash@5.2.37"],
};

function index(descriptor: unknown, extra: Record<string, string> = {}) {
  return JSON.stringify({
    schemaVersion: 2,
    mediaType: "application/vnd.oci.image.index.v1+json",
    manifests: [],
    annotations: {
      "org.opencontainers.image.title": "kit",
      ...(descriptor === undefined
        ? {}
        : {
            [KIT_DESCRIPTOR_ANNOTATION]:
              typeof descriptor === "string"
                ? descriptor
                : JSON.stringify(descriptor),
          }),
      ...extra,
    },
  });
}

function pending(name: string, tag = "latest"): PendingDockerKit {
  return {
    sandboxExtensionId: `io.docker/sbx/${name}`,
    format: "docker-kit-v3",
    source: { image: `docker.io/sbx/${name}`, tag },
    approvals: [
      {
        organizationId: "docker",
        date: "2026-12-08",
        configHash: "h",
        installConfigs: [],
      },
    ],
  };
}

describe("dockerHubRepository and kitName", () => {
  it("strips docker.io/ to get the repository the registry API addresses", () => {
    assert.equal(dockerHubRepository("docker.io/sbx/claude"), "sbx/claude");
  });

  it("names the kit by the repository's last segment", () => {
    assert.equal(kitName("docker.io/sbx/claude-sessions"), "claude-sessions");
  });

  it("refuses an image outside Docker Hub", () => {
    assert.throws(() => dockerHubRepository("ghcr.io/acme/kit"));
  });
});

describe("parseKitDescriptor", () => {
  it("reads kind, title, description, version and requires from the annotation", () => {
    assert.deepEqual(parseKitDescriptor(index(SESSIONS_DESCRIPTOR)), {
      kind: "mixin",
      displayName: "Claude host sessions",
      description:
        "Retain Claude session state on the host across sandbox removal",
      version: "1.1.1",
      requires: ["claude"],
    });
  });

  it("reads a workload, leaving out what it doesn't declare", () => {
    assert.deepEqual(parseKitDescriptor(index(SHELL_DESCRIPTOR)), {
      kind: "workload",
      displayName: "Shell",
      description: "A plain shell sandbox on DHI.",
      version: "1.1.0",
    });
  });

  it("keeps only the string requirements", () => {
    const parsed = parseKitDescriptor(
      index({
        ...SESSIONS_DESCRIPTOR,
        requires: ["claude", 3, "glibc >= 2.26"],
      }),
    );
    assert.deepEqual(parsed.requires, ["claude", "glibc >= 2.26"]);
  });

  it("defaults a missing description to an empty string", () => {
    const { description, ...rest } = SHELL_DESCRIPTOR;
    void description;
    assert.equal(parseKitDescriptor(index(rest)).description, "");
  });

  it("throws on an index without the descriptor annotation", () => {
    assert.throws(
      () => parseKitDescriptor(index(undefined)),
      /no vnd\.docker\.sandbox\.kit\.descriptor annotation/,
    );
  });

  it("throws on an index with no annotations at all", () => {
    assert.throws(
      () => parseKitDescriptor(JSON.stringify({ schemaVersion: 2 })),
      /no vnd\.docker\.sandbox\.kit\.descriptor annotation/,
    );
  });

  it("throws on a body that isn't JSON", () => {
    assert.throws(() => parseKitDescriptor("<html>"));
  });

  it("throws on a descriptor that isn't JSON", () => {
    assert.throws(
      () => parseKitDescriptor(index("kind: workload")),
      /descriptor/,
    );
  });

  it("throws on another kind", () => {
    assert.throws(
      () => parseKitDescriptor(index({ ...SHELL_DESCRIPTOR, kind: "sandbox" })),
      /kind "sandbox"/,
    );
  });

  it("throws on a descriptor of another schema version", () => {
    assert.throws(
      () =>
        parseKitDescriptor(index({ ...SHELL_DESCRIPTOR, schemaVersion: "2" })),
      /schemaVersion "2"/,
    );
  });
});

describe("indexDigest", () => {
  it("is the sha256 of the index bytes as served", () => {
    const bytes = new TextEncoder().encode('{"a": 1}\n');
    assert.equal(
      indexDigest(bytes),
      `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    );
  });
});

describe("dockerKitEntry", () => {
  const digest = `sha256:${"a".repeat(64)}`;

  it("publishes the kit under the approval's id, hashed by the index digest", () => {
    const entry = dockerKitEntry(
      pending("claude-sessions"),
      parseKitDescriptor(index(SESSIONS_DESCRIPTOR)),
      digest,
    );
    assert.deepEqual(entry, {
      sandboxExtensionId: "io.docker/sbx/claude-sessions",
      format: "docker-kit-v3",
      kind: "mixin",
      name: "Claude host sessions",
      extensionName: "claude-sessions",
      description:
        "Retain Claude session state on the host across sandbox removal",
      version: "1.1.1",
      requires: ["claude"],
      source: {
        image: "docker.io/sbx/claude-sessions",
        tag: "latest",
        digest,
        pinned: false,
      },
      contentHash: digest,
      latestHash: digest,
      approvals: [
        {
          organizationId: "docker",
          date: "2026-12-08",
          configHash: "h",
          installConfigs: [],
        },
      ],
    });
  });

  it("falls back to the kit's name without a displayName", () => {
    const { displayName, ...rest } = SHELL_DESCRIPTOR;
    void displayName;
    const entry = dockerKitEntry(
      pending("shell"),
      parseKitDescriptor(index(rest)),
      digest,
    );
    assert.equal(entry.name, "shell");
    assert.ok(!("version" in entry) || entry.version === "1.1.0");
    assert.ok(!("requires" in entry));
  });

  it("carries the approval's installConfigs onto the kit", () => {
    const p = pending("shell");
    p.approvals[0].installConfigs = [{ tool: "docker-sandboxes" }];
    const entry = dockerKitEntry(
      p,
      parseKitDescriptor(index(SHELL_DESCRIPTOR)),
      digest,
    );
    assert.deepEqual(entry.approvals[0].installConfigs, [
      { tool: "docker-sandboxes" },
    ]);
  });

  it("copies approvals rather than sharing them with the pending record", () => {
    const p = pending("shell");
    const entry = dockerKitEntry(
      p,
      parseKitDescriptor(index(SHELL_DESCRIPTOR)),
      digest,
    );
    assert.notEqual(entry.approvals, p.approvals);
    assert.notEqual(entry.approvals[0], p.approvals[0]);
  });
});

describe("registryTokenUrl", () => {
  it("asks for one pull scope per repository in a single token", () => {
    const url = new URL(registryTokenUrl(["sbx/shell", "sbx/claude"]));
    assert.equal(url.origin, "https://auth.docker.io");
    assert.equal(url.searchParams.get("service"), "registry.docker.io");
    assert.deepEqual(url.searchParams.getAll("scope"), [
      "repository:sbx/shell:pull",
      "repository:sbx/claude:pull",
    ]);
  });

  it("asks for each repository once", () => {
    const url = new URL(registryTokenUrl(["sbx/shell", "sbx/shell"]));
    assert.equal(url.searchParams.getAll("scope").length, 1);
  });
});

// --- enrichDockerKits, against a fake registry ---

interface FakeImage {
  status?: number;
  body?: string;
  contentType?: string;
  // overrides the Docker-Content-Digest header the fake would otherwise send
  headerDigest?: string;
}

function fakeRegistry(images: Record<string, FakeImage>, tokenStatus = 200) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ url, headers });
    if (url.startsWith("https://auth.docker.io/token")) {
      return new Response(JSON.stringify({ token: "T" }), {
        status: tokenStatus,
      });
    }
    const m =
      /^https:\/\/registry-1\.docker\.io\/v2\/(.+)\/manifests\/(.+)$/.exec(url);
    assert.ok(m, `unexpected request ${url}`);
    const image = images[`${m[1]}:${m[2]}`];
    if (!image) return new Response("", { status: 401 });
    const body = image.body ?? "";
    const bytes = new TextEncoder().encode(body);
    return new Response(body, {
      status: image.status ?? 200,
      headers: {
        "content-type":
          image.contentType ?? "application/vnd.oci.image.index.v1+json",
        "docker-content-digest": image.headerDigest ?? indexDigest(bytes),
      },
    });
  };
  return { fetchImpl, requests };
}

describe("enrichDockerKits", () => {
  let warn: typeof console.warn;
  let log: typeof console.log;
  let warnings: string[];
  beforeEach(() => {
    warn = console.warn;
    log = console.log;
    warnings = [];
    console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
    console.log = () => {};
  });
  afterEach(() => {
    console.warn = warn;
    console.log = log;
  });

  it("publishes workloads and mixins apart, with the index digest", async () => {
    const shell = index(SHELL_DESCRIPTOR);
    const { fetchImpl } = fakeRegistry({
      "sbx/shell:latest": { body: shell },
      "sbx/claude-sessions:latest": { body: index(SESSIONS_DESCRIPTOR) },
    });
    const { workloads, mixins } = await enrichDockerKits(
      [pending("shell"), pending("claude-sessions")],
      fetchImpl,
    );
    assert.deepEqual(
      workloads.map((e) => e.sandboxExtensionId),
      ["io.docker/sbx/shell"],
    );
    assert.deepEqual(
      mixins.map((e) => e.sandboxExtensionId),
      ["io.docker/sbx/claude-sessions"],
    );
    assert.equal(
      workloads[0].contentHash,
      indexDigest(new TextEncoder().encode(shell)),
    );
  });

  // Docker Hub allows 100 anonymous requests an hour per IP.
  it("takes one token for every image, then one request per image", async () => {
    const { fetchImpl, requests } = fakeRegistry({
      "sbx/shell:latest": { body: index(SHELL_DESCRIPTOR) },
      "sbx/claude-sessions:latest": { body: index(SESSIONS_DESCRIPTOR) },
    });
    await enrichDockerKits(
      [pending("shell"), pending("claude-sessions")],
      fetchImpl,
    );
    assert.equal(requests.length, 3);
    const manifest = requests.find((r) => r.url.includes("/manifests/"))!;
    assert.equal(manifest.headers.Authorization, "Bearer T");
    assert.match(
      manifest.headers.Accept,
      /application\/vnd\.oci\.image\.index\.v1\+json/,
    );
  });

  it("makes no request when nothing is approved by image", async () => {
    const { fetchImpl, requests } = fakeRegistry({});
    const result = await enrichDockerKits([], fetchImpl);
    assert.deepEqual(result, { workloads: [], mixins: [] });
    assert.equal(requests.length, 0);
  });

  it("skips an unreadable, undescribed or other-kind image, keeping the rest", async () => {
    const { fetchImpl } = fakeRegistry({
      "sbx/shell:latest": { body: index(SHELL_DESCRIPTOR) },
      "sbx/plain:latest": { body: index(undefined) },
      "sbx/odd:latest": {
        body: index({ ...SHELL_DESCRIPTOR, kind: "sandbox" }),
      },
      "sbx/broken:latest": { status: 500, body: "oops" },
    });
    const { workloads, mixins } = await enrichDockerKits(
      [
        pending("missing"),
        pending("plain"),
        pending("odd"),
        pending("broken"),
        pending("shell"),
      ],
      fetchImpl,
    );
    assert.deepEqual(
      workloads.map((e) => e.sandboxExtensionId),
      ["io.docker/sbx/shell"],
    );
    assert.equal(mixins.length, 0);
    for (const id of ["missing", "plain", "odd", "broken"]) {
      assert.ok(
        warnings.some((w) => w.includes(`io.docker/sbx/${id} — skipped`)),
        `no warning for ${id}`,
      );
    }
  });

  it("skips an image whose served digest disagrees with its bytes", async () => {
    const { fetchImpl } = fakeRegistry({
      "sbx/shell:latest": {
        body: index(SHELL_DESCRIPTOR),
        headerDigest: `sha256:${"0".repeat(64)}`,
      },
    });
    const { workloads } = await enrichDockerKits([pending("shell")], fetchImpl);
    assert.equal(workloads.length, 0);
    assert.ok(warnings.some((w) => w.includes("digest")));
  });

  // A tag can point at a single-platform manifest, which carries no kit
  // descriptor; say so instead of "no annotation".
  it("skips a tag that resolves to something other than an image index", async () => {
    const { fetchImpl } = fakeRegistry({
      "sbx/shell:latest": {
        body: index(SHELL_DESCRIPTOR),
        contentType: "application/vnd.oci.image.manifest.v1+json",
      },
    });
    const { workloads } = await enrichDockerKits([pending("shell")], fetchImpl);
    assert.equal(workloads.length, 0);
    assert.ok(warnings.some((w) => w.includes("image index")));
  });

  it("skips every image, without throwing, when no token can be had", async () => {
    const { fetchImpl } = fakeRegistry(
      { "sbx/shell:latest": { body: index(SHELL_DESCRIPTOR) } },
      503,
    );
    const { workloads } = await enrichDockerKits([pending("shell")], fetchImpl);
    assert.equal(workloads.length, 0);
    assert.ok(warnings.some((w) => w.includes("io.docker/sbx/shell")));
  });
});
