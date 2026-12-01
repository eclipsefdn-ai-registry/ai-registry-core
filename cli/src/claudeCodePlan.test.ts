import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  type ClaudeCodeContext,
  claudeCodeCandidates,
  parseClaudeInstalled,
  parseClaudeMarketplaces,
  planClaudeCode,
} from "./claudeCodePlan.js";
import type { ClaudeCodeProbe, ToolPlan } from "./pluginTools.js";
import type { Plugin } from "./types.js";

const COMMIT = "7b4a44e40e0112233445566778899aabbccddeef";
const OTHER_COMMIT = "0123456789abcdef0123456789abcdef01234567";
const REGISTRY = "https://ai.example.org/api/v1/";
const MARKETPLACE_URL =
  "https://ai.example.org/api/v1/orgs/acme/marketplace.json";
const INSTALLED_FILE = "/home/me/.claude/plugins/installed_plugins.json";

function plugin(overrides: Partial<Plugin> = {}): Plugin {
  return {
    pluginId: "io.github.acme/notes",
    name: "notes",
    source: {
      url: "https://github.com/acme/plugins.git",
      path: "plugins/notes",
      commit: COMMIT,
    },
    containedMcpServers: [],
    isAgentPlugin: false,
    publishedMarketplaces: [
      {
        orgId: "acme",
        marketplaceName: "ai-registry-acme",
        entryName: "io.github.acme.notes",
      },
    ],
    mcpConfigFiles: [],
    approvals: [{ organizationId: "acme", date: "2026-01-02" }],
    ...overrides,
  };
}

const NAMES: Record<string, string> = { acme: "Acme", beta: "Beta" };

function context(overrides: Partial<ClaudeCodeContext> = {}): {
  claudeCode: ClaudeCodeContext;
} {
  return {
    claudeCode: {
      listing: plugin().publishedMarketplaces![0],
      requireApprovalFrom: "off",
      orgName: (id) => NAMES[id] ?? id,
      registry: REGISTRY,
      storeRoot: "/data/ai-registry",
      ...overrides,
    },
  };
}

function probe(overrides: Partial<ClaudeCodeProbe> = {}): {
  claudeCode: ClaudeCodeProbe;
} {
  return {
    claudeCode: {
      found: true,
      marketplaces: [],
      installedFile: INSTALLED_FILE,
      installed: {},
      ...overrides,
    },
  };
}

const ENTRY = "io.github.acme.notes@ai-registry-acme";
const ADD = ["claude", "plugin", "marketplace", "add", MARKETPLACE_URL];
const UPDATE = [
  "claude",
  "plugin",
  "marketplace",
  "update",
  "ai-registry-acme",
];
const INSTALL = ["claude", "plugin", "install", ENTRY, "--scope", "user"];
const SUCCESS = `Installed \`${ENTRY}\` from Acme's marketplace. It loads the next time Claude Code starts, or run \`/reload-plugins\` in a running session.`;
const FROM_ACME = "From Acme's published marketplace `ai-registry-acme`.";

