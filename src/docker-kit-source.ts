import { createHash } from "node:crypto";
import type { DockerKitEntry, PendingDockerKit } from "./consolidate.js";

/**
 * Docker Sandbox Kits (spec v3) approved by their published image. No git:
 * the image index carries the kit's whole v3 descriptor in an annotation, and
 * its digest is exactly what `sbx` runs. Parsing is pure; the two registry
 * calls below are a thin wrapper, as in the other enrichment steps.
 */

export const KIT_DESCRIPTOR_ANNOTATION = "vnd.docker.sandbox.kit.descriptor";

export type DockerKitKind = "workload" | "mixin";

export interface DockerKitDescriptor {
  kind: DockerKitKind;
  displayName?: string;
  description: string;
  version?: string;
  requires?: string[];
}

const DOCKER_HUB_PREFIX = "docker.io/";
const AUTH_URL = "https://auth.docker.io/token";
const REGISTRY_URL = "https://registry-1.docker.io";
const OCI_INDEX = "application/vnd.oci.image.index.v1+json";
const REQUEST_TIMEOUT_MS = 30_000;

// --- Pure ---

/** The repository Docker Hub's registry API addresses: sbx/claude. */
export function dockerHubRepository(image: string): string {
  if (!image.startsWith(DOCKER_HUB_PREFIX)) {
    throw new Error(`${image} is not on Docker Hub (docker.io/)`);
  }
  return image.slice(DOCKER_HUB_PREFIX.length);
}

/** The kit's name, the repository's last segment: claude-sessions. */
export function kitName(image: string): string {
  return image.split("/").pop()!;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read the v3 descriptor out of an image index's annotations. Throws (the
 * caller skips the image with a warning) when the index has no descriptor, the
 * descriptor isn't JSON, is of another schema version, or declares a kind
 * other than workload or mixin.
 */
export function parseKitDescriptor(indexBody: string): DockerKitDescriptor {
  const index = JSON.parse(indexBody) as unknown;
  const annotations = isRecord(index) ? index.annotations : undefined;
  const raw = isRecord(annotations)
    ? annotations[KIT_DESCRIPTOR_ANNOTATION]
    : undefined;
  if (typeof raw !== "string") {
    throw new Error(
      `the image index has no ${KIT_DESCRIPTOR_ANNOTATION} annotation`,
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`the kit descriptor is not JSON: ${message}`);
  }
  if (!isRecord(data)) throw new Error("the kit descriptor is not an object");

  if (data.schemaVersion !== undefined && String(data.schemaVersion) !== "3") {
    throw new Error(
      `the kit descriptor declares schemaVersion "${String(data.schemaVersion)}", expected "3"`,
    );
  }
  if (data.kind !== "workload" && data.kind !== "mixin") {
    throw new Error(
      `the kit descriptor declares kind "${String(data.kind)}" (expected "workload" or "mixin")`,
    );
  }

  const displayName =
    typeof data.displayName === "string" && data.displayName
      ? data.displayName
      : undefined;
  const version =
    typeof data.version === "string" && data.version ? data.version : undefined;
  const requires = Array.isArray(data.requires)
    ? data.requires.filter((r): r is string => typeof r === "string")
    : undefined;
  return {
    kind: data.kind,
    ...(displayName !== undefined && { displayName }),
    description: typeof data.description === "string" ? data.description : "",
    ...(version !== undefined && { version }),
    ...(requires !== undefined && { requires }),
  };
}

/** A content digest as the registry computes it: over the bytes served. */
export function indexDigest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/**
 * The published entry for one approved image. Its id is the approval's own,
 * since an image approval publishes exactly one kit. The approval follows its
 * tag, which was just resolved, so latestHash is the content hash and pinned
 * is false: a kit approved by tag is never behind.
 */
export function dockerKitEntry(
  pending: PendingDockerKit,
  descriptor: DockerKitDescriptor,
  digest: string,
): DockerKitEntry {
  const name = kitName(pending.source.image);
  return {
    sandboxExtensionId: pending.sandboxExtensionId,
    format: pending.format,
    kind: descriptor.kind,
    name: descriptor.displayName || name,
    extensionName: name,
    description: descriptor.description,
    ...(descriptor.version !== undefined && { version: descriptor.version }),
    ...(descriptor.requires !== undefined && {
      requires: descriptor.requires,
    }),
    source: {
      image: pending.source.image,
      tag: pending.source.tag,
      digest,
      pinned: false,
    },
    contentHash: digest,
    latestHash: digest,
    approvals: pending.approvals.map((a) => ({ ...a })),
  };
}

/**
 * One anonymous token can carry several repository scopes, so a run takes a
 * single token for every image it reads, which matters against Docker Hub's
 * limit of 100 anonymous requests an hour per IP.
 */
