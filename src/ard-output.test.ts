import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ARD_CONTEXT,
  ARD_TYPES,
  ardUrn,
  buildArdManifest,
  mcpPublisher,
  namespaceUrlPublisher,
  repoPublisher,
} from "./ard-output.js";
import type {
  AgentEntry,
  ConsolidatedOutput,
  DockerKitEntry,
  McpEntry,
  PluginEntry,
  SandboxExtensionEntry,
  SkillEntry,
} from "./consolidate.js";

const COMMIT = "7b4a44e40e0112233445566778899aabbccddeef";
const DIGEST =
  "sha256:1111111111111111111111111111111111111111111111111111111111111111";

const approval = (organizationId: string, viaTrust?: string) => ({
  organizationId,
  date: "2026-09-11",
  configHash: "f400c1e06354",
  installConfigs: [],
  ...(viaTrust !== undefined && { viaTrust }),
});

function output(overrides: Partial<ConsolidatedOutput>): ConsolidatedOutput {
  return {
    organizations: [],
    tools: [],
    mcp: [],
    skills: [],
    plugins: [],
    agents: [],
    sandboxTools: [],
    sandboxFeatures: [],
    ...overrides,
  };
}

function mcp(overrides: Partial<McpEntry> = {}): McpEntry {
  return {
    serverId: "io.github.github/github-mcp-server",
    name: "GitHub",
    description: "GitHub's MCP server",
    latestVersion: "1.2.0",
    mcpRegistryVerified: true,
    approvals: [{ ...approval("theia"), configHash: "x" }],
    ...overrides,
  };
}

function skill(overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    skillId: "io.github.anthropics/code-review",
    name: "code-review",
    description: "Reviews code",
    source: {
      url: "https://github.com/anthropics/skills.git",
      path: "skills/code-review",
      commit: COMMIT,
      pinned: false,
    },
    contentHash: "abc123",
    approvals: [approval("theia")],
    ...overrides,
  };
}

function plugin(overrides: Partial<PluginEntry> = {}): PluginEntry {
  return {
    pluginId: "io.github.google/looker",
    name: "looker",
    description: "Query Looker",
    version: "0.3.0",
    source: {
      url: "https://github.com/google/skills",
      path: "plugins/looker",
      commit: COMMIT,
      pinned: true,
      ref: "v0.3.0",
    },
    contentHash: "49b0db08bdaa",
    containedSkills: [],
    containedMcpServers: [],
    isAgentPlugin: true,
    approvals: [approval("google")],
    ...overrides,
  };
}

function agent(overrides: Partial<AgentEntry> = {}): AgentEntry {
  return {
    agentId: "io.github.acme/helper",
    name: "Helper",
    description: "Helps",
    source: { url: "https://acme.example/.well-known/agent_card.json" },
    contentHash: "c0ffee",
    approvals: [approval("acme")],
    ...overrides,
  };
}

function extension(
  overrides: Partial<SandboxExtensionEntry> = {},
): SandboxExtensionEntry {
  return {
    sandboxExtensionId: "io.github.eclipse-enclave/extensions/tools/node",
    kind: "sandbox",
    name: "Node.js",
    extensionName: "node",
    description: "Node.js in the sandbox",
    source: {
      url: "https://github.com/eclipse-enclave/extensions",
      path: "tools/node",
      commit: COMMIT,
      pinned: false,
    },
    contentHash: "beef",
    approvals: [approval("eclipse")],
    ...overrides,
  } as SandboxExtensionEntry;
}

function kit(overrides: Partial<DockerKitEntry> = {}): DockerKitEntry {
  return {
    sandboxExtensionId: "io.docker/sbx/claude",
    format: "docker-kit-v3",
    kind: "workload",
    name: "Claude",
    extensionName: "claude",
    description: "Claude Code in a sandbox",
    version: "1.0.0",
    source: {
      image: "docker.io/sbx/claude",
      tag: "latest",
      digest: DIGEST,
      pinned: false,
    },
    contentHash: DIGEST,
    latestHash: DIGEST,
    approvals: [approval("docker")],
    ...overrides,
  } as DockerKitEntry;
}

function only(o: Partial<ConsolidatedOutput>) {
  const { manifest, duplicates } = buildArdManifest(output(o));
  assert.equal(manifest.entries.length, 1);
  assert.deepEqual(duplicates, []);
  return manifest.entries[0];
}

