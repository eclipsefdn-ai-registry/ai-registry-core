import type { Skill } from "./types";
import { normalizeRepoUrl } from "./cliSource";

// The two hosts whose folder URLs APM 0.42.0 was seen to read. github.com
// takes exactly `owner/repo`; gitlab.com also takes nested groups.
const GITHUB_REPO = /^https:\/\/github\.com\/[^/]+\/[^/]+$/;
const GITLAB_REPO = /^https:\/\/gitlab\.com\/[^/]+(\/[^/]+)+$/;
// A tree URL's revision ends at the first slash, and APM is given nothing else
// to tell a short SHA from a branch name.
const FULL_SHA = /^[0-9a-f]{40}$/;
// The command is pasted into a shell with the URL unquoted and unencoded.
const PLAIN_URL = /^[A-Za-z0-9._~:/-]+$/;

/**
 * Builds the `apm install` command (github.com/microsoft/apm) that installs
 * one skill at the commit its approval covers, by the URL of its folder.
 * Checked against APM 0.42.0, which writes it to `apm.yml` as a pinned
 * `git:` + `path:` + `ref:` entry.
 *
 * Website-only, like every install command: the consolidated JSON carries
 * none, and `cli/` installs skills through its own route and has no mirror of
 * this file.
 *
 * The URL is built from `source.url` and `source.path` as written, since an
 * organization's APM policy (src/apm-policy-output.ts) lists the same two and
 * matches the path case-sensitively. No `--skill`: that install is identified
 * by the whole repository, which a path-level policy blocks. No `--target`:
 * APM picks the tools the project is set up for, and the page says what to add
 * in a project that has none.
 *
 * Returns undefined when no command installs exactly what was approved:
 * - no `source.commit`, or not a full SHA: nothing to pin.
 * - a host other than github.com and gitlab.com.
 * - a skill at the repository root. APM decides from the repository's contents
 *   what it is installing, and one that also holds a plugin manifest is
 *   installed whole as a plugin (seen with `blader/humanizer`), which the
 *   entry doesn't say.
 */
export function apmSkillCommand(
  skill: Pick<Skill, "source">,
): string | undefined {
  const { path, commit } = skill.source;
  if (!commit || !FULL_SHA.test(commit)) return undefined;
  if (!path || path === "." || path.startsWith("/") || path.endsWith("/")) {
    return undefined;
  }

  const repo = normalizeRepoUrl(skill.source.url);
  const tree = GITHUB_REPO.test(repo)
    ? "tree"
    : GITLAB_REPO.test(repo)
      ? "-/tree"
      : undefined;
  if (!tree) return undefined;

  const url = `${repo}/${tree}/${commit}/${path}`;
  if (!PLAIN_URL.test(url)) return undefined;
  return `apm install ${url}`;
}