export function registryTokenUrl(repositories: string[]): string {
  const url = new URL(AUTH_URL);
  url.searchParams.set("service", "registry.docker.io");
  for (const repository of new Set(repositories)) {
    url.searchParams.append("scope", `repository:${repository}:pull`);
  }
  return url.toString();
}

// --- Registry I/O ---

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

async function fetchToken(
  repositories: string[],
  fetchImpl: FetchLike,
): Promise<string> {
  const response = await fetchImpl(registryTokenUrl(repositories), {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `could not get a Docker Hub token: HTTP ${response.status}`,
    );
  }
  const data = (await response.json()) as { token?: unknown };
  if (typeof data.token !== "string") {
    throw new Error("Docker Hub's token response carries no token");
  }
  return data.token;
}

/**
 * Fetch the image index a tag points to, and its digest, computed over the
 * bytes served and checked against the registry's own Docker-Content-Digest.
 */
async function fetchImageIndex(
  repository: string,
  tag: string,
  token: string,
  fetchImpl: FetchLike,
): Promise<{ body: string; digest: string }> {
  const url = `${REGISTRY_URL}/v2/${repository}/manifests/${encodeURIComponent(tag)}`;
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: OCI_INDEX },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    // Docker Hub answers 401, not 404, for a repository that doesn't exist.
    const hint =
      response.status === 401 || response.status === 404
        ? " (not published, or not public)"
        : response.status === 429
          ? " (Docker Hub's anonymous rate limit)"
          : "";
    throw new Error(
      `could not read docker.io/${repository}:${tag}: HTTP ${response.status}${hint}`,
    );
  }

  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim();
  if (contentType !== OCI_INDEX) {
    throw new Error(
      `docker.io/${repository}:${tag} is not an image index (${contentType || "no content type"}), so it carries no kit descriptor`,
    );
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = indexDigest(bytes);
  const served = response.headers.get("docker-content-digest");
  if (served && served !== digest) {
    throw new Error(
      `docker.io/${repository}:${tag} was served with digest ${served}, but its bytes hash to ${digest}`,
    );
  }
  return { body: new TextDecoder().decode(bytes), digest };
}

/**
 * Resolve every approved image to its index digest and publish it as a
 * workload or a mixin. One image failing (unreadable, no descriptor, another
 * kind) is skipped with a warning and costs no other approval its entry; a
 * token that can't be had skips them all, still without throwing.
 *
 * Requests are one token for the run plus one per image, sequential, so a run
 * of ~46 images stays well inside Docker Hub's anonymous limit. Docker Hub
 * grants such a token even when one of its scopes names a repository that
 * doesn't exist or isn't public (checked 2026-12-07 with sbx/mise-mixin among
 * published kits): only that image's own read fails with a 401. The token
 * lives about 300 seconds, far longer than a run's reads take.
 */
export async function enrichDockerKits(
  pending: PendingDockerKit[],
  fetchImpl: FetchLike = fetch,
): Promise<{ workloads: DockerKitEntry[]; mixins: DockerKitEntry[] }> {
  const workloads: DockerKitEntry[] = [];
  const mixins: DockerKitEntry[] = [];
  if (pending.length === 0) return { workloads, mixins };

  console.log("Enriching Docker Sandbox Kits from Docker Hub...\n");

  const skip = (kit: PendingDockerKit, err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`  WARNING: ${kit.sandboxExtensionId} — skipped`);
    console.warn(`    ${message}`);
  };

  const repositories: string[] = [];
  const readable: PendingDockerKit[] = [];
  for (const kit of pending) {
    try {
      repositories.push(dockerHubRepository(kit.source.image));
      readable.push(kit);
    } catch (err) {
      skip(kit, err);
    }
  }
  if (readable.length === 0) return { workloads, mixins };

  let token: string;
  try {
    token = await fetchToken(repositories, fetchImpl);
  } catch (err) {
    for (const kit of readable) skip(kit, err);
    return { workloads, mixins };
  }

  for (const kit of readable) {
    try {
      const { body, digest } = await fetchImageIndex(
        dockerHubRepository(kit.source.image),
        kit.source.tag,
        token,
        fetchImpl,
      );
      const entry = dockerKitEntry(kit, parseKitDescriptor(body), digest);
      (entry.kind === "workload" ? workloads : mixins).push(entry);
      console.log(`  Enriched: ${entry.sandboxExtensionId}`);
      console.log(`    Name: ${entry.name}`);
      console.log(`    Digest: ${entry.contentHash}`);
    } catch (err) {
      skip(kit, err);
    }
  }

  return { workloads, mixins };
}
