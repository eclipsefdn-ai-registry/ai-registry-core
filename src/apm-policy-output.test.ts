import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parse } from "yaml";
import {
  apmDependencyPattern,
  buildApmPolicy,
  renderApmPolicy,
  type ApmPolicyEntries,
} from "./apm-policy-output.js";
import { buildOrgMarketplace } from "./marketplace-output.js";
import type { McpEntry, PluginEntry, SkillEntry } from "./consolidate.js";

const COMMIT = "7b4a44e40e0112233445566778899aabbccddeef";
const ORG = { id: "theia", name: "Eclipse Theia" };

function approval(organizationId: string) {
  return {
    organizationId,
    date: "2026-09-11",
    configHash: "f400c1e06354",
    installConfigs: [],
  };
}

function skill(overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    skillId: "com.amazon.aws/amazon-bedrock",
    name: "amazon-bedrock",
    description: "Bedrock",
    source: {
      url: "https://github.com/aws/agent-toolkit-for-aws.git",
      path: "skills/core-skills/amazon-bedrock",
      commit: COMMIT,
    },
    contentHash: "7a81135b6af7",
    approvals: [approval("theia")],
    ...overrides,
  };
}

function plugin(overrides: Partial<PluginEntry> = {}): PluginEntry {
  return {
    pluginId: "io.github.googlecloudplatform/spanner-plugin",
    name: "spanner",
    description: "Spanner",
    source: {
      url: "https://github.com/GoogleCloudPlatform/spanner-plugin.git",
      commit: COMMIT,
    },
    contentHash: "49b0db08bdaa",
    containedSkills: [],
    containedMcpServers: [],
    isAgentPlugin: true,
    approvals: [approval("theia")],
    ...overrides,
  };
}

function server(overrides: Partial<McpEntry> = {}): McpEntry {
  return {
    serverId: "com.atlassian/atlassian-mcp-server",
    name: "Atlassian",
    description: "Atlassian",
    mcpRegistryVerified: true,
    approvals: [{ ...approval("theia"), installConfigs: [] }],
    ...overrides,
  };
}

function entries(overrides: Partial<ApmPolicyEntries> = {}): ApmPolicyEntries {
  return { mcp: [], skills: [], plugins: [], ...overrides };
}

// A source this can't write a pattern for is skipped with a warning, so a
// test that exercises one captures it. Same shape as marketplace-output.test.ts.
function buildQuietly(...args: Parameters<typeof buildApmPolicy>) {
  const warnings: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...w: unknown[]) => warnings.push(w);
  try {
    return { policy: buildApmPolicy(...args), warnings };
  } finally {
    console.warn = originalWarn;
  }
}

// --- apmDependencyPattern ---

describe("apmDependencyPattern", () => {
  it("drops the scheme and the .git suffix and appends the path", () => {
    assert.equal(
      apmDependencyPattern(
        "https://github.com/aws/agent-toolkit-for-aws.git",
        "plugins/aws-core",
      ),
      "github.com/aws/agent-toolkit-for-aws/plugins/aws-core",
    );
  });

  it("has no path segment for an artifact at the repository root", () => {
    for (const path of [undefined, "", ".", "./", "/"]) {
      assert.equal(
        apmDependencyPattern("https://github.com/github/lever.git", path),
        "github.com/github/lever",
      );
    }
  });

  it("keeps the case as written, since APM matches paths case-sensitively", () => {
    assert.equal(
      apmDependencyPattern(
        "https://github.com/GoogleCloudPlatform/spanner-plugin",
        "Skills/Admin/",
      ),
      "github.com/GoogleCloudPlatform/spanner-plugin/Skills/Admin",
    );
  });

  it("keeps every group of a nested GitLab project", () => {
    assert.equal(
      apmDependencyPattern(
        "https://gitlab.com/gitlab-org/ai/gitlab-duo-plugins.git",
        "./plugins/create-issue",
      ),
      "gitlab.com/gitlab-org/ai/gitlab-duo-plugins/plugins/create-issue",
    );
  });

  it("gives none for a source that isn't an http(s) repository URL", () => {
    assert.equal(apmDependencyPattern("git@github.com:a/b.git"), undefined);
    assert.equal(apmDependencyPattern("ssh://git@github.com/a/b"), undefined);
    assert.equal(apmDependencyPattern("https://github.com/"), undefined);
    assert.equal(apmDependencyPattern("not a url"), undefined);
  });

  it("gives none when a wildcard would allow more than was approved", () => {
    assert.equal(
      apmDependencyPattern("https://github.com/a/b.git", "skills/*"),
      undefined,
    );
    assert.equal(apmDependencyPattern("https://github.com/a/*"), undefined);
    assert.equal(
      apmDependencyPattern("https://github.com/a/b", "s[ab]"),
      undefined,
    );
  });
});

