import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  type CodexMarketplace,
  parseCodexMarketplaces,
  planCodex,
} from "./codexPlan.js";
import type { CommandProbe, ToolPlan } from "./pluginTools.js";
import type { Plugin } from "./types.js";

const COMMIT = "7b4a44e40e0112233445566778899aabbccddeef";
const CODEX: CommandProbe = { found: true, output: "codex-cli 0.171.0\n" };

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
    isAgentPlugin: true,
    marketplaceFiles: [
      {
        path: ".agents/plugins/marketplace.json",
        marketplaceName: "acme",
        entryName: "notes",
      },
    ],
    approvals: [{ organizationId: "acme", date: "2026-01-02" }],
    ...overrides,
  };
}

const ADD = [
  "codex",
  "plugin",
  "marketplace",
  "add",
  "acme/plugins",
  "--ref",
  COMMIT,
];
const PLUGIN_ADD = ["codex", "plugin", "add", "notes@acme"];

function planWith(
  plugin: Plugin,
  codex: CommandProbe,
  codexMarketplaces?: Record<string, CodexMarketplace>,
): ToolPlan {
  return planCodex(plugin, { codex, codexMarketplaces });
}

describe("planCodex", () => {
  it("adds the repository's marketplace at the approved commit, then the entry", () => {
    assert.deepEqual(planWith(plugin(), CODEX), {
      kind: "run",
      actions: [
        { kind: "exec", argv: ADD },
        { kind: "exec", argv: PLUGIN_ADD },
      ],
      notes: [],
      warnings: [],
      success:
        "Installed `notes@acme` at the approved commit. Start a new Codex session to use it.",
    } satisfies ToolPlan);
  });

  // The approved commit, whatever ref the approval names: --ref pins the
  // marketplace file and its local entry with it.
  it("pins the commit when the approval tracks a branch", () => {
    const plan = planWith(
      plugin({
        source: { ...plugin().source, ref: "main", pinned: false },
      }),
      CODEX,
    );
    assert.equal(plan.kind, "run");
    assert.deepEqual(plan.kind === "run" && plan.actions[0], {
      kind: "exec",
      argv: ADD,
    });
  });

  it("passes the git URL for a host other than github.com", () => {
    const plan = planWith(
      plugin({
        source: { url: "https://gitlab.com/acme/plugins.git", commit: COMMIT },
      }),
      CODEX,
    );
    assert.deepEqual(plan.kind === "run" && plan.actions[0], {
      kind: "exec",
      argv: [
        "codex",
        "plugin",
        "marketplace",
        "add",
        "https://gitlab.com/acme/plugins.git",
        "--ref",
        COMMIT,
      ],
    });
  });

  it("reads the first marketplace file Codex looks for, in its order", () => {
    const plan = planWith(
      plugin({
        marketplaceFiles: [
          {
            path: ".claude-plugin/marketplace.json",
            marketplaceName: "claude",
            entryName: "notes-claude",
          },
          {
            path: ".agents/plugins/api_marketplace.json",
            marketplaceName: "api",
            entryName: "notes-api",
          },
        ],
      }),
      CODEX,
    );
    assert.deepEqual(plan.kind === "run" && plan.actions[1], {
      kind: "exec",
      argv: ["codex", "plugin", "add", "notes-api@api"],
    });
  });

  // The website's reasons, verbatim (website/src/installCommand.ts).
  describe("unavailable", () => {
    for (const [what, overrides, reason] of [
      [
        "without a commit",
        { source: { url: "https://github.com/acme/plugins.git" } },
        "The registry has no commit recorded for this plugin, so Codex can't be pointed at the approved version.",
      ],
      [
        "in a feed without marketplace files",
        { marketplaceFiles: undefined },
        "The registry data doesn't record this repository's marketplace files, and Codex installs a plugin through one.",
      ],
      [
        "with none of the files Codex reads",
        {
          marketplaceFiles: [
            {
              path: ".github/plugin/marketplace.json",
              marketplaceName: "acme",
              entryName: "notes",
            },
          ],
        },
        "Codex installs a plugin through a marketplace file in its repository, and this repository has none of the ones Codex reads.",
      ],
      [
        "when the first file Codex reads doesn't list it",
        {
          marketplaceFiles: [
            {
              path: ".agents/plugins/marketplace.json",
              marketplaceName: "acme",
            },
            {
              path: ".claude-plugin/marketplace.json",
              marketplaceName: "claude",
              entryName: "notes",
            },
          ],
        },
        "Codex reads `.agents/plugins/marketplace.json` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.",
      ],
      [
        "when the file can't be parsed",
        {
          marketplaceFiles: [{ path: ".agents/plugins/marketplace.json" }],
        },
        "Codex reads `.agents/plugins/marketplace.json` as this repository's marketplace file, and it doesn't list this plugin from a path in the repository.",
      ],
      [
        "when a name isn't safe to paste into a shell",
        {
          marketplaceFiles: [
            {
              path: ".agents/plugins/marketplace.json",
              marketplaceName: "acme",
              entryName: "notes; echo more",
            },
          ],
        },
        "The command for Codex would contain a name or URL with characters that aren't safe to paste into a shell.",
      ],
    ] satisfies [string, Partial<Plugin>, string][]) {
      it(what, () => {
        assert.deepEqual(planWith(plugin(overrides), CODEX), {
          kind: "unavailable",
          reason,
        });
      });
    }

    // Unavailable outranks a missing codex: following printed steps that
    // can't install the approved commit would be no better.
    it("before looking at codex itself", () => {
      assert.equal(
        planWith(plugin({ marketplaceFiles: [] }), { found: false }).kind,
        "unavailable",
      );
    });
  });

  describe("manual, when codex can't run the steps", () => {
    const steps = [ADD.join(" "), PLUGIN_ADD.join(" ")];
    for (const [what, probe, hint] of [
      ["not on PATH", { found: false }, "`codex` wasn't found on PATH."],
      [
        "below 0.131.0",
        { found: true, output: "codex-cli 0.130.0" },
        "Upgrade Codex to 0.131.0 or later, and this CLI runs these for you.",
      ],
      [
        "with a version it can't read",
        { found: true, output: "something else" },
        "Couldn't read the Codex version from `codex --version`.",
      ],
    ] satisfies [string, CommandProbe, string][]) {
      it(what, () => {
        assert.deepEqual(planWith(plugin(), probe), {
          kind: "manual",
          steps,
          hint,
        });
      });
    }

    it("runs at exactly 0.131.0", () => {
      assert.equal(
        planWith(plugin(), { found: true, output: "codex-cli 0.131.0" }).kind,
        "run",
      );
    });
  });

  describe("with a marketplace of that name already added", () => {
    const OLD = "0123456789abcdef0123456789abcdef01234567";
    const added = (
      entry: CodexMarketplace,
    ): Record<string, CodexMarketplace> => ({ acme: entry });
    const REMOVE = ["codex", "plugin", "marketplace", "remove", "acme"];
    const RESTORE = [
      "codex",
      "plugin",
      "marketplace",
      "add",
      "acme/plugins",
      "--ref",
      OLD,
    ];

    for (const source of [
      "https://github.com/acme/plugins.git",
      "https://github.com/acme/plugins",
      "acme/plugins",
    ]) {
      it(`skips the add when ${source} is added at the approved commit`, () => {
        assert.deepEqual(
          planWith(plugin(), CODEX, added({ source, ref: COMMIT })),
          {
            kind: "run",
            actions: [{ kind: "exec", argv: PLUGIN_ADD }],
            notes: [
              "The Codex marketplace `acme` is already added at the approved commit, so only the plugin is installed.",
            ],
            warnings: [],
            success:
              "Installed `notes@acme` at the approved commit. Start a new Codex session to use it.",
          } satisfies ToolPlan,
        );
      });
    }

    it("takes the approved commit in capitals for the approved commit", () => {
      const plan = planWith(
        plugin(),
        CODEX,
        added({ source: "acme/plugins", ref: COMMIT.toUpperCase() }),
      );
      assert.deepEqual(plan.kind === "run" && plan.actions, [
        { kind: "exec", argv: PLUGIN_ADD },
      ]);
    });

    it("moves an earlier pin to the approved commit, restoring it if the add fails", () => {
      assert.deepEqual(
        planWith(
          plugin(),
          CODEX,
          added({ source: "https://github.com/acme/plugins.git", ref: OLD }),
        ),
        {
          kind: "run",
          actions: [
            { kind: "exec", argv: REMOVE },
            {
              kind: "exec",
              argv: ADD,
              onFailure: [{ kind: "exec", argv: RESTORE }],
            },
            { kind: "exec", argv: PLUGIN_ADD },
          ],
          notes: [
            `Moves the Codex marketplace \`acme\` from \`${OLD}\` to the approved commit.`,
          ],
          warnings: [],
          success:
            "Installed `notes@acme` at the approved commit. Start a new Codex session to use it.",
        } satisfies ToolPlan,
      );
    });

    it("prints the move as steps when codex can't run it", () => {
      assert.deepEqual(
        planWith(
          plugin(),
          { found: false },
          added({ source: "acme/plugins", ref: OLD }),
        ),
        {
          kind: "manual",
          steps: [REMOVE.join(" "), ADD.join(" "), PLUGIN_ADD.join(" ")],
          hint: "`codex` wasn't found on PATH.",
        },
      );
    });

    it("ignores marketplaces of other names", () => {
      const plan = planWith(plugin(), CODEX, {
        other: { source: "https://gitlab.com/x/y.git", ref: "main" },
      });
      assert.deepEqual(plan.kind === "run" && plan.actions[0], {
        kind: "exec",
        argv: ADD,
      });
    });

    describe("unavailable, leaving it to the user to remove", () => {
      const remove = "run `codex plugin marketplace remove acme` first.";
      for (const [what, entry, reason] of [
        [
          "at a branch",
          { source: "https://github.com/acme/plugins.git", ref: "main" },
          `The Codex marketplace \`acme\` is already added at \`main\`; ${remove}`,
        ],
        [
          "at a short SHA",
          { source: "acme/plugins", ref: "0123456" },
          `The Codex marketplace \`acme\` is already added at \`0123456\`; ${remove}`,
        ],
        [
          "with no ref",
          { source: "https://github.com/acme/plugins.git" },
          `The Codex marketplace \`acme\` is already added from \`https://github.com/acme/plugins.git\` with no ref; ${remove}`,
        ],
        [
          "from another source",
          { source: "https://github.com/someone/fork.git", ref: COMMIT },
          `The Codex marketplace \`acme\` is already added from \`https://github.com/someone/fork.git\`; ${remove}`,
        ],
        [
          "from no source it records",
          { ref: COMMIT },
          `The Codex marketplace \`acme\` is already added from another source; ${remove}`,
        ],
      ] satisfies [string, CodexMarketplace, string][]) {
        it(what, () => {
          assert.deepEqual(planWith(plugin(), CODEX, added(entry)), {
            kind: "unavailable",
            reason,
          });
        });
      }

      it("even when codex is missing", () => {
        assert.equal(
          planWith(
            plugin(),
            { found: false },
            added({ source: "acme/plugins", ref: "main" }),
          ).kind,
          "unavailable",
        );
      });
    });
  });
});