describe("planClaudeCode", () => {
  it("adds the organization's published marketplace, then installs the entry at user scope", () => {
    assert.deepEqual(planClaudeCode(plugin(), probe(), context()), {
      kind: "run",
      actions: [
        { kind: "exec", argv: ADD },
        { kind: "exec", argv: INSTALL },
      ],
      notes: [FROM_ACME],
      warnings: [],
      success: SUCCESS,
    } satisfies ToolPlan);
  });

  it("builds the marketplace URL under a registry given without a trailing slash", () => {
    const plan = planClaudeCode(
      plugin(),
      probe(),
      context({ registry: "https://ai.example.org/api/v1" }),
    );
    assert.deepEqual(plan.kind === "run" && plan.actions[0], {
      kind: "exec",
      argv: ADD,
    });
  });

  it("updates the marketplace when it is already added from the same source", () => {
    const plan = planClaudeCode(
      plugin(),
      probe({
        marketplaces: [
          { name: "ai-registry-acme", source: "url", url: MARKETPLACE_URL },
        ],
      }),
      context(),
    );
    assert.deepEqual(plan.kind === "run" && plan.actions, [
      { kind: "exec", argv: UPDATE },
      { kind: "exec", argv: INSTALL },
    ]);
  });

  it("is unavailable when a marketplace of that name is added from another source", () => {
    assert.deepEqual(
      planClaudeCode(
        plugin(),
        probe({
          marketplaces: [
            {
              name: "ai-registry-acme",
              source: "url",
              url: "https://staging.example.org/api/v1/orgs/acme/marketplace.json",
            },
          ],
        }),
        context(),
      ),
      {
        kind: "unavailable",
        reason:
          "The Claude Code marketplace `ai-registry-acme` is already added from `https://staging.example.org/api/v1/orgs/acme/marketplace.json`; run `claude plugin marketplace remove ai-registry-acme` to use this registry.",
      } satisfies ToolPlan,
    );
  });

  it("adds and then updates when Claude Code's marketplaces can't be read", () => {
    const plan = planClaudeCode(
      plugin(),
      probe({ marketplaces: undefined }),
      context(),
    );
    assert.equal(plan.kind, "run");
    assert.deepEqual(plan.kind === "run" && plan.actions, [
      { kind: "exec", argv: ADD },
      { kind: "exec", argv: UPDATE },
      { kind: "exec", argv: INSTALL },
    ]);
  });

  describe("from a local registry directory", () => {
    const DIR = "/data/ai-registry/marketplaces/acme";
    const FILE = `${DIR}/.claude-plugin/marketplace.json`;
    const local = (overrides: Partial<ClaudeCodeContext> = {}) =>
      context({
        registry: "dist/api/v1",
        localFile: { kind: "read", text: '{"name":"ai-registry-acme"}' },
        ...overrides,
      });
    const WRITE = {
      kind: "write-file" as const,
      path: FILE,
      contents: '{"name":"ai-registry-acme"}',
    };

    it("copies the organization's file where Claude Code reads a local marketplace, and adds that folder", () => {
      const plan = planClaudeCode(plugin(), probe(), local());
      assert.deepEqual(plan.kind === "run" && plan.actions, [
        WRITE,
        {
          kind: "exec",
          argv: ["claude", "plugin", "marketplace", "add", DIR],
        },
        { kind: "exec", argv: INSTALL },
      ]);
    });

    for (const [what, added] of [
      ["folder", { name: "ai-registry-acme", source: "directory", path: DIR }],
      ["file", { name: "ai-registry-acme", source: "file", path: FILE }],
    ] as const) {
      it(`counts the marketplace added from that ${what} as the same source`, () => {
        const plan = planClaudeCode(
          plugin(),
          probe({ marketplaces: [added] }),
          local(),
        );
        assert.deepEqual(plan.kind === "run" && plan.actions, [
          WRITE,
          { kind: "exec", argv: UPDATE },
          { kind: "exec", argv: INSTALL },
        ]);
      });
    }

    it("is unavailable when the organization's file can't be read from the registry", () => {
      assert.deepEqual(
        planClaudeCode(
          plugin(),
          probe(),
          local({ localFile: { kind: "missing" } }),
        ),
        {
          kind: "unavailable",
          reason:
            "Couldn't read `dist/api/v1/orgs/acme/marketplace.json`, Acme's published marketplace, from the registry.",
        } satisfies ToolPlan,
      );
    });

    it("still writes the copy when claude is missing, so the steps point at it", () => {
      assert.deepEqual(
        planClaudeCode(plugin(), probe({ found: false }), local()),
        {
          kind: "manual",
          steps: [
            `claude plugin marketplace add ${DIR}`,
            `claude plugin install ${ENTRY}`,
          ],
          hint: "`claude` wasn't found on PATH.",
          actions: [WRITE],
        } satisfies ToolPlan,
      );
    });
  });

  it("gives both steps when claude is missing", () => {
    assert.deepEqual(
      planClaudeCode(plugin(), probe({ found: false }), context()),
      {
        kind: "manual",
        steps: [
          `claude plugin marketplace add ${MARKETPLACE_URL}`,
          `claude plugin install ${ENTRY}`,
        ],
        hint: "`claude` wasn't found on PATH.",
      } satisfies ToolPlan,
    );
  });

  describe("already installed", () => {
    it("is done when the user-scope install is at the approved commit", () => {
      assert.deepEqual(
        planClaudeCode(
          plugin(),
          probe({
            installed: {
              [ENTRY]: [{ scope: "user", gitCommitSha: COMMIT.toUpperCase() }],
            },
          }),
          context(),
        ),
        {
          kind: "done",
          message: `\`${ENTRY}\` is already installed at the approved commit.`,
        } satisfies ToolPlan,
      );
    });

    it("asks for an uninstall when it is installed at another commit", () => {
      assert.deepEqual(
        planClaudeCode(
          plugin(),
          probe({
            installed: {
              [ENTRY]: [{ scope: "user", gitCommitSha: OTHER_COMMIT }],
            },
          }),
          context(),
        ),
        {
          kind: "manual",
          steps: [
            `claude plugin uninstall ${ENTRY}`,
            "Run this install again.",
          ],
          hint: `\`${ENTRY}\` is installed at \`${OTHER_COMMIT}\`, not the approved commit, and \`claude plugin install\` doesn't move an installed plugin.`,
        } satisfies ToolPlan,
      );
    });

    it("asks for an uninstall when the install records no commit", () => {
      const plan = planClaudeCode(
        plugin(),
        probe({ installed: { [ENTRY]: [{ scope: "user" }] } }),
        context(),
      );
      assert.equal(plan.kind, "manual");
      assert.equal(
        plan.kind === "manual" && plan.hint,
        `\`${ENTRY}\` is installed, but Claude Code doesn't say at which commit, and \`claude plugin install\` doesn't move an installed plugin.`,
      );
    });

    it("gives every step, uninstall included, when the installed plugins file can't be read", () => {
      assert.deepEqual(
        planClaudeCode(plugin(), probe({ installed: undefined }), context()),
        {
          kind: "manual",
          steps: [
            ADD.join(" "),
            `claude plugin uninstall ${ENTRY}, if \`claude plugin list\` shows it installed`,
            `claude plugin install ${ENTRY}`,
          ],
          hint: `Couldn't read ${INSTALLED_FILE} to tell whether \`${ENTRY}\` is installed at another commit, and \`claude plugin install\` doesn't move an installed plugin.`,
        } satisfies ToolPlan,
      );
    });

    it("ignores installs at project or local scope", () => {
      const plan = planClaudeCode(
        plugin(),
        probe({
          installed: {
            [ENTRY]: [{ scope: "project", gitCommitSha: OTHER_COMMIT }],
          },
        }),
        context(),
      );
      assert.equal(plan.kind, "run");
    });
  });

  // Mirrors claudeCodeOptions in website/src/installCommand.ts, verbatim.
  describe("the website's unavailable reasons", () => {
    it("without the published marketplaces field", () => {
      assert.deepEqual(
        planClaudeCode(
          plugin({ publishedMarketplaces: undefined }),
          probe(),
          context(),
        ),
        {
          kind: "unavailable",
          reason:
            "The registry data doesn't record which published marketplaces list this plugin, and Claude Code installs an approved plugin through one.",
        } satisfies ToolPlan,
      );
    });

    it("when no published marketplace lists it", () => {
      assert.deepEqual(
        planClaudeCode(
          plugin({ publishedMarketplaces: [] }),
          probe(),
          context({ listing: undefined }),
        ),
        {
          kind: "unavailable",
          reason:
            "No organization's published marketplace lists this plugin, and Claude Code installs an approved plugin through one.",
        } satisfies ToolPlan,
      );
    });

    for (const commit of [undefined, COMMIT.slice(0, 12)]) {
      it(`with ${commit ? "a short" : "no"} commit`, () => {
        assert.deepEqual(
          planClaudeCode(
            plugin({ source: { ...plugin().source, commit } }),
            probe(),
            context(),
          ),
          {
            kind: "unavailable",
            reason:
              "The registry has no full commit SHA recorded for this plugin, so a published marketplace entry can't pin Claude Code to the approved version.",
          } satisfies ToolPlan,
        );
      });
    }

    it("ahead of a missing claude", () => {
      const plan = planClaudeCode(
        plugin({ publishedMarketplaces: [] }),
        probe({ found: false }),
        context({ listing: undefined }),
      );
      assert.equal(plan.kind, "unavailable");
    });
  });

  it("is unavailable when the guardrail accepts none of the organizations listing it", () => {
    assert.deepEqual(
      planClaudeCode(
        plugin(),
        probe(),
        context({ listing: undefined, requireApprovalFrom: ["beta", "gamma"] }),
      ),
      {
        kind: "unavailable",
        reason:
          "No organization the guardrail accepts (beta, gamma) lists this plugin in its published marketplace, and Claude Code installs an approved plugin through one. It's listed by Acme (acme).",
      } satisfies ToolPlan,
    );
  });

  describe("the website's MCP server warning", () => {
    const servers = [{ name: "notes-db" }, { name: "search" }];

    it("names the servers when the plugin has none of the files Claude Code reads them from", () => {
      const plan = planClaudeCode(
        plugin({ containedMcpServers: servers }),
        probe(),
        context(),
      );
      assert.deepEqual(plan.kind === "run" && plan.warnings, [
        "Claude Code reads a plugin's MCP servers only from `.mcp.json` or `mcpServers` in `.claude-plugin/plugin.json`, and this plugin has neither, so the MCP servers `notes-db` and `search` won't be available there.",
      ]);
    });

    it("is absent when the plugin has one of those files", () => {
      const plan = planClaudeCode(
        plugin({ containedMcpServers: servers, mcpConfigFiles: [".mcp.json"] }),
        probe(),
        context(),
      );
      assert.deepEqual(plan.kind === "run" && plan.warnings, []);
    });

    it("is absent for a feed that predates mcpConfigFiles", () => {
      const plan = planClaudeCode(
        plugin({ containedMcpServers: servers, mcpConfigFiles: undefined }),
        probe(),
        context(),
      );
      assert.deepEqual(plan.kind === "run" && plan.warnings, []);
    });
  });
});

