import type { DockerKit } from "./types";

// Both checked before they go into a command someone pastes into a shell. The
// image is a Docker Hub repository without a tag or digest, as the approval
// schema requires; the digest a full sha256 one.
const DOCKER_HUB_IMAGE =
  /^docker\.io\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)+$/;
const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/;

/**
 * Builds the `sbx` command that runs a Docker Sandbox Kit workload.
 *
 * Like the Enclave command, this exists only here: the consolidated JSON
 * carries no command. It names the digest consolidation resolved the tag to,
 * never the tag, since the tag can move on to a build nobody approved. No
 * workspace argument: `sbx` mounts the current directory. `docker.io/` is in
 * `sbx`'s default `kit.allowedSources`, so no setup step comes first.
 *
 * Returns undefined for a mixin, which is added to an agent rather than run
 * on its own, and when the image or digest isn't one a correct command can be
 * built from.
 */
export function sbxRunCommand(kit: DockerKit): string | undefined {
  if (kit.kind !== "workload") return undefined;
  const { image, digest } = kit.source;
  if (!DOCKER_HUB_IMAGE.test(image) || !SHA256_DIGEST.test(digest)) {
    return undefined;
  }
  return `sbx run ${image}@${digest}`;
}

/** The image's repository page on Docker Hub, the kit's "Source" link. */
export function dockerHubUrl(image: string): string | undefined {
  if (!DOCKER_HUB_IMAGE.test(image)) return undefined;
  return `https://hub.docker.com/r/${image.slice("docker.io/".length)}`;
}