describe("parseCodexMarketplaces", () => {
  it("reads each marketplace's source and ref", () => {
    const text = [
      'model = "o4"',
      "",
      "[marketplaces.acme]",
      'source_type = "git"',
      'source = "https://github.com/acme/plugins.git"',
      `ref = "${COMMIT}"`,
      "",
      "[marketplaces.local]",
      'source_type = "local"',
      'source = "/home/me/market"',
      "",
      '[plugins."notes@acme"]',
      "enabled = true",
    ].join("\n");
    assert.deepEqual(parseCodexMarketplaces({ kind: "read", text }), {
      acme: { source: "https://github.com/acme/plugins.git", ref: COMMIT },
      local: { source: "/home/me/market" },
    });
  });

  it("drops values that aren't strings", () => {
    assert.deepEqual(
      parseCodexMarketplaces({
        kind: "read",
        text: "[marketplaces.acme]\nsource = 3\nref = true\n",
      }),
      { acme: {} },
    );
  });

  // Unknown state counts as not added, and `marketplace add` decides.
  for (const [what, read] of [
    ["a missing file", { kind: "missing" }],
    ["an unreadable file", { kind: "unreadable", error: "EACCES" }],
    ["a file that isn't TOML", { kind: "read", text: "[marketplaces" }],
    ["a file without marketplaces", { kind: "read", text: 'model = "o4"' }],
    [
      "marketplaces that aren't a table",
      { kind: "read", text: 'marketplaces = "x"' },
    ],
  ] satisfies [string, Parameters<typeof parseCodexMarketplaces>[0]][]) {
    it(`finds none in ${what}`, () => {
      assert.deepEqual(parseCodexMarketplaces(read), {});
    });
  }
});
