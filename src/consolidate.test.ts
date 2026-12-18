import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeMarketplaceRepo } from "./marketplace-test-fixtures.js";
import {
  addOrganization,
  addApproval,
  addSkillApproval,
  addPluginApproval,
  addAgentApproval,
  expandMarketplaceApprovals,
  resolveSkillInstallUrls,
  resolveSkillTrust,
  resolveMcpTrust,
  resolvePluginTrust,
  resolveAgentTrust,
  filterValidTrusts,
  enrichWithRegistryData,
  resolveVendorMetadata,
  pickWinningGenericConfig,
  resolveMcpCrossVendorConfigs,
  findServerKeyCollisions,
  buildToolView,
  buildToolSkillView,
  buildToolPluginView,
  buildToolAgentView,
  buildOrgEntryView,
  findOrCreate,
  configHashOf,
  publishOrgMarketplaces,
  type ConsolidatedOutput,
  type ApprovalData,
  type SkillApprovalData,
  type PluginApprovalData,
  type AgentApprovalData,
  type Approval,
  type McpEntry,
  type SkillEntry,
  type PluginEntry,
  type AgentEntry,
  type TrustEntry,
  addSandboxExtensionApproval,
  resolveSandboxExtensionTrust,
  buildToolSandboxView,
  type SandboxEntry,
  type SandboxExtensionApprovalData,
  type SandboxExtensionEntry,
  type PendingSandboxExtension,
  type PendingSandboxApproval,
  emptyRivals,
  settleSandboxRivals,
} from "./consolidate.js";
import { settleDuplicateIds, settleRivals } from "./source-conflicts.js";
import { enrichSkillMetadata } from "./skill-source.js";
import { validateVendorFiles } from "./validate.js";
import type { GenericMcpConfig } from "./mcp-config-templates/types.js";

function emptyOutput(): ConsolidatedOutput {
  return {
    organizations: [],
    tools: [],
    mcp: [],
    skills: [],
    plugins: [],
    agents: [],
    sandboxTools: [],
    sandboxFeatures: [],
  };
}

describe("addOrganization", () => {
  it("adds organization and tools to output", () => {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme Corp",
        description: "Test org",
        website: "https://acme.com",
        tools: [
          { id: "tool-a", name: "Tool A" },
          { id: "tool-b", name: "Tool B" },
        ],
      },
      output,
    );

    assert.equal(output.organizations.length, 1);
    assert.equal(output.organizations[0].id, "acme");
    assert.equal(output.tools.length, 2);
    assert.equal(output.tools[0].organizationId, "acme");
    assert.equal(output.tools[1].id, "tool-b");
  });

  it("does not include tools array in organization entry", () => {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "Test",
        website: "https://acme.com",
        tools: [{ id: "t", name: "T" }],
      },
      output,
    );

    assert.equal("tools" in output.organizations[0], false);
  });

  it("carries the inferred flag through to the organization entry", () => {
    const output = emptyOutput();
    addOrganization(
      {
        id: "anthropic",
        name: "Anthropic",
        description: "Pre-seeded from an official public source",
        website: "https://anthropic.com",
        inferred: true,
      },
      output,
    );

    assert.equal(output.organizations[0].inferred, true);
  });

  it("omits inferred when not provided (direct participant)", () => {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "Test",
        website: "https://acme.com",
      },
      output,
    );

    assert.equal("inferred" in output.organizations[0], false);
  });
});

describe("addOrganization — duplicate tool IDs across vendors", () => {
  it("produces duplicate tool IDs when two vendors declare the same tool ID", () => {
    const output = emptyOutput();
    addOrganization(
      {
        id: "vendor-a",
        name: "Vendor A",
        description: "First vendor",
        website: "https://a.com",
        tools: [{ id: "shared-tool", name: "Shared Tool A" }],
      },
      output,
    );
    addOrganization(
      {
        id: "vendor-b",
        name: "Vendor B",
        description: "Second vendor",
        website: "https://b.com",
        tools: [{ id: "shared-tool", name: "Shared Tool B" }],
      },
      output,
    );

    // Replicate the cross-vendor duplicate check from consolidate main()
    const seenToolIds = new Set<string>();
    let duplicateFound = false;
    for (const tool of output.tools) {
      if (seenToolIds.has(tool.id)) {
        duplicateFound = true;
        break;
      }
      seenToolIds.add(tool.id);
    }
    assert.equal(
      duplicateFound,
      true,
      "should detect duplicate tool ID across vendors",
    );
  });
});

describe("addApproval", () => {
  const approval: ApprovalData = {
    serverId: "io.example/server",
    date: "2026-05-01",
    version: "1.0.0",
    installConfigs: [{ tool: "tool-a", instructions: "do stuff" }],
  };

  it("creates a new MCP entry with serverId as name", () => {
    const output = emptyOutput();
    addApproval(approval, "acme", output);

    assert.equal(output.mcp.length, 1);
    assert.equal(output.mcp[0].serverId, "io.example/server");
    assert.equal(output.mcp[0].name, "io.example/server");
    assert.equal(output.mcp[0].description, "");
    assert.equal(output.mcp[0].mcpRegistryVerified, false);
    assert.equal(output.mcp[0].approvals.length, 1);
    assert.equal(output.mcp[0].approvals[0].organizationId, "acme");
  });

  it("merges approvals from multiple vendors for the same server", () => {
    const output = emptyOutput();
    addApproval(approval, "acme", output);
    addApproval(
      {
        ...approval,
        version: "2.0.0",
        installConfigs: [{ tool: "tool-b" }],
      },
      "other-org",
      output,
    );

    assert.equal(output.mcp.length, 1);
    assert.equal(output.mcp[0].approvals.length, 2);
    assert.equal(output.mcp[0].approvals[0].organizationId, "acme");
    assert.equal(output.mcp[0].approvals[1].organizationId, "other-org");
    assert.equal(output.mcp[0].approvals[1].version, "2.0.0");
  });

  it("produces a stable configHash from approval data", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addApproval(approval, "acme", output1);
    addApproval(approval, "acme", output2);

    const hash1 = output1.mcp[0].approvals[0].configHash;
    const hash2 = output2.mcp[0].approvals[0].configHash;
    assert.equal(typeof hash1, "string");
    assert.ok(hash1.length > 0);
    assert.equal(hash1, hash2, "same input should produce same hash");
  });

  it("produces different configHash when approval data changes", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addApproval(approval, "acme", output1);
    addApproval(
      {
        ...approval,
        installConfigs: [{ tool: "tool-a", instructions: "changed" }],
      },
      "acme",
      output2,
    );

    assert.notEqual(
      output1.mcp[0].approvals[0].configHash,
      output2.mcp[0].approvals[0].configHash,
      "different input should produce different hash",
    );
  });

  it("omits version when not provided", () => {
    const output = emptyOutput();
    const noVersion: ApprovalData = {
      serverId: "io.example/server",
      date: "2026-05-01",
      installConfigs: [{ tool: "tool-a" }],
    };
    addApproval(noVersion, "acme", output);

    assert.equal("version" in output.mcp[0].approvals[0], false);
  });

  it("defaults installConfigs to empty array when omitted", () => {
    const output = emptyOutput();
    const approval: ApprovalData = {
      serverId: "io.example/server",
      date: "2026-05-01",
    };
    addApproval(approval, "curator", output);

    assert.equal(output.mcp[0].approvals[0].installConfigs.length, 0);
    assert.equal(output.mcp[0].approvals[0].organizationId, "curator");
  });
});

describe("enrichWithRegistryData", () => {
  it("updates name, description, latestVersion, and verified status", () => {
    const entry: McpEntry = {
      serverId: "io.example/server",
      name: "io.example/server",
      description: "",
      mcpRegistryVerified: false,
      approvals: [],
    };

    enrichWithRegistryData(entry, {
      name: "Example Server",
      description: "A great server",
      verified: true,
      latestVersion: "2.0.0",
    });

    assert.equal(entry.name, "Example Server");
    assert.equal(entry.description, "A great server");
    assert.equal(entry.latestVersion, "2.0.0");
    assert.equal(entry.mcpRegistryVerified, true);
  });

  it("publishes the registry status, and leaves it out when there is none", () => {
    const entry = (): McpEntry => ({
      serverId: "io.example/server",
      name: "io.example/server",
      description: "",
      mcpRegistryVerified: false,
      approvals: [],
    });
    const result = {
      name: "Example Server",
      description: "A great server",
      latestVersion: "2.0.0",
    };

    const deleted = entry();
    enrichWithRegistryData(deleted, {
      ...result,
      verified: false,
      registry: { status: "deleted", message: "Removed for spam" },
    });
    assert.equal(deleted.mcpRegistryVerified, false);
    assert.deepEqual(deleted.mcpRegistry, {
      status: "deleted",
      message: "Removed for spam",
    });

    const unknown = entry();
    enrichWithRegistryData(unknown, { ...result, verified: true });
    assert.equal("mcpRegistry" in unknown, false);
  });

  it("leaves version unset on approvals that gave none", () => {
    const entry: McpEntry = {
      serverId: "io.example/server",
      name: "io.example/server",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
        },
      ],
    };

    enrichWithRegistryData(entry, {
      name: "Example Server",
      description: "A great server",
      verified: true,
      latestVersion: "3.1.0",
    });

    // The registry's latest belongs to the entry. Written into the approval
    // it would look like a version the organization named.
    assert.equal("version" in entry.approvals[0], false);
    assert.equal(entry.latestVersion, "3.1.0");
  });

  it("keeps the version an approval gave", () => {
    const entry: McpEntry = {
      serverId: "io.example/server",
      name: "io.example/server",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          version: "1.0.0",
          configHash: "abc",
          installConfigs: [],
        },
      ],
    };

    enrichWithRegistryData(entry, {
      name: "Example Server",
      description: "A great server",
      verified: true,
      latestVersion: "3.1.0",
    });

    assert.equal(entry.approvals[0].version, "1.0.0");
    assert.equal(entry.latestVersion, "3.1.0");
  });
});