describe("claudeCodeCandidates", () => {
  const listings = [
    { orgId: "acme", marketplaceName: "a", entryName: "n" },
    { orgId: "beta", marketplaceName: "b", entryName: "n" },
    { orgId: "gamma", marketplaceName: "g", entryName: "n" },
  ];

  it("takes every listing with the guardrail off", () => {
    assert.deepEqual(
      claudeCodeCandidates({ publishedMarketplaces: listings }, "off"),
      listings,
    );
  });

  it("keeps the listings of the organizations the guardrail accepts, in the feed's order", () => {
    assert.deepEqual(
      claudeCodeCandidates({ publishedMarketplaces: listings }, [
        "gamma",
        "beta",
      ]),
      [listings[1], listings[2]],
    );
  });

  it("has none without the field", () => {
    assert.deepEqual(claudeCodeCandidates({}, "off"), []);
  });
});

describe("parseClaudeMarketplaces", () => {
  it("reads each marketplace's name and source", () => {
    assert.deepEqual(
      parseClaudeMarketplaces(
        JSON.stringify([
          {
            name: "reg-web",
            source: "url",
            url: "http://127.0.0.1:8766/y1/marketplace.json",
            installLocation: "/c/plugins/marketplaces/reg-web",
          },
          { name: "reg-file", source: "directory", path: "/fm" },
          { source: "url" },
          "junk",
        ]),
      ),
      [
        {
          name: "reg-web",
          source: "url",
          url: "http://127.0.0.1:8766/y1/marketplace.json",
        },
        { name: "reg-file", source: "directory", path: "/fm" },
      ],
    );
  });

  for (const [what, output] of [
    ["isn't JSON", "Error: something"],
    ["isn't a list", '{"name":"x"}'],
    ["is empty", ""],
  ]) {
    it(`reads output that ${what} as unknown`, () => {
      assert.equal(parseClaudeMarketplaces(output), undefined);
    });
  }
});

