import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { apmSetup, apmBlockLink } from "./apmSetup";

const BOTH = { hasMarketplace: true, hasApmPolicy: true };

const listing = (orgId: string, entryName: string) => ({
  orgId,
  marketplaceName: `ai-registry-${orgId}`,
  entryName,
});

const spanner = {
  pluginId: "io.github.googlecloudplatform/spanner-plugin",
  isAgentPlugin: true,
  publishedMarketplaces: [
    listing("google", "io.github.googlecloudplatform.spanner-plugin"),
    listing("theia", "io.github.googlecloudplatform.spanner-plugin"),
  ],
};

const createIssue = {
  pluginId: "com.gitlab.gitlab-org/create-issue",
  isAgentPlugin: false,
  publishedMarketplaces: [
    listing("theia", "com.gitlab.gitlab-org.create-issue"),
  ],
};

describe("apmSetup", () => {
  it("declares the organization's marketplace with one of its plugins as the dependency", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [spanner]);
    assert.equal(
      setup?.apmYml,
      [
        "targets: [copilot]",
        "marketplaces:",
        "  - name: ai-registry-theia",
        "    source: https://ai.open-vsx.org/api/v1/orgs/theia/marketplace.json",
        "dependencies:",
        "  apm:",
        "    - { name: io.github.googlecloudplatform.spanner-plugin, marketplace: ai-registry-theia }",
      ].join("\n"),
    );
    assert.equal(
      setup?.examplePluginId,
      "io.github.googlecloudplatform/spanner-plugin",
    );
  });

  it("points both commands at the organization's policy", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [spanner]);
    assert.equal(
      setup?.installCommand,
      "apm install --policy https://ai.open-vsx.org/api/v1/orgs/theia/apm-policy.yml",
    );
    assert.equal(
      setup?.auditCommand,
      "apm audit --ci --policy https://ai.open-vsx.org/api/v1/orgs/theia/apm-policy.yml",
    );
    assert.equal(
      setup?.policySourceCommand,
      "export APM_POLICY_SOURCE=https://ai.open-vsx.org/api/v1/orgs/theia/apm-policy.yml",
    );
  });

  it("takes the names from this organization's record, not another's", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [
      {
        pluginId: "io.example/thing",
        isAgentPlugin: true,
        publishedMarketplaces: [
          { orgId: "google", marketplaceName: "g", entryName: "g-entry" },
          { orgId: "theia", marketplaceName: "t", entryName: "t-entry" },
        ],
      },
    ]);
    assert.match(setup!.apmYml, /- name: t\n/);
    assert.match(setup!.apmYml, /\{ name: t-entry, marketplace: t \}/);
  });

  it("prefers an Agent Plugin as the example, whatever the order", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [
      createIssue,
      spanner,
    ]);
    assert.equal(setup?.examplePluginId, spanner.pluginId);
    assert.equal(setup?.copilotTarget, true);
  });

  it("leaves the target to the project when the example isn't an Agent Plugin", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [
      createIssue,
    ]);
    assert.equal(setup?.examplePluginId, createIssue.pluginId);
    assert.equal(setup?.copilotTarget, false);
    assert.doesNotMatch(setup!.apmYml, /targets/);
  });

  it("treats a missing verdict as unknown, not as an Agent Plugin", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [
      { ...spanner, isAgentPlugin: undefined },
    ]);
    assert.equal(setup?.copilotTarget, false);
  });

  it("skips plugins this organization's marketplace doesn't list", () => {
    const setup = apmSetup("https://ai.open-vsx.org", "theia", BOTH, [
      {
        pluginId: "io.example/elsewhere",
        isAgentPlugin: true,
        publishedMarketplaces: [listing("google", "io.example.elsewhere")],
      },
      { pluginId: "io.example/nowhere", publishedMarketplaces: [] },
      { pluginId: "io.example/old-feed" },
      createIssue,
    ]);
    assert.equal(setup?.examplePluginId, createIssue.pluginId);
  });

  it("returns nothing when the marketplace lists none of the plugins", () => {
    assert.equal(
      apmSetup("https://ai.open-vsx.org", "theia", BOTH, [
        { pluginId: "io.example/nowhere", publishedMarketplaces: [] },
      ]),
      undefined,
    );
    assert.equal(
      apmSetup("https://ai.open-vsx.org", "theia", BOTH, []),
      undefined,
    );
  });

  it("returns nothing when the organization lacks either file", () => {
    for (const files of [
      { hasMarketplace: true, hasApmPolicy: false },
      { hasMarketplace: false, hasApmPolicy: true },
      { hasMarketplace: true },
      {},
    ]) {
      assert.equal(
        apmSetup("https://ai.open-vsx.org", "theia", files, [spanner]),
        undefined,
      );
    }
  });

  it("keeps the deployment subpath for policy and the canonical marketplace source", () => {
    const setup = apmSetup(
      "https://example.github.io/ai-registry-core/",
      "theia",
      BOTH,
      [spanner],
    );
    assert.equal(
      setup?.installCommand,
      "apm install --policy https://example.github.io/ai-registry-core/api/v1/orgs/theia/apm-policy.yml",
    );
    assert.match(
      setup!.apmYml,
      /source: https:\/\/ai\.open-vsx\.org\/api\/v1\/orgs\/theia\/marketplace\.json\n/,
    );
  });
});

describe("apmBlockLink", () => {
  it("opens the organization page on its Plugins tab, at the block", () => {
    assert.equal(apmBlockLink("theia"), "/orgs/theia?tab=plugins#use-with-apm");
  });
});
