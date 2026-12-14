import { Link } from "react-router-dom";
import { BetaNotice } from "../../components/BetaNotice";
import { DocsSection } from "../../components/docs/DocsSection";
import { CodeBlock, FieldTable, InlineCode } from "../../components/docs/Code";

const BASE_URL = "https://ai.open-vsx.org/";

const APPROVAL_FIELDS = [
  {
    name: "organizationId",
    type: "string",
    description: "The organization that approved the artifact.",
  },
  {
    name: "date",
    type: "string",
    description: "ISO date of the approval.",
  },
  {
    name: "configHash",
    type: "string",
    description:
      "Hash of the approval, recomputed whenever the approval changes. Drives update detection.",
  },
  {
    name: "installConfigs",
    type: "array",
    description:
      "Tool-specific install configuration. Empty when the organization approved without configuring anything. On sandbox extension approvals each entry is only a tool id, since the install command is built from the entry itself.",
  },
  {
    name: "version",
    type: "string?",
    description:
      "MCP only, and informational: the MCP registry version the organization reviewed, present only when the approval gave one. It doesn't decide what runs; the install configuration does.",
  },
  {
    name: "genericConfig",
    type: "object?",
    description:
      "MCP only: the approval's generic config, its tool-agnostic connection info as filed (see mcp-server-config.schema.json), present only when the approval gave one. Its optional notes field is text for whoever sets the server up, explaining the config's placeholders. Its optional serverKey field is the server key: what a client stores the server under, and what every install config derived from this config uses. When serverKey is absent, the server key is the serverId's last segment, unless that segment is exactly mcp, server or mcp-server; then it is the nearest dot-separated part of the namespace that isn't one of those, lowercased, or the last segment after all if every part is. Neither field is part of the connection.",
  },
  {
    name: "viaTrust",
    type: "string?",
    description:
      "Present when the approval is derived from trusting another organization; names the trusted organization.",
  },
  {
    name: "sourcedFrom",
    type: "object?",
    description:
      "Present only on plugin approvals produced by fanning out a marketplace approval; records which marketplace (marketplaceUrl, format) produced this entry.",
  },
];

// Shared by the skills, plugins, and sandbox extension tables: the same two
// fields, computed the same way for all three.
const LATEST_FIELDS = [
  {
    name: "latestCommit",
    type: "string?",
    description:
      "The tip, when consolidation ran, of the branch the entry follows: the one source.ref names for a branch ref, the default branch otherwise. Equal to source.commit unless source.ref pins a tag or commit the default branch has since moved off. Absent when consolidation couldn't find out.",
  },
  {
    name: "latestHash",
    type: "string?",
    description:
      "Hash of the same path at latestCommit, computed like contentHash. The approval is behind its source when this differs from contentHash; comparing the commits instead says nothing, since they move with every change to the repository. For display and notification only: install at source.commit and verify against contentHash.",
  },
];

