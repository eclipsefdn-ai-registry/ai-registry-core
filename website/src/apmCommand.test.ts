import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { apmSkillCommand } from "./apmCommand";
import type { Skill } from "./types";

const COMMIT = "44524aae301a4b49ca9d1697ded693f9977d5a31";

function skill(source: Partial<Skill["source"]> = {}): Pick<Skill, "source"> {
  return {
    source: {
      url: "https://github.com/aws/agent-toolkit-for-aws.git",
      path: "skills/core-skills/amazon-bedrock",
      commit: COMMIT,
      ...source,
    },
  };
}

describe("apmSkillCommand", () => {
  it("installs a github.com skill by its folder URL at the approved commit", () => {
    assert.equal(
      apmSkillCommand(skill()),
      `apm install https://github.com/aws/agent-toolkit-for-aws/tree/${COMMIT}/skills/core-skills/amazon-bedrock`,
    );
  });

  // gitlab.com reads a folder only behind `/-/tree/`, nested groups included.
  it("uses the /-/tree/ form on gitlab.com", () => {
    assert.equal(
      apmSkillCommand(
        skill({
          url: "https://gitlab.com/gitlab-org/ai/skills.git",
          path: "skills/adr-create",
        }),
      ),
      `apm install https://gitlab.com/gitlab-org/ai/skills/-/tree/${COMMIT}/skills/adr-create`,
    );
  });

  // The commit is what the approval covers: a tag can move, a branch does.
  it("pins the commit, not the approval's ref", () => {
    assert.equal(
      apmSkillCommand(skill({ ref: "v1.2.0", pinned: true })),
      apmSkillCommand(skill()),
    );
  });

  it("accepts a URL with no .git suffix and a trailing slash", () => {
    assert.equal(
      apmSkillCommand(
        skill({ url: "https://github.com/aws/agent-toolkit-for-aws/" }),
      ),
      apmSkillCommand(skill()),
    );
  });

  // An organization's policy matches the path case-sensitively.
  it("keeps the case of the URL and the path as written", () => {
    assert.equal(
      apmSkillCommand(
        skill({ url: "https://github.com/AWS/Toolkit.git", path: "Skills/A" }),
      ),
      `apm install https://github.com/AWS/Toolkit/tree/${COMMIT}/Skills/A`,
    );
  });

  it("builds nothing without a commit", () => {
    assert.equal(apmSkillCommand(skill({ commit: undefined })), undefined);
  });

  it("builds nothing for a commit that isn't a full SHA", () => {
    assert.equal(apmSkillCommand(skill({ commit: "44524aa" })), undefined);
  });

  // APM installs a root repository as whatever its contents make it, a plugin
  // included, so the command wouldn't install the skill that was approved.
  it("builds nothing for a skill at the repository root", () => {
    assert.equal(apmSkillCommand(skill({ path: undefined })), undefined);
    assert.equal(apmSkillCommand(skill({ path: "" })), undefined);
    assert.equal(apmSkillCommand(skill({ path: "." })), undefined);
  });

  it("builds nothing for another host", () => {
    assert.equal(
      apmSkillCommand(skill({ url: "https://example.com/acme/skills.git" })),
      undefined,
    );
    assert.equal(
      apmSkillCommand(skill({ url: "git@github.com:acme/skills.git" })),
      undefined,
    );
  });

  // github.com has no nested groups: a third segment isn't a repository.
  it("builds nothing for a github.com URL that isn't owner/repo", () => {
    assert.equal(
      apmSkillCommand(skill({ url: "https://github.com/acme/group/skills" })),
      undefined,
    );
  });

  // The command is pasted into a shell.
  it("builds nothing for a path a shell would split or expand", () => {
    assert.equal(
      apmSkillCommand(skill({ path: "skills/my skill" })),
      undefined,
    );
    assert.equal(apmSkillCommand(skill({ path: "skills/$(id)" })), undefined);
    assert.equal(apmSkillCommand(skill({ path: "skills/a;b" })), undefined);
  });
});