describe("parseClaudeInstalled", () => {
  it("reads each plugin's installs, with their scope and commit", () => {
    assert.deepEqual(
      parseClaudeInstalled({
        kind: "read",
        text: JSON.stringify({
          version: 2,
          plugins: {
            "org.demo@reg-org": [
              {
                scope: "user",
                installPath: "/c/cache/reg-org/org-demo/1.0.0",
                version: "1.0.0",
                gitCommitSha: COMMIT,
              },
              { scope: "project", projectPath: "/p" },
              "junk",
            ],
            "other@reg-org": "junk",
          },
        }),
      }),
      {
        "org.demo@reg-org": [
          { scope: "user", gitCommitSha: COMMIT },
          { scope: "project" },
        ],
      },
    );
  });

  it("reads a missing file as nothing installed", () => {
    assert.deepEqual(parseClaudeInstalled({ kind: "missing" }), {});
  });

  for (const [what, read] of [
    ["can't be read", { kind: "unreadable", error: "EACCES" }],
    ["isn't JSON", { kind: "read", text: "{" }],
    ["has no plugins", { kind: "read", text: '{"version":2}' }],
  ] as const) {
    it(`reads a file that ${what} as unknown`, () => {
      assert.equal(parseClaudeInstalled(read), undefined);
    });
  }
});