describe("resolveVendorMetadata", () => {
  function baseEntry(overrides: Partial<McpEntry> = {}): McpEntry {
    return {
      serverId: "io.example/server",
      name: "io.example/server",
      description: "",
      mcpRegistryVerified: false,
      approvals: [],
      ...overrides,
    };
  }

  it("fills name/description from a single vendor-suggested metadata", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          metadata: { name: "Acme Server", description: "Suggested by Acme" },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "Acme Server");
    assert.equal(entry.description, "Suggested by Acme");
    assert.equal(entry.mcpRegistryVerified, false);
    assert.equal(entry.publisherClaimedBy, undefined);
  });

  it("prefers the earliest-dated metadata when two vendors disagree", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "later-org",
          date: "2026-05-10",
          configHash: "abc",
          installConfigs: [],
          metadata: { name: "Later Name", description: "Later description" },
        },
        {
          organizationId: "earlier-org",
          date: "2026-05-01",
          configHash: "def",
          installConfigs: [],
          metadata: {
            name: "Earlier Name",
            description: "Earlier description",
          },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "Earlier Name");
    assert.equal(entry.description, "Earlier description");
  });

  it("breaks an exact date tie alphabetically by org id", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "zebra-org",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          metadata: { name: "Zebra Name", description: "Zebra description" },
        },
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "def",
          installConfigs: [],
          metadata: { name: "Acme Name", description: "Acme description" },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "Acme Name");
    assert.equal(entry.description, "Acme description");
  });

  it("sets publisherClaimedBy and fills metadata for a publisher-claimed approval", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          selfPublished: true,
          metadata: { name: "Acme Server", description: "We built this" },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.publisherClaimedBy, "acme");
    assert.equal(entry.name, "Acme Server");
    assert.equal(entry.description, "We built this");
  });

  it("keeps the earliest publisher claim and drops the others", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "later-org",
          date: "2026-05-02",
          configHash: "abc",
          installConfigs: [],
          selfPublished: true,
          metadata: { name: "Later Name", description: "Later" },
        },
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "def",
          installConfigs: [],
          selfPublished: true,
          metadata: { name: "Acme Name", description: "Acme" },
        },
      ],
    });

    assert.deepEqual(resolveVendorMetadata(entry), ["later-org"]);
    assert.equal(entry.publisherClaimedBy, "acme");
    assert.equal(entry.name, "Acme Name");
    // Both approvals stay; only the dropped claim goes.
    assert.equal(entry.approvals.length, 2);
    assert.equal(entry.approvals[0].selfPublished, undefined);
    assert.equal(entry.approvals[1].selfPublished, true);
  });

  it("breaks a date tie between publisher claims by org id", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "zebra-org",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          selfPublished: true,
        },
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "def",
          installConfigs: [],
          selfPublished: true,
        },
      ],
    });

    assert.deepEqual(resolveVendorMetadata(entry), ["zebra-org"]);
    assert.equal(entry.publisherClaimedBy, "acme");
  });

  it("drops nothing for a single claim", () => {
    const entry = baseEntry({
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          selfPublished: true,
        },
      ],
    });

    assert.deepEqual(resolveVendorMetadata(entry), []);
  });

  it("does not overwrite registry-verified name/description with vendor metadata, but still marks publisherClaimedBy", () => {
    const entry = baseEntry({
      name: "Registry Name",
      description: "Registry description",
      mcpRegistryVerified: true,
      latestVersion: "1.0.0",
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          selfPublished: true,
          metadata: { name: "Vendor Name", description: "Vendor description" },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "Registry Name");
    assert.equal(entry.description, "Registry description");
    assert.equal(entry.publisherClaimedBy, "acme");
  });

  it("keeps the registry's name and description for a deleted server", () => {
    const entry = baseEntry({
      name: "Registry Name",
      description: "Registry description",
      latestVersion: "1.0.0",
      mcpRegistryVerified: false,
      mcpRegistry: { status: "deleted" },
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          metadata: { name: "Vendor Name", description: "Vendor description" },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "Registry Name");
    assert.equal(entry.description, "Registry description");
  });

  it("names a registry-verified entry without a title from vendor metadata, keeping the registry description", () => {
    const entry = baseEntry({
      name: "io.example/server",
      description: "Registry description",
      mcpRegistryVerified: true,
      latestVersion: "1.0.0",
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
          metadata: { name: "Vendor Name", description: "Vendor description" },
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "Vendor Name");
    assert.equal(entry.description, "Registry description");
  });

  it("keeps the bare id as the name of a registry-verified entry without a title when no approval has metadata", () => {
    const entry = baseEntry({
      name: "io.example/server",
      description: "Registry description",
      mcpRegistryVerified: true,
      latestVersion: "1.0.0",
      approvals: [
        {
          organizationId: "acme",
          date: "2026-05-01",
          configHash: "abc",
          installConfigs: [],
        },
      ],
    });

    resolveVendorMetadata(entry);

    assert.equal(entry.name, "io.example/server");
    assert.equal(entry.description, "Registry description");
  });
});

describe("buildToolView", () => {
  function servers(): McpEntry[] {
    return [
      {
        serverId: "io.example/server-1",
        name: "Server 1",
        description: "Approved for both tools",
        mcpRegistryVerified: true,
        approvals: [
          {
            organizationId: "acme",
            date: "2026-05-01",
            configHash: "aaa",
            installConfigs: [{ tool: "tool-a", instructions: "use tool-a" }],
          },
          {
            organizationId: "other",
            date: "2026-05-02",
            configHash: "bbb",
            installConfigs: [{ tool: "tool-b", instructions: "use tool-b" }],
          },
        ],
      },
      {
        serverId: "io.example/server-2",
        name: "Server 2",
        description: "Approved for tool-b only",
        mcpRegistryVerified: true,
        approvals: [
          {
            organizationId: "other",
            date: "2026-05-01",
            configHash: "ccc",
            installConfigs: [{ tool: "tool-b", instructions: "use tool-b" }],
          },
        ],
      },
    ];
  }

  it("only includes servers approved for the target tool", () => {
    const view = buildToolView("tool-a", servers());
    assert.equal(view.length, 1);
    assert.equal(view[0].serverId, "io.example/server-1");
  });

  it("keeps full install configs for the target tool's approvals", () => {
    const view = buildToolView("tool-a", servers());
    const acmeApproval = view[0].approvals.find(
      (a) => a.organizationId === "acme",
    )!;
    assert.equal(acmeApproval.installConfigs.length, 1);
    assert.equal(acmeApproval.installConfigs[0].tool, "tool-a");
  });

  it("strips install configs from other tools' approvals on the same server", () => {
    const view = buildToolView("tool-a", servers());
    const otherApproval = view[0].approvals.find(
      (a) => a.organizationId === "other",
    )!;
    assert.equal(otherApproval.installConfigs.length, 0);
  });

  it("preserves all approvals (from all orgs) on included servers", () => {
    const view = buildToolView("tool-a", servers());
    assert.equal(view[0].approvals.length, 2);
  });

  it("filters out other tools' install configs from multi-tool approvals", () => {
    const multiToolServers: McpEntry[] = [
      {
        serverId: "io.example/multi",
        name: "Multi",
        description: "One approval with configs for both tools",
        mcpRegistryVerified: true,
        approvals: [
          {
            organizationId: "acme",
            date: "2026-05-01",
            configHash: "ddd",
            installConfigs: [
              { tool: "tool-a", instructions: "use tool-a" },
              { tool: "tool-b", instructions: "use tool-b" },
            ],
          },
        ],
      },
    ];

    const view = buildToolView("tool-a", multiToolServers);
    assert.equal(view.length, 1);
    assert.equal(view[0].approvals[0].installConfigs.length, 1);
    assert.equal(view[0].approvals[0].installConfigs[0].tool, "tool-a");
  });

  it("does not mutate the original input", () => {
    const original = servers();
    buildToolView("tool-a", original);

    assert.equal(original.length, 2);
    assert.equal(original[0].approvals[1].installConfigs.length, 1);
  });
});

// --- Skill support ---

describe("addSkillApproval", () => {
  const skillApproval: SkillApprovalData = {
    skillId: "io.example/my-skill",
    date: "2026-06-01",
    source: {
      url: "https://github.com/example/skills.git",
      path: "skills/my-skill",
    },
    installConfigs: [
      {
        tool: "tool-a",
        installUrl: "tool-a://install-skill?id=io.example/my-skill",
      },
    ],
  };

  it("creates a new skill entry", () => {
    const output = emptyOutput();
    addSkillApproval(skillApproval, "acme", output, emptyRivals());

    assert.equal(output.skills.length, 1);
    assert.equal(output.skills[0].skillId, "io.example/my-skill");
    assert.equal(output.skills[0].name, "io.example/my-skill");
    assert.equal(output.skills[0].description, "");
    assert.equal(output.skills[0].contentHash, "");
    assert.equal(output.skills[0].approvals.length, 1);
    assert.equal(output.skills[0].approvals[0].organizationId, "acme");
  });

  it("merges approvals from multiple vendors for the same skill", () => {
    const output = emptyOutput();
    addSkillApproval(skillApproval, "acme", output, emptyRivals());
    addSkillApproval(
      { ...skillApproval, installConfigs: [{ tool: "tool-b" }] },
      "other-org",
      output,
      emptyRivals(),
    );

    assert.equal(output.skills.length, 1);
    assert.equal(output.skills[0].approvals.length, 2);
    assert.equal(output.skills[0].approvals[1].organizationId, "other-org");
  });

  it("produces a stable configHash", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addSkillApproval(skillApproval, "acme", output1, emptyRivals());
    addSkillApproval(skillApproval, "acme", output2, emptyRivals());

    assert.equal(
      output1.skills[0].approvals[0].configHash,
      output2.skills[0].approvals[0].configHash,
    );
  });

  it("produces different configHash when approval data changes", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addSkillApproval(skillApproval, "acme", output1, emptyRivals());
    addSkillApproval(
      { ...skillApproval, date: "2026-06-02" },
      "acme",
      output2,
      emptyRivals(),
    );

    assert.notEqual(
      output1.skills[0].approvals[0].configHash,
      output2.skills[0].approvals[0].configHash,
    );
  });

  it("stores array path as-is", () => {
    const output = emptyOutput();
    addSkillApproval(
      {
        skillId: "io.example",
        date: "2026-06-01",
        source: {
          url: "https://github.com/example/repo.git",
          path: ["skills/a", "skills/b"],
        },
        installConfigs: [],
      },
      "acme",
      output,
      emptyRivals(),
    );
    assert.equal(output.skills.length, 1);
    assert.deepEqual(output.skills[0].source.path, ["skills/a", "skills/b"]);
  });

  it("stores glob path as-is", () => {
    const output = emptyOutput();
    addSkillApproval(
      {
        skillId: "io.example",
        date: "2026-06-01",
        source: {
          url: "https://github.com/example/repo.git",
          path: "skills/*",
        },
        installConfigs: [],
      },
      "acme",
      output,
      emptyRivals(),
    );
    assert.equal(output.skills.length, 1);
    assert.equal(output.skills[0].source.path, "skills/*");
  });

  it("preserves an explicit source.ref on the created entry", () => {
    const output = emptyOutput();
    addSkillApproval(
      {
        ...skillApproval,
        source: { ...skillApproval.source, ref: "1.2.0" },
      },
      "acme",
      output,
      emptyRivals(),
    );

    assert.equal(output.skills[0].source.ref, "1.2.0");
  });

  it("sets an approval with a different source aside, off the entry", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    addSkillApproval(skillApproval, "acme", output, rivals);
    addSkillApproval(
      {
        ...skillApproval,
        source: { url: "https://github.com/other/fork.git" },
      },
      "other-org",
      output,
      rivals,
    );

    assert.equal(output.skills.length, 1);
    assert.deepEqual(output.skills[0].source, skillApproval.source);
    assert.deepEqual(
      output.skills[0].approvals.map((a) => a.organizationId),
      ["acme"],
    );
    assert.deepEqual(
      rivals.skills.get("io.example/my-skill").map((r) => ({
        url: r.source.url,
        orgs: r.approvals.map((a) => a.organizationId),
      })),
      [{ url: "https://github.com/other/fork.git", orgs: ["other-org"] }],
    );
  });

  it("treats a different ref as a different source", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    addSkillApproval(skillApproval, "acme", output, rivals);
    addSkillApproval(
      {
        ...skillApproval,
        source: { ...skillApproval.source, ref: "v2.0.0" },
      },
      "other-org",
      output,
      rivals,
    );

    assert.equal(output.skills[0].approvals.length, 1);
    assert.equal(rivals.skills.get("io.example/my-skill").length, 1);
  });

  it("adds an approval naming an equal array path to the entry", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    const approval = (): SkillApprovalData => ({
      skillId: "io.example",
      date: "2026-06-01",
      source: {
        url: "https://github.com/example/repo.git",
        path: ["skills/a", "skills/b"],
      },
    });
    addSkillApproval(approval(), "acme", output, rivals);
    addSkillApproval(approval(), "other-org", output, rivals);

    assert.equal(output.skills[0].approvals.length, 2);
    assert.equal(rivals.skills.get("io.example").length, 0);
  });
});

describe("addPluginApproval", () => {
  const pluginApproval: PluginApprovalData = {
    pluginId: "io.example/my-plugin",
    date: "2026-08-01",
    source: {
      url: "https://github.com/example/my-plugin.git",
    },
    installConfigs: [{ tool: "tool-a" }],
  };

  it("creates a new plugin entry", () => {
    const output = emptyOutput();
    addPluginApproval(pluginApproval, "acme", output, undefined, emptyRivals());

    assert.equal(output.plugins.length, 1);
    assert.equal(output.plugins[0].pluginId, "io.example/my-plugin");
    assert.equal(output.plugins[0].name, "io.example/my-plugin");
    assert.equal(output.plugins[0].description, "");
    assert.equal(output.plugins[0].contentHash, "");
    assert.deepEqual(output.plugins[0].containedSkills, []);
    assert.deepEqual(output.plugins[0].containedMcpServers, []);
    assert.equal(output.plugins[0].approvals.length, 1);
    assert.equal(output.plugins[0].approvals[0].organizationId, "acme");
  });

  it("preserves an explicit source.ref on the created entry", () => {
    const output = emptyOutput();
    addPluginApproval(
      {
        ...pluginApproval,
        source: { ...pluginApproval.source, ref: "1.2.0" },
      },
      "acme",
      output,
      undefined,
      emptyRivals(),
    );

    assert.equal(output.plugins[0].source.ref, "1.2.0");
  });

  it("merges approvals from multiple vendors for the same plugin", () => {
    const output = emptyOutput();
    addPluginApproval(pluginApproval, "acme", output, undefined, emptyRivals());
    addPluginApproval(
      { ...pluginApproval, installConfigs: [{ tool: "tool-b" }] },
      "other-org",
      output,
      undefined,
      emptyRivals(),
    );

    assert.equal(output.plugins.length, 1);
    assert.equal(output.plugins[0].approvals.length, 2);
    assert.equal(output.plugins[0].approvals[1].organizationId, "other-org");
  });

  it("produces a stable configHash", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addPluginApproval(
      pluginApproval,
      "acme",
      output1,
      undefined,
      emptyRivals(),
    );
    addPluginApproval(
      pluginApproval,
      "acme",
      output2,
      undefined,
      emptyRivals(),
    );

    assert.equal(
      output1.plugins[0].approvals[0].configHash,
      output2.plugins[0].approvals[0].configHash,
    );
  });

  it("produces different configHash when approval data changes", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addPluginApproval(
      pluginApproval,
      "acme",
      output1,
      undefined,
      emptyRivals(),
    );
    addPluginApproval(
      { ...pluginApproval, date: "2026-08-02" },
      "acme",
      output2,
      undefined,
      emptyRivals(),
    );

    assert.notEqual(
      output1.plugins[0].approvals[0].configHash,
      output2.plugins[0].approvals[0].configHash,
    );
  });

  it("defaults installConfigs to an empty array when omitted", () => {
    const output = emptyOutput();
    addPluginApproval(
      {
        pluginId: "io.example/bare",
        date: "2026-08-01",
        source: pluginApproval.source,
      },
      "acme",
      output,
      undefined,
      emptyRivals(),
    );
    assert.deepEqual(output.plugins[0].approvals[0].installConfigs, []);
  });

  it("sets an approval with a different source aside, off the entry", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    addPluginApproval(pluginApproval, "acme", output, undefined, rivals);
    addPluginApproval(
      {
        ...pluginApproval,
        source: { ...pluginApproval.source, ref: "2.0.0" },
      },
      "other-org",
      output,
      undefined,
      rivals,
    );

    assert.equal(output.plugins.length, 1);
    assert.deepEqual(output.plugins[0].source, pluginApproval.source);
    assert.deepEqual(
      output.plugins[0].approvals.map((a) => a.organizationId),
      ["acme"],
    );
    assert.deepEqual(
      rivals.plugins
        .get("io.example/my-plugin")
        .flatMap((r) => r.approvals.map((a) => a.organizationId)),
      ["other-org"],
    );
  });

  it("adds an approval naming the same source to the entry", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    addPluginApproval(pluginApproval, "acme", output, undefined, rivals);
    addPluginApproval(pluginApproval, "other-org", output, undefined, rivals);

    assert.equal(output.plugins[0].approvals.length, 2);
    assert.equal(rivals.plugins.get("io.example/my-plugin").length, 0);
  });

  it("stamps sourcedFrom on the approval when provided", () => {
    const output = emptyOutput();
    addPluginApproval(
      pluginApproval,
      "acme",
      output,
      {
        marketplaceUrl: "https://github.com/google/skills.git",
        format: "codex",
      },
      emptyRivals(),
    );

    assert.deepEqual(output.plugins[0].approvals[0].sourcedFrom, {
      marketplaceUrl: "https://github.com/google/skills.git",
      format: "codex",
    });
  });

  it("omits sourcedFrom when not provided", () => {
    const output = emptyOutput();
    addPluginApproval(pluginApproval, "acme", output, undefined, emptyRivals());

    assert.equal(output.plugins[0].approvals[0].sourcedFrom, undefined);
  });
});

describe("addAgentApproval", () => {
  const agentApproval: AgentApprovalData = {
    agentId: "io.example/my-agent",
    date: "2026-08-01",
    source: {
      url: "https://example.com/agent_card.json",
    },
    installConfigs: [{ tool: "tool-a" }],
  };

  it("creates a new agent entry", () => {
    const output = emptyOutput();
    addAgentApproval(agentApproval, "acme", output, emptyRivals());

    assert.equal(output.agents.length, 1);
    assert.equal(output.agents[0].agentId, "io.example/my-agent");
    assert.equal(output.agents[0].name, "io.example/my-agent");
    assert.equal(output.agents[0].description, "");
    assert.equal(output.agents[0].contentHash, "");
    assert.equal(output.agents[0].approvals.length, 1);
    assert.equal(output.agents[0].approvals[0].organizationId, "acme");
  });

  it("merges approvals from multiple vendors for the same agent", () => {
    const output = emptyOutput();
    addAgentApproval(agentApproval, "acme", output, emptyRivals());
    addAgentApproval(
      { ...agentApproval, installConfigs: [{ tool: "tool-b" }] },
      "other-org",
      output,
      emptyRivals(),
    );

    assert.equal(output.agents.length, 1);
    assert.equal(output.agents[0].approvals.length, 2);
    assert.equal(output.agents[0].approvals[1].organizationId, "other-org");
  });

  it("produces a stable configHash", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addAgentApproval(agentApproval, "acme", output1, emptyRivals());
    addAgentApproval(agentApproval, "acme", output2, emptyRivals());

    assert.equal(
      output1.agents[0].approvals[0].configHash,
      output2.agents[0].approvals[0].configHash,
    );
  });

  it("produces different configHash when approval data changes", () => {
    const output1 = emptyOutput();
    const output2 = emptyOutput();
    addAgentApproval(agentApproval, "acme", output1, emptyRivals());
    addAgentApproval(
      { ...agentApproval, date: "2026-08-02" },
      "acme",
      output2,
      emptyRivals(),
    );

    assert.notEqual(
      output1.agents[0].approvals[0].configHash,
      output2.agents[0].approvals[0].configHash,
    );
  });

  it("defaults installConfigs to an empty array when omitted", () => {
    const output = emptyOutput();
    addAgentApproval(
      {
        agentId: "io.example/bare",
        date: "2026-08-01",
        source: agentApproval.source,
      },
      "acme",
      output,
      emptyRivals(),
    );
    assert.deepEqual(output.agents[0].approvals[0].installConfigs, []);
  });

  it("sets an approval with a different source aside, off the entry", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    addAgentApproval(agentApproval, "acme", output, rivals);
    addAgentApproval(
      {
        ...agentApproval,
        source: { url: "https://example.com/other-agent-card.json" },
      },
      "other-org",
      output,
      rivals,
    );

    assert.equal(output.agents.length, 1);
    assert.deepEqual(output.agents[0].source, agentApproval.source);
    assert.deepEqual(
      output.agents[0].approvals.map((a) => a.organizationId),
      ["acme"],
    );
    assert.equal(rivals.agents.get("io.example/my-agent").length, 1);
  });

  it("adds an approval naming the same source to the entry", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    addAgentApproval(agentApproval, "acme", output, rivals);
    addAgentApproval(agentApproval, "other-org", output, rivals);

    assert.equal(output.agents[0].approvals.length, 2);
    assert.equal(rivals.agents.get("io.example/my-agent").length, 0);
  });
});

