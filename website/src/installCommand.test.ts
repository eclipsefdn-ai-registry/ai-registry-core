import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  pluginInstallOptions,
  registryCliPluginCommand,
  registryCliSkillCommand,
  skillsCommand,
} from "./installCommand";
import type { Plugin, Skill } from "./types";

const COMMIT = "7b4a44e40e0112233445566778899aabbccddeef";
const HASH = "49b0db08bdaa";
const OTHER_HASH = "760876d07424";

function skill(
  source: Partial<Skill["source"]> = {},
  hashes: Partial<Pick<Skill, "contentHash" | "latestHash">> = {},
) {
  return {
    name: "code-review",
    source: {
      url: "https://github.com/anthropics/skills.git",
      path: "skills/code-review",
      ...source,
    },
    contentHash: HASH,
    latestHash: HASH,
    ...hashes,
  };
}

const BASE_URL = "https://ai.open-vsx.org/";

function plugin(
  source: Partial<Plugin["source"]> = {},
  verdict: Partial<
    Pick<
      Plugin,
      | "isAgentPlugin"
      | "publishedMarketplaces"
      | "marketplaceFiles"
      | "containedMcpServers"
      | "mcpConfigFiles"
    >
  > = {},
) {
  return {
    source: {
      url: "https://github.com/gemini-cli-extensions/looker.git",
      ...source,
    },
    containedMcpServers: [],
    ...verdict,
  };
}

describe("skillsCommand", () => {
  // The path makes the CLI look only there; --skill alone would install the
  // first SKILL.md anywhere in the repository with that name.
  it("points the CLI at the skill's path", () => {
    assert.equal(
      skillsCommand(skill()),
      "npx skills add anthropics/skills/skills/code-review --skill code-review --full-depth",
    );
  });

  it("installs the approved one of two skills sharing a name", () => {
    assert.equal(
      skillsCommand(skill({ path: ".claude/skills/code-review" })),
      "npx skills add anthropics/skills/.claude/skills/code-review --skill code-review --full-depth",
    );
  });

  // --full-depth searches below a root SKILL.md too, so a skill at the root
  // needs --skill as much as one in a subdirectory.
  it("picks a skill at the repository root by name", () => {
    assert.equal(
      skillsCommand(skill({ path: undefined })),
      "npx skills add anthropics/skills --skill code-review --full-depth",
    );
  });

  // A tag can be moved after it was hashed; the commit it pointed at can't.
  it("installs the commit that was hashed for a pinned tag", () => {
    assert.equal(
      skillsCommand(skill({ ref: "v1.2.0", pinned: true, commit: COMMIT })),
      `npx skills add anthropics/skills/skills/code-review#${COMMIT} --skill code-review --full-depth`,
    );
  });

  it("installs the commit for a full commit SHA ref", () => {
    assert.equal(
      skillsCommand(skill({ ref: COMMIT, commit: COMMIT })),
      `npx skills add anthropics/skills/skills/code-review#${COMMIT} --skill code-review --full-depth`,
    );
  });

  // A differing hash is what makes approvedTarget read a ref the feed doesn't
  // classify as a pin.
  it("installs the commit for an unclassified ref whose hash has changed", () => {
    assert.equal(
      skillsCommand(
        skill({ ref: "v1.2.0", commit: COMMIT }, { latestHash: OTHER_HASH }),
      ),
      `npx skills add anthropics/skills/skills/code-review#${COMMIT} --skill code-review --full-depth`,
    );
  });

  // Without the fragment the CLI would clone the default branch. By name
  // rather than as the commit, because the CLI records it in its lock file,
  // so `skills update` keeps following the branch instead of freezing it.
  it("targets a branch by name", () => {
    assert.equal(
      skillsCommand(
        skill({ ref: "release/1.x", pinned: false, commit: COMMIT }),
      ),
      "npx skills add anthropics/skills/skills/code-review#release/1.x --skill code-review --full-depth",
    );
  });

  // Without source.pinned an unchanged v1.2.0 could still be a branch.
  it("targets a ref the feed doesn't classify as given", () => {
    assert.equal(
      skillsCommand(skill({ ref: "v1.2.0", commit: COMMIT })),
      "npx skills add anthropics/skills/skills/code-review#v1.2.0 --skill code-review --full-depth",
    );
  });

  it("falls back to the ref for a pin in a feed without source.commit", () => {
    assert.equal(
      skillsCommand(skill({ ref: "v1.2.0", pinned: true })),
      "npx skills add anthropics/skills/skills/code-review#v1.2.0 --skill code-review --full-depth",
    );
  });

  it("targets a ref at the repository root", () => {
    assert.equal(
      skillsCommand(skill({ path: undefined, ref: "v1.2.0" })),
      "npx skills add anthropics/skills#v1.2.0 --skill code-review --full-depth",
    );
  });

  it("targets a ref on a nested gitlab.com group", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://gitlab.com/gitlab-org/ai/skills.git",
          path: undefined,
          ref: "v1.2.0",
        }),
      ),
      "npx skills add https://gitlab.com/gitlab-org/ai/skills#v1.2.0 --skill code-review --full-depth",
    );
  });

  // gitlab.com takes a path only inside a tree URL, which needs a revision.
  it("targets a path on gitlab.com in a tree URL at the ref", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://gitlab.com/gitlab-org/ai/skills.git",
          ref: "v1.2.0",
        }),
      ),
      "npx skills add https://gitlab.com/gitlab-org/ai/skills/-/tree/v1.2.0/skills/code-review --skill code-review --full-depth",
    );
  });

  it("offers no command for a path on gitlab.com without a ref", () => {
    assert.equal(
      skillsCommand(skill({ url: "https://gitlab.com/gitlab-org/ai/skills" })),
      undefined,
    );
  });

  // The tree URL ends the ref at the first slash, so the rest would be read
  // as part of the path.
  it("offers no command for a path on gitlab.com with a ref holding a slash", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://gitlab.com/gitlab-org/ai/skills",
          ref: "release/1.x",
        }),
      ),
      undefined,
    );
  });

  // The CLI reads a fragment only after a URL it recognises as git, and
  // without the .git it takes the URL for a well-known endpoint and never
  // clones.
  it("targets a ref on any other host in a .git URL", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://git.example.com/acme/kits.git",
          path: undefined,
          ref: "v1.2.0",
        }),
      ),
      "npx skills add https://git.example.com/acme/kits.git#v1.2.0 --skill code-review --full-depth",
    );
  });

  it("offers no command for a path on a host the CLI can't target", () => {
    assert.equal(
      skillsCommand(skill({ url: "https://git.example.com/acme/kits.git" })),
      undefined,
    );
  });

  it("offers a .git URL on any other host with no path or ref", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://git.example.com/acme/kits",
          path: undefined,
        }),
      ),
      "npx skills add https://git.example.com/acme/kits.git --skill code-review --full-depth",
    );
  });

  // The CLI matches github.com/<owner>/<repo> anywhere in its argument before
  // anything else, and gitlab.com/<path> before the shorthand, so a vendored
  // path like this one would install from someorg/tool.
  it("offers no command for a path holding github.com/", () => {
    assert.equal(
      skillsCommand(skill({ path: "third_party/github.com/someorg/tool" })),
      undefined,
    );
  });

  it("offers no command for a path holding gitlab.com/", () => {
    assert.equal(
      skillsCommand(skill({ path: "vendor/gitlab.com/group/tool" })),
      undefined,
    );
  });

  it("offers no command for a gitlab.com path holding github.com/", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://gitlab.com/group/kit",
          path: "vendor/github.com/someorg/tool",
          ref: "release",
        }),
      ),
      undefined,
    );
  });

  it("offers no command for another host's URL holding github.com/", () => {
    assert.equal(
      skillsCommand(
        skill({
          url: "https://git.example.com/mirrors/github.com/someorg/tool.git",
          path: undefined,
        }),
      ),
      undefined,
    );
  });

  // skills reads everything after the first # as the ref.
  it("offers no command for a path holding a #", () => {
    assert.equal(skillsCommand(skill({ path: "skills/c#" })), undefined);
  });

  // skills splits a skill filter off the revision at an @.
  it("offers no command for a revision holding an @", () => {
    assert.equal(skillsCommand(skill({ ref: "team@v1" })), undefined);
  });
});

