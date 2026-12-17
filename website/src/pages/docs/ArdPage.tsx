import { InfoCallout } from "../../components/InfoCallout";
import { DocsSection } from "../../components/docs/DocsSection";
import { CodeBlock, FieldTable, InlineCode } from "../../components/docs/Code";

const MANIFEST_URL = "https://ai.open-vsx.org/.well-known/ard.json";

const linkClass = "text-primary hover:underline";

const ENTRY_FIELDS = [
  {
    name: "identifier",
    type: "string",
    description:
      "urn:air:<publisher>:<name>:<kind>, see Identifiers. Unique within the manifest.",
  },
  {
    name: "displayName",
    type: "string",
    description: "The artifact's name, as in the API.",
  },
  {
    name: "type",
    type: "string",
    description: "Media type of what url points to, see Types.",
  },
  {
    name: "url",
    type: "string",
    description: "Where the artifact is, see Types.",
  },
  {
    name: "description",
    type: "string",
    description: "The artifact's description, as in the API.",
  },
  {
    name: "version",
    type: "string?",
    description:
      "An MCP server's latest version in the MCP registry, a plugin's version, or a Docker kit's version. Absent for everything else.",
  },
  {
    name: "tags",
    type: "string[]?",
    description:
      "A plugin's keywords from its manifest, each once. Absent for everything else.",
  },
  {
    name: "@context",
    type: "array",
    description:
      'The ARD base context, then {"ai-registry": "https://ai.open-vsx.org/vocab#"} for the terms below. The IRI of a term, such as https://ai.open-vsx.org/vocab#approvals, opens its row here.',
  },
  {
    name: "ai-registry:registryId",
    type: "string",
    description:
      "The artifact's ID in this registry and its API (serverId, skillId, pluginId, agentId or sandboxExtensionId), for looking it up here. Artifacts of different types can share one, so it is not a key on its own.",
  },
  {
    name: "ai-registry:page",
    type: "string",
    description: "The artifact's page on this website.",
  },
  {
    name: "ai-registry:approvals",
    type: "object[]",
    description:
      "One per approval: organization, date, inferred: true when the organization is inferred, and viaTrust naming the organization whose approval was copied by trust. Filter on ai-registry:approvals.organization for what an organization approved.",
  },
  {
    name: "ai-registry:source",
    type: "object?",
    description:
      "Skills, plugins and Enclave extensions: repository, path, commit, pinned and contentHash, as in the API. Docker kits: image, digest and contentHash. A2A agents: contentHash. Absent for MCP servers.",
  },
  {
    name: "ai-registry:mcpRegistryVerified",
    type: "boolean?",
    description: "MCP servers only, as in the API.",
  },
  {
    name: "ai-registry:isAgentPlugin",
    type: "boolean?",
    description: "Plugins only, as in the API; absent when unknown.",
  },
];

