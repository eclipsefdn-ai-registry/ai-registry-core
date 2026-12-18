import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import {
  checkToolIds,
  checkTrustedOrgIds,
  validateVendorData,
  validateVendorFiles,
  validateApproval,
  validateOrganization,
  validateSkillApproval,
  validatePluginApproval,
  validateMarketplaceApproval,
  validateSandboxExtensionApproval,
  readApprovalDir,
  validateSimpleApprovals,
  validateVendorRepo,
  type SkillApprovalEntry,
  type PluginApprovalEntry,
  type AgentApprovalEntry,
  type SandboxExtensionApprovalEntry,
  type VendorValidationResult,
  type ValidationResult,
} from "./validate.js";

// --- checkTrustedOrgIds ---

describe("checkTrustedOrgIds", () => {
  const knownOrgIds = new Set(["anthropic", "openai", "aws"]);

  it("returns no errors when every trusted org is registered", () => {
    const errors = checkTrustedOrgIds(
      [{ org: "anthropic" }, { org: "aws" }],
      knownOrgIds,
    );
    assert.equal(errors.length, 0);
  });

  it("reports a trusted org that isn't registered", () => {
    const errors = checkTrustedOrgIds([{ org: "nonexistent" }], knownOrgIds);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes("nonexistent"));
  });

  it("returns no errors when trusts is undefined", () => {
    const errors = checkTrustedOrgIds(undefined, knownOrgIds);
    assert.equal(errors.length, 0);
  });
});

// --- checkToolIds ---

describe("checkToolIds", () => {
  const toolIds = new Set(["theia-ide", "other-tool"]);

  it("returns no errors for valid tool IDs", () => {
    const errors = checkToolIds(
      { installConfigs: [{ tool: "theia-ide" }, { tool: "other-tool" }] },
      toolIds,
    );
    assert.equal(errors.length, 0);
  });

  it("reports tool IDs not in organization", () => {
    const errors = checkToolIds(
      { installConfigs: [{ tool: "nonexistent" }] },
      toolIds,
    );
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes("nonexistent"));
  });

  it("reports multiple invalid tool IDs", () => {
    const errors = checkToolIds(
      {
        installConfigs: [
          { tool: "bad-a" },
          { tool: "theia-ide" },
          { tool: "bad-b" },
        ],
      },
      toolIds,
    );
    assert.equal(errors.length, 2);
  });
});

// --- validateVendorData ---

const validOrg = {
  id: "test-vendor",
  name: "Test Vendor",
  description: "A test vendor",
  website: "https://test.com",
  tools: [{ id: "test-tool", name: "Test Tool" }],
};

function approval(serverId = "io.example/server") {
  return {
    file: serverId.replace(/\//g, "--") + ".json",
    data: {
      serverId,
      date: "2026-05-01",
      installConfigs: [{ tool: "test-tool" }],
    },
  };
}

describe("validateVendorData", () => {
  it("passes for valid org and approvals", () => {
    const result = validateVendorData(validOrg, [approval()]);
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.approvals.length, 1);
  });

  it("fails when organization fails schema validation", () => {
    const result = validateVendorData({ id: "x", name: "X" }, []);
    assert.equal(result.valid, false);
    assert.ok(result.errors[0].includes("organization.json"));
  });

  it("passes for an inferred organization", () => {
    const inferredOrg = {
      id: "test-vendor",
      name: "Test Vendor",
      description: "Pre-seeded from an official public source",
      website: "https://test.com",
      inferred: true,
    };
    const result = validateVendorData(inferredOrg, []);
    assert.equal(result.valid, true);
  });

  it("fails when org id does not match expected vendor id", () => {
    const result = validateVendorData(validOrg, [], {
      expectedVendorId: "wrong-id",
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors[0].includes("does not match vendor id"));
  });

  it("passes when expected vendor id matches", () => {
    const result = validateVendorData(validOrg, [], {
      expectedVendorId: "test-vendor",
    });
    assert.equal(result.valid, true);
  });

  it("skips vendor id check when not provided", () => {
    const result = validateVendorData(validOrg, []);
    assert.equal(result.valid, true);
  });

  it("passes with no approvals", () => {
    const result = validateVendorData(validOrg, []);
    assert.equal(result.valid, true);
    assert.equal(result.approvals.length, 0);
  });

  it("fails when approval fails schema validation", () => {
    const result = validateVendorData(validOrg, [
      { file: "bad.json", data: { serverId: "x" } as never },
    ]);
    assert.equal(result.valid, false);
  });

  it("fails on duplicate tool IDs in organization", () => {
    const orgWithDuplicateTools = {
      ...validOrg,
      tools: [
        { id: "test-tool", name: "Test Tool" },
        { id: "test-tool", name: "Test Tool Copy" },
      ],
    };
    const result = validateVendorData(orgWithDuplicateTools, []);
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('duplicate tool ID "test-tool"')),
    );
  });

  it("passes with a valid trusts entry", () => {
    const orgWithTrust = {
      ...validOrg,
      trusts: [{ org: "anthropic", artifactTypes: { skills: {} } }],
    };
    const result = validateVendorData(orgWithTrust, []);
    assert.equal(result.valid, true);
  });

  it("fails on duplicate trust entries for the same organization", () => {
    const orgWithDuplicateTrust = {
      ...validOrg,
      trusts: [
        { org: "anthropic", artifactTypes: { skills: {} } },
        { org: "anthropic", artifactTypes: { skills: {} } },
      ],
    };
    const result = validateVendorData(orgWithDuplicateTrust, []);
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) =>
        e.includes('duplicate trust entry for organization "anthropic"'),
      ),
    );
  });

  it("fails when an organization trusts itself", () => {
    const orgTrustingItself = {
      ...validOrg,
      trusts: [{ org: "test-vendor", artifactTypes: { skills: {} } }],
    };
    const result = validateVendorData(orgTrustingItself, []);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("cannot trust itself")));
  });

  it("fails on duplicate serverId across approvals", () => {
    const result = validateVendorData(validOrg, [
      approval("io.example/server"),
      {
        file: "io.example--server-copy.json",
        data: {
          serverId: "io.example/server",
          date: "2026-05-02",
          installConfigs: [{ tool: "test-tool" }],
        },
      },
    ]);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("duplicate approval")));
  });

  it("fails when tool ID in approval is not in organization", () => {
    const result = validateVendorData(validOrg, [
      {
        file: "io.example--server.json",
        data: {
          serverId: "io.example/server",
          date: "2026-05-01",
          installConfigs: [{ tool: "nonexistent-tool" }],
        },
      },
    ]);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("nonexistent-tool")));
  });

  it("warns on filename mismatch", () => {
    const result = validateVendorData(validOrg, [
      {
        file: "wrong-name.json",
        data: {
          serverId: "io.example/server",
          date: "2026-05-01",
          installConfigs: [{ tool: "test-tool" }],
        },
      },
    ]);
    assert.equal(result.valid, true);
    assert.ok(result.warnings.some((w) => w.includes("filename should be")));
  });

  it("populates organization in result", () => {
    const result = validateVendorData(validOrg, []);
    assert.equal(result.organization?.id, "test-vendor");
    assert.equal(result.organization?.tools.length, 1);
  });

  it("passes for approval without installConfigs", () => {
    const result = validateVendorData(validOrg, [
      {
        file: "io.example--server.json",
        data: {
          serverId: "io.example/server",
          date: "2026-05-01",
        },
      },
    ]);
    assert.equal(result.valid, true);
    assert.equal(result.approvals.length, 1);
  });

  it("passes for organization without tools", () => {
    const curatorOrg = {
      id: "curator",
      name: "Curator Org",
      description: "An org without tools",
      website: "https://curator.com",
    };
    const result = validateVendorData(curatorOrg, [
      {
        file: "io.example--server.json",
        data: {
          serverId: "io.example/server",
          date: "2026-05-01",
        },
      },
    ]);
    assert.equal(result.valid, true);
    assert.equal(result.organization?.tools.length, 0);
    assert.equal(result.approvals.length, 1);
  });
});