describe("addOrganization — trust extraction", () => {
  it("collects a skill trust entry", () => {
    const output = emptyOutput();
    const skillTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "Test",
        website: "https://theia-ide.org",
        trusts: [{ org: "anthropic", artifactTypes: { skills: {} } }],
      },
      output,
      skillTrusts,
    );

    assert.deepEqual(skillTrusts, [{ org: "theia", trustedOrg: "anthropic" }]);
  });

  it("does not include trusts in the organization entry", () => {
    const output = emptyOutput();
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "Test",
        website: "https://theia-ide.org",
        trusts: [{ org: "anthropic", artifactTypes: { skills: {} } }],
      },
      output,
      [],
    );

    assert.equal("trusts" in output.organizations[0], false);
  });

  it("ignores a trust entry with no recognized artifact type", () => {
    const output = emptyOutput();
    const skillTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "Test",
        website: "https://theia-ide.org",
        trusts: [{ org: "anthropic", artifactTypes: {} }],
      },
      output,
      skillTrusts,
    );

    assert.deepEqual(skillTrusts, []);
  });
});

describe("filterValidTrusts", () => {
  const vendorIds = new Set(["theia", "anthropic", "openai", "aws"]);

  it("keeps trust entries referencing registered vendors", () => {
    const { valid, unknown } = filterValidTrusts(
      [
        { org: "theia", trustedOrg: "anthropic" },
        { org: "theia", trustedOrg: "aws" },
      ],
      vendorIds,
    );
    assert.equal(valid.length, 2);
    assert.equal(unknown.length, 0);
  });

  it("separates out trust entries referencing an unregistered org", () => {
    const { valid, unknown } = filterValidTrusts(
      [
        { org: "theia", trustedOrg: "anthropic" },
        { org: "theia", trustedOrg: "nonexistent" },
      ],
      vendorIds,
    );
    assert.equal(valid.length, 1);
    assert.equal(valid[0].trustedOrg, "anthropic");
    assert.equal(unknown.length, 1);
    assert.equal(unknown[0].trustedOrg, "nonexistent");
  });
});

describe("resolveSkillTrust", () => {
  // C approved the skill from its fork and lost to B's earlier approval of
  // the original. C trusts B, but its own approval named another source, so
  // trust must not put C back onto B's.
  it("does not put back an organization settling left out", () => {
    const output = emptyOutput();
    const rivals = emptyRivals();
    const base: SkillApprovalData = {
      skillId: "io.example/s",
      date: "2026-01-01",
      source: { url: "https://github.com/b/repo.git" },
    };
    addSkillApproval(
      {
        ...base,
        date: "2026-02-01",
        source: { url: "https://github.com/c/fork.git" },
      },
      "c",
      output,
      rivals,
    );
    addSkillApproval(base, "b", output, rivals);
    const leftOut = settleRivals(
      output.skills,
      (e) => e.skillId,
      rivals.skills,
    );

    resolveSkillTrust(output, [{ org: "c", trustedOrg: "b" }], leftOut);

    assert.equal(output.skills[0].source.url, "https://github.com/b/repo.git");
    assert.deepEqual(
      output.skills[0].approvals.map((a) => a.organizationId),
      ["b"],
    );
  });

  function skillWithApproval(
    skillId: string,
    organizationId: string,
  ): SkillEntry {
    return {
      skillId,
      name: skillId,
      description: "",
      source: { url: "https://github.com/example/skills.git" },
      contentHash: "",
      approvals: [
        {
          organizationId,
          date: "2026-06-01",
          configHash: "abc123",
          installConfigs: [],
        },
      ],
    };
  }

  it("adds a derived approval tagged with viaTrust", () => {
    const output = emptyOutput();
    output.skills = [skillWithApproval("io.example/a", "anthropic")];

    resolveSkillTrust(output, [{ org: "theia", trustedOrg: "anthropic" }]);

    assert.equal(output.skills[0].approvals.length, 2);
    const derived = output.skills[0].approvals[1];
    assert.equal(derived.organizationId, "theia");
    assert.equal(derived.viaTrust, "anthropic");
    // "theia" has no tools in output.tools here, so there's nothing to
    // generate an installConfig for — see the next test for the case where
    // the trusting org does provide tools.
    assert.deepEqual(derived.installConfigs, []);
    assert.equal(derived.date, "2026-06-01");
  });

  it("gives the derived approval an installConfig for each of the trusting org's own tools", () => {
    const output = emptyOutput();
    output.tools = [
      { id: "theia-ide", name: "Theia IDE", organizationId: "theia" },
      { id: "theia-ide-next", name: "Theia IDE Next", organizationId: "theia" },
      { id: "other-tool", name: "Other Tool", organizationId: "other-org" },
    ];
    output.skills = [skillWithApproval("io.example/a", "anthropic")];

    resolveSkillTrust(output, [{ org: "theia", trustedOrg: "anthropic" }]);

    const derived = output.skills[0].approvals[1];
    assert.deepEqual(derived.installConfigs.map((c) => c.tool).sort(), [
      "theia-ide",
      "theia-ide-next",
    ]);
  });

  it("lets resolveSkillInstallUrls fill in installUrl for a derived approval", () => {
    const output = emptyOutput();
    output.tools = [
      {
        id: "theia-ide",
        name: "Theia IDE",
        organizationId: "theia",
        skillInstallUrlPrefix: "theia://install-skill?id=",
      },
    ];
    output.skills = [skillWithApproval("io.example/a", "anthropic")];

    resolveSkillTrust(output, [{ org: "theia", trustedOrg: "anthropic" }]);
    resolveSkillInstallUrls(output);

    const derived = output.skills[0].approvals[1];
    assert.equal(
      derived.installConfigs[0].installUrl,
      "theia://install-skill?id=io.example/a",
    );
  });

  it("merges trust from multiple trusted organizations", () => {
    const output = emptyOutput();
    output.skills = [
      skillWithApproval("io.example/a", "anthropic"),
      skillWithApproval("io.example/b", "openai"),
      skillWithApproval("io.example/c", "aws"),
    ];

    resolveSkillTrust(output, [
      { org: "theia", trustedOrg: "anthropic" },
      { org: "theia", trustedOrg: "openai" },
      { org: "theia", trustedOrg: "aws" },
    ]);

    for (const skill of output.skills) {
      assert.ok(
        skill.approvals.some((a) => a.organizationId === "theia"),
        `expected ${skill.skillId} to have a theia approval`,
      );
    }
  });

  it("does not add a derived approval when the trusted org has none", () => {
    const output = emptyOutput();
    output.skills = [skillWithApproval("io.example/a", "openai")];

    resolveSkillTrust(output, [{ org: "theia", trustedOrg: "anthropic" }]);

    assert.equal(output.skills[0].approvals.length, 1);
  });

  it("does not add a derived approval when the trusting org already approved directly", () => {
    const output = emptyOutput();
    const skill = skillWithApproval("io.example/a", "anthropic");
    skill.approvals.push({
      organizationId: "theia",
      date: "2026-06-02",
      configHash: "def456",
      installConfigs: [],
    });
    output.skills = [skill];

    resolveSkillTrust(output, [{ org: "theia", trustedOrg: "anthropic" }]);

    const theiaApprovals = output.skills[0].approvals.filter(
      (a) => a.organizationId === "theia",
    );
    // Two entries for the same org would render as a duplicate badge (the
    // website keys badges by organizationId) and inflate the approval count,
    // so the org's own direct approval wins and no derived copy is added.
    assert.equal(theiaApprovals.length, 1);
    assert.equal(theiaApprovals[0].viaTrust, undefined);
  });

  it("does not chain trust through a trust-derived approval", () => {
    const output = emptyOutput();
    // "openai" has no direct approval, only one derived via trusting "anthropic"
    output.skills = [skillWithApproval("io.example/a", "anthropic")];
    resolveSkillTrust(output, [{ org: "openai", trustedOrg: "anthropic" }]);

    // a third org trusting "openai" should get nothing, since openai's only
    // approval for this skill is itself trust-derived
    resolveSkillTrust(output, [{ org: "theia", trustedOrg: "openai" }]);

    assert.equal(
      output.skills[0].approvals.some((a) => a.organizationId === "theia"),
      false,
    );
  });
});

describe("installUrl auto-generation (MCP)", () => {
  function outputWithTool(mcpInstallUrlPrefix?: string): ConsolidatedOutput {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "Test",
        website: "https://acme.com",
        tools: [{ id: "tool-a", name: "Tool A", mcpInstallUrlPrefix }],
      },
      output,
    );
    return output;
  }

  it("generates installUrl when prefix is set and installUrl is absent", () => {
    const output = outputWithTool("tool-a://install-mcp?id=");
    addApproval(
      {
        serverId: "ai.example/my-server",
        date: "2026-06-01",
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
    );
    const cfg = output.mcp[0].approvals[0].installConfigs[0];
    assert.equal(
      cfg.installUrl,
      "tool-a://install-mcp?id=ai.example/my-server",
    );
  });

  it("does not overwrite an explicit installUrl", () => {
    const output = outputWithTool("tool-a://install-mcp?id=");
    addApproval(
      {
        serverId: "ai.example/my-server",
        date: "2026-06-01",
        installConfigs: [{ tool: "tool-a", installUrl: "custom://explicit" }],
      },
      "acme",
      output,
    );
    const cfg = output.mcp[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, "custom://explicit");
  });

  it("leaves installUrl absent when no prefix is defined", () => {
    const output = outputWithTool(undefined);
    addApproval(
      {
        serverId: "ai.example/my-server",
        date: "2026-06-01",
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
    );
    const cfg = output.mcp[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, undefined);
  });
});