export function ApiPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">API</h1>

      <div className="mb-8">
        <BetaNotice />
      </div>

      <p className="mb-3 leading-relaxed">
        The registry is served as static JSON. No authentication, no rate
        limits, and no query parameters. Every endpoint is a whole document you
        fetch and cache.
      </p>

      <CodeBlock>{BASE_URL}api/v1/</CodeBlock>

      <DocsSection id="endpoints">
        <table className="w-full text-sm mt-3">
          <thead>
            <tr>
              <th className="text-left py-2 pr-3 border-b-2 border-border font-semibold">
                Endpoint
              </th>
              <th className="text-left py-2 border-b-2 border-border font-semibold">
                Description
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <a
                  href={`${BASE_URL}api/v1/all.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>all.json</InlineCode>
                </a>
              </td>
              <td className="py-2">
                Every organization, tool, MCP server, skill, plugin, A2A agent,
                and sandbox extension, with approvals merged across all
                organizations.
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <a
                  href={`${BASE_URL}api/v1/organizations.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>organizations.json</InlineCode>
                </a>
              </td>
              <td className="py-2">
                Organizations and their tools. Needed to turn an{" "}
                <InlineCode>organizationId</InlineCode> into a name a user can
                recognise.
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <InlineCode>tools/&lt;tool-id&gt;.json</InlineCode>
              </td>
              <td className="py-2">
                Artifacts approved for one tool, with other tools' install
                configs stripped. Example:{" "}
                <a
                  href={`${BASE_URL}api/v1/tools/theia-ide.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>theia-ide.json</InlineCode>
                </a>
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode>
              </td>
              <td className="py-2">
                Artifacts approved by one organization, across every tool, with
                install configs kept in full. Defined for every organization,
                whether or not it provides tools — for one that provides none,
                this is the whole of what it approved, and the feed to follow
                for the list it has vetted. Example:{" "}
                <a
                  href={`${BASE_URL}api/v1/orgs/eclipsesource.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>eclipsesource.json</InlineCode>
                </a>
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <a
                  href={`${BASE_URL}api/v1/marketplace.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>marketplace.json</InlineCode>
                </a>
                , <InlineCode>orgs/&lt;org-id&gt;/marketplace.json</InlineCode>
              </td>
              <td className="py-2">
                Approved plugins as a Claude Code plugin marketplace, rather
                than as registry data. A different shape from everything else
                here — see <InlineCode>Marketplaces</InlineCode> below.
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <InlineCode>orgs/&lt;org-id&gt;/apm-policy.yml</InlineCode>
              </td>
              <td className="py-2">
                One organization's approved skills, plugins and MCP servers as
                an{" "}
                <a
                  href="https://microsoft.github.io/apm/reference/policy-schema/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  APM policy
                </a>
                , for <InlineCode>apm install --policy &lt;url&gt;</InlineCode>{" "}
                and <InlineCode>apm audit --ci --policy &lt;url&gt;</InlineCode>
                . YAML, not JSON: the generation time and what the policy does
                and doesn't enforce are in its header comment. Written only for
                an organization with something to allow, which{" "}
                <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode> says in{" "}
                <InlineCode>hasApmPolicy</InlineCode>.
              </td>
            </tr>
            <tr className="border-b border-border align-top">
              <td className="py-2 pr-3">
                <a
                  href={`${BASE_URL}api/v1/mcp.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>mcp.json</InlineCode>
                </a>
                ,{" "}
                <a
                  href={`${BASE_URL}api/v1/skills.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>skills.json</InlineCode>
                </a>
                ,{" "}
                <a
                  href={`${BASE_URL}api/v1/plugins.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>plugins.json</InlineCode>
                </a>
                ,{" "}
                <a
                  href={`${BASE_URL}api/v1/agents.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>agents.json</InlineCode>
                </a>
                ,{" "}
                <a
                  href={`${BASE_URL}api/v1/sandbox-tools.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>sandbox-tools.json</InlineCode>
                </a>
                ,{" "}
                <a
                  href={`${BASE_URL}api/v1/sandbox-features.json`}
                  className="text-primary hover:underline"
                >
                  <InlineCode>sandbox-features.json</InlineCode>
                </a>
              </td>
              <td className="py-2">
                Every approved artifact of one type, across every tool, with
                install configs kept in full. Each is a single-key object, e.g.{" "}
                <InlineCode>{`{ "mcp": [ ... ] }`}</InlineCode>.
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mt-4 mb-3 leading-relaxed">
          A tool integration fetches <InlineCode>organizations.json</InlineCode>{" "}
          plus its own <InlineCode>tools/&lt;tool-id&gt;.json</InlineCode>. See{" "}
          <Link to="/docs/clients" className="text-primary hover:underline">
            client implementation guidance
          </Link>{" "}
          for what to do with them.
        </p>
      </DocsSection>

      <DocsSection id="marketplaces">
        <p className="mb-3 leading-relaxed">
          The registry also publishes its approved plugins as plugin
          marketplaces, so a client can install from the registry instead of
          reading it. Add one by URL:
        </p>
        <CodeBlock>{`claude plugin marketplace add ${BASE_URL}api/v1/orgs/google/marketplace.json
claude plugin marketplace add ${BASE_URL}api/v1/marketplace.json`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          There is one file per organization with at least one plugin to list,
          plus the aggregate. The per-organization file is the one to subscribe
          to: trust in this registry is held by an organization, so adding the
          marketplaces of the organizations you trust is what composes a
          catalog. The aggregate holds approved plugins regardless of who
          approved them.
        </p>
        <p className="mb-3 leading-relaxed">
          Not every approved plugin is listed. One is left out when its{" "}
          <InlineCode>pluginId</InlineCode> doesn't make a valid entry name, or
          makes the same one as another plugin. An approval is left out when it
          named a different revision from the one the registry fetched and
          hashed for that plugin, directly or through trust. So an organization
          can approve plugins and still have no file;{" "}
          <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode> says whether it has
          one in <InlineCode>hasMarketplace</InlineCode>. Each plugin entry says
          which organization files list it, and under which entry name, in{" "}
          <InlineCode>publishedMarketplaces</InlineCode>.
        </p>
        <p className="mb-3 leading-relaxed">
          Every entry pins <InlineCode>sha</InlineCode> to{" "}
          <InlineCode>source.commit</InlineCode>, the commit its{" "}
          <InlineCode>contentHash</InlineCode> was computed at, so an install is
          what the registry verified rather than whatever the branch holds now.
          Each entry's <InlineCode>metadata</InlineCode> carries the{" "}
          <InlineCode>pluginId</InlineCode>, a link back to its page here, the{" "}
          <InlineCode>contentHash</InlineCode>, and the approvals themselves —
          free-form by the format's own rules, so it travels with the plugin
          without affecting how it installs.
        </p>
        <p className="mb-3 leading-relaxed">
          An approval by an inferred organization carries{" "}
          <InlineCode>inferred: true</InlineCode> there, since the file reaches
          a client without the organization list. An inferred organization's own
          file says its plugins are listed for it rather than approved by it.
        </p>
        <p className="mb-3 leading-relaxed">
          These files follow Claude Code's marketplace format, and they carry no{" "}
          <InlineCode>generatedAt</InlineCode>: the schema is Anthropic's, and
          an unrecognised top-level key is a validation warning in it. Codex and
          Copilot read a marketplace out of a git repository rather than from a
          URL, so neither can add these. Nothing else in this API changes shape
          for a tool, and these are the exception.
        </p>
      </DocsSection>

      <DocsSection id="response-shapes">
        <p className="mb-3 leading-relaxed">
          <InlineCode>all.json</InlineCode> returns an object with all eight
          top-level keys. <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode>{" "}
          returns the six artifact-type keys, filtered, plus{" "}
          <InlineCode>hasMarketplace</InlineCode> and{" "}
          <InlineCode>hasApmPolicy</InlineCode>;{" "}
          <InlineCode>tools/&lt;tool-id&gt;.json</InlineCode> returns the six
          artifact-type keys, filtered to the entries with an approval for that
          tool — fetch <InlineCode>organizations.json</InlineCode> alongside
          them to resolve organization and tool names. The per-type files (
          <InlineCode>mcp.json</InlineCode>,{" "}
          <InlineCode>skills.json</InlineCode>,{" "}
          <InlineCode>plugins.json</InlineCode>,{" "}
          <InlineCode>agents.json</InlineCode>,{" "}
          <InlineCode>sandbox-tools.json</InlineCode>,{" "}
          <InlineCode>sandbox-features.json</InlineCode>) return a single one of
          those keys.
        </p>
        <p className="mb-3 leading-relaxed">
          Every JSON file but the marketplaces also carries{" "}
          <InlineCode>generatedAt</InlineCode>, an ISO 8601 timestamp of when
          the consolidation run that produced it started. Everything in the file
          was read from its source after that, including{" "}
          <InlineCode>latestCommit</InlineCode> and{" "}
          <InlineCode>latestHash</InlineCode>, so it dates the whole file.
        </p>
        <CodeBlock>{`{
  "generatedAt": "2026-09-28T06:00:04.512Z",
  "organizations": [ ... ],
  "tools": [ ... ],
  "mcp": [ ... ],
  "skills": [ ... ],
  "plugins": [ ... ],
  "agents": [ ... ],
  "sandboxTools": [ ... ],
  "sandboxFeatures": [ ... ]
}`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          These shapes are produced by consolidation and differ from the
          approval files organizations write. Fields such as{" "}
          <InlineCode>approvals</InlineCode>,{" "}
          <InlineCode>contentHash</InlineCode>, and{" "}
          <InlineCode>containedSkills</InlineCode> exist only in the output.
        </p>

        <FieldTable
          caption="organizations[]"
          fields={[
            { name: "id", type: "string", description: "Organization id." },
            { name: "name", type: "string", description: "Display name." },
            {
              name: "description",
              type: "string",
              description: "Short description.",
            },
            { name: "website", type: "string", description: "Homepage URL." },
            {
              name: "color",
              type: "string?",
              description: "Brand colour, for badges and accents.",
            },
            {
              name: "inferred",
              type: "boolean?",
              description:
                "True for organizations pre-seeded from a public source rather than participating directly.",
            },
          ]}
        />

        <FieldTable
          caption="tools[]"
          fields={[
            { name: "id", type: "string", description: "Tool id." },
            { name: "name", type: "string", description: "Display name." },
            {
              name: "organizationId",
              type: "string",
              description: "Organization providing the tool.",
            },
          ]}
        />

        <FieldTable
          caption="mcp[]"
          fields={[
            {
              name: "serverId",
              type: "string",
              description: "Server id, matching the Anthropic MCP registry.",
            },
            { name: "name", type: "string", description: "Display name." },
            {
              name: "description",
              type: "string",
              description: "Short description.",
            },
            {
              name: "latestVersion",
              type: "string?",
              description:
                "Latest version known to the Anthropic MCP registry. Registry metadata, like name and description: it isn't copied into approvals and says nothing about what an approval runs.",
            },
            {
              name: "mcpRegistryVerified",
              type: "boolean",
              description:
                "True when the server is listed in the Anthropic MCP registry and its latest version isn't deleted there. Says nothing about its behaviour.",
            },
            {
              name: "mcpRegistry",
              type: "object?",
              description:
                'The registry\'s status of the latest version: status is "active", "deprecated" (still verified; the publisher usually names a successor in message) or "deleted" (not verified; usually a moderation-policy violation, sometimes a rename or merge), with message when the registry gives one. Absent when the server isn\'t in the registry, or the registry gave a status this feed doesn\'t know.',
            },
            {
              name: "publisherClaimedBy",
              type: "string?",
              description:
                "Organization claiming to publish the server, not merely to approve it.",
            },
            {
              name: "approvals",
              type: "array",
              description: "One entry per approving organization.",
            },
          ]}
        />

        <FieldTable
          caption="skills[]"
          fields={[
            { name: "skillId", type: "string", description: "Skill id." },
            {
              name: "name",
              type: "string",
              description: "Name from the SKILL.md frontmatter.",
            },
            {
              name: "description",
              type: "string",
              description: "Description from the SKILL.md frontmatter.",
            },
            {
              name: "source",
              type: "object",
              description:
                "Git repository URL, optional path to the skill folder, an optional git ref (tag, branch, or commit SHA) to pin instead of the default branch, and commit: the commit contentHash was computed at.",
            },
            {
              name: "contentHash",
              type: "string",
              description:
                "Hash of the skill folder as of the last consolidation run, at source.commit.",
            },
            ...LATEST_FIELDS,
            {
              name: "approvals",
              type: "array",
              description: "One entry per approving organization.",
            },
          ]}
        />

        <FieldTable
          caption="plugins[]"
          fields={[
            { name: "pluginId", type: "string", description: "Plugin id." },
            {
              name: "name",
              type: "string",
              description: "Name from plugin.json.",
            },
            {
              name: "description",
              type: "string",
              description: "Description from plugin.json.",
            },
            {
              name: "version",
              type: "string?",
              description: "Version from plugin.json.",
            },
            {
              name: "author",
              type: "string?",
              description: "Author from plugin.json.",
            },
            {
              name: "homepage",
              type: "string?",
              description: "Homepage from plugin.json.",
            },
            {
              name: "keywords",
              type: "string[]?",
              description: "Keywords from plugin.json.",
            },
            {
              name: "source",
              type: "object",
              description:
                "Git repository URL and optional path to the directory holding plugin.json, an optional git ref (tag, branch, or commit SHA) to pin instead of the default branch, and commit: the commit contentHash was computed at.",
            },
            {
              name: "contentHash",
              type: "string",
              description:
                "Hash of the whole plugin directory, at source.commit.",
            },
            ...LATEST_FIELDS,
            {
              name: "containedSkills",
              type: "array",
              description:
                "Skills found under skills/*/SKILL.md, each with name, description, and path. Read-only metadata; no standalone skill entries are created.",
            },
            {
              name: "containedMcpServers",
              type: "array",
              description:
                "Servers declared in mcp.json, each with name and transport. Transport is empty when the entry declares no type. usesPluginData is true when the server's config references ${PLUGIN_DATA}, and absent otherwise; absent in feeds that predate it, which means unknown.",
            },
            {
              name: "isAgentPlugin",
              type: "boolean?",
              description:
                "Whether the plugin is an Agent Plugin: it conforms to the Agent Plugins specification (agent-plugins.org), checked at source.commit against the specification versions the registry bundles. Every check must pass: plugin.json, and mcp.json when present, name a known version in $schema and match its schema, except that an unknown top-level field in plugin.json doesn't count, since the specification has clients ignore it; every MCP server declares a type; no MCP server is one the specification tells clients to skip; every skill's SKILL.md frontmatter has a name and description. False keeps the plugin in the registry. Absent in feeds that predate it, which means unknown, not false.",
            },
            {
              name: "agentPluginIssues",
              type: "string[]?",
              description:
                "Why the plugin isn't an Agent Plugin: one readable message per failed check, the same text vendor validation prints. Omitted when isAgentPlugin is true, and absent in feeds that predate it.",
            },
            {
              name: "publishedMarketplaces",
              type: "array?",
              description:
                "The per-organization marketplaces this registry publishes that list the plugin, one { orgId, marketplaceName, entryName } each: add orgs/<orgId>/marketplace.json, then install <entryName>@<marketplaceName>. Read off the written files, so it never names an entry that was left out. Empty when no file lists it; absent in feeds that predate it, which means unknown.",
            },
            {
              name: "marketplaceFiles",
              type: "array?",
              description:
                "The known marketplace files present in the plugin's repository at source.commit, one { path, marketplaceName, pluginRoot, entryName } each: .agents/plugins/marketplace.json, .agents/plugins/api_marketplace.json, .claude-plugin/marketplace.json, .cursor-plugin/marketplace.json, marketplace.json, .plugin/marketplace.json and .github/plugin/marketplace.json are scanned, and a file that isn't there has no record. marketplaceName is the file's own name. pluginRoot is the file's metadata.pluginRoot as written, present only when the file sets one. entryName is set only when the file has an entry whose source is a path in the repository (a bare string or a local source) resolving to this plugin's path, against the repository root and never against pluginRoot; entries sourced from a git URL don't count. A file that can't be parsed has a record with neither name. Facts about files, not tools: which tool reads which file first is the client's to apply. Absent in feeds that predate it, which means unknown.",
            },
            {
              name: "mcpConfigFiles",
              type: "string[]?",
              description:
                "Which of .mcp.json, and .claude-plugin/plugin.json when it declares mcpServers, the plugin directory has at source.commit, paths relative to the plugin, in that order. Empty when it has neither. These are the files Claude Code reads a plugin's MCP servers from, never mcp.json, but they're published as facts about files, not tools. Absent in feeds that predate it, which means unknown.",
            },
            {
              name: "approvals",
              type: "array",
              description: "One entry per approving organization.",
            },
          ]}
        />

        <FieldTable
          caption="agents[]"
          fields={[
            { name: "agentId", type: "string", description: "Agent id." },
            {
              name: "name",
              type: "string",
              description: "Name from the A2A Agent Card.",
            },
            {
              name: "description",
              type: "string",
              description: "Description from the A2A Agent Card.",
            },
            {
              name: "source",
              type: "object",
              description:
                "Direct URL to the agent's Agent Card JSON file. No path — the card is a single file, not a directory.",
            },
            {
              name: "contentHash",
              type: "string",
              description:
                "Hash of the Agent Card JSON as fetched, not of a directory — unlike skills' and plugins' contentHash.",
            },
            {
              name: "approvals",
              type: "array",
              description: "One entry per approving organization.",
            },
          ]}
        />

        <p className="mt-5 mb-3 leading-relaxed">
          <InlineCode>sandboxTools</InlineCode> and{" "}
          <InlineCode>sandboxFeatures</InlineCode> hold entries of two formats,
          told apart by <InlineCode>format</InlineCode>. An entry without{" "}
          <InlineCode>format</InlineCode> is an Eclipse Enclave extension read
          from a git repository. An entry with{" "}
          <InlineCode>format: "docker-kit-v3"</InlineCode> is a Docker Sandbox
          Kit approved by its published image: a{" "}
          <InlineCode>workload</InlineCode> is listed in{" "}
          <InlineCode>sandboxTools</InlineCode>, a{" "}
          <InlineCode>mixin</InlineCode> in{" "}
          <InlineCode>sandboxFeatures</InlineCode>. Read{" "}
          <InlineCode>format</InlineCode> before <InlineCode>source</InlineCode>
          , since the two sources have different fields.
        </p>

        <FieldTable
          caption="sandboxTools[] and sandboxFeatures[], Enclave extensions (no format)"
          fields={[
            {
              name: "sandboxExtensionId",
              type: "string",
              description:
                "Approval id plus the extension's repository path, e.g. io.github.eclipse-enclave/enclave-extensions/tools/openclaw.",
            },
            {
              name: "format",
              type: "absent",
              description:
                "Never present on an Enclave extension. Its absence is what says the entry is one.",
            },
            {
              name: "kind",
              type: "string",
              description:
                '"sandbox" for a tool extension, "mixin" for a feature extension. Taken from spec.yaml, and the reason the two lists are separate.',
            },
            {
              name: "name",
              type: "string",
              description:
                "displayName from the spec, falling back to the spec name.",
            },
            {
              name: "extensionName",
              type: "string",
              description:
                "The spec's own name, which is also its directory name. This is the identity the host CLI addresses the extension by.",
            },
            {
              name: "description",
              type: "string",
              description: "Description from the spec.",
            },
            {
              name: "source",
              type: "object",
              description:
                "Git repository URL, the path to this extension's directory, an optional git ref (tag, branch, or full commit SHA) pinning a revision instead of the default branch, and commit: the commit contentHash was computed at.",
            },
            {
              name: "contentHash",
              type: "string",
              description: "Hash of the extension directory, at source.commit.",
            },
            ...LATEST_FIELDS,
            {
              name: "approvals",
              type: "array",
              description:
                "One entry per approving organization. installConfigs lists the tools that run it, each as { tool } only.",
            },
          ]}
        />

        <FieldTable
          caption='sandboxTools[] and sandboxFeatures[], Docker Sandbox Kits (format "docker-kit-v3")'
          fields={[
            {
              name: "sandboxExtensionId",
              type: "string",
              description:
                "The approval's own id, e.g. io.docker/sbx/claude: an image approval publishes exactly one kit.",
            },
            {
              name: "format",
              type: "string",
              description:
                '"docker-kit-v3": a Docker Sandbox Kit (spec v3), approved by its published image.',
            },
            {
              name: "kind",
              type: "string",
              description:
                '"workload" for a kit that runs on its own as an agent sandbox (listed in sandboxTools), "mixin" for one added to an agent (listed in sandboxFeatures). Taken from the kit\'s v3 descriptor.',
            },
            {
              name: "name",
              type: "string",
              description:
                "displayName from the descriptor, falling back to extensionName.",
            },
            {
              name: "extensionName",
              type: "string",
              description:
                "The kit's name: the image repository's last path segment, e.g. claude for docker.io/sbx/claude.",
            },
            {
              name: "description",
              type: "string",
              description: "Description from the descriptor.",
            },
            {
              name: "version",
              type: "string?",
              description:
                "Version from the descriptor, where it declares one.",
            },
            {
              name: "requires",
              type: "string[]?",
              description:
                "The descriptor's requires, as written: agent or workload names, and package constraints such as glibc >= 2.26.",
            },
            {
              name: "source",
              type: "object",
              description:
                "image: the Docker Hub repository (docker.io/sbx/claude); tag: the tag the organization approved (latest); digest: the sha256 digest of the image index the tag resolved to in this consolidation run; pinned: always false, since the approval follows its tag the way a git approval can follow a branch. No url, path, ref or commit.",
            },
            {
              name: "contentHash",
              type: "string",
              description:
                "The image index digest, equal to source.digest: exactly the build that was approved, and what sbx runs.",
            },
            {
              name: "latestHash",
              type: "string",
              description:
                "Always equal to contentHash: every run resolves the tag again, so a kit approved by tag is never behind. There is no latestCommit.",
            },
            {
              name: "approvals",
              type: "array",
              description:
                "One entry per approving organization. installConfigs lists the tools that run it, each as { tool } only.",
            },
          ]}
        />

        <FieldTable caption="approvals[]" fields={APPROVAL_FIELDS} />

        <FieldTable
          caption="approvals[].installConfigs[]"
          fields={[
            {
              name: "tool",
              type: "string",
              description: "Tool this config targets.",
            },
            {
              name: "installUrl",
              type: "string?",
              description:
                "Deep link for one-click install, in the tool's own URL scheme.",
            },
            {
              name: "openVsxUrl",
              type: "string?",
              description: "Related Open VSX extension, where one exists.",
            },
            {
              name: "config",
              type: "object?",
              description:
                "Tool-specific configuration. For MCP servers this holds a servers map keyed by local server name.",
            },
            {
              name: "instructions",
              type: "string?",
              description:
                "Human-readable setup notes. On an MCP install config derived from a generic config, that generic config's notes, unless the approval wrote its own.",
            },
          ]}
        />
      </DocsSection>

      <DocsSection id="schemas">
        <p className="mb-3 leading-relaxed">
          These schemas describe the approval files organizations write, not the
          API responses above. Consolidation reads them, enriches them, and
          emits the response shapes.
        </p>
        <table className="w-full text-sm mt-3">
          <thead>
            <tr>
              <th className="text-left py-2 pr-3 border-b-2 border-border font-semibold">
                Schema
              </th>
              <th className="text-left py-2 border-b-2 border-border font-semibold">
                Description
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              ["organization.schema.json", "Organization metadata"],
              ["mcp-approval.schema.json", "MCP server approval file"],
              [
                "mcp-server-config.schema.json",
                "Generic MCP server config, the root config of an MCP approval",
              ],
              ["skill-approval.schema.json", "Agent Skill approval file"],
              ["plugin-approval.schema.json", "Plugin approval file"],
              ["agent-approval.schema.json", "A2A agent approval file"],
              [
                "marketplace-approval.schema.json",
                "Marketplace approval file (fans out into plugin approvals)",
              ],
              [
                "sandbox-extension-approval.schema.json",
                "Sandbox extension approval file: an Enclave git repository, which fans out into its individual extensions, or, with format docker-kit-v3, one Docker Sandbox Kit image",
              ],
            ].map(([file, description]) => (
              <tr key={file} className="border-b border-border align-top">
                <td className="py-2 pr-3">
                  <a
                    href={`${BASE_URL}schemas/${file}`}
                    className="text-primary hover:underline"
                  >
                    <InlineCode>{file}</InlineCode>
                  </a>
                </td>
                <td className="py-2">{description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DocsSection>

      <DocsSection id="stability">
        <p className="mb-3 leading-relaxed">
          Registry data is rebuilt whenever an organization updates their
          approvals, and daily to pick up changes in{" "}
          <a
            href="https://registry.modelcontextprotocol.io/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            Anthropic MCP registry
          </a>{" "}
          metadata, in skill, plugin, and sandbox extension sources, and in the
          builds Docker kit image tags point to. Each build stamps every file
          with <InlineCode>generatedAt</InlineCode>, so a client can tell how
          old the data it holds is.
        </p>
        <p className="mb-3 leading-relaxed">
          The API is versioned by path. New fields and new top-level keys can
          appear within <InlineCode>v1</InlineCode>, so ignore what you do not
          recognise rather than rejecting the document.
        </p>
        <p className="mb-3 leading-relaxed">
          A build only deploys if collection and MCP enrichment succeed, so a
          failed run leaves the previous data live. Skills and plugins whose
          sources were unreachable are omitted from that build and return when
          their source does. An entry disappearing is not the same as an
          approval being withdrawn.
        </p>
      </DocsSection>
    </div>
  );
}