export function ArdPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">ARD</h1>

      <div className="mb-8">
        <InfoCallout>
          <strong>Preview:</strong> this manifest is published to get feedback
          from the ARD maintainers. Identifiers, types and our own terms may
          change once they answer, without a new version.
        </InfoCallout>
      </div>

      <DocsSection id="what-we-publish">
        <p className="mb-3 leading-relaxed">
          The registry publishes every approved artifact as an{" "}
          <a
            href="https://github.com/ards-project/ard-spec"
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            Agentic Resource Discovery
          </a>{" "}
          (ARD, draft v0.91) manifest, rebuilt with the API:
        </p>
        <CodeBlock>{MANIFEST_URL}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          It has one entry per artifact, listing every organization that
          approved it. Besides <InlineCode>entries</InlineCode>, the manifest
          carries <InlineCode>generatedAt</InlineCode>, like every file in the
          API. No entry has <InlineCode>representativeQueries</InlineCode> yet,
          so ARD search can't find them until approvals can carry example
          questions. The entries have no <InlineCode>trustManifest</InlineCode>{" "}
          either.
        </p>
      </DocsSection>

      <DocsSection id="identifiers">
        <p className="mb-3 leading-relaxed">
          An identifier is{" "}
          <InlineCode>
            urn:air:&lt;publisher&gt;:&lt;name&gt;:&lt;kind&gt;
          </InlineCode>
          , where the kind is the approval type: <InlineCode>mcp</InlineCode>,{" "}
          <InlineCode>skill</InlineCode>, <InlineCode>plugin</InlineCode>,{" "}
          <InlineCode>agent</InlineCode> or <InlineCode>sandbox</InlineCode>.
          The publisher is the original publisher's domain where something the
          registry already holds backs it, and ours otherwise. The first rule
          that applies wins:
        </p>
        <ol className="mb-3 space-y-2 text-sm list-decimal pl-5">
          <li className="leading-relaxed">
            <strong>An MCP server the MCP registry verified:</strong>{" "}
            <InlineCode>github.com</InlineCode> with{" "}
            <InlineCode>&lt;user&gt;/&lt;server&gt;</InlineCode> for{" "}
            <InlineCode>io.github.&lt;user&gt;/&lt;server&gt;</InlineCode>, and
            the namespace's domain otherwise (
            <InlineCode>com.example/weather</InlineCode> becomes{" "}
            <InlineCode>urn:air:example.com:weather:mcp</InlineCode>).
          </li>
          <li className="leading-relaxed">
            <strong>A URL on the namespace's own domain:</strong> an MCP
            server's remote URL, an A2A agent's card, or a Docker kit's image is
            on the domain the ID's namespace names, or a subdomain of it. That
            domain is the publisher, and the rest of the ID the name:{" "}
            <InlineCode>com.atlassian/jira</InlineCode> served from{" "}
            <InlineCode>mcp.atlassian.com</InlineCode> becomes{" "}
            <InlineCode>urn:air:atlassian.com:jira:mcp</InlineCode>, and{" "}
            <InlineCode>io.docker/sbx/claude</InlineCode> from{" "}
            <InlineCode>docker.io/sbx/claude</InlineCode> becomes{" "}
            <InlineCode>urn:air:docker.io:sbx/claude:sandbox</InlineCode>.
          </li>
          <li className="leading-relaxed">
            <strong>A skill, plugin or Enclave extension:</strong> the
            repository's host. When the ID's namespace is the repository's own (
            <InlineCode>io.github.&lt;owner&gt;</InlineCode> for
            github.com/&lt;owner&gt;), the owner leads the name:{" "}
            <InlineCode>io.github.anthropics/code-review</InlineCode> becomes{" "}
            <InlineCode>
              urn:air:github.com:anthropics/code-review:skill
            </InlineCode>
            . Otherwise the repository path does:{" "}
            <InlineCode>io.github.google-mantis/triage</InlineCode> from
            github.com/google/mantis becomes{" "}
            <InlineCode>
              urn:air:github.com:google/mantis/triage:skill
            </InlineCode>
            . An ID without a <InlineCode>/</InlineCode> falls through.
          </li>
          <li className="leading-relaxed">
            <strong>Everything else:</strong>{" "}
            <InlineCode>ai.open-vsx.org</InlineCode> with the registry ID as the
            name.
          </li>
        </ol>
        <p className="mb-3 leading-relaxed">
          Use the identifier to tell entries apart. It is meant to stay the
          same, but while this is a preview the rules above can still change,
          and with them identifiers. The publisher also follows facts that can
          change, such as an MCP server's verification or an entry's source
          repository.
        </p>
        <p className="mb-3 leading-relaxed">
          <InlineCode>ai-registry:registryId</InlineCode> is the artifact's ID
          in this registry, for looking it up here. It is not unique on its own:
          an MCP server and a plugin, for example, can share one.
        </p>
        <p className="mb-3 leading-relaxed">
          Identifiers are unique within the manifest. When a second entry
          derives an identifier that is already taken, it is left out.
        </p>
      </DocsSection>

      <DocsSection id="types">
        <table className="w-full text-sm mb-3">
          <thead>
            <tr>
              <th className="text-left py-2 pr-3 border-b-2 border-border font-semibold">
                Artifact
              </th>
              <th className="text-left py-2 pr-3 border-b-2 border-border font-semibold">
                <InlineCode>type</InlineCode>
              </th>
              <th className="text-left py-2 border-b-2 border-border font-semibold">
                <InlineCode>url</InlineCode>
              </th>
            </tr>
          </thead>
          <tbody>
            {[
              [
                "A2A agent",
                "application/a2a-agent-card+json",
                "The agent card.",
              ],
              [
                "MCP server",
                "application/ai-registry.mcp-server+json",
                "The server in the MCP registry API, or its page here when the MCP registry doesn't verify it.",
              ],
              [
                "Skill",
                "application/ai-registry.skill+json",
                "The source tree at the approved commit.",
              ],
              [
                "Plugin",
                "application/ai-registry.plugin+json",
                "The source tree at the approved commit.",
              ],
              [
                "Enclave tool or feature",
                "application/ai-registry.sandbox-tool+json, .sandbox-feature+json",
                "The source tree at the approved commit.",
              ],
              [
                "Docker kit",
                "The same two, by the kit's kind",
                "The image on Docker Hub. The approved digest is in ai-registry:source.",
              ],
            ].map(([artifact, type, url]) => (
              <tr key={artifact} className="border-b border-border align-top">
                <td className="py-2 pr-3">{artifact}</td>
                <td className="py-2 pr-3">
                  <InlineCode>{type}</InlineCode>
                </td>
                <td className="py-2">{url}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mb-3 leading-relaxed">
          Only A2A agents have a standard ARD type. The others are ours, for
          artifacts ARD has no type for yet: skills and plugins are folders in
          git repositories rather than archives, most MCP servers aren't remote,
          and sandbox extensions have no ARD type at all.
        </p>
      </DocsSection>

      <DocsSection id="our-terms">
        <FieldTable
          caption="entries[]"
          fields={ENTRY_FIELDS}
          rowId={(field) => field.name.match(/^ai-registry:(.+)/)?.[1]}
        />
      </DocsSection>
    </div>
  );
}