// The organizations' names, as the page looks them up. One it doesn't know
// stays an id.
const ORG_NAMES: Record<string, string> = {
  google: "Google",
  "eclipse-theia": "Eclipse Theia",
};
const orgName = (orgId: string) => ORG_NAMES[orgId] ?? orgId;

// The options for a plugin, keyed by tool, so each rule is asserted on its own.
function optionsFor(
  source: Partial<Plugin["source"]> = {},
  verdict: Partial<
    Pick<
      Plugin,
      | "isAgentPlugin"
      | "publishedMarketplaces"
      | "marketplaceFiles"
      | "containedMcpServers"
      | "mcpConfigFiles"
    >
  > = {},
) {
  const options = pluginInstallOptions(
    plugin(source, verdict),
    BASE_URL,
    orgName,
  );
  const claudeCode = options.filter((option) => option.tool === "claude-code");
  return {
    tools: options.map((option) => option.tool),
    claudeCode,
    claudeCodeWarnings: claudeCode.map((option) =>
      "warnings" in option ? option.warnings : undefined,
    ),
    codex: options.find((option) => option.tool === "codex"),
    vsCode: options.find((option) => option.tool === "vscode"),
    kiro: options.find((option) => option.tool === "kiro"),
    npxPlugins: options.find((option) => option.tool === "npx-plugins"),
  };
}

// The reason a tool gives for not installing the plugin, or undefined when it
// has steps (or isn't listed at all).
function whyNot(
  option: ReturnType<typeof pluginInstallOptions>[number] | undefined,
): string | undefined {
  return option && "unavailable" in option ? option.unavailable : undefined;
}

function kiroFor(link: string) {
  return {
    tool: "kiro",
    label: "Kiro",
    steps: [
      {
        kind: "paste",
        app: "Kiro",
        action: "Powers → Add Custom Power → Import power from GitHub",
        value: link,
      },
    ],
    warnings: [],
  };
}

function npxPluginsUnavailable(ref: string) {
  return {
    tool: "npx-plugins",
    label: "Other agents",
    unavailable: `Installing the approved version isn't currently possible with \`npx plugins add\`. This approval names \`${ref}\`, and the plugins CLI always installs from the repository's default branch.`,
  };
}