// --- buildApmPolicy ---

describe("buildApmPolicy", () => {
  it("allows the organization's skills, plugins and MCP servers", () => {
    const policy = buildApmPolicy(
      ORG,
      entries({
        skills: [skill()],
        plugins: [plugin()],
        mcp: [server()],
      }),
    );
    assert.deepEqual(policy, {
      name: "ai-registry-theia",
      version: "1.0.0",
      enforcement: "block",
      marketplace: { allow: [] },
      dependencies: {
        allow: [
          "github.com/GoogleCloudPlatform/spanner-plugin",
          "github.com/aws/agent-toolkit-for-aws/skills/core-skills/amazon-bedrock",
        ],
      },
      mcp: {
        self_defined: "deny",
        allow: ["com.atlassian/atlassian-mcp-server"],
      },
    });
  });

  it("refuses self-defined MCP servers unless an approved plugin outside the Agent Plugins format brings one", () => {
    const servers = [
      { name: "context7" },
    ] as PluginEntry["containedMcpServers"];
    const selfDefined = (plugins: PluginEntry[]) =>
      buildApmPolicy(ORG, entries({ plugins }))?.mcp.self_defined;

    // An Agent Plugin's servers are never seen by APM, so they don't count.
    assert.equal(
      selfDefined([plugin({ containedMcpServers: servers })]),
      "deny",
    );
    assert.equal(selfDefined([plugin({ isAgentPlugin: false })]), "deny");
    // APM would refuse these two plugins under "deny". A missing verdict
    // means unknown.
    assert.equal(
      selfDefined([
        plugin({ isAgentPlugin: false, containedMcpServers: servers }),
      ]),
      undefined,
    );
    assert.equal(
      selfDefined([
        plugin({ isAgentPlugin: undefined, containedMcpServers: servers }),
      ]),
      undefined,
    );
    // Another organization's plugin changes nothing here.
    assert.equal(
      selfDefined([
        plugin(),
        plugin({
          pluginId: "x/y",
          isAgentPlugin: false,
          containedMcpServers: servers,
          approvals: [approval("aws")],
        }),
      ]),
      "deny",
    );
  });

  it("leaves out what only another organization approved", () => {
    const policy = buildApmPolicy(
      ORG,
      entries({
        skills: [
          skill(),
          skill({ skillId: "x/y", approvals: [approval("aws")] }),
        ],
        plugins: [plugin({ approvals: [approval("google")] })],
        mcp: [
          server({ approvals: [{ ...approval("aws"), installConfigs: [] }] }),
        ],
      }),
    );
    assert.deepEqual(policy?.dependencies.allow, [
      "github.com/aws/agent-toolkit-for-aws/skills/core-skills/amazon-bedrock",
    ]);
    assert.deepEqual(policy?.mcp.allow, []);
  });

  it("counts a trust-derived approval, as the marketplace does", () => {
    const policy = buildApmPolicy(
      ORG,
      entries({
        plugins: [
          plugin({
            approvals: [
              approval("google"),
              { ...approval("theia"), viaTrust: "google" },
            ],
          }),
        ],
      }),
    );
    assert.deepEqual(policy?.dependencies.allow, [
      "github.com/GoogleCloudPlatform/spanner-plugin",
    ]);
  });

  it("allows the organization's marketplace and names each entry the way apm audit does", () => {
    const plugins = [
      plugin(),
      plugin({
        pluginId: "io.github.aws/aws-core",
        source: {
          url: "https://github.com/aws/agent-toolkit-for-aws.git",
          path: "plugins/aws-core",
          commit: COMMIT,
        },
      }),
    ];
    const marketplace = buildOrgMarketplace(plugins, ORG);
    const policy = buildApmPolicy(ORG, entries({ plugins }), marketplace);

    assert.deepEqual(policy?.marketplace.allow, [
      "ai.open-vsx.org/api/v1/orgs/theia/marketplace.json",
    ]);
    assert.deepEqual(policy?.dependencies.allow, [
      "_marketplace/ai-registry-theia/io.github.aws.aws-core",
      "_marketplace/ai-registry-theia/io.github.googlecloudplatform.spanner-plugin",
      "github.com/GoogleCloudPlatform/spanner-plugin",
      "github.com/aws/agent-toolkit-for-aws/plugins/aws-core",
    ]);
  });

  it("names only the entries the marketplace file lists", () => {
    // Both ids derive the entry name "a.b.c", so the file keeps one. The
    // policy still allows both repositories, for a direct install.
    const plugins = [
      plugin({
        pluginId: "a.b/c",
        source: { url: "https://github.com/a/one" },
      }),
      plugin({
        pluginId: "a/b.c",
        source: { url: "https://github.com/a/two" },
      }),
    ];
    const originalWarn = console.warn;
    console.warn = () => {};
    let marketplace;
    try {
      marketplace = buildOrgMarketplace(plugins, ORG);
    } finally {
      console.warn = originalWarn;
    }
    const policy = buildApmPolicy(ORG, entries({ plugins }), marketplace);
    assert.deepEqual(policy?.dependencies.allow, [
      "_marketplace/ai-registry-theia/a.b.c",
      "github.com/a/one",
      "github.com/a/two",
    ]);
  });

  it("allows the MCP servers of a plugin that isn't an Agent Plugin, by name", () => {
    const contained = [
      { name: "context7" },
    ] as PluginEntry["containedMcpServers"];
    const policyFor = (isAgentPlugin: boolean | undefined) =>
      buildApmPolicy(
        ORG,
        entries({
          plugins: [plugin({ isAgentPlugin, containedMcpServers: contained })],
        }),
      )?.mcp.allow;

    assert.deepEqual(policyFor(false), ["context7"]);
    // Unknown is treated as not one: leaving the name out would refuse the
    // plugin.
    assert.deepEqual(policyFor(undefined), ["context7"]);
    // APM never matches an Agent Plugin's servers, so the name would only
    // widen the list.
    assert.deepEqual(policyFor(true), []);
  });

  it("sorts and de-duplicates, whatever order the entries come in", () => {
    const a = skill({
      skillId: "a",
      source: { url: "https://github.com/z/r", path: "b" },
    });
    const b = skill({
      skillId: "b",
      source: { url: "https://github.com/z/r", path: "a" },
    });
    const dup = skill({
      skillId: "c",
      source: { url: "https://github.com/z/r.git", path: "a/" },
    });
    const servers = [
      server({ serverId: "b/b" }),
      server({ serverId: "a/a" }),
      server({ serverId: "b/b" }),
    ];

    const one = buildApmPolicy(
      ORG,
      entries({ skills: [a, b, dup], mcp: servers }),
    );
    const two = buildApmPolicy(
      ORG,
      entries({ skills: [dup, b, a], mcp: [...servers].reverse() }),
    );
    assert.deepEqual(one, two);
    assert.deepEqual(one?.dependencies.allow, [
      "github.com/z/r/a",
      "github.com/z/r/b",
    ]);
    assert.deepEqual(one?.mcp.allow, ["a/a", "b/b"]);
  });

  it("emits one pattern per path when a skill entry still carries several", () => {
    const policy = buildApmPolicy(
      ORG,
      entries({
        skills: [
          skill({
            source: { url: "https://github.com/a/b", path: ["x", "y"] },
          }),
        ],
      }),
    );
    assert.deepEqual(policy?.dependencies.allow, [
      "github.com/a/b/x",
      "github.com/a/b/y",
    ]);
  });

  it("skips a source it can't match exactly, with a warning", () => {
    const { policy, warnings } = buildQuietly(
      ORG,
      entries({
        skills: [
          skill(),
          skill({
            skillId: "x/ssh",
            source: { url: "git@github.com:a/b.git" },
          }),
        ],
      }),
    );
    assert.deepEqual(policy?.dependencies.allow, [
      "github.com/aws/agent-toolkit-for-aws/skills/core-skills/amazon-bedrock",
    ]);
    assert.equal(warnings.length, 1);
    assert.match(String(warnings[0][0]), /"x\/ssh".*"ai-registry-theia"/);
  });

  it("builds none for an organization with nothing to allow", () => {
    assert.equal(buildApmPolicy(ORG, entries()), undefined);
    assert.equal(
      buildApmPolicy(
        ORG,
        entries({ skills: [skill({ approvals: [approval("aws")] })] }),
      ),
      undefined,
    );
  });

  it("builds one for an organization that approved only MCP servers", () => {
    const policy = buildApmPolicy(ORG, entries({ mcp: [server()] }));
    // Empty, not missing: to APM a missing list allows everything.
    assert.deepEqual(policy?.dependencies.allow, []);
    assert.deepEqual(policy?.marketplace.allow, []);
  });
});