// --- Skill approval validation ---

function skillApproval(skillId = "io.example/my-skill"): SkillApprovalEntry {
  return {
    file: skillId.replace(/\//g, "--") + ".json",
    data: {
      skillId,
      date: "2026-06-01",
      source: {
        url: "https://github.com/example/skills.git",
        path: "skills/my-skill",
      },
      installConfigs: [{ tool: "test-tool" }],
    },
  };
}

describe("validateVendorData — skill approvals", () => {
  it("passes for valid org with skill approvals", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [skillApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.skillApprovals.length, 1);
  });

  it("passes with both MCP and skill approvals", () => {
    const result = validateVendorData(validOrg, [approval()], {
      skillApprovals: [skillApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.approvals.length, 1);
    assert.equal(result.skillApprovals.length, 1);
  });

  it("fails when skill approval fails schema validation", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [{ file: "bad.json", data: { skillId: "x" } as never }],
    });
    assert.equal(result.valid, false);
  });

  it("fails on duplicate skillId across skill approvals", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        skillApproval("io.example/my-skill"),
        {
          file: "io.example--my-skill-copy.json",
          data: {
            skillId: "io.example/my-skill",
            date: "2026-06-02",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/my-skill",
            },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("duplicate approval")));
  });

  it("fails when tool ID in skill approval is not in organization", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example--my-skill.json",
          data: {
            skillId: "io.example/my-skill",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/my-skill",
            },
            installConfigs: [{ tool: "nonexistent-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("nonexistent-tool")));
  });

  it("warns on skill filename mismatch", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "wrong-name.json",
          data: {
            skillId: "io.example/my-skill",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/my-skill",
            },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.ok(result.warnings.some((w) => w.includes("filename should be")));
  });

  it("passes for skill approval without installConfigs", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example--my-skill.json",
          data: {
            skillId: "io.example/my-skill",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/my-skill",
            },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.equal(result.skillApprovals.length, 1);
  });

  it("backward compatible — works without options", () => {
    const result = validateVendorData(validOrg, [approval()]);
    assert.equal(result.valid, true);
    assert.equal(result.skillApprovals.length, 0);
  });

  it("passes for skill approval with array path", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: ["skills/a", "skills/b"],
            },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.equal(result.skillApprovals.length, 1);
  });

  it("passes for skill approval with glob path", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/*",
            },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.equal(result.skillApprovals.length, 1);
  });

  it("fails for skill approval with empty path array", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: [],
            },
          },
        },
      ],
    });
    assert.equal(result.valid, false);
  });

  it("fails when multi-path skillId contains /", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example--bad.json",
          data: {
            skillId: "io.example/bad",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: ["skills/a", "skills/b"],
            },
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("must not contain")));
  });

  it("fails when glob-path skillId contains /", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example--bad.json",
          data: {
            skillId: "io.example/bad",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/*",
            },
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("must not contain")));
  });

  it("fails when a multi-path source sets an explicit installUrl", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: "skills/*",
            },
            installConfigs: [
              {
                tool: "test-tool",
                installUrl: "test-tool://install?id=io.example",
              },
            ],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("explicit installUrl")));
  });

  it("fails when two paths of an array end in the same folder name", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: ["a/foo", "b/foo"],
            },
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) =>
        e.includes('more than one path ending in "foo"'),
      ),
    );
  });

  it("allows an array of globs, whose clashes only show at expansion", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: ["skills/engineering/*", "skills/misc/*"],
            },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
  });

  it("allows a multi-path source with prefix-based installConfigs", () => {
    const result = validateVendorData(validOrg, [], {
      skillApprovals: [
        {
          file: "io.example.json",
          data: {
            skillId: "io.example",
            date: "2026-06-01",
            source: {
              url: "https://github.com/example/skills.git",
              path: ["skills/a", "skills/b"],
            },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, true);
  });
});

describe("validateSkillApproval — source.ref", () => {
  function skillApprovalData(ref?: string) {
    return {
      skillId: "io.example/my-skill",
      date: "2026-06-01",
      source: {
        url: "https://github.com/example/skills.git",
        path: "skills/my-skill",
        ...(ref !== undefined ? { ref } : {}),
      },
    };
  }

  it("accepts an approval with no ref", () => {
    const result = validateSkillApproval(skillApprovalData());
    assert.equal(result.valid, true);
  });

  it("accepts a branch name as ref", () => {
    const result = validateSkillApproval(skillApprovalData("main"));
    assert.equal(result.valid, true);
  });

  it("accepts a tag as ref", () => {
    const result = validateSkillApproval(skillApprovalData("v1.2.0"));
    assert.equal(result.valid, true);
  });

  it("accepts a full commit SHA as ref", () => {
    const result = validateSkillApproval(skillApprovalData("a".repeat(40)));
    assert.equal(result.valid, true);
  });

  it("rejects an empty ref", () => {
    const result = validateSkillApproval(skillApprovalData(""));
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a shell command separator", () => {
    const result = validateSkillApproval(skillApprovalData("main;rm -rf ~"));
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a space", () => {
    const result = validateSkillApproval(skillApprovalData("my ref"));
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a backtick", () => {
    const result = validateSkillApproval(skillApprovalData("`touch /tmp/x`"));
    assert.equal(result.valid, false);
  });

  it("rejects a ref starting with a hyphen", () => {
    const result = validateSkillApproval(skillApprovalData("-x"));
    assert.equal(result.valid, false);
  });
});

// --- Plugin approval validation ---

function pluginApproval(
  pluginId = "io.example/my-plugin",
): PluginApprovalEntry {
  return {
    file: pluginId.replace(/\//g, "--") + ".json",
    data: {
      pluginId,
      date: "2026-08-01",
      source: {
        url: "https://github.com/example/plugins.git",
        path: "plugins/my-plugin",
      },
      installConfigs: [{ tool: "test-tool" }],
    },
  };
}

describe("validatePluginApproval — source.path pattern", () => {
  function pluginApprovalData(path: string) {
    return {
      pluginId: "io.example/my-plugin",
      date: "2026-08-01",
      source: {
        url: "https://github.com/example/plugins.git",
        path,
      },
    };
  }

  it("accepts a normal relative path", () => {
    const result = validatePluginApproval(
      pluginApprovalData("plugins/my-plugin"),
    );
    assert.equal(result.valid, true);
  });

  it("accepts a single path segment", () => {
    const result = validatePluginApproval(pluginApprovalData("my-plugin"));
    assert.equal(result.valid, true);
  });

  it("rejects a path with a shell command separator", () => {
    const result = validatePluginApproval(
      pluginApprovalData("plugin; rm -rf /"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a path with a space", () => {
    const result = validatePluginApproval(pluginApprovalData("my plugin"));
    assert.equal(result.valid, false);
  });

  it("rejects a path with a backtick", () => {
    const result = validatePluginApproval(
      pluginApprovalData("plugin`touch /tmp/x`"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a path with a dollar sign", () => {
    const result = validatePluginApproval(pluginApprovalData("$(whoami)"));
    assert.equal(result.valid, false);
  });

  it("accepts a dot-prefixed path segment", () => {
    const result = validatePluginApproval(
      pluginApprovalData(".claude/plugins/foo"),
    );
    assert.equal(result.valid, true);
  });

  it("accepts a dot-prefixed segment in the middle of the path", () => {
    const result = validatePluginApproval(pluginApprovalData("a/.claude/b"));
    assert.equal(result.valid, true);
  });

  it("rejects a path traversal segment", () => {
    const result = validatePluginApproval(pluginApprovalData("a/../b"));
    assert.equal(result.valid, false);
  });

  it("rejects a lone dot segment", () => {
    const result = validatePluginApproval(pluginApprovalData("a/./b"));
    assert.equal(result.valid, false);
  });

  it("rejects a double slash (empty segment)", () => {
    const result = validatePluginApproval(pluginApprovalData("a//b"));
    assert.equal(result.valid, false);
  });

  it("rejects a bare double-dot path", () => {
    const result = validatePluginApproval(pluginApprovalData(".."));
    assert.equal(result.valid, false);
  });

  it("accepts a literal name that merely starts with two dots", () => {
    const result = validatePluginApproval(pluginApprovalData("..hidden"));
    assert.equal(result.valid, true);
  });
});

describe("validatePluginApproval — source.ref pattern", () => {
  function pluginApprovalDataWithRef(ref: string) {
    return {
      pluginId: "io.example/my-plugin",
      date: "2026-08-01",
      source: {
        url: "https://github.com/example/plugins.git",
        ref,
      },
    };
  }

  it("accepts a branch name as ref", () => {
    const result = validatePluginApproval(pluginApprovalDataWithRef("main"));
    assert.equal(result.valid, true);
  });

  it("accepts a tag as ref", () => {
    const result = validatePluginApproval(pluginApprovalDataWithRef("v1.2.0"));
    assert.equal(result.valid, true);
  });

  it("accepts a full commit SHA as ref", () => {
    const result = validatePluginApproval(
      pluginApprovalDataWithRef("a".repeat(40)),
    );
    assert.equal(result.valid, true);
  });

  it("rejects a ref with a shell command separator", () => {
    const result = validatePluginApproval(
      pluginApprovalDataWithRef("main;rm -rf ~"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a space", () => {
    const result = validatePluginApproval(pluginApprovalDataWithRef("my ref"));
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a backtick", () => {
    const result = validatePluginApproval(
      pluginApprovalDataWithRef("`touch /tmp/x`"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a ref starting with a hyphen", () => {
    const result = validatePluginApproval(pluginApprovalDataWithRef("-x"));
    assert.equal(result.valid, false);
  });
});

describe("validateVendorData — plugin approvals", () => {
  it("passes for valid org with plugin approvals", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [pluginApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.pluginApprovals.length, 1);
  });

  it("passes with MCP, skill, and plugin approvals together", () => {
    const result = validateVendorData(validOrg, [approval()], {
      skillApprovals: [skillApproval()],
      pluginApprovals: [pluginApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.approvals.length, 1);
    assert.equal(result.skillApprovals.length, 1);
    assert.equal(result.pluginApprovals.length, 1);
  });

  it("fails when plugin approval fails schema validation", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [{ file: "bad.json", data: { pluginId: "x" } as never }],
    });
    assert.equal(result.valid, false);
  });

  it("fails on duplicate pluginId across plugin approvals", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [
        pluginApproval("io.example/my-plugin"),
        {
          file: "io.example--my-plugin-copy.json",
          data: {
            pluginId: "io.example/my-plugin",
            date: "2026-08-02",
            source: {
              url: "https://github.com/example/plugins.git",
              path: "plugins/my-plugin",
            },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("duplicate approval")));
  });

  it("fails when tool ID in plugin approval is not in organization", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [
        {
          file: "io.example--my-plugin.json",
          data: {
            pluginId: "io.example/my-plugin",
            date: "2026-08-01",
            source: {
              url: "https://github.com/example/plugins.git",
              path: "plugins/my-plugin",
            },
            installConfigs: [{ tool: "nonexistent-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("nonexistent-tool")));
  });

  it("warns on plugin filename mismatch", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [
        {
          file: "wrong-name.json",
          data: {
            pluginId: "io.example/my-plugin",
            date: "2026-08-01",
            source: {
              url: "https://github.com/example/plugins.git",
              path: "plugins/my-plugin",
            },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.ok(result.warnings.some((w) => w.includes("filename should be")));
  });

  it("passes for plugin approval without installConfigs", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [
        {
          file: "io.example--my-plugin.json",
          data: {
            pluginId: "io.example/my-plugin",
            date: "2026-08-01",
            source: {
              url: "https://github.com/example/plugins.git",
              path: "plugins/my-plugin",
            },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.equal(result.pluginApprovals.length, 1);
  });

  it("passes for plugin approval without a path (plugin at repo root)", () => {
    const result = validateVendorData(validOrg, [], {
      pluginApprovals: [
        {
          file: "io.example--my-plugin.json",
          data: {
            pluginId: "io.example/my-plugin",
            date: "2026-08-01",
            source: { url: "https://github.com/example/my-plugin.git" },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.equal(result.pluginApprovals.length, 1);
  });

  it("backward compatible — works without options", () => {
    const result = validateVendorData(validOrg, [approval()]);
    assert.equal(result.valid, true);
    assert.equal(result.pluginApprovals.length, 0);
  });
});

// --- Agent approval validation ---

function agentApproval(agentId = "io.example/my-agent"): AgentApprovalEntry {
  return {
    file: agentId.replace(/\//g, "--") + ".json",
    data: {
      agentId,
      date: "2026-08-01",
      source: {
        url: "https://example.com/agent_card.json",
      },
      installConfigs: [{ tool: "test-tool" }],
    },
  };
}

describe("validateVendorData — agent approvals", () => {
  it("passes for valid org with agent approvals", () => {
    const result = validateVendorData(validOrg, [], {
      agentApprovals: [agentApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.agentApprovals.length, 1);
  });

  it("passes with MCP, skill, plugin, and agent approvals together", () => {
    const result = validateVendorData(validOrg, [approval()], {
      skillApprovals: [skillApproval()],
      pluginApprovals: [pluginApproval()],
      agentApprovals: [agentApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.approvals.length, 1);
    assert.equal(result.skillApprovals.length, 1);
    assert.equal(result.pluginApprovals.length, 1);
    assert.equal(result.agentApprovals.length, 1);
  });

  it("fails when agent approval fails schema validation", () => {
    const result = validateVendorData(validOrg, [], {
      agentApprovals: [{ file: "bad.json", data: { agentId: "x" } as never }],
    });
    assert.equal(result.valid, false);
  });

  it("fails on duplicate agentId across agent approvals", () => {
    const result = validateVendorData(validOrg, [], {
      agentApprovals: [
        agentApproval("io.example/my-agent"),
        {
          file: "io.example--my-agent-copy.json",
          data: {
            agentId: "io.example/my-agent",
            date: "2026-08-02",
            source: { url: "https://example.com/agent_card.json" },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("duplicate approval")));
  });

  it("fails when tool ID in agent approval is not in organization", () => {
    const result = validateVendorData(validOrg, [], {
      agentApprovals: [
        {
          file: "io.example--my-agent.json",
          data: {
            agentId: "io.example/my-agent",
            date: "2026-08-01",
            source: { url: "https://example.com/agent_card.json" },
            installConfigs: [{ tool: "nonexistent-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("nonexistent-tool")));
  });

  it("warns on agent filename mismatch", () => {
    const result = validateVendorData(validOrg, [], {
      agentApprovals: [
        {
          file: "wrong-name.json",
          data: {
            agentId: "io.example/my-agent",
            date: "2026-08-01",
            source: { url: "https://example.com/agent_card.json" },
            installConfigs: [{ tool: "test-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.ok(result.warnings.some((w) => w.includes("filename should be")));
  });

  it("passes for agent approval without installConfigs", () => {
    const result = validateVendorData(validOrg, [], {
      agentApprovals: [
        {
          file: "io.example--my-agent.json",
          data: {
            agentId: "io.example/my-agent",
            date: "2026-08-01",
            source: { url: "https://example.com/agent_card.json" },
          },
        },
      ],
    });
    assert.equal(result.valid, true);
    assert.equal(result.agentApprovals.length, 1);
  });

  it("backward compatible — works without options", () => {
    const result = validateVendorData(validOrg, [approval()]);
    assert.equal(result.valid, true);
    assert.equal(result.agentApprovals.length, 0);
  });
});

describe("validateMarketplaceApproval", () => {
  it("accepts a valid marketplace approval", () => {
    const result = validateMarketplaceApproval({
      date: "2026-09-04",
      source: {
        url: "https://github.com/google/skills.git",
        format: "codex",
      },
    });
    assert.equal(result.valid, true);
  });

  it("accepts an explicit path override", () => {
    const result = validateMarketplaceApproval({
      date: "2026-09-04",
      source: {
        url: "https://github.com/google/skills.git",
        format: "codex",
        path: "custom/marketplace.json",
      },
    });
    assert.equal(result.valid, true);
  });

  it("rejects an unknown format", () => {
    const result = validateMarketplaceApproval({
      date: "2026-09-04",
      source: {
        url: "https://github.com/google/skills.git",
        format: "not-a-format",
      },
    });
    assert.equal(result.valid, false);
  });

  it("rejects a missing source", () => {
    const result = validateMarketplaceApproval({ date: "2026-09-04" });
    assert.equal(result.valid, false);
  });

  it("rejects an installConfigs field (not supported on this approval type)", () => {
    const result = validateMarketplaceApproval({
      date: "2026-09-04",
      source: {
        url: "https://github.com/google/skills.git",
        format: "codex",
      },
      installConfigs: [{ tool: "some-tool" }],
    });
    assert.equal(result.valid, false);
  });
});

describe("validateVendorData — marketplace approvals", () => {
  it("collects valid marketplace approvals into the result", () => {
    const orgData = {
      id: "acme",
      name: "Acme",
      description: "d",
      website: "https://acme.example",
    };
    const result = validateVendorData(orgData, [], {
      marketplaceApprovals: [
        {
          file: "google-plugins.json",
          data: {
            date: "2026-09-04",
            source: {
              url: "https://github.com/google/skills.git",
              format: "codex",
            },
          },
        },
      ],
    });

    assert.equal(result.valid, true);
    assert.equal(result.marketplaceApprovals.length, 1);
  });

  it("fails validation on an invalid marketplace approval", () => {
    const orgData = {
      id: "acme",
      name: "Acme",
      description: "d",
      website: "https://acme.example",
    };
    const result = validateVendorData(orgData, [], {
      marketplaceApprovals: [
        {
          file: "bad.json",
          data: { date: "2026-09-04" } as never,
        },
      ],
    });

    assert.equal(result.valid, false);
    assert.equal(result.errors.length, 1);
  });
});

// --- validateApproval — root config and derived marker ---

describe("validateApproval — root config and derived marker", () => {
  it("accepts an approval with a root remote config", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "streamable-http", url: "https://mcp.example.com" },
    });
    assert.equal(result.valid, true);
  });

  it("accepts an approval with a root local config", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "stdio", command: "npx", args: ["-y", "pkg"] },
    });
    assert.equal(result.valid, true);
  });

  it("rejects a root config with neither url nor command", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { foo: "bar" },
    });
    assert.equal(result.valid, false);
  });

  it("accepts a root config with type, headers, and oauth", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "streamable-http",
        url: "https://mcp.example.com",
        headers: { Authorization: "Bearer ${MY_TOKEN}" },
        oauth: { scopes: ["read", "write"], clientId: "abc123" },
      },
    });
    assert.equal(result.valid, true);
  });

  it("accepts sse and ws as remote type values", () => {
    assert.equal(
      validateApproval({
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { type: "sse", url: "https://mcp.example.com" },
      }).valid,
      true,
    );
    assert.equal(
      validateApproval({
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { type: "ws", url: "wss://mcp.example.com" },
      }).valid,
      true,
    );
  });

  it("accepts a root config with type stdio", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "stdio", command: "npx" },
    });
    assert.equal(result.valid, true);
  });

  it("rejects headers on the local branch (additionalProperties false)", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "stdio",
        command: "npx",
        headers: { Authorization: "Bearer abc" },
      },
    });
    assert.equal(result.valid, false);
  });

  it("rejects a mismatched type (stdio paired with url)", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "stdio", url: "https://mcp.example.com" },
    });
    assert.equal(result.valid, false);
  });

  it("rejects a root config with no type — every branch requires it", () => {
    assert.equal(
      validateApproval({
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { url: "https://mcp.example.com" },
      }).valid,
      false,
    );
    assert.equal(
      validateApproval({
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: { command: "npx" },
      }).valid,
      false,
    );
  });

  // "http" is the mcp.json spelling of Streamable HTTP. The registry keeps one
  // canonical value and leaves translation to the per-tool transforms.
  it('rejects "http" as a type value', () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "http", url: "https://mcp.example.com" },
    });
    assert.equal(result.valid, false);
  });

  it("accepts cwd on the local branch", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "stdio", command: "node", cwd: "${PLUGIN_ROOT}/dist" },
    });
    assert.equal(result.valid, true);
  });

  it("rejects non-string env values", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "stdio", command: "npx", env: { PORT: 8080 } },
    });
    assert.equal(result.valid, false);
  });

  it("accepts a ${VAR} clientSecret but rejects a literal one", () => {
    const withConfig = (clientSecret: string) => ({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "streamable-http",
        url: "https://mcp.example.com",
        oauth: { clientId: "abc", clientSecret },
      },
    });
    assert.equal(validateApproval(withConfig("${MY_SECRET}")).valid, true);
    assert.equal(validateApproval(withConfig("${MY_SECRET:-x}")).valid, true);
    assert.equal(validateApproval(withConfig("s3cr3t")).valid, false);
    assert.equal(validateApproval(withConfig("<clientSecret>")).valid, false);
  });

  // HTTP header names are case-insensitive, so these are one header with two
  // values — a transform can only pick one and drop or duplicate the other.
  it("rejects header names that collide case-insensitively", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "streamable-http",
        url: "https://mcp.example.com",
        headers: {
          Authorization: "Bearer ${A}",
          AUTHORIZATION: "Bearer ${B}",
        },
      },
    });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes("same HTTP header")),
      `expected a same-HTTP-header error, got: ${result.errors.join("; ")}`,
    );
  });

  it("allows header names that differ by more than case", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "streamable-http",
        url: "https://mcp.example.com",
        headers: { Authorization: "Bearer ${A}", "X-Api-Key": "${B}" },
      },
    });
    assert.equal(result.valid, true);
  });

  it("rejects oauth on the ws branch — WebSocket auth is header-only", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "ws",
        url: "wss://mcp.example.com",
        oauth: { clientId: "abc" },
      },
    });
    assert.equal(result.valid, false);
  });

  // Every branch sets additionalProperties: false, so notes has to be listed
  // on each one, not just the one an example happens to use.
  it("accepts notes on every transport", () => {
    for (const config of [
      { type: "streamable-http", url: "https://mcp.example.com" },
      { type: "sse", url: "https://mcp.example.com" },
      { type: "ws", url: "wss://mcp.example.com" },
      { type: "stdio", command: "npx", args: ["--prebuilt=<database>"] },
    ]) {
      const result = validateApproval({
        serverId: "io.example/foo",
        date: "2026-08-05",
        config: {
          ...config,
          notes: "Replace <database> with the database to connect to.",
        },
      });
      assert.equal(result.valid, true, config.type);
    }
  });

  it("rejects empty notes", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: { type: "stdio", command: "npx", notes: "" },
    });
    assert.equal(result.valid, false);
  });

  it("rejects notes that aren't a string", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      config: {
        type: "streamable-http",
        url: "https://mcp.example.com",
        notes: ["Requires an account."],
      },
    });
    assert.equal(result.valid, false);
  });

  it("accepts serverKey on every transport", () => {
    for (const config of [
      { type: "streamable-http", url: "https://mcp.example.com" },
      { type: "sse", url: "https://mcp.example.com" },
      { type: "ws", url: "wss://mcp.example.com" },
      { type: "stdio", command: "npx" },
    ]) {
      const result = validateApproval({
        serverId: "io.example/mcp",
        date: "2026-08-05",
        config: { ...config, serverKey: "example" },
      });
      assert.equal(result.valid, true, config.type);
    }
  });

  // An empty key would otherwise fall back silently, hiding the typo.
  it("rejects an empty serverKey", () => {
    const result = validateApproval({
      serverId: "io.example/mcp",
      date: "2026-08-05",
      config: { type: "stdio", command: "npx", serverKey: "" },
    });
    assert.equal(result.valid, false);
  });

  it('accepts an installConfigs entry with config: "derived"', () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      installConfigs: [{ tool: "some-tool", config: "derived" }],
    });
    assert.equal(result.valid, true);
  });

  it("still accepts an installConfigs entry with an explicit object config", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      installConfigs: [{ tool: "some-tool", config: { servers: {} } }],
    });
    assert.equal(result.valid, true);
  });

  it("rejects an installConfigs entry with config set to any other string", () => {
    const result = validateApproval({
      serverId: "io.example/foo",
      date: "2026-08-05",
      installConfigs: [{ tool: "some-tool", config: "auto" }],
    });
    assert.equal(result.valid, false);
  });
});

// --- validateOrganization — tools[].pluginInstallUrlPrefix ---

describe("validateOrganization — tools[].pluginInstallUrlPrefix", () => {
  it("accepts a tool with pluginInstallUrlPrefix", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      tools: [
        {
          id: "theia-ide",
          name: "Theia IDE",
          pluginInstallUrlPrefix: "theia://install-plugin?id=",
        },
      ],
    });
    assert.equal(result.valid, true);
  });

  it("still accepts a tool without pluginInstallUrlPrefix", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      tools: [{ id: "theia-ide", name: "Theia IDE" }],
    });
    assert.equal(result.valid, true);
  });
});

// --- validateOrganization — tools[].agentInstallUrlPrefix ---

describe("validateOrganization — tools[].agentInstallUrlPrefix", () => {
  it("accepts a tool with agentInstallUrlPrefix", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      tools: [
        {
          id: "theia-ide",
          name: "Theia IDE",
          agentInstallUrlPrefix: "theia://install-agent?id=",
        },
      ],
    });
    assert.equal(result.valid, true);
  });

  it("still accepts a tool without agentInstallUrlPrefix", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      tools: [{ id: "theia-ide", name: "Theia IDE" }],
    });
    assert.equal(result.valid, true);
  });
});

// --- validateOrganization — trusts.artifactTypes.mcp ---

describe("validateOrganization — trusts.artifactTypes.mcp", () => {
  it("accepts a trusts entry with artifactTypes.mcp", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      trusts: [{ org: "eclipsesource", artifactTypes: { mcp: {} } }],
    });
    assert.equal(result.valid, true);
  });

  it("still accepts a trusts entry with artifactTypes.skills", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      trusts: [{ org: "anthropic", artifactTypes: { skills: {} } }],
    });
    assert.equal(result.valid, true);
  });

  it("accepts a trusts entry with artifactTypes.plugins", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      trusts: [
        { org: "gemini-cli-extensions", artifactTypes: { plugins: {} } },
      ],
    });
    assert.equal(result.valid, true);
  });

  it("accepts a trusts entry with artifactTypes.agents", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      trusts: [{ org: "mosaico", artifactTypes: { agents: {} } }],
    });
    assert.equal(result.valid, true);
  });

  it("rejects an unrecognized artifactTypes key", () => {
    const result = validateOrganization({
      id: "theia",
      name: "Theia IDE",
      description: "IDE",
      website: "https://theia-ide.org",
      trusts: [{ org: "eclipsesource", artifactTypes: { bogus: {} } }],
    });
    assert.equal(result.valid, false);
  });
});

// --- validateVendorFiles ---
//
// validateVendorData (above) is exercised directly everywhere else in this
// file with in-memory approval arrays and never touches disk, so this is
// the only place the mcp/, skills/, and plugins/ directory-read branches in
// validateVendorFiles are covered. One fixture vendor dir covers all three.

describe("validateVendorFiles", () => {
  function makeFixtureVendor(withApprovals: boolean): string {
    const dir = mkdtempSync(join(tmpdir(), "vendor-fixture-"));
    writeFileSync(
      join(dir, "organization.json"),
      JSON.stringify({
        id: "acme",
        name: "Acme",
        description: "Test vendor",
        website: "https://acme.com",
        tools: [{ id: "test-tool", name: "Test Tool" }],
      }),
    );

    if (withApprovals) {
      mkdirSync(join(dir, "mcp"));
      writeFileSync(
        join(dir, "mcp", "io.example--server.json"),
        JSON.stringify({
          serverId: "io.example/server",
          date: "2026-05-01",
          installConfigs: [{ tool: "test-tool" }],
        }),
      );

      mkdirSync(join(dir, "skills"));
      writeFileSync(
        join(dir, "skills", "io.example--skill.json"),
        JSON.stringify({
          skillId: "io.example/skill",
          date: "2026-06-01",
          source: {
            url: "https://github.com/example/skills.git",
            path: "skills/skill",
          },
        }),
      );

      mkdirSync(join(dir, "plugins"));
      writeFileSync(
        join(dir, "plugins", "io.example--plugin.json"),
        JSON.stringify({
          pluginId: "io.example/plugin",
          date: "2026-08-01",
          source: { url: "https://github.com/example/plugin.git" },
        }),
      );
    }

    return dir;
  }

  it("reads and validates mcp/, skills/, and plugins/ directories from disk", () => {
    const dir = makeFixtureVendor(true);
    try {
      const result = validateVendorFiles(dir);
      assert.equal(result.valid, true);
      assert.equal(result.approvals.length, 1);
      assert.equal(result.approvals[0].data.serverId, "io.example/server");
      assert.equal(result.skillApprovals.length, 1);
      assert.equal(result.skillApprovals[0].data.skillId, "io.example/skill");
      assert.equal(result.pluginApprovals.length, 1);
      assert.equal(
        result.pluginApprovals[0].data.pluginId,
        "io.example/plugin",
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("returns valid empty results when mcp/, skills/, and plugins/ are absent", () => {
    const dir = makeFixtureVendor(false);
    try {
      const result = validateVendorFiles(dir);
      assert.equal(result.valid, true);
      assert.equal(result.approvals.length, 0);
      assert.equal(result.skillApprovals.length, 0);
      assert.equal(result.pluginApprovals.length, 0);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

// --- readApprovalDir ---

describe("readApprovalDir", () => {
  it("reads a temp directory of .json files correctly", () => {
    const dir = mkdtempSync(join(tmpdir(), "approval-dir-"));
    mkdirSync(join(dir, "agents"));
    writeFileSync(
      join(dir, "agents", "io.example--my-agent.json"),
      JSON.stringify({ agentId: "io.example/my-agent" }),
    );
    try {
      const result = readApprovalDir<{ agentId: string }>(dir, "agents");
      assert.ok("entries" in result);
      if ("entries" in result) {
        assert.equal(result.entries.length, 1);
        assert.equal(result.entries[0].file, "io.example--my-agent.json");
        assert.equal(result.entries[0].data.agentId, "io.example/my-agent");
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("reads files in name order, not the order the filesystem lists them in", () => {
    const dir = mkdtempSync(join(tmpdir(), "approval-dir-"));
    mkdirSync(join(dir, "skills"));
    const names = [
      "io.example.json",
      "io.example--pdf.json",
      "io.example--b.json",
      "io.example--a.json",
      "io.example--z.json",
    ];
    for (const name of names) {
      writeFileSync(join(dir, "skills", name), "{}");
    }
    const listed = fs.readdirSync;
    fs.readdirSync = ((path: string) =>
      listed(path).reverse()) as unknown as typeof listed;
    syncBuiltinESMExports();
    try {
      const result = readApprovalDir(dir, "skills");
      assert.ok("entries" in result);
      assert.deepEqual(
        result.entries.map((e) => e.file),
        [...names].sort(),
      );
    } finally {
      fs.readdirSync = listed;
      syncBuiltinESMExports();
      rmSync(dir, { recursive: true });
    }
  });

  it("returns { entries: [] } when the directory doesn't exist", () => {
    const dir = mkdtempSync(join(tmpdir(), "approval-dir-"));
    try {
      const result = readApprovalDir(dir, "nonexistent");
      assert.deepEqual(result, { entries: [] });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("returns { error } with a dir-name-prefixed message on invalid JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "approval-dir-"));
    mkdirSync(join(dir, "agents"));
    writeFileSync(join(dir, "agents", "bad.json"), "{ not valid json");
    try {
      const result = readApprovalDir(dir, "agents");
      assert.ok("error" in result);
      if ("error" in result) {
        assert.ok(result.error.startsWith("agents/bad.json"));
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

// --- validateSimpleApprovals ---

function freshVendorResult(): VendorValidationResult {
  return {
    valid: true,
    errors: [],
    warnings: [],
    approvals: [],
    skillApprovals: [],
    pluginApprovals: [],
    agentApprovals: [],
    marketplaceApprovals: [],
    sandboxExtensionApprovals: [],
  };
}

function fakeValidate(_data: unknown): ValidationResult {
  return { valid: true, errors: [] };
}

function fakeSimpleApprovalConfig() {
  return {
    validate: fakeValidate,
    getId: (d: { thingId: string }) => d.thingId,
    idLabel: "thingId",
  };
}

describe("validateSimpleApprovals", () => {
  it("accepts valid entries and dedupes by id", () => {
    const result = freshVendorResult();
    const accepted = validateSimpleApprovals(
      [
        { file: "io.example--a.json", data: { thingId: "io.example/a" } },
        { file: "io.example--a-copy.json", data: { thingId: "io.example/a" } },
      ],
      fakeSimpleApprovalConfig(),
      new Set<string>(),
      result,
    );
    assert.equal(accepted.length, 1);
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) => e.includes("duplicate approval") && e.includes("thingId"),
      ),
    );
  });

  it("warns when the filename doesn't match the expected pattern", () => {
    const result = freshVendorResult();
    validateSimpleApprovals(
      [{ file: "wrong-name.json", data: { thingId: "io.example/a" } }],
      fakeSimpleApprovalConfig(),
      new Set<string>(),
      result,
    );
    assert.ok(result.warnings.some((w) => w.includes("filename should be")));
  });

  it("wires in checkToolIds for tool-id validation", () => {
    const result = freshVendorResult();
    validateSimpleApprovals(
      [
        {
          file: "io.example--a.json",
          data: {
            thingId: "io.example/a",
            installConfigs: [{ tool: "bad-tool" }],
          },
        },
      ],
      fakeSimpleApprovalConfig(),
      new Set(["good-tool"]),
      result,
    );
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("bad-tool")));
  });
});

// --- Sandbox extension approval validation ---

function sandboxExtensionApproval(
  sandboxExtensionId = "io.github.acme/kits",
): SandboxExtensionApprovalEntry {
  return {
    file: sandboxExtensionId.replace(/\//g, "--") + ".json",
    data: {
      sandboxExtensionId,
      date: "2026-09-09",
      source: { url: "https://github.com/acme/kits.git" },
    },
  };
}

describe("validateSandboxExtensionApproval", () => {
  it("accepts an approval with just an id, date, and repository", () => {
    const result = validateSandboxExtensionApproval(
      sandboxExtensionApproval().data,
    );
    assert.equal(result.valid, true);
  });

  it("accepts an optional ref", () => {
    const result = validateSandboxExtensionApproval({
      sandboxExtensionId: "io.github.acme/kits",
      date: "2026-09-09",
      source: { url: "https://github.com/acme/kits.git", ref: "v1.2.0" },
    });
    assert.equal(result.valid, true);
  });

  // The approval names a repository, and consolidation finds the extensions
  // inside it by convention — a path would suggest a control the schema
  // doesn't actually offer.
  it("rejects a source path", () => {
    const result = validateSandboxExtensionApproval({
      sandboxExtensionId: "io.github.acme/kits",
      date: "2026-09-09",
      source: {
        url: "https://github.com/acme/kits.git",
        path: "tools/openclaw",
      },
    });
    assert.equal(result.valid, false);
  });

  it("rejects a missing source", () => {
    const result = validateSandboxExtensionApproval({
      sandboxExtensionId: "io.github.acme/kits",
      date: "2026-09-09",
    });
    assert.equal(result.valid, false);
  });

  it("rejects an empty ref", () => {
    const result = validateSandboxExtensionApproval({
      sandboxExtensionId: "io.github.acme/kits",
      date: "2026-09-09",
      source: { url: "https://github.com/acme/kits.git", ref: "" },
    });
    assert.equal(result.valid, false);
  });
});

// A Docker Sandbox Kit is approved by its published image, read from Docker
// Hub, and the image and tag both end up in a copy-paste `sbx` command.
describe("validateSandboxExtensionApproval — installConfigs", () => {
  const git = {
    sandboxExtensionId: "io.github.acme/kits",
    date: "2026-09-09",
    source: { url: "https://github.com/acme/kits.git" },
  };
  const image = {
    sandboxExtensionId: "io.docker/sbx/claude",
    date: "2026-12-08",
    format: "docker-kit-v3",
    source: { image: "docker.io/sbx/claude", tag: "latest" },
  };

  it("accepts installConfigs on a git approval", () => {
    const result = validateSandboxExtensionApproval({
      ...git,
      installConfigs: [{ tool: "enclave" }],
    });
    assert.equal(result.valid, true, result.errors.join("\n"));
  });

  it("accepts installConfigs on an image approval", () => {
    const result = validateSandboxExtensionApproval({
      ...image,
      installConfigs: [{ tool: "docker-sandboxes" }, { tool: "narwhal" }],
    });
    assert.equal(result.valid, true, result.errors.join("\n"));
  });

  // The enclave and sbx commands are built by the website, never written in
  // an approval.
  it("rejects an installUrl", () => {
    const result = validateSandboxExtensionApproval({
      ...image,
      installConfigs: [
        { tool: "docker-sandboxes", installUrl: "sbx://install" },
      ],
    });
    assert.equal(result.valid, false);
  });

  it("rejects an installConfig without a tool", () => {
    const result = validateSandboxExtensionApproval({
      ...git,
      installConfigs: [{}],
    });
    assert.equal(result.valid, false);
  });
});

describe("validateSandboxExtensionApproval — image source", () => {
  function imageApproval(
    source: Record<string, unknown>,
    extra: Record<string, unknown> = { format: "docker-kit-v3" },
  ) {
    return {
      sandboxExtensionId: "io.docker/sbx/claude",
      date: "2026-12-08",
      ...extra,
      source,
    };
  }

  it("accepts the image approval Docker's vendor repository publishes", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval({ image: "docker.io/sbx/claude", tag: "latest" }),
    );
    assert.deepEqual(result.errors, []);
    assert.equal(result.valid, true);
  });

  it("requires format for an image source", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval({ image: "docker.io/sbx/claude", tag: "latest" }, {}),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a git source with format docker-kit-v3", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval({ url: "https://github.com/acme/kits.git" }),
    );
    assert.equal(result.valid, false);
  });

  it("rejects an unknown format", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval(
        { image: "docker.io/sbx/claude", tag: "latest" },
        { format: "docker-kit-v2" },
      ),
    );
    assert.equal(result.valid, false);
  });

  it("requires a tag", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval({ image: "docker.io/sbx/claude" }),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a source mixing an image and a repository", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval({
        image: "docker.io/sbx/claude",
        tag: "latest",
        url: "https://github.com/acme/kits.git",
      }),
    );
    assert.equal(result.valid, false);
  });

  // Only Docker Hub's registry API is read during consolidation.
  it("rejects an image on another registry", () => {
    const result = validateSandboxExtensionApproval(
      imageApproval({ image: "ghcr.io/acme/kit", tag: "latest" }),
    );
    assert.equal(result.valid, false);
  });

  it("rejects an image reference carrying a tag or digest itself", () => {
    for (const image of [
      "docker.io/sbx/claude:latest",
      "docker.io/sbx/claude@sha256:" + "a".repeat(64),
    ]) {
      const result = validateSandboxExtensionApproval(
        imageApproval({ image, tag: "latest" }),
      );
      assert.equal(result.valid, false, image);
    }
  });

  it("rejects a tag with shell metacharacters", () => {
    for (const tag of ["latest;rm -rf ~", "my tag", "`x`", ""]) {
      const result = validateSandboxExtensionApproval(
        imageApproval({ image: "docker.io/sbx/claude", tag }),
      );
      assert.equal(result.valid, false, tag);
    }
  });
});

// The ref is printed into the `enclave ... --ref <ref>` command the website
// offers to copy, so it gets the same pattern as skill and plugin refs.
describe("validateSandboxExtensionApproval — source.ref pattern", () => {
  function sandboxApprovalDataWithRef(ref: string) {
    return {
      sandboxExtensionId: "io.github.acme/kits",
      date: "2026-09-09",
      source: { url: "https://github.com/acme/kits.git", ref },
    };
  }

  it("accepts a full commit SHA as ref", () => {
    const result = validateSandboxExtensionApproval(
      sandboxApprovalDataWithRef("a".repeat(40)),
    );
    assert.equal(result.valid, true);
  });

  it("rejects a ref with a shell command separator", () => {
    const result = validateSandboxExtensionApproval(
      sandboxApprovalDataWithRef("main;rm -rf ~"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a space", () => {
    const result = validateSandboxExtensionApproval(
      sandboxApprovalDataWithRef("my ref"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a ref with a backtick", () => {
    const result = validateSandboxExtensionApproval(
      sandboxApprovalDataWithRef("`touch /tmp/x`"),
    );
    assert.equal(result.valid, false);
  });

  it("rejects a ref starting with a hyphen", () => {
    const result = validateSandboxExtensionApproval(
      sandboxApprovalDataWithRef("-x"),
    );
    assert.equal(result.valid, false);
  });
});

describe("validateVendorData — sandbox extension approvals", () => {
  it("collects a valid approval", () => {
    const result = validateVendorData(validOrg, [], {
      sandboxExtensionApprovals: [sandboxExtensionApproval()],
    });
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.sandboxExtensionApprovals.length, 1);
  });

  it("fails on a duplicate sandboxExtensionId", () => {
    const result = validateVendorData(validOrg, [], {
      sandboxExtensionApprovals: [
        sandboxExtensionApproval(),
        {
          file: "io.github.acme--kits-copy.json",
          data: {
            sandboxExtensionId: "io.github.acme/kits",
            date: "2026-09-10",
            source: { url: "https://github.com/acme/other.git" },
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("sandboxExtensionId")));
  });

  it("warns when the filename doesn't match the id", () => {
    const result = validateVendorData(validOrg, [], {
      sandboxExtensionApprovals: [
        { ...sandboxExtensionApproval(), file: "kits.json" },
      ],
    });
    assert.equal(result.valid, true);
    assert.ok(
      result.warnings.some((w) => w.includes("io.github.acme--kits.json")),
    );
  });

  it("fails when the approval fails schema validation", () => {
    const result = validateVendorData(validOrg, [], {
      sandboxExtensionApprovals: [
        {
          file: "bad.json",
          data: { sandboxExtensionId: "io.github.acme/kits" } as never,
        },
      ],
    });
    assert.equal(result.valid, false);
  });

  it("returns an empty list when the vendor has none", () => {
    const result = validateVendorData(validOrg, []);
    assert.deepEqual(result.sandboxExtensionApprovals, []);
  });
  it("accepts installConfigs naming the organization's own tool", () => {
    const approval = sandboxExtensionApproval();
    const result = validateVendorData(validOrg, [], {
      sandboxExtensionApprovals: [
        {
          ...approval,
          data: { ...approval.data, installConfigs: [{ tool: "test-tool" }] },
        },
      ],
    });
    assert.equal(result.valid, true, result.errors.join("\n"));
  });

  it("fails on installConfigs naming a tool the organization doesn't list", () => {
    const approval = sandboxExtensionApproval();
    const result = validateVendorData(validOrg, [], {
      sandboxExtensionApprovals: [
        {
          ...approval,
          data: {
            ...approval.data,
            installConfigs: [{ tool: "unknown-tool" }],
          },
        },
      ],
    });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes("unknown-tool")));
  });
});

describe("validateVendorData — server key collisions", () => {
  const theiaOrg = {
    ...validOrg,
    tools: [
      { id: "theia-ide", name: "Theia IDE" },
      { id: "theia-ide-next", name: "Theia IDE Next" },
    ],
  };

  function mcp(serverId: string, data: Record<string, unknown>) {
    return {
      file: serverId.replace(/\//g, "--") + ".json",
      data: { serverId, date: "2026-05-01", ...data },
    };
  }

  const remote = { type: "streamable-http", url: "https://mcp.example.com" };

  function handWritten(tool: string, key: string) {
    return { tool, config: { servers: { [key]: { serverUrl: "https://x" } } } };
  }

  it("fails when two own derived configs for one tool get the same key", () => {
    const result = validateVendorData(theiaOrg, [
      mcp("com.stripe/mcp", {
        config: remote,
        installConfigs: [{ tool: "theia-ide", config: "derived" }],
      }),
      mcp("io.github.stripe/mcp-server", {
        config: remote,
        installConfigs: [{ tool: "theia-ide", config: "derived" }],
      }),
    ] as never);

    assert.equal(result.valid, false);
    const errors = result.errors.filter((e) => e.includes("server key"));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /"theia-ide"/);
    assert.match(errors[0], /"stripe"/);
    assert.match(errors[0], /com\.stripe\/mcp/);
    assert.match(errors[0], /io\.github\.stripe\/mcp-server/);
  });

  it("fails when a hand-written config's key matches another approval's", () => {
    const result = validateVendorData(theiaOrg, [
      mcp("com.stripe/mcp", {
        config: { ...remote, serverKey: "pay" },
        installConfigs: [{ tool: "theia-ide", config: "derived" }],
      }),
      mcp("com.supabase/mcp", {
        installConfigs: [handWritten("theia-ide", "pay")],
      }),
    ] as never);

    assert.equal(result.valid, false);
    const errors = result.errors.filter((e) => e.includes("server key"));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /"pay"/);
  });

  it("passes when the same key is used on different tools", () => {
    const result = validateVendorData(theiaOrg, [
      mcp("com.stripe/mcp", {
        installConfigs: [handWritten("theia-ide", "pay")],
      }),
      mcp("com.supabase/mcp", {
        installConfigs: [handWritten("theia-ide-next", "pay")],
      }),
    ] as never);

    assert.deepEqual(result.errors, []);
    assert.equal(result.valid, true);
  });

  it("passes when the serverKeys tell apart ids the fallback would not", () => {
    const result = validateVendorData(theiaOrg, [
      mcp("com.stripe/mcp", {
        config: { ...remote, serverKey: "stripe" },
        installConfigs: [{ tool: "theia-ide", config: "derived" }],
      }),
      mcp("io.github.stripe/mcp-server", {
        config: { ...remote, serverKey: "stripe-community" },
        installConfigs: [{ tool: "theia-ide", config: "derived" }],
      }),
    ] as never);

    assert.deepEqual(result.errors, []);
  });
});

describe("validateVendorRepo — a plugin that isn't an Agent Plugin", () => {
  it("still passes", async () => {
    const root = mkdtempSync(join(tmpdir(), "vendor-agent-plugin-"));
    try {
      const source = join(root, "source");
      mkdirSync(join(source, "demo"), { recursive: true });
      // No $schema, so not an Agent Plugin.
      writeFileSync(
        join(source, "demo", "plugin.json"),
        JSON.stringify({ name: "demo" }),
      );
      const git = (cmd: string) =>
        execSync(`git ${cmd}`, { cwd: source, stdio: "pipe" });
      git("init -b main");
      git("add -A");
      git("-c user.email=t@t -c user.name=t commit -m demo");

      const vendor = join(root, "vendor");
      mkdirSync(join(vendor, "plugins"), { recursive: true });
      writeFileSync(
        join(vendor, "organization.json"),
        JSON.stringify({
          id: "acme",
          name: "Acme",
          description: "Test vendor",
          website: "https://acme.com",
        }),
      );
      writeFileSync(
        join(vendor, "plugins", "io.example--demo.json"),
        JSON.stringify({
          pluginId: "io.example/demo",
          date: "2026-11-09",
          source: { url: `file://${source}`, path: "demo" },
        }),
      );

      assert.equal(await validateVendorRepo(vendor), true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