// --- Identifiers ---

describe("ardUrn", () => {
  it("joins publisher, name and kind", () => {
    assert.equal(
      ardUrn("github.com", "anthropics/code-review", "skill"),
      "urn:air:github.com:anthropics/code-review:skill",
    );
  });

  it("percent-encodes what the URN grammar doesn't allow in a name", () => {
    assert.equal(
      ardUrn("ai.open-vsx.org", "a:b c#d", "mcp"),
      "urn:air:ai.open-vsx.org:a%3Ab%20c%23d:mcp",
    );
  });
});

describe("mcpPublisher", () => {
  it("reads io.github.<user> as github.com with the user leading the name", () => {
    assert.deepEqual(mcpPublisher("io.github.octo/server"), {
      publisher: "github.com",
      name: "octo/server",
    });
  });

  it("lowercases the GitHub user, as repoPublisher does the owner", () => {
    assert.deepEqual(mcpPublisher("io.github.AgentCoffeeBreak/server"), {
      publisher: "github.com",
      name: "agentcoffeebreak/server",
    });
  });

  it("reverses any other namespace into a domain", () => {
    assert.deepEqual(mcpPublisher("com.example.api/weather"), {
      publisher: "api.example.com",
      name: "weather",
    });
  });

  it("backs nothing for a namespace that isn't a domain", () => {
    assert.equal(mcpPublisher("localhost/server"), undefined);
    assert.equal(mcpPublisher("no-slash"), undefined);
  });
});

describe("repoPublisher", () => {
  it("uses the repository host when the ID namespace is the repository's", () => {
    assert.deepEqual(
      repoPublisher(
        "io.github.anthropics/code-review",
        "https://github.com/Anthropics/skills.git",
      ),
      { publisher: "github.com", name: "anthropics/code-review" },
    );
  });

  it("matches the owner whatever its case in the ID", () => {
    assert.deepEqual(
      repoPublisher(
        "io.github.CodeWever/skill",
        "https://github.com/CodeWever/repo",
      ),
      { publisher: "github.com", name: "codewever/skill" },
    );
  });

  it("backs nothing for an ID without a slash", () => {
    assert.equal(
      repoPublisher("io.github.nvidia-cccl", "https://github.com/NVIDIA/cccl"),
      undefined,
    );
  });

  it("covers hosts other than GitHub", () => {
    assert.deepEqual(
      repoPublisher(
        "org.eclipse.gitlab.theia/skill",
        "https://gitlab.eclipse.org/theia/ai/skills",
      ),
      { publisher: "gitlab.eclipse.org", name: "theia/skill" },
    );
  });

  it("leads with the whole repository path when the ID names another namespace", () => {
    assert.deepEqual(
      repoPublisher(
        "io.github.google-mantis/triage",
        "https://github.com/Google/Mantis.git",
      ),
      { publisher: "github.com", name: "google/mantis/triage" },
    );
  });

  it("backs nothing for a source it can't read", () => {
    assert.equal(repoPublisher("io.github.a/b", "not a url"), undefined);
  });
});

describe("namespaceUrlPublisher", () => {
  it("uses the namespace's domain when a URL is on it or a subdomain", () => {
    assert.deepEqual(
      namespaceUrlPublisher("com.atlassian/jira", [
        undefined,
        "https://mcp.atlassian.com/v1/mcp",
      ]),
      { publisher: "atlassian.com", name: "jira" },
    );
    assert.deepEqual(
      namespaceUrlPublisher("io.docker/sbx/claude", [
        "https://docker.io/sbx/claude",
      ]),
      { publisher: "docker.io", name: "sbx/claude" },
    );
  });

  it("backs nothing when no URL is on the namespace's domain", () => {
    assert.equal(
      namespaceUrlPublisher("com.atlassian/trello", [
        "https://mcp.trello.com/v1",
      ]),
      undefined,
    );
    assert.equal(
      namespaceUrlPublisher("com.atlassian/x", ["https://notatlassian.com"]),
      undefined,
    );
    assert.equal(namespaceUrlPublisher("com.atlassian/x", []), undefined);
  });

  it("never matches an io.github namespace, which names an account", () => {
    assert.equal(
      namespaceUrlPublisher("io.github.octo/x", ["https://octo.github.io/"]),
      undefined,
    );
  });
});