describe("installUrl auto-generation (plugins)", () => {
  function outputWithTool(pluginInstallUrlPrefix?: string): ConsolidatedOutput {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "Test",
        website: "https://acme.com",
        tools: [{ id: "tool-a", name: "Tool A", pluginInstallUrlPrefix }],
      },
      output,
    );
    return output;
  }

  it("generates installUrl when prefix is set and installUrl is absent", () => {
    const output = outputWithTool("tool-a://install-plugin?id=");
    addPluginApproval(
      {
        pluginId: "io.example/my-plugin",
        date: "2026-08-01",
        source: { url: "https://github.com/example/my-plugin.git" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      undefined,
      emptyRivals(),
    );
    const cfg = output.plugins[0].approvals[0].installConfigs[0];
    assert.equal(
      cfg.installUrl,
      "tool-a://install-plugin?id=io.example/my-plugin",
    );
  });

  it("does not overwrite an explicit installUrl", () => {
    const output = outputWithTool("tool-a://install-plugin?id=");
    addPluginApproval(
      {
        pluginId: "io.example/my-plugin",
        date: "2026-08-01",
        source: { url: "https://github.com/example/my-plugin.git" },
        installConfigs: [{ tool: "tool-a", installUrl: "custom://explicit" }],
      },
      "acme",
      output,
      undefined,
      emptyRivals(),
    );
    const cfg = output.plugins[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, "custom://explicit");
  });

  it("leaves installUrl absent when no prefix is defined", () => {
    const output = outputWithTool(undefined);
    addPluginApproval(
      {
        pluginId: "io.example/my-plugin",
        date: "2026-08-01",
        source: { url: "https://github.com/example/my-plugin.git" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      undefined,
      emptyRivals(),
    );
    const cfg = output.plugins[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, undefined);
  });
});

describe("installUrl auto-generation (agents)", () => {
  function outputWithTool(agentInstallUrlPrefix?: string): ConsolidatedOutput {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "Test",
        website: "https://acme.com",
        tools: [{ id: "tool-a", name: "Tool A", agentInstallUrlPrefix }],
      },
      output,
    );
    return output;
  }

  it("generates installUrl when prefix is set and installUrl is absent", () => {
    const output = outputWithTool("tool-a://install-agent?id=");
    addAgentApproval(
      {
        agentId: "io.example/my-agent",
        date: "2026-08-01",
        source: { url: "https://example.com/agent_card.json" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    const cfg = output.agents[0].approvals[0].installConfigs[0];
    assert.equal(
      cfg.installUrl,
      "tool-a://install-agent?id=io.example/my-agent",
    );
  });

  it("does not overwrite an explicit installUrl", () => {
    const output = outputWithTool("tool-a://install-agent?id=");
    addAgentApproval(
      {
        agentId: "io.example/my-agent",
        date: "2026-08-01",
        source: { url: "https://example.com/agent_card.json" },
        installConfigs: [{ tool: "tool-a", installUrl: "custom://explicit" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    const cfg = output.agents[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, "custom://explicit");
  });

  it("leaves installUrl absent when no prefix is defined", () => {
    const output = outputWithTool(undefined);
    addAgentApproval(
      {
        agentId: "io.example/my-agent",
        date: "2026-08-01",
        source: { url: "https://example.com/agent_card.json" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    const cfg = output.agents[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, undefined);
  });
});

describe("installUrl auto-generation (skills)", () => {
  function outputWithTool(skillInstallUrlPrefix?: string): ConsolidatedOutput {
    const output = emptyOutput();
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "Test",
        website: "https://acme.com",
        tools: [{ id: "tool-a", name: "Tool A", skillInstallUrlPrefix }],
      },
      output,
    );
    return output;
  }

  it("generates installUrl when prefix is set and installUrl is absent", () => {
    const output = outputWithTool("tool-a://install-skill?id=");
    addSkillApproval(
      {
        skillId: "io.github.example/my-skill",
        date: "2026-06-01",
        source: { url: "https://github.com/example/skills.git" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    resolveSkillInstallUrls(output);
    const cfg = output.skills[0].approvals[0].installConfigs[0];
    assert.equal(
      cfg.installUrl,
      "tool-a://install-skill?id=io.github.example/my-skill",
    );
  });

  it("uses the expanded skillId, not the base approval skillId", () => {
    const output = outputWithTool("tool-a://install-skill?id=");
    addSkillApproval(
      {
        skillId: "io.github.mattpocock",
        date: "2026-06-01",
        source: { url: "https://github.com/mattpocock/skills.git" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    // Simulate glob expansion replacing the base entry with a sub-skill entry
    output.skills[0].skillId = "io.github.mattpocock/test";
    resolveSkillInstallUrls(output);
    const cfg = output.skills[0].approvals[0].installConfigs[0];
    assert.equal(
      cfg.installUrl,
      "tool-a://install-skill?id=io.github.mattpocock/test",
    );
  });

  it("does not overwrite an explicit installUrl", () => {
    const output = outputWithTool("tool-a://install-skill?id=");
    addSkillApproval(
      {
        skillId: "io.github.example/my-skill",
        date: "2026-06-01",
        source: { url: "https://github.com/example/skills.git" },
        installConfigs: [{ tool: "tool-a", installUrl: "custom://explicit" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    resolveSkillInstallUrls(output);
    const cfg = output.skills[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, "custom://explicit");
  });

  it("leaves installUrl absent when no prefix is defined", () => {
    const output = outputWithTool(undefined);
    addSkillApproval(
      {
        skillId: "io.github.example/my-skill",
        date: "2026-06-01",
        source: { url: "https://github.com/example/skills.git" },
        installConfigs: [{ tool: "tool-a" }],
      },
      "acme",
      output,
      emptyRivals(),
    );
    resolveSkillInstallUrls(output);
    const cfg = output.skills[0].approvals[0].installConfigs[0];
    assert.equal(cfg.installUrl, undefined);
  });
});

describe("buildToolSkillView", () => {
  function skills(): SkillEntry[] {
    return [
      {
        skillId: "io.example/skill-1",
        name: "Skill 1",
        description: "For both tools",
        source: {
          url: "https://github.com/example/skills.git",
          path: "skills/skill-1",
        },
        contentHash: "abc123",
        approvals: [
          {
            organizationId: "acme",
            date: "2026-06-01",
            configHash: "aaa",
            installConfigs: [
              { tool: "tool-a", installUrl: "tool-a://install" },
            ],
          },
          {
            organizationId: "other",
            date: "2026-06-02",
            configHash: "bbb",
            installConfigs: [{ tool: "tool-b" }],
          },
        ],
      },
      {
        skillId: "io.example/skill-2",
        name: "Skill 2",
        description: "For tool-b only",
        source: {
          url: "https://github.com/example/skills.git",
          path: "skills/skill-2",
        },
        contentHash: "def456",
        approvals: [
          {
            organizationId: "other",
            date: "2026-06-01",
            configHash: "ccc",
            installConfigs: [{ tool: "tool-b" }],
          },
        ],
      },
    ];
  }

  it("only includes skills approved for the target tool", () => {
    const view = buildToolSkillView("tool-a", skills());
    assert.equal(view.length, 1);
    assert.equal(view[0].skillId, "io.example/skill-1");
  });

  it("filters installConfigs to the target tool", () => {
    const view = buildToolSkillView("tool-a", skills());
    const acmeApproval = view[0].approvals.find(
      (a) => a.organizationId === "acme",
    )!;
    assert.equal(acmeApproval.installConfigs.length, 1);
    assert.equal(acmeApproval.installConfigs[0].tool, "tool-a");
  });

  it("preserves all approvals on included skills", () => {
    const view = buildToolSkillView("tool-a", skills());
    assert.equal(view[0].approvals.length, 2);
  });

  it("does not mutate the original input", () => {
    const original = skills();
    buildToolSkillView("tool-a", original);

    assert.equal(original.length, 2);
    assert.equal(original[0].approvals[1].installConfigs.length, 1);
  });
});

describe("buildToolPluginView", () => {
  function plugins(): PluginEntry[] {
    return [
      {
        pluginId: "io.example/plugin-1",
        name: "Plugin 1",
        description: "For both tools",
        source: { url: "https://github.com/example/plugin-1.git" },
        contentHash: "abc123",
        containedSkills: [],
        containedMcpServers: [],
        approvals: [
          {
            organizationId: "acme",
            date: "2026-08-01",
            configHash: "aaa",
            installConfigs: [
              { tool: "tool-a", installUrl: "tool-a://install" },
            ],
          },
          {
            organizationId: "other",
            date: "2026-08-02",
            configHash: "bbb",
            installConfigs: [{ tool: "tool-b" }],
          },
        ],
      },
      {
        pluginId: "io.example/plugin-2",
        name: "Plugin 2",
        description: "For tool-b only",
        source: { url: "https://github.com/example/plugin-2.git" },
        contentHash: "def456",
        containedSkills: [],
        containedMcpServers: [],
        approvals: [
          {
            organizationId: "other",
            date: "2026-08-01",
            configHash: "ccc",
            installConfigs: [{ tool: "tool-b" }],
          },
        ],
      },
    ];
  }

  it("only includes plugins approved for the target tool", () => {
    const view = buildToolPluginView("tool-a", plugins());
    assert.equal(view.length, 1);
    assert.equal(view[0].pluginId, "io.example/plugin-1");
  });

  it("filters installConfigs to the target tool", () => {
    const view = buildToolPluginView("tool-a", plugins());
    const acmeApproval = view[0].approvals.find(
      (a) => a.organizationId === "acme",
    )!;
    assert.equal(acmeApproval.installConfigs.length, 1);
    assert.equal(acmeApproval.installConfigs[0].tool, "tool-a");
  });

  it("preserves all approvals on included plugins", () => {
    const view = buildToolPluginView("tool-a", plugins());
    assert.equal(view[0].approvals.length, 2);
  });

  it("does not mutate the original input", () => {
    const original = plugins();
    buildToolPluginView("tool-a", original);

    assert.equal(original.length, 2);
    assert.equal(original[0].approvals[1].installConfigs.length, 1);
  });
});

describe("buildToolAgentView", () => {
  function agents(): AgentEntry[] {
    return [
      {
        agentId: "io.example/agent-1",
        name: "Agent 1",
        description: "For both tools",
        source: { url: "https://example.com/agent-1-card.json" },
        contentHash: "abc123",
        approvals: [
          {
            organizationId: "acme",
            date: "2026-08-01",
            configHash: "aaa",
            installConfigs: [
              { tool: "tool-a", installUrl: "tool-a://install" },
            ],
          },
          {
            organizationId: "other",
            date: "2026-08-02",
            configHash: "bbb",
            installConfigs: [{ tool: "tool-b" }],
          },
        ],
      },
      {
        agentId: "io.example/agent-2",
        name: "Agent 2",
        description: "For tool-b only",
        source: { url: "https://example.com/agent-2-card.json" },
        contentHash: "def456",
        approvals: [
          {
            organizationId: "other",
            date: "2026-08-01",
            configHash: "ccc",
            installConfigs: [{ tool: "tool-b" }],
          },
        ],
      },
    ];
  }

  it("only includes agents approved for the target tool", () => {
    const view = buildToolAgentView("tool-a", agents());
    assert.equal(view.length, 1);
    assert.equal(view[0].agentId, "io.example/agent-1");
  });

  it("filters installConfigs to the target tool", () => {
    const view = buildToolAgentView("tool-a", agents());
    const acmeApproval = view[0].approvals.find(
      (a) => a.organizationId === "acme",
    )!;
    assert.equal(acmeApproval.installConfigs.length, 1);
    assert.equal(acmeApproval.installConfigs[0].tool, "tool-a");
  });

  it("preserves all approvals on included agents", () => {
    const view = buildToolAgentView("tool-a", agents());
    assert.equal(view[0].approvals.length, 2);
  });

  it("does not mutate the original input", () => {
    const original = agents();
    buildToolAgentView("tool-a", original);

    assert.equal(original.length, 2);
    assert.equal(original[0].approvals[1].installConfigs.length, 1);
  });
});

describe("buildOrgEntryView", () => {
  function servers(): McpEntry[] {
    return [
      {
        serverId: "io.example/server-1",
        name: "Server 1",
        description: "Approved by acme",
        mcpRegistryVerified: true,
        approvals: [
          {
            organizationId: "acme",
            date: "2026-05-01",
            configHash: "aaa",
            installConfigs: [{ tool: "tool-a", instructions: "use tool-a" }],
          },
          {
            organizationId: "other",
            date: "2026-05-02",
            configHash: "bbb",
            installConfigs: [{ tool: "tool-b", instructions: "use tool-b" }],
          },
        ],
      },
      {
        serverId: "io.example/server-2",
        name: "Server 2",
        description: "Approved by other only",
        mcpRegistryVerified: true,
        approvals: [
          {
            organizationId: "other",
            date: "2026-05-01",
            configHash: "ccc",
            installConfigs: [{ tool: "tool-b", instructions: "use tool-b" }],
          },
        ],
      },
      {
        serverId: "io.example/server-3",
        name: "Server 3",
        description: "Approved by acme via trust delegation",
        mcpRegistryVerified: true,
        approvals: [
          {
            organizationId: "acme",
            date: "2026-05-03",
            configHash: "ddd",
            installConfigs: [{ tool: "tool-a" }],
            viaTrust: "other",
          },
        ],
      },
    ];
  }

  it("only includes entries approved by the target org", () => {
    const view = buildOrgEntryView("acme", servers());
    assert.deepEqual(
      view.map((s) => s.serverId),
      ["io.example/server-1", "io.example/server-3"],
    );
  });

  it("includes trust-derived approvals, since organizationId is the trusting org", () => {
    const view = buildOrgEntryView("acme", servers());
    const viaTrust = view.find((s) => s.serverId === "io.example/server-3")!;
    assert.equal(viaTrust.approvals[0].viaTrust, "other");
  });

  it("excludes entries with no approval from the target org", () => {
    const view = buildOrgEntryView("acme", servers());
    assert.equal(
      view.some((s) => s.serverId === "io.example/server-2"),
      false,
    );
  });

  it("keeps all approvals intact, including other orgs' install configs", () => {
    const view = buildOrgEntryView("acme", servers());
    const entry = view.find((s) => s.serverId === "io.example/server-1")!;
    assert.equal(entry.approvals.length, 2);
    const otherApproval = entry.approvals.find(
      (a) => a.organizationId === "other",
    )!;
    assert.equal(otherApproval.installConfigs.length, 1);
    assert.equal(otherApproval.installConfigs[0].tool, "tool-b");
  });

  it("does not mutate the original input", () => {
    const original = servers();
    buildOrgEntryView("acme", original);

    assert.equal(original.length, 3);
    assert.equal(original[0].approvals.length, 2);
  });

  it("works across entry types other than mcp", () => {
    const skills: SkillEntry[] = [
      {
        skillId: "io.example/skill-1",
        name: "Skill 1",
        description: "Approved by acme",
        source: { url: "https://github.com/example/skills.git" },
        contentHash: "abc123",
        approvals: [
          {
            organizationId: "acme",
            date: "2026-05-01",
            configHash: "aaa",
            installConfigs: [],
          },
        ],
      },
      {
        skillId: "io.example/skill-2",
        name: "Skill 2",
        description: "Approved by other only",
        source: { url: "https://github.com/example/skills.git" },
        contentHash: "def456",
        approvals: [
          {
            organizationId: "other",
            date: "2026-05-01",
            configHash: "bbb",
            installConfigs: [],
          },
        ],
      },
    ];

    const view = buildOrgEntryView("acme", skills);
    assert.deepEqual(
      view.map((s) => s.skillId),
      ["io.example/skill-1"],
    );
  });
});

describe("addOrganization — mcp trust extraction", () => {
  it("collects an mcp trust entry", () => {
    const output = emptyOutput();
    const skillTrusts: TrustEntry[] = [];
    const mcpTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "IDE",
        website: "https://theia-ide.org",
        trusts: [{ org: "eclipsesource", artifactTypes: { mcp: {} } }],
      },
      output,
      skillTrusts,
      mcpTrusts,
    );
    assert.deepEqual(mcpTrusts, [
      { org: "theia", trustedOrg: "eclipsesource" },
    ]);
    assert.deepEqual(skillTrusts, []);
  });

  it("collects both a skill and an mcp trust entry from the same organization", () => {
    const output = emptyOutput();
    const skillTrusts: TrustEntry[] = [];
    const mcpTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "IDE",
        website: "https://theia-ide.org",
        trusts: [
          { org: "anthropic", artifactTypes: { skills: {} } },
          { org: "eclipsesource", artifactTypes: { mcp: {} } },
        ],
      },
      output,
      skillTrusts,
      mcpTrusts,
    );
    assert.deepEqual(skillTrusts, [{ org: "theia", trustedOrg: "anthropic" }]);
    assert.deepEqual(mcpTrusts, [
      { org: "theia", trustedOrg: "eclipsesource" },
    ]);
  });
});

describe("addOrganization — plugin/agent trust extraction", () => {
  it("collects a plugin trust entry", () => {
    const output = emptyOutput();
    const pluginTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "IDE",
        website: "https://theia-ide.org",
        trusts: [{ org: "anthropic", artifactTypes: { plugins: {} } }],
      },
      output,
      [],
      [],
      pluginTrusts,
    );
    assert.deepEqual(pluginTrusts, [{ org: "theia", trustedOrg: "anthropic" }]);
  });

  it("collects an agent trust entry", () => {
    const output = emptyOutput();
    const agentTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "IDE",
        website: "https://theia-ide.org",
        trusts: [{ org: "anthropic", artifactTypes: { agents: {} } }],
      },
      output,
      [],
      [],
      [],
      agentTrusts,
    );
    assert.deepEqual(agentTrusts, [{ org: "theia", trustedOrg: "anthropic" }]);
  });

  it("collects skill, mcp, plugin, and agent trust entries from the same organization", () => {
    const output = emptyOutput();
    const skillTrusts: TrustEntry[] = [];
    const mcpTrusts: TrustEntry[] = [];
    const pluginTrusts: TrustEntry[] = [];
    const agentTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "theia",
        name: "Theia IDE",
        description: "IDE",
        website: "https://theia-ide.org",
        trusts: [
          { org: "anthropic", artifactTypes: { skills: {} } },
          { org: "eclipsesource", artifactTypes: { mcp: {} } },
          { org: "gemini-cli-extensions", artifactTypes: { plugins: {} } },
          { org: "mosaico", artifactTypes: { agents: {} } },
        ],
      },
      output,
      skillTrusts,
      mcpTrusts,
      pluginTrusts,
      agentTrusts,
    );
    assert.deepEqual(skillTrusts, [{ org: "theia", trustedOrg: "anthropic" }]);
    assert.deepEqual(mcpTrusts, [
      { org: "theia", trustedOrg: "eclipsesource" },
    ]);
    assert.deepEqual(pluginTrusts, [
      { org: "theia", trustedOrg: "gemini-cli-extensions" },
    ]);
    assert.deepEqual(agentTrusts, [{ org: "theia", trustedOrg: "mosaico" }]);
  });
});

describe("addApproval — genericConfig", () => {
  it("populates Approval.genericConfig verbatim from the approval's own root config", () => {
    const output = emptyOutput();
    addApproval(
      {
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { type: "streamable-http", url: "https://mcp.example.com" },
      },
      "eclipsesource",
      output,
    );
    assert.deepEqual(output.mcp[0].approvals[0].genericConfig, {
      type: "streamable-http",
      url: "https://mcp.example.com",
    });
  });

  it("leaves genericConfig unset when the approval has no root config", () => {
    const output = emptyOutput();
    addApproval(
      { serverId: "io.example/foo", date: "2026-08-05" },
      "eclipsesource",
      output,
    );
    assert.equal("genericConfig" in output.mcp[0].approvals[0], false);
  });

  it('leaves installConfigs config: "derived" untouched — resolveMcpCrossVendorConfigs resolves it later', () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    addApproval(
      {
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { type: "streamable-http", url: "https://mcp.example.com" },
        installConfigs: [{ tool: "theia-ide", config: "derived" }],
      },
      "theia",
      output,
    );
    assert.equal(
      output.mcp[0].approvals[0].installConfigs[0].config,
      "derived",
    );
  });

  it("leaves an explicit object config untouched, ignoring any root config", () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    addApproval(
      {
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { type: "streamable-http", url: "https://mcp.example.com" },
        installConfigs: [
          { tool: "theia-ide", config: { servers: { custom: {} } } },
        ],
      },
      "theia",
      output,
    );
    assert.deepEqual(output.mcp[0].approvals[0].installConfigs[0].config, {
      servers: { custom: {} },
    });
  });
});

describe("pickWinningGenericConfig", () => {
  function candidate(
    organizationId: string,
    date: string,
    url: string,
  ): Approval {
    return {
      organizationId,
      date,
      configHash: "abc",
      installConfigs: [],
      genericConfig: { type: "streamable-http", url },
    };
  }

  it("returns undefined for an empty candidate list", () => {
    assert.equal(pickWinningGenericConfig([], "io.example/foo"), undefined);
  });

  it("returns the only candidate's config when there's exactly one", () => {
    const only = candidate(
      "eclipsesource",
      "2026-08-01",
      "https://a.example.com",
    );
    assert.deepEqual(pickWinningGenericConfig([only], "io.example/foo"), {
      type: "streamable-http",
      url: "https://a.example.com",
    });
  });

  it("picks the newest by date when two different orgs both contribute one", () => {
    const older = candidate("vendor-a", "2026-01-01", "https://a.example.com");
    const newer = candidate("vendor-b", "2026-06-01", "https://b.example.com");
    assert.deepEqual(
      pickWinningGenericConfig([older, newer], "io.example/foo"),
      { type: "streamable-http", url: "https://b.example.com" },
    );
  });

  it("prefers preferOrg's config over another org's newer one", () => {
    const older = candidate("vendor-a", "2026-01-01", "https://a.example.com");
    const newer = candidate("vendor-b", "2026-06-01", "https://b.example.com");
    assert.deepEqual(
      pickWinningGenericConfig([older, newer], "io.example/foo", "vendor-a"),
      { type: "streamable-http", url: "https://a.example.com" },
    );
  });
});

describe("resolveMcpCrossVendorConfigs", () => {
  it('resolves a "derived" entry using another vendor\'s root config for the same server', () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "eclipsesource",
          date: "2026-08-01",
          configHash: "xyz",
          installConfigs: [],
          genericConfig: {
            type: "streamable-http",
            url: "https://mcp.example.com",
          },
        },
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.deepEqual(output.mcp[0].approvals[1].installConfigs[0].config, {
      servers: { foo: { serverUrl: "https://mcp.example.com" } },
    });
  });

  it("prefers the approval's own org's config over another vendor's newer one when deriving", () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "theia",
          date: "2026-08-01",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
          genericConfig: {
            type: "streamable-http",
            url: "https://theias-own.example.com",
          },
        },
        {
          organizationId: "eclipsesource",
          date: "2026-08-05",
          configHash: "xyz",
          installConfigs: [],
          genericConfig: {
            type: "streamable-http",
            url: "https://newer-vendor.example.com",
          },
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.deepEqual(output.mcp[0].approvals[0].installConfigs[0].config, {
      servers: { foo: { serverUrl: "https://theias-own.example.com" } },
    });
  });

  it("drops the card (does not fall back to another vendor) when the approval's own config can't be represented", () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "theia",
          date: "2026-08-01",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
          // Theia speaks no WebSocket transport, so this cannot be derived.
          genericConfig: { type: "ws", url: "wss://mcp.example.com" },
        },
        {
          organizationId: "eclipsesource",
          date: "2026-08-05",
          configHash: "xyz",
          installConfigs: [],
          genericConfig: {
            type: "streamable-http",
            url: "https://newer-vendor.example.com",
          },
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.equal(
      "config" in output.mcp[0].approvals[0].installConfigs[0],
      false,
    );
  });

  it("strips config to unset when no generic config is available anywhere", () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.equal(
      "config" in output.mcp[0].approvals[0].installConfigs[0],
      false,
    );
  });

  it("strips without leaving any undefined-valued keys behind", () => {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
    });
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.deepEqual(output.mcp[0].approvals[0].installConfigs[0], {
      tool: "theia-ide",
    });
  });

  it("strips to unset when a generic config exists but no transform is registered for the tool", () => {
    const output = emptyOutput();
    output.tools.push({
      id: "unregistered-tool",
      name: "Unregistered Tool",
      organizationId: "acme",
    });
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "acme",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "unregistered-tool", config: "derived" }],
          genericConfig: {
            type: "streamable-http",
            url: "https://mcp.example.com",
          },
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.equal(
      "config" in output.mcp[0].approvals[0].installConfigs[0],
      false,
    );
  });

  it("leaves an already-resolved config untouched", () => {
    const output = emptyOutput();
    output.mcp.push({
      serverId: "io.example/foo",
      name: "foo",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [
            { tool: "theia-ide", config: { servers: { custom: {} } } },
          ],
        },
      ],
    });

    resolveMcpCrossVendorConfigs(output);

    assert.deepEqual(output.mcp[0].approvals[0].installConfigs[0].config, {
      servers: { custom: {} },
    });
  });

  describe("notes", () => {
    function resolve(approvals: Approval[]): Approval[] {
      const output = emptyOutput();
      output.tools.push({
        id: "theia-ide",
        name: "Theia IDE",
        organizationId: "theia",
      });
      output.mcp.push({
        serverId: "io.example/foo",
        name: "foo",
        description: "",
        mcpRegistryVerified: false,
        approvals,
      });
      resolveMcpCrossVendorConfigs(output);
      return output.mcp[0].approvals;
    }

    it("carries another vendor's notes into the instructions of an entry derived from its config", () => {
      const [theia] = resolve([
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
        },
        {
          organizationId: "google",
          date: "2026-08-01",
          configHash: "xyz",
          installConfigs: [],
          genericConfig: {
            type: "streamable-http",
            url: "https://mcp.example.com",
            notes: "Requires a project with the API enabled.",
          },
        },
      ]);

      assert.deepEqual(theia.installConfigs[0], {
        tool: "theia-ide",
        config: { servers: { foo: { serverUrl: "https://mcp.example.com" } } },
        instructions: "Requires a project with the API enabled.",
      });
    });

    it("takes the notes from the config it derived from, not a newer vendor's", () => {
      const [theia] = resolve([
        {
          organizationId: "theia",
          date: "2026-08-01",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
          genericConfig: {
            type: "streamable-http",
            url: "https://theias-own.example.com",
            notes: "Theia's notes.",
          },
        },
        {
          organizationId: "eclipsesource",
          date: "2026-08-05",
          configHash: "xyz",
          installConfigs: [],
          genericConfig: {
            type: "streamable-http",
            url: "https://newer-vendor.example.com",
            notes: "EclipseSource's notes.",
          },
        },
      ]);

      assert.equal(theia.installConfigs[0].instructions, "Theia's notes.");
    });

    it("keeps an entry's own instructions over the config's notes", () => {
      const [theia] = resolve([
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [
            {
              tool: "theia-ide",
              config: "derived",
              instructions: "Written for Theia.",
            },
          ],
          genericConfig: {
            type: "streamable-http",
            url: "https://mcp.example.com",
            notes: "Written for every tool.",
          },
        },
      ]);

      assert.equal(theia.installConfigs[0].instructions, "Written for Theia.");
    });

    // An empty string says nothing, so it doesn't hide the notes either.
    it("gives an entry with empty instructions the config's notes", () => {
      const [theia] = resolve([
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [
            { tool: "theia-ide", config: "derived", instructions: "" },
          ],
          genericConfig: {
            type: "streamable-http",
            url: "https://mcp.example.com",
            notes: "Requires an account.",
          },
        },
      ]);

      assert.equal(
        theia.installConfigs[0].instructions,
        "Requires an account.",
      );
    });

    it("adds no instructions when the config has no notes", () => {
      const [theia] = resolve([
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
          genericConfig: {
            type: "streamable-http",
            url: "https://mcp.example.com",
          },
        },
      ]);

      assert.equal("instructions" in theia.installConfigs[0], false);
    });

    // The notes explain a config the card no longer shows.
    it("adds no instructions to an entry whose config couldn't be derived", () => {
      const [theia] = resolve([
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [{ tool: "theia-ide", config: "derived" }],
          genericConfig: {
            type: "ws",
            url: "wss://mcp.example.com",
            notes: "Requires an account.",
          },
        },
      ]);

      assert.deepEqual(theia.installConfigs[0], { tool: "theia-ide" });
    });
  });

  describe("server key", () => {
    function derivedConfig(
      serverId: string,
      genericConfig: GenericMcpConfig,
    ): unknown {
      const output = emptyOutput();
      output.tools.push({
        id: "theia-ide",
        name: "Theia IDE",
        organizationId: "theia",
      });
      output.mcp.push({
        serverId,
        name: serverId,
        description: "",
        mcpRegistryVerified: false,
        approvals: [
          {
            organizationId: "theia",
            date: "2026-08-05",
            configHash: "abc",
            installConfigs: [{ tool: "theia-ide", config: "derived" }],
            genericConfig,
          },
        ],
      });
      resolveMcpCrossVendorConfigs(output);
      return output.mcp[0].approvals[0].installConfigs[0].config;
    }

    const remote: GenericMcpConfig = {
      type: "streamable-http",
      url: "https://mcp.example.com",
    };

    it("never copies serverKey into the derived config", () => {
      assert.deepEqual(
        derivedConfig("com.stripe/mcp", { ...remote, serverKey: "payments" }),
        { servers: { payments: { serverUrl: "https://mcp.example.com" } } },
      );
    });

    it("falls back to a key from the serverId without a serverKey", () => {
      assert.deepEqual(derivedConfig("com.stripe/mcp", remote), {
        servers: { stripe: { serverUrl: "https://mcp.example.com" } },
      });
    });
  });
});