const GOOGLE = {
  orgId: "google",
  marketplaceName: "ai-registry-google",
  entryName: "io.github.gemini-cli-extensions.looker",
};

const ECLIPSE = {
  orgId: "eclipse-theia",
  marketplaceName: "ai-registry-eclipse-theia",
  entryName: "io.github.gemini-cli-extensions.looker",
};

function claudeCodeFor(
  listing: { marketplaceName: string; entryName: string },
  orgId: string,
  warnings: string[] = [],
) {
  return {
    tool: "claude-code",
    label: "Claude Code",
    steps: [
      {
        kind: "command",
        lead: `Add the published marketplace of plugins ${orgName(orgId)} approved:`,
        value: `claude plugin marketplace add https://ai.open-vsx.org/api/v1/orgs/${orgId}/marketplace.json`,
      },
      {
        kind: "command",
        value: `claude plugin install ${listing.entryName}@${listing.marketplaceName}`,
      },
    ],
    warnings,
  };
}

const EVERY_PLUGIN =
  "`npx plugins add` installs every plugin in the repository, not only this one, because it takes a repository and can't select a plugin in it.";

const AGENT_PLUGIN = { isAgentPlugin: true };
const NOT_AGENT_PLUGIN = { isAgentPlugin: false };

describe("registryCliSkillCommand", () => {
  it("installs the skill by id through the registry CLI", () => {
    assert.equal(
      registryCliSkillCommand({
        ...skill({ ref: "v1.0.0", pinned: true, commit: COMMIT }),
        skillId: "io.github.anthropics/code-review",
      }),
      "npx @eclipsefdn/ai-registry install skill io.github.anthropics/code-review",
    );
  });

  it("offers no command where the skills CLI can't reach the approved path", () => {
    assert.equal(
      registryCliSkillCommand({
        ...skill({ url: "https://gitlab.com/group/kit" }),
        skillId: "com.gitlab.group/kit",
      }),
      undefined,
    );
  });

  // A glob names each skill after a folder in the source repository, which no
  // schema checks.
  it("offers no command for an id a shell would read as more than one word", () => {
    assert.equal(
      registryCliSkillCommand({
        ...skill(),
        skillId: "io.github.anthropics/code-review; echo more",
      }),
      undefined,
    );
  });
});

describe("registryCliPluginCommand", () => {
  it("installs the plugin by id through the registry CLI", () => {
    assert.equal(
      registryCliPluginCommand({ pluginId: "io.github.aws/aws-core" }),
      "npx @eclipsefdn/ai-registry install plugin io.github.aws/aws-core",
    );
  });
});