// --- Entries ---

describe("buildArdManifest", () => {
  it("publishes a verified MCP server under its namespace's domain, linking the MCP registry", () => {
    const entry = only({ mcp: [mcp()] });
    assert.deepEqual(entry, {
      "@context": ARD_CONTEXT,
      identifier: "urn:air:github.com:github/github-mcp-server:mcp",
      displayName: "GitHub",
      type: ARD_TYPES.mcp,
      url: "https://registry.modelcontextprotocol.io/v0.1/servers/io.github.github%2Fgithub-mcp-server/versions/latest",
      description: "GitHub's MCP server",
      version: "1.2.0",
      "ai-registry:registryId": "io.github.github/github-mcp-server",
      "ai-registry:page":
        "https://ai.open-vsx.org/?server=io.github.github%2Fgithub-mcp-server",
      "ai-registry:approvals": [{ organization: "theia", date: "2026-09-11" }],
      "ai-registry:mcpRegistryVerified": true,
    });
  });

  it("publishes an unverified MCP server under the registry's domain, linking its page", () => {
    const entry = only({
      mcp: [mcp({ mcpRegistryVerified: false, latestVersion: undefined })],
    });
    assert.equal(
      entry.identifier,
      "urn:air:ai.open-vsx.org:io.github.github/github-mcp-server:mcp",
    );
    assert.equal(entry.url, entry["ai-registry:page"]);
    assert.equal(entry.version, undefined);
    assert.equal(entry["ai-registry:mcpRegistryVerified"], false);
  });

  it("publishes a skill at its source tree, with the source in our terms", () => {
    const entry = only({ skills: [skill()] });
    assert.equal(
      entry.identifier,
      "urn:air:github.com:anthropics/code-review:skill",
    );
    assert.equal(entry.type, ARD_TYPES.skill);
    assert.equal(
      entry.url,
      `https://github.com/anthropics/skills/tree/${COMMIT}/skills/code-review`,
    );
    assert.deepEqual(entry["ai-registry:source"], {
      repository: "https://github.com/anthropics/skills",
      path: "skills/code-review",
      commit: COMMIT,
      pinned: false,
      contentHash: "abc123",
    });
  });

  it("falls back to the ID for a root skill with no name", () => {
    const entry = only({
      skills: [
        skill({ name: "", source: { ...skill().source, path: undefined } }),
      ],
    });
    assert.equal(entry.displayName, "io.github.anthropics/code-review");
  });

  it("percent-encodes each segment of a skill's path in its url", () => {
    const entry = only({
      skills: [
        skill({ source: { ...skill().source, path: "skills/C# tutorial?" } }),
      ],
    });
    assert.equal(
      entry.url,
      `https://github.com/anthropics/skills/tree/${COMMIT}/skills/C%23%20tutorial%3F`,
    );
  });

  it("publishes a skill whose ID doesn't match its repository under the repository path", () => {
    const entry = only({
      skills: [skill({ skillId: "com.example/code-review" })],
    });
    assert.equal(
      entry.identifier,
      "urn:air:github.com:anthropics/skills/code-review:skill",
    );
  });

  it("publishes an unverified MCP server served from its namespace's domain under that domain", () => {
    const entry = only({
      mcp: [
        mcp({
          serverId: "com.atlassian/jira",
          mcpRegistryVerified: false,
          approvals: [
            {
              ...approval("theia"),
              genericConfig: {
                type: "streamable-http",
                url: "https://mcp.atlassian.com/v1/mcp",
              },
            },
          ],
        }),
      ],
    });
    assert.equal(entry.identifier, "urn:air:atlassian.com:jira:mcp");
    assert.equal(entry.url, entry["ai-registry:page"]);
  });

  it("publishes an A2A agent whose card is on its namespace's domain under that domain", () => {
    const entry = only({
      agents: [
        agent({
          agentId: "cn.chenfengai/public-info",
          source: { url: "https://chenfengai.cn/.well-known/agent-card.json" },
        }),
      ],
    });
    assert.equal(entry.identifier, "urn:air:chenfengai.cn:public-info:agent");
  });

  it("publishes a plugin with its version and Agent Plugin verdict", () => {
    const entry = only({ plugins: [plugin()] });
    assert.equal(entry.identifier, "urn:air:github.com:google/looker:plugin");
    assert.equal(entry.type, ARD_TYPES.plugin);
    assert.equal(entry.version, "0.3.0");
    assert.equal(
      entry.url,
      `https://github.com/google/skills/tree/${COMMIT}/plugins/looker`,
    );
    assert.equal(entry["ai-registry:isAgentPlugin"], true);
    assert.equal(
      entry["ai-registry:page"],
      "https://ai.open-vsx.org/?plugin=io.github.google%2Flooker",
    );
  });

  it("publishes a plugin's keywords as tags, trimmed and each once", () => {
    const entry = only({
      plugins: [plugin({ keywords: ["looker", " bi ", "looker", ""] })],
    });
    assert.deepEqual(entry.tags, ["looker", "bi"]);
  });

  it("leaves tags out when a plugin has no keywords", () => {
    const entry = only({ plugins: [plugin({ keywords: [] })] });
    assert.equal("tags" in entry, false);
  });

  it("leaves the Agent Plugin verdict out when it is unknown", () => {
    const entry = only({ plugins: [plugin({ isAgentPlugin: undefined })] });
    assert.equal("ai-registry:isAgentPlugin" in entry, false);
  });

  it("publishes an A2A agent with the standard type, linking its card", () => {
    const entry = only({ agents: [agent()] });
    assert.equal(
      entry.identifier,
      "urn:air:ai.open-vsx.org:io.github.acme/helper:agent",
    );
    assert.equal(entry.type, "application/a2a-agent-card+json");
    assert.equal(entry.url, "https://acme.example/.well-known/agent_card.json");
    assert.deepEqual(entry["ai-registry:source"], { contentHash: "c0ffee" });
  });

  it("publishes an Enclave tool and feature with their own types", () => {
    const tool = only({ sandboxTools: [extension()] });
    assert.equal(
      tool.identifier,
      "urn:air:github.com:eclipse-enclave/extensions/tools/node:sandbox",
    );
    assert.equal(tool.type, ARD_TYPES.sandboxTool);
    assert.equal(
      tool.url,
      `https://github.com/eclipse-enclave/extensions/tree/${COMMIT}/tools/node`,
    );
    assert.equal(
      tool["ai-registry:page"],
      "https://ai.open-vsx.org/?sandboxTool=io.github.eclipse-enclave%2Fextensions%2Ftools%2Fnode",
    );

    const feature = only({ sandboxFeatures: [extension()] });
    assert.equal(feature.type, ARD_TYPES.sandboxFeature);
  });

  it("publishes a Docker kit under its image's registry, linking Docker Hub", () => {
    const entry = only({ sandboxTools: [kit()] });
    assert.equal(entry.identifier, "urn:air:docker.io:sbx/claude:sandbox");
    assert.equal(entry.type, ARD_TYPES.sandboxTool);
    assert.equal(entry.url, "https://hub.docker.com/r/sbx/claude");
    assert.equal(entry.version, "1.0.0");
    assert.deepEqual(entry["ai-registry:source"], {
      image: "docker.io/sbx/claude",
      digest: DIGEST,
      contentHash: DIGEST,
    });
  });

  it("marks inferred and trust-derived approvals", () => {
    const entry = only({
      organizations: [
        {
          id: "acme",
          name: "Acme",
          description: "",
          website: "https://acme.example",
          inferred: true,
        },
      ],
      skills: [
        skill({
          approvals: [
            approval("acme"),
            approval("theia", "eclipse"),
            approval("theia"),
          ],
        }),
      ],
    });
    assert.deepEqual(entry["ai-registry:approvals"], [
      { organization: "acme", date: "2026-09-11", inferred: true },
      { organization: "theia", date: "2026-09-11", viaTrust: "eclipse" },
      { organization: "theia", date: "2026-09-11" },
    ]);
  });

  it("keeps the first of two entries that derive one identifier", () => {
    const { manifest, duplicates } = buildArdManifest(
      output({
        skills: [skill(), skill({ name: "second" })],
      }),
    );
    assert.equal(manifest.entries.length, 1);
    assert.equal(manifest.entries[0].displayName, "code-review");
    assert.deepEqual(duplicates, [
      {
        registryId: "io.github.anthropics/code-review",
        identifier: "urn:air:github.com:anthropics/code-review:skill",
      },
    ]);
  });
});