describe("resolveMcpTrust", () => {
  function baseOutput(): ConsolidatedOutput {
    const output = emptyOutput();
    output.tools.push({
      id: "theia-ide",
      name: "Theia IDE",
      organizationId: "theia",
      mcpInstallUrlPrefix: "theia://install-mcp?id=",
    });
    output.tools.push({
      id: "theia-ide-next",
      name: "Theia IDE Next",
      organizationId: "theia",
      mcpInstallUrlPrefix: "theia-next://install-mcp?id=",
    });
    output.mcp.push({
      serverId: "io.github.eclipsesource/review-guard",
      name: "review-guard",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "eclipsesource",
          date: "2026-08-04",
          configHash: "abc",
          installConfigs: [],
          genericConfig: {
            type: "streamable-http",
            url: "https://review-guard.example.com/mcp",
          },
        },
      ],
    });
    return output;
  }

  it("adds a viaTrust-tagged approval with derived tool cards for both of the trusting org's tools", () => {
    const output = baseOutput();

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    assert.ok(derived);
    assert.equal(derived!.viaTrust, "eclipsesource");
    assert.equal(derived!.installConfigs.length, 2);
    const theiaIde = derived!.installConfigs.find(
      (ic) => ic.tool === "theia-ide",
    );
    assert.deepEqual(theiaIde!.config, {
      servers: {
        "review-guard": { serverUrl: "https://review-guard.example.com/mcp" },
      },
    });
  });

  it("does not add a derived approval when the trusting org already approved directly", () => {
    const output = baseOutput();
    output.mcp[0].approvals.push({
      organizationId: "theia",
      date: "2026-08-05",
      configHash: "def",
      installConfigs: [],
    });

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const theiaApprovals = output.mcp[0].approvals.filter(
      (a) => a.organizationId === "theia",
    );
    assert.equal(theiaApprovals.length, 1);
    assert.equal(theiaApprovals[0].viaTrust, undefined);
  });

  it("does not chain trust through a trust-derived approval", () => {
    const output = baseOutput();
    // "openai" trusts eclipsesource and gets a derived (viaTrust) approval —
    // but has no tools, so no installConfigs entries are added.
    resolveMcpTrust(output, [{ org: "openai", trustedOrg: "eclipsesource" }]);
    // A third org trusting "openai" should get nothing: openai's only
    // approval for this server is itself trust-derived.
    resolveMcpTrust(output, [{ org: "acme", trustedOrg: "openai" }]);

    assert.equal(
      output.mcp[0].approvals.some((a) => a.organizationId === "acme"),
      false,
    );
  });

  it("auto-generates installUrl for derived installConfigs entries when the trusting org's tool defines mcpInstallUrlPrefix", () => {
    const output = baseOutput();

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    assert.ok(derived);
    const theiaIde = derived!.installConfigs.find(
      (ic) => ic.tool === "theia-ide",
    );
    const theiaIdeNext = derived!.installConfigs.find(
      (ic) => ic.tool === "theia-ide-next",
    );
    assert.ok(theiaIde);
    assert.ok(theiaIdeNext);
    assert.equal(
      theiaIde!.installUrl,
      "theia://install-mcp?id=io.github.eclipsesource/review-guard",
    );
    assert.equal(
      theiaIdeNext!.installUrl,
      "theia-next://install-mcp?id=io.github.eclipsesource/review-guard",
    );
    // installUrl coexists with the derived config, matching what a real
    // direct approval could produce.
    assert.deepEqual(theiaIde!.config, {
      servers: {
        "review-guard": { serverUrl: "https://review-guard.example.com/mcp" },
      },
    });
  });

  it("still adds the derived approval (with no install cards) when no generic config is available", () => {
    const output = baseOutput();
    delete output.mcp[0].approvals[0].genericConfig;

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    assert.ok(derived);
    assert.equal(derived!.installConfigs.length, 2);
    assert.equal("config" in derived!.installConfigs[0], false);
  });

  // A trust-derived card has no vendor-written instructions of its own, so
  // without this nothing on it explains the config's placeholders.
  it("carries the generic config's notes into every derived card's instructions", () => {
    const output = baseOutput();
    output.mcp[0].approvals[0].genericConfig!.notes = "Requires an account.";

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    assert.deepEqual(
      derived!.installConfigs.map((ic) => ic.instructions),
      ["Requires an account.", "Requires an account."],
    );
  });

  it("adds no instructions when the generic config has no notes", () => {
    const output = baseOutput();

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    for (const ic of derived!.installConfigs) {
      assert.equal("instructions" in ic, false);
    }
  });

  it("takes the key from the trusted vendor's config, not a newer vendor's", () => {
    const output = baseOutput();
    output.mcp[0].approvals[0].genericConfig!.serverKey = "guard";
    output.mcp[0].approvals.push({
      organizationId: "acme",
      date: "2026-09-01",
      configHash: "def",
      installConfigs: [],
      genericConfig: {
        type: "streamable-http",
        url: "https://review-guard.example.com/mcp",
        serverKey: "acme-guard",
      },
    });

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    const config = derived!.installConfigs[0].config as {
      servers: Record<string, unknown>;
    };
    assert.deepEqual(Object.keys(config.servers), ["guard"]);
  });

  it("falls back past a generic last segment when the trusted config has no serverKey", () => {
    const output = baseOutput();
    output.mcp[0].serverId = "com.stripe/mcp";

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    const config = derived!.installConfigs[0].config as {
      servers: Record<string, unknown>;
    };
    assert.deepEqual(Object.keys(config.servers), ["stripe"]);
  });

  it("adds no instructions to a card whose config couldn't be derived", () => {
    const output = baseOutput();
    // Theia speaks no WebSocket transport, so this cannot be derived.
    output.mcp[0].approvals[0].genericConfig = {
      type: "ws",
      url: "wss://review-guard.example.com/mcp",
      notes: "Requires an account.",
    };

    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const derived = output.mcp[0].approvals.find(
      (a) => a.organizationId === "theia",
    );
    for (const ic of derived!.installConfigs) {
      assert.equal("config" in ic, false);
      assert.equal("instructions" in ic, false);
    }
  });
});