describe("pluginInstallOptions", () => {
  // Kiro, Claude Code, Codex and VS Code are always there, installable or
  // not: the ones that can install first, then the ones that can't.
  it("lists the tools that can install before the ones that can't", () => {
    assert.deepEqual(optionsFor({ commit: COMMIT }).tools, [
      "kiro",
      "vscode",
      "npx-plugins",
      "claude-code",
      "codex",
    ]);
  });

  it("lists the four tools and not npx plugins for an Agent Plugin", () => {
    assert.deepEqual(optionsFor({ commit: COMMIT }, AGENT_PLUGIN).tools, [
      "kiro",
      "vscode",
      "claude-code",
      "codex",
    ]);
  });

  // The registry offers the tools that read the Agent Plugins specification
  // only for a plugin that conforms to it.
  it("lists only Claude Code and other agents for a plugin that isn't an Agent Plugin", () => {
    assert.deepEqual(
      optionsFor(
        { commit: COMMIT },
        { ...NOT_AGENT_PLUGIN, publishedMarketplaces: [GOOGLE] },
      ).tools,
      ["claude-code", "npx-plugins"],
    );
  });

  it("lists Kiro first of the tools that can't install", () => {
    const options = pluginInstallOptions(
      plugin({ url: "https://gitlab.com/acme/plugins.git" }, AGENT_PLUGIN),
      BASE_URL,
      orgName,
    );
    assert.deepEqual(
      options.map((option) => [option.tool, "unavailable" in option]),
      [
        ["kiro", true],
        ["claude-code", true],
        ["codex", true],
        ["vscode", true],
      ],
    );
  });

  it("gives an unavailable tool its label and reason, and nothing else", () => {
    assert.deepEqual(
      optionsFor(
        { url: "https://gitlab.com/acme/plugins.git", commit: COMMIT },
        AGENT_PLUGIN,
      ).kiro,
      {
        tool: "kiro",
        label: "Kiro",
        unavailable:
          "Kiro imports a power only from github.com, and this plugin's repository is on another host.",
      },
    );
  });

  describe("Claude Code", () => {
    it("installs through each organization marketplace that lists it", () => {
      assert.deepEqual(
        optionsFor(
          { commit: COMMIT },
          { ...AGENT_PLUGIN, publishedMarketplaces: [GOOGLE, ECLIPSE] },
        ).claudeCode,
        [
          claudeCodeFor(GOOGLE, "google"),
          claudeCodeFor(ECLIPSE, "eclipse-theia"),
        ],
      );
    });

    // The published entry carries the commit as `sha`, so a ref doesn't stop
    // it the way it stops npx plugins.
    it("is offered when the approval names a ref", () => {
      assert.deepEqual(
        optionsFor(
          { ref: "0.3.11", pinned: true, commit: COMMIT },
          { publishedMarketplaces: [GOOGLE] },
        ).claudeCode,
        [claudeCodeFor(GOOGLE, "google")],
      );
    });

    it("is offered whether or not the plugin is an Agent Plugin", () => {
      assert.equal(
        optionsFor(
          { commit: COMMIT },
          { ...NOT_AGENT_PLUGIN, publishedMarketplaces: [GOOGLE] },
        ).claudeCode.length,
        1,
      );
    });

    function whyNotClaudeCode(options: ReturnType<typeof optionsFor>) {
      assert.equal(options.claudeCode.length, 1);
      return whyNot(options.claudeCode[0]);
    }

    it("is unavailable for a plugin no marketplace lists", () => {
      assert.equal(
        whyNotClaudeCode(
          optionsFor({ commit: COMMIT }, { publishedMarketplaces: [] }),
        ),
        "No organization's published marketplace lists this plugin, and Claude Code installs an approved plugin through one.",
      );
    });

    // Missing means unknown, and there is no entry to name.
    it("is unavailable in a feed without the listing", () => {
      assert.equal(
        whyNotClaudeCode(optionsFor({ commit: COMMIT })),
        "The registry data doesn't record which published marketplaces list this plugin, and Claude Code installs an approved plugin through one.",
      );
    });

    const NO_SHA =
      "The registry has no full commit SHA recorded for this plugin, so a published marketplace entry can't pin Claude Code to the approved version.";

    // Without the commit, the published entry has no sha to pin the install.
    it("is unavailable without a commit", () => {
      assert.equal(
        whyNotClaudeCode(optionsFor({}, { publishedMarketplaces: [GOOGLE] })),
        NO_SHA,
      );
    });

    // The publisher drops a commit Claude Code won't take, so there is no
    // `sha` either.
    it("is unavailable for a commit shorter than a full SHA", () => {
      assert.equal(
        whyNotClaudeCode(
          optionsFor(
            { commit: "7b4a44e" },
            { publishedMarketplaces: [GOOGLE] },
          ),
        ),
        NO_SHA,
      );
    });
  });

  describe("Claude Code MCP servers", () => {
    const github = { name: "github", transport: "http" };
    const actions = { name: "actions", transport: "stdio" };
    const listed = { commit: COMMIT };
    const NO_GITHUB =
      "Claude Code reads a plugin's MCP servers only from `.mcp.json` or `mcpServers` in `.claude-plugin/plugin.json`, and this plugin has neither, so the MCP server `github` won't be available there.";

    it("warns, naming the server, when there's no Claude Code MCP config", () => {
      assert.deepEqual(
        optionsFor(listed, {
          publishedMarketplaces: [GOOGLE],
          containedMcpServers: [github],
          mcpConfigFiles: [],
        }).claudeCode,
        [claudeCodeFor(GOOGLE, "google", [NO_GITHUB])],
      );
    });

    it("names every server", () => {
      assert.deepEqual(
        optionsFor(listed, {
          publishedMarketplaces: [GOOGLE],
          containedMcpServers: [github, actions],
          mcpConfigFiles: [],
        }).claudeCodeWarnings[0],
        [
          "Claude Code reads a plugin's MCP servers only from `.mcp.json` or `mcpServers` in `.claude-plugin/plugin.json`, and this plugin has neither, so the MCP servers `github` and `actions` won't be available there.",
        ],
      );
    });

    it("warns on every organization's option, Agent Plugin or not", () => {
      for (const verdict of [AGENT_PLUGIN, NOT_AGENT_PLUGIN]) {
        assert.deepEqual(
          optionsFor(listed, {
            ...verdict,
            publishedMarketplaces: [GOOGLE, ECLIPSE],
            containedMcpServers: [github],
            mcpConfigFiles: [],
          }).claudeCode,
          [
            claudeCodeFor(GOOGLE, "google", [NO_GITHUB]),
            claudeCodeFor(ECLIPSE, "eclipse-theia", [NO_GITHUB]),
          ],
        );
      }
    });

    for (const file of [".mcp.json", ".claude-plugin/plugin.json"]) {
      it(`doesn't warn when the plugin has ${file}`, () => {
        assert.deepEqual(
          optionsFor(listed, {
            publishedMarketplaces: [GOOGLE],
            containedMcpServers: [github],
            mcpConfigFiles: [file],
          }).claudeCodeWarnings[0],
          [],
        );
      });
    }

    it("doesn't warn when the plugin has no MCP servers", () => {
      assert.deepEqual(
        optionsFor(listed, {
          publishedMarketplaces: [GOOGLE],
          mcpConfigFiles: [],
        }).claudeCodeWarnings[0],
        [],
      );
    });

    // Missing means unknown, and a warning about an unknown would land on
    // every plugin with MCP servers.
    it("doesn't warn in a feed without mcpConfigFiles", () => {
      assert.deepEqual(
        optionsFor(listed, {
          publishedMarketplaces: [GOOGLE],
          containedMcpServers: [github],
        }).claudeCodeWarnings[0],
        [],
      );
    });
  });

  describe("npx plugins", () => {
    const commandWith = (lead: string) => ({
      tool: "npx-plugins",
      label: "Other agents",
      steps: [
        {
          kind: "command",
          lead,
          value: "npx plugins add gemini-cli-extensions/looker",
        },
      ],
      warnings: [EVERY_PLUGIN],
    });

    // Says, without naming it, that the plugin isn't in the shared format, so
    // the command is a best effort.
    it("offers a command when the approval names no ref", () => {
      assert.deepEqual(
        optionsFor({}, NOT_AGENT_PLUGIN).npxPlugins,
        commandWith(
          "Other agents might install this plugin with the command below, but it isn't packaged in the format they share, so whether it loads, and how, depends on the agent:",
        ),
      );
    });

    // An older feed has no verdict, which is unknown rather than false, so it
    // keeps the command it always had.
    it("offers a command in a feed without the verdict", () => {
      assert.deepEqual(
        optionsFor().npxPlugins,
        commandWith("For other agents, this plugin might be installable with:"),
      );
    });

    // An Agent Plugin has tools that install it at the approved commit.
    it("is not offered for an Agent Plugin", () => {
      assert.equal(optionsFor({}, AGENT_PLUGIN).npxPlugins, undefined);
    });

    it("offers no command for a tag, and says why", () => {
      assert.deepEqual(
        optionsFor({ ref: "0.3.10", pinned: true }, NOT_AGENT_PLUGIN)
          .npxPlugins,
        npxPluginsUnavailable("0.3.10"),
      );
    });

    // The CLI would clone the default branch, which is not the branch named.
    it("offers no command for a branch", () => {
      assert.deepEqual(
        optionsFor({ ref: "release-1.x", pinned: false }, NOT_AGENT_PLUGIN)
          .npxPlugins,
        npxPluginsUnavailable("release-1.x"),
      );
    });

    it("offers no command for a ref the feed hasn't classified", () => {
      assert.deepEqual(
        optionsFor({ ref: "0.3.10" }).npxPlugins,
        npxPluginsUnavailable("0.3.10"),
      );
    });

    it("offers no command for a URL that isn't safe to paste", () => {
      assert.deepEqual(
        optionsFor(
          { url: "https://github.com/acme/kit;echo" },
          NOT_AGENT_PLUGIN,
        ).npxPlugins,
        {
          tool: "npx-plugins",
          label: "Other agents",
          unavailable:
            "The command for `npx plugins` would contain a name or URL with characters that aren't safe to paste into a shell.",
        },
      );
    });

    it("says nothing about a ref for an Agent Plugin", () => {
      assert.equal(
        optionsFor({ ref: "0.3.10", pinned: true }, AGENT_PLUGIN).npxPlugins,
        undefined,
      );
    });
  });

  describe("Kiro", () => {
    it("points at the plugin's folder at the approved commit", () => {
      const [kiro] = pluginInstallOptions(
        {
          source: {
            url: "https://github.com/aws/agent-toolkit-for-aws.git",
            path: "plugins/aws-agents",
            commit: COMMIT,
          },
          containedMcpServers: [],
          ...AGENT_PLUGIN,
        },
        BASE_URL,
        orgName,
      );
      assert.deepEqual(
        kiro,
        kiroFor(
          `https://github.com/aws/agent-toolkit-for-aws/tree/${COMMIT}/plugins/aws-agents`,
        ),
      );
    });

    // Unlike npx plugins, a ref doesn't stop it, and a tag goes over as the
    // commit it was hashed at, since a tag can be moved.
    it("pins a plugin approved at a tag to its commit", () => {
      assert.deepEqual(
        optionsFor(
          { ref: "0.3.11", pinned: true, commit: COMMIT },
          AGENT_PLUGIN,
        ).kiro,
        kiroFor(
          `https://github.com/gemini-cli-extensions/looker/tree/${COMMIT}`,
        ),
      );
    });

    it("pins a plugin approved at a branch to its commit", () => {
      assert.deepEqual(
        optionsFor(
          { ref: "release-1.x", pinned: false, commit: COMMIT },
          AGENT_PLUGIN,
        ).kiro,
        kiroFor(
          `https://github.com/gemini-cli-extensions/looker/tree/${COMMIT}`,
        ),
      );
    });

    // Kiro won't load a plugin.json without `$schema`, and that is one of the
    // conformance checks.
    it("isn't offered for a plugin that isn't an Agent Plugin", () => {
      assert.equal(
        optionsFor({ commit: COMMIT }, NOT_AGENT_PLUGIN).kiro,
        undefined,
      );
    });

    // An older feed has no verdict, which is unknown rather than false.
    it("is offered in a feed without the verdict", () => {
      assert.deepEqual(
        optionsFor({ commit: COMMIT }).kiro,
        kiroFor(
          `https://github.com/gemini-cli-extensions/looker/tree/${COMMIT}`,
        ),
      );
    });

    // Kiro's import rejects any URL that isn't on github.com.
    it("is unavailable for a source on another host", () => {
      assert.equal(
        whyNot(
          optionsFor(
            { url: "https://gitlab.com/acme/plugins.git", commit: COMMIT },
            AGENT_PLUGIN,
          ).kiro,
        ),
        "Kiro imports a power only from github.com, and this plugin's repository is on another host.",
      );
    });

    // Without the commit, the link could only name a ref or HEAD, which may
    // no longer be what was approved.
    it("is unavailable without source.commit", () => {
      assert.equal(
        whyNot(optionsFor({ ref: "0.3.11" }, AGENT_PLUGIN).kiro),
        "The registry has no commit recorded for this plugin, so Kiro can't be pointed at the approved version.",
      );
    });

    // A missing verdict passes only the verdict check: the link would fail on
    // another host, and without a commit it can't name what was approved.
    it("is unavailable in a feed without the verdict on another host", () => {
      assert.equal(
        whyNot(
          optionsFor({
            url: "https://gitlab.com/acme/plugins.git",
            commit: COMMIT,
          }).kiro,
        ),
        "Kiro imports a power only from github.com, and this plugin's repository is on another host.",
      );
    });

    it("is unavailable in a feed without the verdict or source.commit", () => {
      assert.equal(
        whyNot(optionsFor({ ref: "0.3.11" }).kiro),
        "The registry has no commit recorded for this plugin, so Kiro can't be pointed at the approved version.",
      );
    });
  });
  describe("Codex", () => {
    const LISTED = {
      path: ".agents/plugins/marketplace.json",
      marketplaceName: "looker-plugins",
      entryName: "looker",
    };

    function codexFor(source: string) {
      return {
        tool: "codex",
        label: "Codex",
        steps: [
          {
            kind: "command",
            lead: "Add the repository's marketplace at the approved commit:",
            value: `codex plugin marketplace add ${source} --ref ${COMMIT}`,
          },
          {
            kind: "command",
            value: "codex plugin add looker@looker-plugins",
          },
        ],
        warnings: [],
      };
    }

    it("adds the repository's marketplace at the commit, then the entry", () => {
      assert.deepEqual(
        optionsFor(
          { commit: COMMIT },
          { ...AGENT_PLUGIN, marketplaceFiles: [LISTED] },
        ).codex,
        codexFor("gemini-cli-extensions/looker"),
      );
    });

    // The commit pins the marketplace file, and a local entry with it.
    it("is offered when the approval names a ref", () => {
      assert.deepEqual(
        optionsFor(
          { ref: "main", pinned: false, commit: COMMIT },
          { ...AGENT_PLUGIN, marketplaceFiles: [LISTED] },
        ).codex,
        codexFor("gemini-cli-extensions/looker"),
      );
    });

    // Both names are whatever the plugin's repository put in the file.
    it("is unavailable when a name or the URL isn't safe to paste", () => {
      const url = "https://gitlab.com/acme/plugins;echo";
      for (const [source, file] of [
        [{}, { ...LISTED, entryName: "looker; echo more" }],
        [{}, { ...LISTED, marketplaceName: "looker$(echo more)" }],
        [{ url }, LISTED],
      ] as const) {
        assert.deepEqual(
          optionsFor(
            { ...source, commit: COMMIT },
            { ...AGENT_PLUGIN, marketplaceFiles: [file] },
          ).codex,
          {
            tool: "codex",
            label: "Codex",
            unavailable:
              "The command for Codex would contain a name or URL with characters that aren't safe to paste into a shell.",
          },
        );
      }
    });

    it("takes the full git URL on another host", () => {
      assert.deepEqual(
        optionsFor(
          { url: "https://gitlab.com/acme/plugins.git", commit: COMMIT },
          { ...AGENT_PLUGIN, marketplaceFiles: [LISTED] },
        ).codex,
        codexFor("https://gitlab.com/acme/plugins.git"),
      );
    });

    it("reads the Claude marketplace file when it's the first Codex finds", () => {
      const option = optionsFor(
        { commit: COMMIT },
        {
          ...AGENT_PLUGIN,
          marketplaceFiles: [
            { ...LISTED, path: ".claude-plugin/marketplace.json" },
            { path: "marketplace.json", marketplaceName: "other" },
          ],
        },
      ).codex;
      assert.ok(option && "steps" in option);
    });

    // Codex stops at the first file it finds, listing or not.
    it("is unavailable when only a file Codex doesn't reach lists it", () => {
      assert.equal(
        whyNot(
          optionsFor(
            { commit: COMMIT },
            {
              ...AGENT_PLUGIN,
              marketplaceFiles: [
                {
                  path: ".agents/plugins/marketplace.json",
                  marketplaceName: "a",
                },
                { ...LISTED, path: ".claude-plugin/marketplace.json" },
              ],
            },
          ).codex,
        ),
        "Codex reads `.agents/plugins/marketplace.json` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.",
      );
    });

    it("is unavailable when a listing is only in a file Codex never reads", () => {
      assert.equal(
        whyNot(
          optionsFor(
            { commit: COMMIT },
            {
              ...AGENT_PLUGIN,
              marketplaceFiles: [{ ...LISTED, path: "marketplace.json" }],
            },
          ).codex,
        ),
        "Codex installs a plugin through a marketplace file in its repository, and this repository has none of the ones Codex reads.",
      );
    });

    it("isn't offered for a plugin that isn't an Agent Plugin", () => {
      assert.equal(
        optionsFor(
          { commit: COMMIT },
          { ...NOT_AGENT_PLUGIN, marketplaceFiles: [LISTED] },
        ).codex,
        undefined,
      );
    });

    it("is unavailable without source.commit", () => {
      assert.equal(
        whyNot(
          optionsFor({}, { ...AGENT_PLUGIN, marketplaceFiles: [LISTED] }).codex,
        ),
        "The registry has no commit recorded for this plugin, so Codex can't be pointed at the approved version.",
      );
    });

    it("is unavailable in a feed without marketplaceFiles", () => {
      assert.equal(
        whyNot(optionsFor({ commit: COMMIT }, AGENT_PLUGIN).codex),
        "The registry data doesn't record this repository's marketplace files, and Codex installs a plugin through one.",
      );
    });

    it("lists Codex after Kiro and Claude Code, and before VS Code", () => {
      assert.deepEqual(
        optionsFor(
          { commit: COMMIT },
          { publishedMarketplaces: [GOOGLE], marketplaceFiles: [LISTED] },
        ).tools,
        ["kiro", "claude-code", "codex", "vscode", "npx-plugins"],
      );
    });
  });
  describe("VS Code (GitHub Copilot)", () => {
    const LISTED = {
      path: "marketplace.json",
      marketplaceName: "looker-plugins",
      entryName: "looker",
    };

    function pinnedFor(warnings: string[] = []) {
      return {
        tool: "vscode",
        label: "VS Code (GitHub Copilot)",
        steps: [
          {
            kind: "paste",
            app: "VS Code",
            action: "Command Palette → Chat: Add Marketplace",
            value: `gemini-cli-extensions/looker#${COMMIT}`,
          },
          { kind: "install", app: "VS Code", value: "looker" },
        ],
        warnings,
      };
    }

    function directFor(warnings: string[] = []) {
      return {
        tool: "vscode",
        label: "VS Code (GitHub Copilot)",
        steps: [
          {
            kind: "paste",
            app: "VS Code",
            action: "Command Palette → Chat: Install Plugin from Source",
            value: "gemini-cli-extensions/looker",
          },
        ],
        warnings,
      };
    }

    const SUBFOLDER = { path: "plugins/looker", commit: COMMIT };

    describe("through the repository's marketplace", () => {
      it("adds the marketplace at the commit, then installs the entry", () => {
        assert.deepEqual(
          optionsFor({ commit: COMMIT }, { marketplaceFiles: [LISTED] }).vsCode,
          pinnedFor(),
        );
      });

      it("is offered for a plugin in a subfolder", () => {
        assert.deepEqual(
          optionsFor(SUBFOLDER, { marketplaceFiles: [LISTED] }).vsCode,
          pinnedFor(),
        );
      });

      // The commit pins the marketplace, and the entry inside it.
      it("is offered when the approval names a ref", () => {
        assert.deepEqual(
          optionsFor(
            { ref: "v1.0.0", pinned: true, commit: COMMIT },
            { marketplaceFiles: [LISTED] },
          ).vsCode,
          pinnedFor(),
        );
      });

      it("isn't offered for a plugin that isn't an Agent Plugin", () => {
        assert.equal(
          optionsFor(
            { commit: COMMIT },
            { ...NOT_AGENT_PLUGIN, marketplaceFiles: [LISTED] },
          ).vsCode,
          undefined,
        );
      });

      it("reads the Claude marketplace file when it's the first VS Code finds", () => {
        assert.deepEqual(
          optionsFor(SUBFOLDER, {
            marketplaceFiles: [
              {
                path: ".agents/plugins/marketplace.json",
                marketplaceName: "a",
              },
              { ...LISTED, path: ".claude-plugin/marketplace.json" },
            ],
          }).vsCode,
          pinnedFor(),
        );
      });

      // VS Code resolves entries under pluginRoot, the registry matched them
      // without it, so the entry named might be another plugin's.
      it("is unavailable when the file VS Code reads sets pluginRoot", () => {
        assert.equal(
          whyNot(
            optionsFor(
              { commit: COMMIT },
              { marketplaceFiles: [{ ...LISTED, pluginRoot: "./plugins" }] },
            ).vsCode,
          ),
          "VS Code reads `marketplace.json` as this repository's marketplace file, and it sets `pluginRoot`, which moves where VS Code looks for each plugin, so the registry can't tell which entry is this plugin.",
        );
      });

      // VS Code takes an empty pluginRoot for none, so the entry stands.
      it("is offered when the file VS Code reads sets an empty pluginRoot", () => {
        assert.deepEqual(
          optionsFor(
            { commit: COMMIT },
            { marketplaceFiles: [{ ...LISTED, pluginRoot: "" }] },
          ).vsCode,
          pinnedFor(),
        );
      });

      it("ignores pluginRoot in a file VS Code doesn't reach", () => {
        assert.deepEqual(
          optionsFor(
            { commit: COMMIT },
            {
              marketplaceFiles: [
                LISTED,
                {
                  path: ".claude-plugin/marketplace.json",
                  marketplaceName: "a",
                  pluginRoot: "./plugins",
                },
              ],
            },
          ).vsCode,
          pinnedFor(),
        );
      });

      // VS Code stops at the first file it finds, listing or not.
      it("is unavailable when only a file VS Code doesn't reach lists it", () => {
        assert.equal(
          whyNot(
            optionsFor(SUBFOLDER, {
              marketplaceFiles: [
                {
                  path: ".github/plugin/marketplace.json",
                  marketplaceName: "a",
                },
                { ...LISTED, path: ".claude-plugin/marketplace.json" },
              ],
            }).vsCode,
          ),
          "VS Code reads `.github/plugin/marketplace.json` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.",
        );
      });

      it("is unavailable when a listing is only in a file VS Code never reads", () => {
        assert.equal(
          whyNot(
            optionsFor(SUBFOLDER, {
              marketplaceFiles: [
                { ...LISTED, path: ".agents/plugins/marketplace.json" },
              ],
            }).vsCode,
          ),
          "This repository has none of the marketplace files VS Code reads, and without one VS Code installs the repository root, while this plugin is in `plugins/looker`.",
        );
      });

      it("is unavailable without source.commit", () => {
        assert.equal(
          whyNot(optionsFor({}, { marketplaceFiles: [LISTED] }).vsCode),
          "The registry has no commit recorded for this plugin, so VS Code can't be pointed at the approved version.",
        );
      });

      it("is unavailable for a source on another host", () => {
        assert.equal(
          whyNot(
            optionsFor(
              { url: "https://gitlab.com/acme/plugins.git", commit: COMMIT },
              { marketplaceFiles: [LISTED] },
            ).vsCode,
          ),
          "Installing in VS Code is only known to work for a repository on github.com, and this plugin's is on another host.",
        );
      });
    });

    describe("from source", () => {
      // VS Code ignores a #<sha> here but still displays it.
      it("installs the repository with no commit, for a root plugin and no ref", () => {
        assert.deepEqual(optionsFor({ commit: COMMIT }).vsCode, directFor());
      });

      it("is offered without source.commit", () => {
        assert.deepEqual(optionsFor({}).vsCode, directFor());
      });

      it("is offered when the only marketplace file is one VS Code never reads", () => {
        assert.deepEqual(
          optionsFor(
            { commit: COMMIT },
            {
              marketplaceFiles: [
                { ...LISTED, path: ".agents/plugins/marketplace.json" },
              ],
            },
          ).vsCode,
          directFor(),
        );
      });

      it("is offered in a feed without marketplaceFiles", () => {
        assert.deepEqual(
          optionsFor({ commit: COMMIT }, { marketplaceFiles: undefined })
            .vsCode,
          directFor(),
        );
      });

      // VS Code would read the repository as that marketplace, not as the
      // plugin.
      it("is unavailable when a file VS Code reads is there but doesn't list it", () => {
        assert.equal(
          whyNot(
            optionsFor(
              { commit: COMMIT },
              {
                marketplaceFiles: [
                  { path: "marketplace.json", marketplaceName: "other" },
                ],
              },
            ).vsCode,
          ),
          "VS Code reads `marketplace.json` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.",
        );
      });

      it("is unavailable when a file VS Code reads can't be parsed", () => {
        assert.equal(
          whyNot(
            optionsFor(
              { commit: COMMIT },
              { marketplaceFiles: [{ path: ".plugin/marketplace.json" }] },
            ).vsCode,
          ),
          "VS Code reads `.plugin/marketplace.json` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.",
        );
      });

      it("is unavailable for a plugin in a subfolder", () => {
        assert.equal(
          whyNot(optionsFor(SUBFOLDER).vsCode),
          "This repository has none of the marketplace files VS Code reads, and without one VS Code installs the repository root, while this plugin is in `plugins/looker`.",
        );
      });

      it("is unavailable when the approval names a ref", () => {
        assert.equal(
          whyNot(
            optionsFor({ ref: "main", pinned: false, commit: COMMIT }).vsCode,
          ),
          "Without a marketplace file in the repository, VS Code can only install this plugin from its default branch, not the approved `main`.",
        );
      });

      it("is unavailable for a source on another host", () => {
        assert.equal(
          whyNot(
            optionsFor({ url: "https://gitlab.com/acme/plugins.git" }).vsCode,
          ),
          "Installing in VS Code is only known to work for a repository on github.com, and this plugin's is on another host.",
        );
      });
    });

    describe("${PLUGIN_DATA}", () => {
      const store = {
        name: "store",
        transport: "stdio",
        usesPluginData: true as const,
      };
      const cache = { ...store, name: "cache" };
      const remote = { name: "remote", transport: "http" };

      it("warns on the marketplace form, naming the server", () => {
        assert.deepEqual(
          optionsFor(
            { commit: COMMIT },
            {
              marketplaceFiles: [LISTED],
              containedMcpServers: [store, remote],
            },
          ).vsCode,
          pinnedFor([
            "VS Code doesn't expand `${PLUGIN_DATA}`, which the MCP server `store` uses, so it may not work there.",
          ]),
        );
      });

      it("warns on the direct form, naming every server", () => {
        assert.deepEqual(
          optionsFor(
            { commit: COMMIT },
            { containedMcpServers: [store, remote, cache] },
          ).vsCode,
          directFor([
            "VS Code doesn't expand `${PLUGIN_DATA}`, which the MCP servers `store` and `cache` use, so they may not work there.",
          ]),
        );
      });

      it("doesn't warn when no server uses it", () => {
        assert.deepEqual(
          optionsFor({ commit: COMMIT }, { containedMcpServers: [remote] })
            .vsCode,
          directFor(),
        );
      });
    });
  });
});
