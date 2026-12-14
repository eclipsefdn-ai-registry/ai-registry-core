// The parts of the published feed (/api/v1/all.json) the search reads.
// Mirrors website/src/types.ts by hand rather than importing it, so the search
// sees only what any third-party client sees. Every entry is returned to the
// client as it is in the feed; only the fields below are searched or filtered.

export interface Approval {
  organizationId: string;
}

export interface FeedEntry {
  name: string;
  description: string;
  approvals: Approval[];
  // plugins only
  keywords?: string[];
  containedSkills?: { name: string }[];
}

export interface McpServer extends FeedEntry {
  serverId: string;
}

export interface Skill extends FeedEntry {
  skillId: string;
}

export interface Plugin extends FeedEntry {
  pluginId: string;
}

export interface Agent extends FeedEntry {
  agentId: string;
}

export interface SandboxExtension extends FeedEntry {
  sandboxExtensionId: string;
}

export interface Feed {
  organizations: { id: string }[];
  mcp: McpServer[];
  skills: Skill[];
  plugins: Plugin[];
  agents: Agent[];
  sandboxTools: SandboxExtension[];
  sandboxFeatures: SandboxExtension[];
}