describe("resolvePluginTrust", () => {
  it("does not put back an organization settling left out", () => {
    const output = emptyOutput();
    output.plugins = [pluginWithApproval("io.example/p", "b")];

    resolvePluginTrust(
      output,
      [{ org: "c", trustedOrg: "b" }],
      [
        {
          id: "io.example/p",
          organizationId: "c",
          source: { url: "https://github.com/fork/repo.git" },
          keptOrganizationId: "b",
          keptSource: { url: "https://github.com/b/repo.git" },
        },
      ],
    );

    assert.equal(output.plugins[0].approvals.length, 1);
  });

  function pluginWithApproval(
    pluginId: string,
    organizationId: string,
  ): PluginEntry {
    return {
      pluginId,
      name: pluginId,
      description: "",
      source: { url: "https://github.com/example/plugin.git" },
      contentHash: "",
      containedSkills: [],
      containedMcpServers: [],
      approvals: [
        {
          organizationId,
          date: "2026-08-04",
          configHash: "abc123",
          installConfigs: [],
        },
      ],
    };
  }

  it("adds a derived approval tagged with viaTrust", () => {
    const output = emptyOutput();
    output.plugins = [
      pluginWithApproval("io.example/my-plugin", "gemini-cli-extensions"),
    ];

    resolvePluginTrust(output, [
      { org: "theia", trustedOrg: "gemini-cli-extensions" },
    ]);

    assert.equal(output.plugins[0].approvals.length, 2);
    const derived = output.plugins[0].approvals[1];
    assert.equal(derived.organizationId, "theia");
    assert.equal(derived.viaTrust, "gemini-cli-extensions");
    assert.equal(derived.date, "2026-08-04");
  });

  it("gives the derived approval an installConfig with installUrl for each of the trusting org's own tools", () => {
    const output = emptyOutput();
    output.tools = [
      {
        id: "theia-ide",
        name: "Theia IDE",
        organizationId: "theia",
        pluginInstallUrlPrefix: "theia://install-plugin?id=",
      },
      { id: "other-tool", name: "Other Tool", organizationId: "other-org" },
    ];
    output.plugins = [
      pluginWithApproval("io.example/my-plugin", "gemini-cli-extensions"),
    ];

    resolvePluginTrust(output, [
      { org: "theia", trustedOrg: "gemini-cli-extensions" },
    ]);

    const derived = output.plugins[0].approvals[1];
    assert.equal(derived.installConfigs.length, 1);
    assert.equal(derived.installConfigs[0].tool, "theia-ide");
    assert.equal(
      derived.installConfigs[0].installUrl,
      "theia://install-plugin?id=io.example/my-plugin",
    );
  });

  it("does not add a derived approval when the trusted org has none", () => {
    const output = emptyOutput();
    output.plugins = [pluginWithApproval("io.example/a", "openai")];

    resolvePluginTrust(output, [
      { org: "theia", trustedOrg: "gemini-cli-extensions" },
    ]);

    assert.equal(output.plugins[0].approvals.length, 1);
  });

  it("does not add a derived approval when the trusting org already approved directly", () => {
    const output = emptyOutput();
    const plugin = pluginWithApproval("io.example/a", "gemini-cli-extensions");
    plugin.approvals.push({
      organizationId: "theia",
      date: "2026-08-05",
      configHash: "def456",
      installConfigs: [],
    });
    output.plugins = [plugin];

    resolvePluginTrust(output, [
      { org: "theia", trustedOrg: "gemini-cli-extensions" },
    ]);

    const theiaApprovals = output.plugins[0].approvals.filter(
      (a) => a.organizationId === "theia",
    );
    assert.equal(theiaApprovals.length, 1);
    assert.equal(theiaApprovals[0].viaTrust, undefined);
  });

  it("does not chain trust through a trust-derived approval", () => {
    const output = emptyOutput();
    output.plugins = [
      pluginWithApproval("io.example/a", "gemini-cli-extensions"),
    ];
    resolvePluginTrust(output, [
      { org: "openai", trustedOrg: "gemini-cli-extensions" },
    ]);

    resolvePluginTrust(output, [{ org: "theia", trustedOrg: "openai" }]);

    assert.equal(
      output.plugins[0].approvals.some((a) => a.organizationId === "theia"),
      false,
    );
  });
});

describe("resolveAgentTrust", () => {
  it("does not put back an organization settling left out", () => {
    const output = emptyOutput();
    output.agents = [agentWithApproval("io.example/a", "b")];

    resolveAgentTrust(
      output,
      [{ org: "c", trustedOrg: "b" }],
      [
        {
          id: "io.example/a",
          organizationId: "c",
          source: { url: "https://github.com/fork/repo.git" },
          keptOrganizationId: "b",
          keptSource: { url: "https://github.com/b/repo.git" },
        },
      ],
    );

    assert.equal(output.agents[0].approvals.length, 1);
  });

  function agentWithApproval(
    agentId: string,
    organizationId: string,
  ): AgentEntry {
    return {
      agentId,
      name: agentId,
      description: "",
      source: { url: "https://example.com/agent_card.json" },
      contentHash: "",
      approvals: [
        {
          organizationId,
          date: "2026-08-04",
          configHash: "abc123",
          installConfigs: [],
        },
      ],
    };
  }

  it("adds a derived approval tagged with viaTrust", () => {
    const output = emptyOutput();
    output.agents = [agentWithApproval("io.example/my-agent", "mosaico")];

    resolveAgentTrust(output, [{ org: "theia", trustedOrg: "mosaico" }]);

    assert.equal(output.agents[0].approvals.length, 2);
    const derived = output.agents[0].approvals[1];
    assert.equal(derived.organizationId, "theia");
    assert.equal(derived.viaTrust, "mosaico");
    assert.equal(derived.date, "2026-08-04");
  });

  it("gives the derived approval an installConfig with installUrl for each of the trusting org's own tools", () => {
    const output = emptyOutput();
    output.tools = [
      {
        id: "theia-ide",
        name: "Theia IDE",
        organizationId: "theia",
        agentInstallUrlPrefix: "theia://install-agent?id=",
      },
      { id: "other-tool", name: "Other Tool", organizationId: "other-org" },
    ];
    output.agents = [agentWithApproval("io.example/my-agent", "mosaico")];

    resolveAgentTrust(output, [{ org: "theia", trustedOrg: "mosaico" }]);

    const derived = output.agents[0].approvals[1];
    assert.equal(derived.installConfigs.length, 1);
    assert.equal(derived.installConfigs[0].tool, "theia-ide");
    assert.equal(
      derived.installConfigs[0].installUrl,
      "theia://install-agent?id=io.example/my-agent",
    );
  });

  it("does not add a derived approval when the trusted org has none", () => {
    const output = emptyOutput();
    output.agents = [agentWithApproval("io.example/a", "openai")];

    resolveAgentTrust(output, [{ org: "theia", trustedOrg: "mosaico" }]);

    assert.equal(output.agents[0].approvals.length, 1);
  });

  it("does not add a derived approval when the trusting org already approved directly", () => {
    const output = emptyOutput();
    const agent = agentWithApproval("io.example/a", "mosaico");
    agent.approvals.push({
      organizationId: "theia",
      date: "2026-08-05",
      configHash: "def456",
      installConfigs: [],
    });
    output.agents = [agent];

    resolveAgentTrust(output, [{ org: "theia", trustedOrg: "mosaico" }]);

    const theiaApprovals = output.agents[0].approvals.filter(
      (a) => a.organizationId === "theia",
    );
    assert.equal(theiaApprovals.length, 1);
    assert.equal(theiaApprovals[0].viaTrust, undefined);
  });

  it("does not chain trust through a trust-derived approval", () => {
    const output = emptyOutput();
    output.agents = [agentWithApproval("io.example/a", "mosaico")];
    resolveAgentTrust(output, [{ org: "openai", trustedOrg: "mosaico" }]);

    resolveAgentTrust(output, [{ org: "theia", trustedOrg: "openai" }]);

    assert.equal(
      output.agents[0].approvals.some((a) => a.organizationId === "theia"),
      false,
    );
  });
});

// --- findOrCreate ---

describe("findOrCreate", () => {
  it("creates and pushes a new entry when no match is found", () => {
    const list: { id: string }[] = [];
    const { entry, created } = findOrCreate(
      list,
      (e) => e.id === "a",
      () => ({ id: "a" }),
    );
    assert.equal(created, true);
    assert.equal(entry.id, "a");
    assert.equal(list.length, 1);
    assert.equal(list[0], entry);
  });

  it("returns the existing entry without pushing a duplicate when a match is found", () => {
    const existing = { id: "a" };
    const list = [existing];
    const { entry, created } = findOrCreate(
      list,
      (e) => e.id === "a",
      () => ({ id: "a" }),
    );
    assert.equal(created, false);
    assert.equal(entry, existing);
    assert.equal(list.length, 1);
  });
});

// --- configHashOf ---

describe("configHashOf", () => {
  it("produces a 12-hex-char string", () => {
    const hash = configHashOf({ foo: "bar" });
    assert.match(hash, /^[0-9a-f]{12}$/);
  });

  it("is stable for identical input", () => {
    assert.equal(
      configHashOf({ foo: "bar", date: "2026-08-01" }),
      configHashOf({ foo: "bar", date: "2026-08-01" }),
    );
  });

  it("differs for different input", () => {
    assert.notEqual(configHashOf({ foo: "bar" }), configHashOf({ foo: "baz" }));
  });
});

// --- expandMarketplaceApprovals ---

