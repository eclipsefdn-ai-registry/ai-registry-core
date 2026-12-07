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
  const reference = kitReference(kit);
  return reference && `sbx run ${reference}`;
}

/**
 * The agents `sbx run` takes by name (`sbx run --help`, "Available agents",
 * sbx v0.55.0). Listed by hand in the client guides too, which a change here
 * must follow: skills/implement-registry-client/SKILL.md and
 * website/src/pages/docs/ClientsPage.tsx.
 */
export const SBX_BUILT_IN_AGENTS: readonly string[] = [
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
];

/**
 * Builds the `sbx` command that adds a Docker Sandbox Kit mixin to an agent:
 * `sbx run <agent> --kit <image>@<digest>`, pinned to the digest for the same
 * reason as `sbxRunCommand`.
 *
 * `agent` is the first of the descriptor's `requires` that is exactly one of
 * `SBX_BUILT_IN_AGENTS`, and then stands in the command. A requirement with a
 * version constraint (`glibc >= 2.26`) or naming anything else (a workload
 * that isn't built in, such as `pi`) is never taken for one. Without one the
 * command keeps `<agent>` for the reader to replace, and `agent` is absent.
 *
 * Returns undefined for a workload, and when the image or digest isn't one a
 * correct command can be built from.
 */
export function sbxMixinCommand(
  kit: DockerKit,
): { command: string; agent?: string } | undefined {
  if (kit.kind !== "mixin") return undefined;
  const reference = kitReference(kit);
  if (!reference) return undefined;
  const agent = (kit.requires ?? []).find((requirement) =>
    SBX_BUILT_IN_AGENTS.includes(requirement),
  );
  return agent
    ? { command: `sbx run ${agent} --kit ${reference}`, agent }
    : { command: `sbx run <agent> --kit ${reference}` };
}

// `<image>@<digest>`, or undefined unless both are safe to paste into a shell.
function kitReference(kit: DockerKit): string | undefined {
  const { image, digest } = kit.source;
  if (!DOCKER_HUB_IMAGE.test(image) || !SHA256_DIGEST.test(digest)) {
    return undefined;
  }
  return `${image}@${digest}`;
}

/** The image's repository page on Docker Hub, the kit's "Source" link. */
export function dockerHubUrl(image: string): string | undefined {
  if (!DOCKER_HUB_IMAGE.test(image)) return undefined;
  return `https://hub.docker.com/r/${image.slice("docker.io/".length)}`;
}
