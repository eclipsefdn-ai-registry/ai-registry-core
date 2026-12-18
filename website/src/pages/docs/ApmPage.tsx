import { Link } from "react-router-dom";
import { BetaNotice } from "../../components/BetaNotice";
import { DocsSection } from "../../components/docs/DocsSection";
import { CodeBlock, InlineCode } from "../../components/docs/Code";

const BASE_URL = "https://ai.open-vsx.org/";
const ORG_URL = `${BASE_URL}api/v1/orgs/<org-id>`;

// About one tool, not about implementing a client, so unlike /docs/clients it
// has no twin under skills/. What it says APM does and doesn't enforce follows
// the header of the generated policy (`header` in src/apm-policy-output.ts),
// and the organization page's block (components/UseWithApm.tsx) is its short
// form: a rule that changes needs all three edited.
export function ApmPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">APM</h1>

      <div className="mb-8">
        <BetaNotice />
      </div>

      <p className="mb-3 leading-relaxed">
        <a
          href="https://github.com/microsoft/apm"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline"
        >
          APM
        </a>{" "}
        is Microsoft's package manager for agent configuration: a project
        declares the skills, plugins and MCP servers it uses in{" "}
        <InlineCode>apm.yml</InlineCode>, and APM installs them and can hold
        them to a policy. With two files the registry publishes per
        organization, APM installs only what that organization approved.
      </p>
      <p className="mb-3 leading-relaxed text-sm text-muted-foreground">
        Everything on this page was checked with APM 0.42.0, with the policy
        read from a local copy of the file.
      </p>

      <DocsSection id="how-it-works">
        <p className="mb-3 leading-relaxed">
          The registry records approvals; APM installs and enforces. APM has no
          notion of who approved anything, so the registry writes each
          organization's approvals in the two forms APM already reads:
        </p>
        <ul className="list-disc pl-6 mb-3 space-y-2 leading-relaxed">
          <li>
            <InlineCode>orgs/&lt;org-id&gt;/marketplace.json</InlineCode>: the
            organization's approved plugins, each pinned to the commit the
            registry verified. See{" "}
            <Link
              to="/docs/api#marketplaces"
              className="text-primary hover:underline"
            >
              Marketplaces
            </Link>
            .
          </li>
          <li>
            <InlineCode>orgs/&lt;org-id&gt;/apm-policy.yml</InlineCode>: an APM
            policy whose allow lists are the organization's approved skills,
            plugins and MCP servers, and whose only allowed marketplace is the
            file above.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          Not every organization has both.{" "}
          <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode> says which were
          written in <InlineCode>hasMarketplace</InlineCode> and{" "}
          <InlineCode>hasApmPolicy</InlineCode>, and an organization's page
          shows the setup below, with its own URLs, when it has both. An
          inferred organization's files list what the registry inferred for it,
          not what it approved.
        </p>
      </DocsSection>

      <DocsSection id="setup">
        <p className="mb-3 leading-relaxed">
          Declare the organization's marketplace in the project's{" "}
          <InlineCode>apm.yml</InlineCode> and name plugins from it. Nobody has
          to register the marketplace on their machine. The marketplace name is
          the file's own <InlineCode>name</InlineCode>, and an entry name is a
          plugin's <InlineCode>entryName</InlineCode> in its{" "}
          <InlineCode>publishedMarketplaces</InlineCode> record for the
          organization.
        </p>
        <CodeBlock>{`marketplaces:
  - name: ai-registry-<org-id>
    source: ${ORG_URL}/marketplace.json
dependencies:
  apm:
    - { name: <entryName>, marketplace: ai-registry-<org-id> }`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          These lines go into an existing <InlineCode>apm.yml</InlineCode>: APM
          also requires <InlineCode>name</InlineCode> and{" "}
          <InlineCode>version</InlineCode> there, which{" "}
          <InlineCode>apm init</InlineCode> writes.
        </p>
        <p className="mb-3 leading-relaxed">
          Then pass the policy when installing, and check it in CI:
        </p>
        <CodeBlock>{`apm install --policy ${ORG_URL}/apm-policy.yml
apm audit --ci --policy ${ORG_URL}/apm-policy.yml`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          From APM 0.42.0 on, the policy can be set once instead, for both
          commands:
        </p>
        <CodeBlock>{`export APM_POLICY_SOURCE=${ORG_URL}/apm-policy.yml`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          The two differ where a project also has a policy APM discovers from
          its git remote. <InlineCode>APM_POLICY_SOURCE</InlineCode> and{" "}
          <InlineCode>apm audit --ci --policy</InlineCode> use the named policy
          in its place. <InlineCode>apm install --policy</InlineCode> adds the
          named policy to it, and an install has to pass both.
        </p>
        <p className="mb-3 leading-relaxed">
          APM keeps a policy it fetched from a URL for an hour by default. A
          newly approved artifact, or a withdrawn approval, can take that long
          to reach a project after the registry is rebuilt.
        </p>
        <p className="mb-3 leading-relaxed">
          Don't pin this policy with <InlineCode>policy.hash</InlineCode> in{" "}
          <InlineCode>apm.yml</InlineCode>. The file is rebuilt on every
          registry build and changes with every approval, and APM stops with a
          hash mismatch once it does.
        </p>
        <p className="mb-3 leading-relaxed">
          <InlineCode>apm marketplace add &lt;url&gt;</InlineCode> followed by{" "}
          <InlineCode>
            apm install &lt;entryName&gt;@&lt;marketplaceName&gt;
          </InlineCode>{" "}
          works under the policy too, and installs the same commit.
        </p>
      </DocsSection>

      <DocsSection id="enforced">
        <ul className="list-disc pl-6 mb-3 space-y-2 leading-relaxed">
          <li>
            A plugin taken from the organization's marketplace installs at the
            approved commit. A package from any other marketplace is refused,
            including one that borrows this marketplace's name.
          </li>
          <li>
            A skill or plugin at a path that isn't listed is blocked, even one
            from a listed repository or inside a listed folder. Paths are
            matched exactly.
          </li>
          <li>
            An MCP server whose name isn't listed is blocked when it is
            installed on its own, and a plugin that brings one is refused,
            unless the plugin is an Agent Plugin (below).
          </li>
          <li>
            An MCP server a project defines itself in{" "}
            <InlineCode>apm.yml</InlineCode> is refused, under an approved name
            or not: the policy sets{" "}
            <InlineCode>mcp.self_defined: deny</InlineCode>. The exception is
            the policy of an organization that approved a plugin which brings
            its own MCP server and isn't an Agent Plugin. APM counts that
            plugin's server as self-defined and would refuse the plugin, so the
            policy leaves the setting out, and a self-defined server under an
            approved name passes with a warning.
          </li>
          <li>
            An empty list allows nothing. An organization that approved no MCP
            server publishes <InlineCode>mcp.allow: []</InlineCode>, and its
            policy blocks every MCP server; one without a marketplace publishes{" "}
            <InlineCode>marketplace.allow: []</InlineCode>, and its policy
            blocks every marketplace.
          </li>
        </ul>
      </DocsSection>

      <DocsSection id="not-enforced">
        <ul className="list-disc pl-6 mb-3 space-y-2 leading-relaxed">
          <li>
            A direct git install isn't pinned. A listed path passes at any
            revision, since APM leaves the ref out of the match. Only the
            marketplace pins the approved commit.
          </li>
          <li>
            Which registry an MCP server comes from isn't checked. An approved
            name passes whichever registry answered the lookup.
          </li>
          <li>
            The MCP servers inside an Agent Plugin aren't seen. APM copies such
            a plugin whole, servers included, and matches none of them against{" "}
            <InlineCode>mcp.allow</InlineCode>. The plugin itself still has to
            be approved.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          Each policy file states the same in its header comment.
        </p>
      </DocsSection>

      <DocsSection id="agent-plugins">
        <p className="mb-3 leading-relaxed">
          APM installs an Agent Plugin for its Copilot target only: with any
          other target the install exits 1 and says so. Set{" "}
          <InlineCode>targets: [copilot]</InlineCode> in{" "}
          <InlineCode>apm.yml</InlineCode> or pass{" "}
          <InlineCode>--target copilot</InlineCode>. Most plugins in the
          registry are Agent Plugins, and an organization page's example sets
          the target when its example plugin is one.
        </p>
        <p className="mb-3 leading-relaxed">
          For other tools, each plugin's page in the registry has per-tool
          install instructions that don't go through APM.
        </p>
      </DocsSection>

      <DocsSection id="skills">
        <p className="mb-3 leading-relaxed">
          Skills aren't in the marketplace, which lists plugins only. An
          approved skill is installed by its URL and allowed by the policy's{" "}
          <InlineCode>dependencies.allow</InlineCode> list:
        </p>
        <CodeBlock>{`apm install --policy ${ORG_URL}/apm-policy.yml \\
  https://github.com/<owner>/<repo>/tree/<commit>/<path>`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          A skill's page shows this command without the policy, under{" "}
          <strong>Install with APM</strong>, for a skill in a folder of a
          github.com or gitlab.com repository (<InlineCode>/-/tree/</InlineCode>{" "}
          on gitlab.com). Its URL carries the skill entry's{" "}
          <InlineCode>source.commit</InlineCode>: the policy allows the path at
          any revision, so the commit in the URL is what makes it the approved
          one. A skill inside an approved plugin isn't allowed by the plugin's
          approval, and has to be approved as a skill to be installed on its
          own.
        </p>
        <p className="mb-3 leading-relaxed">
          APM installs for the tools it finds set up in the project, such as a{" "}
          <InlineCode>.claude/</InlineCode> folder, and stops in a project with
          none until the command names one with{" "}
          <InlineCode>--target</InlineCode>. A skill at the root of its
          repository gets no command: APM decides from the repository's contents
          what it installs, and installs one that also holds a plugin manifest
          as a plugin.
        </p>
      </DocsSection>

      <DocsSection id="mcp-servers">
        <p className="mb-3 leading-relaxed">
          The policy lists approved servers by <InlineCode>serverId</InlineCode>
          , the name in the official MCP registry. APM looks servers up in
          GitHub's MCP registry by default, which doesn't have all of them. An
          approved server it lacks fails as not found, which is a lookup failure
          and not a policy one, until the install names the official registry:
        </p>
        <CodeBlock>{`apm install --policy ${ORG_URL}/apm-policy.yml \\
  --mcp <serverId> --registry https://registry.modelcontextprotocol.io`}</CodeBlock>
      </DocsSection>
    </div>
  );
}