describe("expandMarketplaceApprovals", () => {
  it("fans a marketplace approval out into plugin approvals with provenance", () => {
    const { sourceUrl, cleanup } = makeMarketplaceRepo([
      {
        name: "alloydb",
        source: {
          source: "url",
          url: "https://github.com/gemini-cli-extensions/alloydb.git",
          ref: "0.2.0",
        },
      },
    ]);
    try {
      const output = emptyOutput();
      expandMarketplaceApprovals(
        [
          {
            organizationId: "acme",
            data: {
              date: "2026-09-04",
              source: { url: sourceUrl, format: "codex" },
            },
          },
        ],
        output,
        emptyRivals(),
      );

      assert.equal(output.plugins.length, 1);
      assert.equal(
        output.plugins[0].pluginId,
        "io.github.gemini-cli-extensions/alloydb",
      );
      assert.equal(output.plugins[0].source.ref, "0.2.0");
      assert.equal(output.plugins[0].approvals[0].organizationId, "acme");
      assert.deepEqual(output.plugins[0].approvals[0].sourcedFrom, {
        marketplaceUrl: sourceUrl,
        format: "codex",
      });
    } finally {
      cleanup();
    }
  });

  it("does nothing when there are no pending marketplaces", () => {
    const output = emptyOutput();
    expandMarketplaceApprovals([], output, emptyRivals());
    assert.equal(output.plugins.length, 0);
  });

  it("skips an entry that resolves to a source derivePluginIdFromSource cannot parse, without crashing, and still collects the other entries", () => {
    const { sourceUrl, cleanup } = makeMarketplaceRepo([
      {
        name: "good-plugin",
        source: {
          source: "url",
          url: "https://github.com/gemini-cli-extensions/alloydb.git",
          ref: "0.2.0",
        },
      },
      {
        name: "bad-plugin",
        source: {
          source: "url",
          url: "https://example.com/bar.git",
          ref: "1.0.0",
        },
      },
    ]);
    try {
      const output = emptyOutput();
      assert.doesNotThrow(() => {
        expandMarketplaceApprovals(
          [
            {
              organizationId: "acme",
              data: {
                date: "2026-09-04",
                source: { url: sourceUrl, format: "codex" },
              },
            },
          ],
          output,
          emptyRivals(),
        );
      });

      assert.equal(output.plugins.length, 1);
      assert.equal(
        output.plugins[0].pluginId,
        "io.github.gemini-cli-extensions/alloydb",
      );
    } finally {
      cleanup();
    }
  });

  it("collects entries hosted outside github.com under the reversed host's namespace", () => {
    const { sourceUrl, cleanup } = makeMarketplaceRepo([
      {
        name: "mr-review",
        source: {
          source: "git-subdir",
          url: "https://gitlab.com/gitlab-org/ai/gitlab-duo-plugins.git",
          path: "plugins/mr-review",
        },
      },
      {
        name: "self-hosted",
        source: {
          source: "url",
          url: "https://gitlab.eclipse.org/eclipse-research-labs/mosaico.git",
        },
      },
    ]);
    try {
      const output = emptyOutput();
      expandMarketplaceApprovals(
        [
          {
            organizationId: "acme",
            data: {
              date: "2026-09-04",
              source: { url: sourceUrl, format: "codex" },
            },
          },
        ],
        output,
        emptyRivals(),
      );

      assert.deepEqual(
        output.plugins.map((p) => [p.pluginId, p.source]),
        [
          [
            "com.gitlab.gitlab-org/gitlab-duo-plugins",
            {
              url: "https://gitlab.com/gitlab-org/ai/gitlab-duo-plugins.git",
              path: "plugins/mr-review",
            },
          ],
          [
            "org.eclipse.gitlab.eclipse-research-labs/mosaico",
            {
              url: "https://gitlab.eclipse.org/eclipse-research-labs/mosaico.git",
            },
          ],
        ],
      );
    } finally {
      cleanup();
    }
  });

  it("skips a marketplace-derived entry when the same organization already has a direct approval for that pluginId", () => {
    const { sourceUrl, cleanup } = makeMarketplaceRepo([
      {
        name: "bigquery",
        source: {
          source: "url",
          url: "https://github.com/gemini-cli-extensions/bigquery-data-analytics.git",
          ref: "1.0.0",
        },
      },
    ]);
    try {
      const output = emptyOutput();

      // Seed a pre-existing hand-authored approval from "google" for the
      // same pluginId the marketplace entry above resolves to.
      addPluginApproval(
        {
          pluginId: "io.github.gemini-cli-extensions/bigquery-data-analytics",
          date: "2026-08-01",
          source: {
            url: "https://github.com/gemini-cli-extensions/bigquery-data-analytics.git",
          },
        },
        "google",
        output,
        undefined,
        emptyRivals(),
      );

      expandMarketplaceApprovals(
        [
          {
            organizationId: "google",
            data: {
              date: "2026-09-04",
              source: { url: sourceUrl, format: "codex" },
            },
          },
        ],
        output,
        emptyRivals(),
      );

      assert.equal(output.plugins.length, 1);
      assert.equal(output.plugins[0].approvals.length, 1);
      assert.equal(output.plugins[0].approvals[0].organizationId, "google");
      assert.equal(output.plugins[0].approvals[0].sourcedFrom, undefined);
    } finally {
      cleanup();
    }
  });

  it("does not leak the internal pathIsDescriptive field into the published plugin source for a local-kind entry", () => {
    const { dir, cleanup } = makeMarketplaceRepo([
      {
        name: "some-plugin",
        source: "./plugins/some-plugin",
      },
    ]);
    try {
      // "local"-kind entries derive their pluginId from the marketplace
      // repo's own GitHub owner/repo, so the marketplace source URL here
      // must look like a real GitHub URL. It's redirected to the local
      // fixture repo via git's url.<base>.insteadOf so no network access
      // is needed.
      const fakeGithubUrl = "https://github.com/testowner/testrepo.git";
      const savedEnv = {
        GIT_CONFIG_COUNT: process.env.GIT_CONFIG_COUNT,
        GIT_CONFIG_KEY_0: process.env.GIT_CONFIG_KEY_0,
        GIT_CONFIG_VALUE_0: process.env.GIT_CONFIG_VALUE_0,
      };
      process.env.GIT_CONFIG_COUNT = "1";
      process.env.GIT_CONFIG_KEY_0 = `url.file://${dir}.insteadOf`;
      process.env.GIT_CONFIG_VALUE_0 = fakeGithubUrl;

      const output = emptyOutput();
      try {
        expandMarketplaceApprovals(
          [
            {
              organizationId: "acme",
              data: {
                date: "2026-09-04",
                source: { url: fakeGithubUrl, format: "codex" },
              },
            },
          ],
          output,
          emptyRivals(),
        );
      } finally {
        for (const [key, value] of Object.entries(savedEnv)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }

      assert.equal(output.plugins.length, 1);
      assert.equal(
        output.plugins[0].pluginId,
        "io.github.testowner/some-plugin",
      );
      assert.deepEqual(Object.keys(output.plugins[0].source).sort(), [
        "path",
        "url",
      ]);
      assert.equal("pathIsDescriptive" in output.plugins[0].source, false);
    } finally {
      cleanup();
    }
  });

  it("does not collapse approvals from two different organizations for the same plugin (marketplace dedup guard is per-organization)", () => {
    const { sourceUrl, cleanup } = makeMarketplaceRepo([
      {
        name: "bigquery",
        source: {
          source: "url",
          url: "https://github.com/gemini-cli-extensions/bigquery-data-analytics.git",
          ref: "1.0.0",
        },
      },
    ]);
    try {
      const output = emptyOutput();

      // Seed a pre-existing hand-authored approval from "acme" for the same
      // pluginId the "google" marketplace entry below resolves to. Only
      // same-organization duplicates should be skipped by the dedup guard —
      // a different organization approving the same plugin must still get
      // its own approval recorded.
      addPluginApproval(
        {
          pluginId: "io.github.gemini-cli-extensions/bigquery-data-analytics",
          date: "2026-08-01",
          source: {
            url: "https://github.com/gemini-cli-extensions/bigquery-data-analytics.git",
            ref: "1.0.0",
          },
        },
        "acme",
        output,
        undefined,
        emptyRivals(),
      );

      expandMarketplaceApprovals(
        [
          {
            organizationId: "google",
            data: {
              date: "2026-09-04",
              source: { url: sourceUrl, format: "codex" },
            },
          },
        ],
        output,
        emptyRivals(),
      );

      assert.equal(output.plugins.length, 1);
      assert.equal(output.plugins[0].approvals.length, 2);
      assert.deepEqual(
        output.plugins[0].approvals.map((a) => a.organizationId).sort(),
        ["acme", "google"],
      );
      const googleApproval = output.plugins[0].approvals.find(
        (a) => a.organizationId === "google",
      );
      assert.deepEqual(googleApproval?.sourcedFrom, {
        marketplaceUrl: sourceUrl,
        format: "codex",
      });
    } finally {
      cleanup();
    }
  });
});

// --- Sandbox extensions ---

describe("addSandboxExtensionApproval", () => {
  const approvalData: SandboxExtensionApprovalData = {
    sandboxExtensionId: "io.github.acme/kits",
    date: "2026-09-09",
    source: { url: "https://github.com/acme/kits.git" },
  };

  it("records a pending repository rather than a published entry", () => {
    const pending: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(approvalData, "acme", pending, emptyRivals());

    assert.equal(pending.length, 1);
    assert.equal(pending[0].sandboxExtensionId, "io.github.acme/kits");
    assert.equal(pending[0].source.url, "https://github.com/acme/kits.git");
    assert.equal(pending[0].approvals.length, 1);
    assert.equal(pending[0].approvals[0].organizationId, "acme");
  });

  it("publishes installConfigs as [] when the approval has none", () => {
    const pending: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(approvalData, "acme", pending, emptyRivals());

    assert.deepEqual(pending[0].approvals[0].installConfigs, []);
  });

  it("copies the approval's installConfigs", () => {
    const pending: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(
      { ...approvalData, installConfigs: [{ tool: "enclave" }] },
      "acme",
      pending,
      emptyRivals(),
    );

    assert.deepEqual(pending[0].approvals[0].installConfigs, [
      { tool: "enclave" },
    ]);
  });

  it("merges approvals from several vendors onto one repository", () => {
    const pending: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(approvalData, "acme", pending, emptyRivals());
    addSandboxExtensionApproval(
      approvalData,
      "other-org",
      pending,
      emptyRivals(),
    );

    assert.equal(pending.length, 1);
    assert.deepEqual(
      pending[0].approvals.map((a) => a.organizationId),
      ["acme", "other-org"],
    );
  });

  it("keeps different repositories apart", () => {
    const pending: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(approvalData, "acme", pending, emptyRivals());
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.github.other/kits",
        date: "2026-09-09",
        source: { url: "https://github.com/other/kits.git" },
      },
      "acme",
      pending,
      emptyRivals(),
    );

    assert.equal(pending.length, 2);
  });

  it("sets an approval with a different source aside", () => {
    const pending: PendingSandboxExtension[] = [];
    const rivals = emptyRivals();
    addSandboxExtensionApproval(approvalData, "acme", pending, rivals);
    addSandboxExtensionApproval(
      { ...approvalData, source: { url: "https://github.com/fork/kits.git" } },
      "other-org",
      pending,
      rivals,
    );

    assert.equal(pending.length, 1);
    assert.equal(pending[0].source.url, "https://github.com/acme/kits.git");
    assert.deepEqual(
      pending[0].approvals.map((a) => a.organizationId),
      ["acme"],
    );
    assert.equal(rivals.sandboxExtensions.get("io.github.acme/kits").length, 1);
  });

  it("produces a stable configHash", () => {
    const a: PendingSandboxExtension[] = [];
    const b: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(approvalData, "acme", a, emptyRivals());
    addSandboxExtensionApproval(approvalData, "acme", b, emptyRivals());

    assert.equal(a[0].approvals[0].configHash, b[0].approvals[0].configHash);
  });

  it("produces a different configHash when the ref changes", () => {
    const a: PendingSandboxExtension[] = [];
    const b: PendingSandboxExtension[] = [];
    addSandboxExtensionApproval(approvalData, "acme", a, emptyRivals());
    addSandboxExtensionApproval(
      { ...approvalData, source: { ...approvalData.source, ref: "v1.2.0" } },
      "acme",
      b,
      emptyRivals(),
    );

    assert.notEqual(a[0].approvals[0].configHash, b[0].approvals[0].configHash);
  });
});

describe("addSandboxExtensionApproval — image approvals", () => {
  const imageApproval: SandboxExtensionApprovalData = {
    sandboxExtensionId: "io.docker/sbx/claude",
    date: "2026-12-08",
    format: "docker-kit-v3",
    source: { image: "docker.io/sbx/claude", tag: "latest" },
  };

  it("records a pending kit image with its format", () => {
    const pending: PendingSandboxApproval[] = [];
    addSandboxExtensionApproval(
      imageApproval,
      "docker",
      pending,
      emptyRivals(),
    );

    assert.deepEqual(pending, [
      {
        sandboxExtensionId: "io.docker/sbx/claude",
        format: "docker-kit-v3",
        source: { image: "docker.io/sbx/claude", tag: "latest" },
        approvals: [
          {
            organizationId: "docker",
            date: "2026-12-08",
            configHash: pending[0].approvals[0].configHash,
            installConfigs: [],
          },
        ],
      },
    ]);
  });

  it("copies an image approval's installConfigs", () => {
    const pending: PendingSandboxApproval[] = [];
    addSandboxExtensionApproval(
      { ...imageApproval, installConfigs: [{ tool: "docker-sandboxes" }] },
      "docker",
      pending,
      emptyRivals(),
    );
    assert.deepEqual(pending[0].approvals[0].installConfigs, [
      { tool: "docker-sandboxes" },
    ]);
  });

  it("records no format on a git approval", () => {
    const pending: PendingSandboxApproval[] = [];
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.github.acme/kits",
        date: "2026-09-09",
        source: { url: "https://github.com/acme/kits.git" },
      },
      "acme",
      pending,
      emptyRivals(),
    );
    assert.ok(!("format" in pending[0]));
  });

  it("sets a repository approval aside when the id was approved by image", () => {
    const pending: PendingSandboxApproval[] = [];
    const rivals = emptyRivals();
    addSandboxExtensionApproval(imageApproval, "docker", pending, rivals);
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.docker/sbx/claude",
        date: "2026-12-08",
        source: { url: "https://github.com/docker/kits.git" },
      },
      "other-org",
      pending,
      rivals,
    );
    assert.equal(pending.length, 1);
    assert.equal(pending[0].format, "docker-kit-v3");
    assert.deepEqual(
      pending[0].approvals.map((a) => a.organizationId),
      ["docker"],
    );
    assert.equal(
      rivals.sandboxExtensions.get("io.docker/sbx/claude").length,
      1,
    );
  });

  it("produces a different configHash when the tag changes", () => {
    const a: PendingSandboxApproval[] = [];
    const b: PendingSandboxApproval[] = [];
    addSandboxExtensionApproval(imageApproval, "docker", a, emptyRivals());
    addSandboxExtensionApproval(
      {
        ...imageApproval,
        format: "docker-kit-v3",
        source: { image: "docker.io/sbx/claude", tag: "1.1.0" },
      },
      "docker",
      b,
      emptyRivals(),
    );
    assert.notEqual(a[0].approvals[0].configHash, b[0].approvals[0].configHash);
  });
});

describe("settleSandboxRivals", () => {
  it("gives the format back when an earlier image approval wins over a repository", () => {
    const pending: PendingSandboxApproval[] = [];
    const rivals = emptyRivals();
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.docker/sbx/claude",
        date: "2026-12-09",
        source: { url: "https://github.com/docker/kits.git" },
      },
      "other-org",
      pending,
      rivals,
    );
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.docker/sbx/claude",
        date: "2026-12-08",
        format: "docker-kit-v3",
        source: { image: "docker.io/sbx/claude", tag: "latest" },
      },
      "docker",
      pending,
      rivals,
    );

    const leftOut = settleSandboxRivals(pending, rivals.sandboxExtensions);

    assert.deepEqual(pending, [
      {
        sandboxExtensionId: "io.docker/sbx/claude",
        format: "docker-kit-v3",
        source: { image: "docker.io/sbx/claude", tag: "latest" },
        approvals: [
          {
            organizationId: "docker",
            date: "2026-12-08",
            configHash: pending[0].approvals[0].configHash,
            installConfigs: [],
          },
        ],
      },
    ]);
    assert.deepEqual(
      leftOut.map((l) => [l.organizationId, l.keptOrganizationId]),
      [["other-org", "docker"]],
    );
  });

  it("keeps a repository that wins without a format", () => {
    const pending: PendingSandboxApproval[] = [];
    const rivals = emptyRivals();
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.github.acme/kits",
        date: "2026-09-09",
        source: { url: "https://github.com/acme/kits.git", ref: "v1" },
      },
      "acme",
      pending,
      rivals,
    );
    addSandboxExtensionApproval(
      {
        sandboxExtensionId: "io.github.acme/kits",
        date: "2026-12-08",
        format: "docker-kit-v3",
        source: { image: "docker.io/acme/kits", tag: "latest" },
      },
      "docker",
      pending,
      rivals,
    );

    settleSandboxRivals(pending, rivals.sandboxExtensions);

    assert.ok(!("format" in pending[0]));
    assert.deepEqual(pending[0].source, {
      url: "https://github.com/acme/kits.git",
      ref: "v1",
    });
  });
});

describe("resolveSandboxExtensionTrust", () => {
  function entry(
    sandboxExtensionId: string,
    kind: "sandbox" | "mixin",
    approvals: SandboxExtensionEntry["approvals"],
  ): SandboxExtensionEntry {
    return {
      sandboxExtensionId,
      kind,
      name: "Test",
      extensionName: sandboxExtensionId.split("/").pop()!,
      description: "",
      source: { url: "https://github.com/acme/kits.git", path: "tools/test" },
      contentHash: "abc123abc123",
      approvals,
    };
  }

  const trusts: TrustEntry[] = [{ org: "acme", trustedOrg: "google" }];

  // Sandbox approvals are settled per repository, before expansion, so the
  // left-out id is the prefix the extensions' ids start with.
  it("does not put back an organization left out of the repository", () => {
    const output = emptyOutput();
    output.sandboxTools = [
      entry("io.github.g/kits/tools/a", "sandbox", [
        {
          organizationId: "google",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [],
        },
      ]),
    ];

    resolveSandboxExtensionTrust(output, trusts, [
      {
        id: "io.github.g/kits",
        organizationId: "acme",
        source: { url: "https://github.com/fork/repo.git" },
        keptOrganizationId: "google",
        keptSource: { url: "https://github.com/acme/kits.git" },
      },
    ]);

    assert.equal(output.sandboxTools[0].approvals.length, 1);
  });

  // One approval yields both kinds, so the single trust flag has to reach both
  // published lists.
  it("derives approvals across both kinds", () => {
    const output = emptyOutput();
    output.sandboxTools = [
      entry("io.github.g/kits/tools/a", "sandbox", [
        {
          organizationId: "google",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [],
        },
      ]),
    ];
    output.sandboxFeatures = [
      entry("io.github.g/kits/features/b", "mixin", [
        {
          organizationId: "google",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [],
        },
      ]),
    ];

    resolveSandboxExtensionTrust(output, trusts);

    assert.equal(output.sandboxTools[0].approvals.length, 2);
    assert.equal(output.sandboxFeatures[0].approvals.length, 2);
    assert.equal(output.sandboxTools[0].approvals[1].organizationId, "acme");
    assert.equal(output.sandboxTools[0].approvals[1].viaTrust, "google");
    assert.equal(output.sandboxTools[0].approvals[1].configHash, "h1");
  });

  it("does not add a derived approval when the org already approved directly", () => {
    const output = emptyOutput();
    output.sandboxTools = [
      entry("io.github.g/kits/tools/a", "sandbox", [
        {
          organizationId: "google",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [],
        },
        {
          organizationId: "acme",
          date: "2026-09-01",
          configHash: "h2",
          installConfigs: [],
        },
      ]),
    ];

    resolveSandboxExtensionTrust(output, trusts);

    assert.equal(output.sandboxTools[0].approvals.length, 2);
  });

  it("does not chain through another trust-derived approval", () => {
    const output = emptyOutput();
    output.sandboxTools = [
      entry("io.github.g/kits/tools/a", "sandbox", [
        {
          organizationId: "google",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [],
          viaTrust: "someone-else",
        },
      ]),
    ];

    resolveSandboxExtensionTrust(output, trusts);

    assert.equal(output.sandboxTools[0].approvals.length, 1);
  });

  // As skill and agent trust do: the trusted org's tools aren't the
  // trusting org's, so the derived approval names the trusting org's own.
  it("gives a derived approval the trusting organization's own tools", () => {
    const output = emptyOutput();
    output.tools = [
      { id: "acme-ide", name: "Acme IDE", organizationId: "acme" },
      { id: "acme-cli", name: "Acme CLI", organizationId: "acme" },
      { id: "google-ide", name: "Google IDE", organizationId: "google" },
    ];
    output.sandboxTools = [
      entry("io.github.g/kits/tools/a", "sandbox", [
        {
          organizationId: "google",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [{ tool: "google-ide" }],
        },
      ]),
    ];

    resolveSandboxExtensionTrust(output, trusts);

    assert.deepEqual(output.sandboxTools[0].approvals[1].installConfigs, [
      { tool: "acme-ide" },
      { tool: "acme-cli" },
    ]);
  });

  it("leaves entries the trusted org never approved alone", () => {
    const output = emptyOutput();
    output.sandboxTools = [
      entry("io.github.g/kits/tools/a", "sandbox", [
        {
          organizationId: "someone-else",
          date: "2026-09-09",
          configHash: "h1",
          installConfigs: [],
        },
      ]),
    ];

    resolveSandboxExtensionTrust(output, trusts);

    assert.equal(output.sandboxTools[0].approvals.length, 1);
  });
});