// --- renderApmPolicy ---

describe("renderApmPolicy", () => {
  const GENERATED_AT = "2026-12-14T06:00:04.512Z";
  const policy = buildApmPolicy(
    ORG,
    entries({ skills: [skill()], mcp: [server()] }),
  )!;

  it("parses back to the policy, with nothing but policy keys at the top level", () => {
    const text = renderApmPolicy(policy, ORG, GENERATED_AT);
    assert.deepEqual(parse(text), policy);
    assert.deepEqual(Object.keys(parse(text) as object), [
      "name",
      "version",
      "enforcement",
      "marketplace",
      "dependencies",
      "mcp",
    ]);
  });

  it("writes an empty list as one, not as a missing key", () => {
    assert.match(
      renderApmPolicy(policy, ORG, GENERATED_AT),
      /marketplace:\n {2}allow: \[\]\n/,
    );
  });

  it("carries the generation time and the policy's URL in the header comment", () => {
    const text = renderApmPolicy(policy, ORG, GENERATED_AT);
    const header = text.slice(0, text.indexOf("\n\n"));
    assert.ok(header.split("\n").every((line) => line.startsWith("#")));
    assert.match(header, /# Generated at 2026-12-14T06:00:04\.512Z\./);
    assert.match(
      header,
      /apm install --policy https:\/\/ai\.open-vsx\.org\/api\/v1\/orgs\/theia\/apm-policy\.yml/,
    );
  });

  it("states the MCP rules the policy carries", () => {
    const deny = renderApmPolicy(policy, ORG, GENERATED_AT);
    assert.match(deny, /mcp:\n {2}self_defined: deny\n {2}allow:/);
    assert.match(deny, /# {3}defines itself, under a listed name or not/);
    assert.match(deny, /# - check which registry an MCP server comes from/);

    const { self_defined: _, ...mcp } = policy.mcp;
    const warn = renderApmPolicy({ ...policy, mcp }, ORG, GENERATED_AT);
    assert.doesNotMatch(warn, /self_defined: deny/);
    assert.match(warn, /# - check what an MCP server runs/);
    assert.match(warn, /mcp\.self_defined is left at APM's default/);
  });

  it("says approved for an organization and listed for an inferred one", () => {
    assert.match(
      renderApmPolicy(policy, ORG, GENERATED_AT),
      /Eclipse Theia approved in the/,
    );
    const inferred = renderApmPolicy(
      policy,
      { ...ORG, inferred: true },
      GENERATED_AT,
    );
    assert.match(inferred, /listed for Eclipse Theia/);
    assert.match(inferred, /not an approval by Eclipse Theia/);
    assert.doesNotMatch(inferred, /Eclipse Theia approved/);
  });

  it("does not fold a long pattern onto a second line", () => {
    const long = `github.com/a/b/${"deep/".repeat(40)}end`;
    const text = renderApmPolicy(
      { ...policy, dependencies: { allow: [long] } },
      ORG,
      GENERATED_AT,
    );
    assert.ok(
      text.includes(`    - ${long}\n`) || text.includes(`  - ${long}\n`),
    );
  });

  it("keeps a line break in an organization name inside the comment", () => {
    const text = renderApmPolicy(
      policy,
      { id: "x", name: "A\nenforcement: off" },
      GENERATED_AT,
    );
    assert.deepEqual(parse(text), policy);
  });
});