describe("buildToolSandboxView", () => {
  function entries(): SandboxEntry[] {
    return [
      {
        sandboxExtensionId: "io.docker/sbx/claude",
        format: "docker-kit-v3",
        kind: "workload",
        name: "Claude",
        extensionName: "claude",
        description: "",
        source: {
          image: "docker.io/sbx/claude",
          tag: "latest",
          digest: "sha256:aaa",
          pinned: false,
        },
        contentHash: "sha256:aaa",
        latestHash: "sha256:aaa",
        approvals: [
          {
            organizationId: "docker",
            date: "2026-12-08",
            configHash: "h1",
            installConfigs: [{ tool: "docker-sandboxes" }, { tool: "narwhal" }],
          },
          {
            organizationId: "other",
            date: "2026-12-09",
            configHash: "h2",
            installConfigs: [],
          },
        ],
      },
      {
        sandboxExtensionId: "io.github.acme/kits/tools/openclaw",
        kind: "sandbox",
        name: "OpenClaw",
        extensionName: "openclaw",
        description: "",
        source: {
          url: "https://github.com/acme/kits.git",
          path: "tools/openclaw",
        },
        contentHash: "abc",
        approvals: [
          {
            organizationId: "acme",
            date: "2026-09-09",
            configHash: "h3",
            installConfigs: [],
          },
        ],
      },
    ];
  }

  it("only includes entries with an approval for the tool", () => {
    const view = buildToolSandboxView("docker-sandboxes", entries());
    assert.deepEqual(
      view.map((e) => e.sandboxExtensionId),
      ["io.docker/sbx/claude"],
    );
  });

  it("strips other tools' installConfigs and keeps every approval", () => {
    const view = buildToolSandboxView("docker-sandboxes", entries());
    assert.equal(view[0].approvals.length, 2);
    assert.deepEqual(view[0].approvals[0].installConfigs, [
      { tool: "docker-sandboxes" },
    ]);
  });

  it("does not mutate the input", () => {
    const original = entries();
    buildToolSandboxView("docker-sandboxes", original);
    assert.equal(original[0].approvals[0].installConfigs.length, 2);
  });
});

describe("addOrganization — sandbox extension trust", () => {
  it("collects a sandboxExtensions trust entry", () => {
    const output = emptyOutput();
    const sandboxExtensionTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "d",
        website: "https://acme.test",
        trusts: [{ org: "google", artifactTypes: { sandboxExtensions: {} } }],
      },
      output,
      [],
      [],
      [],
      [],
      sandboxExtensionTrusts,
    );

    assert.deepEqual(sandboxExtensionTrusts, [
      { org: "acme", trustedOrg: "google" },
    ]);
  });

  it("ignores other artifact types' trust flags", () => {
    const output = emptyOutput();
    const sandboxExtensionTrusts: TrustEntry[] = [];
    addOrganization(
      {
        id: "acme",
        name: "Acme",
        description: "d",
        website: "https://acme.test",
        trusts: [{ org: "google", artifactTypes: { skills: {} } }],
      },
      output,
      [],
      [],
      [],
      [],
      sandboxExtensionTrusts,
    );

    assert.deepEqual(sandboxExtensionTrusts, []);
  });
});

describe("buildOrgEntryView — sandbox extensions", () => {
  // The org view is the only scoped file sandbox extensions appear in: with no
  // installConfigs there is nothing for the per-tool view to scope by.
  it("filters entries by approving organization without needing installConfigs", () => {
    const entries: SandboxExtensionEntry[] = [
      {
        sandboxExtensionId: "io.github.g/kits/tools/a",
        kind: "sandbox",
        name: "A",
        extensionName: "a",
        description: "",
        source: { url: "https://github.com/g/kits.git", path: "tools/a" },
        contentHash: "aaaaaaaaaaaa",
        approvals: [
          {
            organizationId: "acme",
            date: "2026-09-09",
            configHash: "h1",
            installConfigs: [],
          },
        ],
      },
      {
        sandboxExtensionId: "io.github.g/kits/tools/b",
        kind: "sandbox",
        name: "B",
        extensionName: "b",
        description: "",
        source: { url: "https://github.com/g/kits.git", path: "tools/b" },
        contentHash: "bbbbbbbbbbbb",
        approvals: [
          {
            organizationId: "other",
            date: "2026-09-09",
            configHash: "h2",
            installConfigs: [],
          },
        ],
      },
    ];

    const view = buildOrgEntryView("acme", entries);
    assert.deepEqual(
      view.map((e) => e.sandboxExtensionId),
      ["io.github.g/kits/tools/a"],
    );
  });
});

describe("findServerKeyCollisions", () => {
  const remote: GenericMcpConfig = {
    type: "streamable-http",
    url: "https://mcp.example.com",
  };

  function withTheia(): ConsolidatedOutput {
    const output = emptyOutput();
    output.tools.push(
      { id: "theia-ide", name: "Theia IDE", organizationId: "theia" },
      { id: "theia-ide-next", name: "Theia IDE Next", organizationId: "theia" },
    );
    return output;
  }

  function addServer(
    output: ConsolidatedOutput,
    serverId: string,
    approval: Partial<Approval>,
  ): void {
    output.mcp.push({
      serverId,
      name: serverId,
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "theia",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [],
          ...approval,
        },
      ],
    });
  }

  function handWritten(tool: string, key: string) {
    return { tool, config: { servers: { [key]: { serverUrl: "https://x" } } } };
  }

  it("warns when two derived configs for one tool share a key", () => {
    const output = withTheia();
    addServer(output, "com.stripe/mcp", {
      installConfigs: [{ tool: "theia-ide", config: "derived" }],
      genericConfig: { ...remote, serverKey: "pay" },
    });
    addServer(output, "com.supabase/mcp", {
      installConfigs: [{ tool: "theia-ide", config: "derived" }],
      genericConfig: { ...remote, serverKey: "pay" },
    });
    resolveMcpCrossVendorConfigs(output);

    const warnings = findServerKeyCollisions(output);

    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /"theia-ide"/);
    assert.match(warnings[0], /"pay"/);
    assert.match(warnings[0], /com\.stripe\/mcp/);
    assert.match(warnings[0], /com\.supabase\/mcp/);
  });

  it("warns when a derived config and a hand-written one share a key", () => {
    const output = withTheia();
    addServer(output, "com.stripe/mcp", {
      installConfigs: [{ tool: "theia-ide", config: "derived" }],
      genericConfig: remote,
    });
    addServer(output, "io.github.someone/stripe-tools", {
      installConfigs: [handWritten("theia-ide", "stripe")],
    });
    resolveMcpCrossVendorConfigs(output);

    const warnings = findServerKeyCollisions(output);

    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /"stripe"/);
    assert.match(warnings[0], /com\.stripe\/mcp/);
    assert.match(warnings[0], /io\.github\.someone\/stripe-tools/);
  });

  it("covers trust-derived configs", () => {
    const output = withTheia();
    output.mcp.push({
      serverId: "com.stripe/mcp",
      name: "stripe",
      description: "",
      mcpRegistryVerified: false,
      approvals: [
        {
          organizationId: "eclipsesource",
          date: "2026-08-05",
          configHash: "abc",
          installConfigs: [],
          genericConfig: remote,
        },
      ],
    });
    addServer(output, "io.github.someone/stripe-tools", {
      installConfigs: [handWritten("theia-ide", "stripe")],
    });
    resolveMcpTrust(output, [{ org: "theia", trustedOrg: "eclipsesource" }]);

    const warnings = findServerKeyCollisions(output);

    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /"theia-ide"/);
    assert.match(warnings[0], /"stripe"/);
    assert.match(warnings[0], /com\.stripe\/mcp/);
    assert.match(warnings[0], /io\.github\.someone\/stripe-tools/);
  });

  it("does not warn when the same key is used on different tools", () => {
    const output = withTheia();
    addServer(output, "com.stripe/mcp", {
      installConfigs: [handWritten("theia-ide", "pay")],
    });
    addServer(output, "com.supabase/mcp", {
      installConfigs: [handWritten("theia-ide-next", "pay")],
    });

    assert.deepEqual(findServerKeyCollisions(output), []);
  });

  it("does not warn for a single entry", () => {
    const output = withTheia();
    addServer(output, "com.stripe/mcp", {
      installConfigs: [
        { tool: "theia-ide", config: "derived" },
        { tool: "theia-ide-next", config: "derived" },
      ],
      genericConfig: remote,
    });
    resolveMcpCrossVendorConfigs(output);

    assert.deepEqual(findServerKeyCollisions(output), []);
  });
});

// --- publishOrgMarketplaces ---

describe("publishOrgMarketplaces", () => {
  const COMMIT = "7b4a44e40e0112233445566778899aabbccddeef";

  function pluginEntry(pluginId: string, orgIds: string[]): PluginEntry {
    return {
      pluginId,
      name: pluginId,
      description: "",
      source: { url: "https://github.com/acme/plugins.git", commit: COMMIT },
      contentHash: "49b0db08bdaa",
      containedSkills: [],
      containedMcpServers: [],
      approvals: orgIds.map((organizationId) => ({
        organizationId,
        date: "2026-09-11",
        configHash: "f400c1e06354",
        installConfigs: [],
      })),
    };
  }

  function outputWith(plugins: PluginEntry[]): ConsolidatedOutput {
    return {
      ...emptyOutput(),
      organizations: [
        { id: "acme", name: "Acme" },
        { id: "other", name: "Other" },
      ] as ConsolidatedOutput["organizations"],
      plugins,
    };
  }

  function publishQuietly(output: ConsolidatedOutput) {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      return publishOrgMarketplaces(output);
    } finally {
      console.warn = originalWarn;
    }
  }

  it("records on each plugin the organization files that list it", () => {
    const output = outputWith([pluginEntry("io.github.acme/one", ["acme"])]);
    const files = publishQuietly(output);

    assert.deepEqual([...files.keys()], ["acme"]);
    assert.deepEqual(output.plugins[0].publishedMarketplaces, [
      {
        orgId: "acme",
        marketplaceName: "ai-registry-acme",
        entryName: "io.github.acme.one",
      },
    ]);
  });

  // Present and empty rather than absent, which a client reads as unknown.
  it("records an empty listing for a plugin no file carries", () => {
    const output = outputWith([
      pluginEntry("io.github.acme/has space", ["acme"]),
    ]);
    const files = publishQuietly(output);

    assert.equal(files.size, 0);
    assert.deepEqual(output.plugins[0].publishedMarketplaces, []);
  });
});

// Collects one organization's skills as consolidation does (files read by
// validateVendorFiles, glob expanded, duplicate ids settled) and returns the
// entry published for `id`, once with the files listed in the filesystem's
// order and once reversed, so a winner can't depend on that order.
describe("one organization's glob and single path producing the same skill id", () => {
  function skillRepo(root: string, name: string, skills: string[]): string {
    const dir = join(root, name);
    for (const skill of skills) {
      mkdirSync(join(dir, "skills", skill), { recursive: true });
      writeFileSync(
        join(dir, "skills", skill, "SKILL.md"),
        `---\nname: ${skill}\ndescription: ${skill}.\n---\n`,
      );
    }
    execSync(
      "git init -q -b main && git add -A && git -c user.email=t@t -c user.name=t commit -q -m skills",
      { cwd: dir, stdio: "pipe" },
    );
    return `file://${dir}`;
  }

  function publishedEntry(
    root: string,
    approvals: Record<string, SkillApprovalData>,
    id: string,
  ): SkillEntry[] {
    const vendor = join(root, "vendor");
    mkdirSync(join(vendor, "skills"), { recursive: true });
    writeFileSync(
      join(vendor, "organization.json"),
      JSON.stringify({
        id: "acme",
        name: "Acme",
        description: "Test vendor",
        website: "https://acme.com",
        tools: [{ id: "tool-a", name: "Tool A" }],
      }),
    );
    for (const [file, data] of Object.entries(approvals)) {
      writeFileSync(join(vendor, "skills", file), JSON.stringify(data));
    }

    const listed = fs.readdirSync;
    const published: SkillEntry[] = [];
    const { log, warn } = console;
    console.log = () => {};
    console.warn = () => {};
    try {
      for (const reversed of [false, true]) {
        fs.readdirSync = ((...args: Parameters<typeof listed>) => {
          const names = listed(...args);
          return reversed ? [...names].reverse() : names;
        }) as typeof listed;
        syncBuiltinESMExports();
        const result = validateVendorFiles(vendor, "acme");
        assert.deepEqual(result.errors, []);
        const output = emptyOutput();
        for (const { data } of result.skillApprovals) {
          addSkillApproval(
            data as SkillApprovalData,
            "acme",
            output,
            emptyRivals(),
          );
        }
        const { entries } = settleDuplicateIds(
          enrichSkillMetadata(output.skills),
          (e) => e.skillId,
        );
        published.push(...entries.filter((e) => e.skillId === id));
      }
    } finally {
      fs.readdirSync = listed;
      syncBuiltinESMExports();
      console.log = log;
      console.warn = warn;
    }
    return published;
  }

  it("publishes the approval read first, the single path's, from the same source", () => {
    const root = mkdtempSync(join(tmpdir(), "same-org-same-source-"));
    try {
      const url = skillRepo(root, "skills", ["pdf", "docs"]);
      const published = publishedEntry(
        root,
        {
          "io.example.json": {
            skillId: "io.example",
            date: "2026-01-01",
            source: { url, path: "skills/*" },
          },
          "io.example--pdf.json": {
            skillId: "io.example/pdf",
            date: "2026-02-01",
            source: { url, path: "skills/pdf" },
            installConfigs: [{ tool: "tool-a" }],
          },
        },
        "io.example/pdf",
      );
      assert.equal(published.length, 2);
      for (const entry of published) {
        assert.equal(entry.approvals.length, 1);
        assert.equal(entry.approvals[0].date, "2026-02-01");
        assert.deepEqual(entry.approvals[0].installConfigs, [
          { tool: "tool-a" },
        ]);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps the source read first, the single path's, from different sources on the same date", () => {
    const root = mkdtempSync(join(tmpdir(), "same-org-other-source-"));
    try {
      const globUrl = skillRepo(root, "collection", ["pdf", "docs"]);
      const singleUrl = skillRepo(root, "pdf", ["pdf"]);
      const published = publishedEntry(
        root,
        {
          "io.example.json": {
            skillId: "io.example",
            date: "2026-01-01",
            source: { url: globUrl, path: "skills/*" },
          },
          "io.example--pdf.json": {
            skillId: "io.example/pdf",
            date: "2026-01-01",
            source: { url: singleUrl, path: "skills/pdf" },
          },
        },
        "io.example/pdf",
      );
      assert.equal(published.length, 2);
      for (const entry of published) {
        assert.equal(entry.source.url, singleUrl);
        assert.equal(entry.source.path, "skills/pdf");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
