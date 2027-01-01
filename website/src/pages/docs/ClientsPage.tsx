import { Link } from "react-router-dom";
import { InfoCallout } from "../../components/InfoCallout";
import { BetaNotice } from "../../components/BetaNotice";
import { DocsSection } from "../../components/docs/DocsSection";
import { CodeBlock, InlineCode } from "../../components/docs/Code";

const SKILL_URL =
  "https://github.com/eclipsefdn-ai-registry/ai-registry-core/tree/main/skills/implement-registry-client";

/**
 * Tickable checklist. The boxes are real inputs so a reader can work through
 * them while implementing; nothing persists the state, which is fine for a
 * scratch pass over a page.
 */
function Checklist({
  title,
  idPrefix,
  items,
}: {
  title: string;
  idPrefix: string;
  items: string[];
}) {
  return (
    <div className="mb-5">
      <h3 className="font-semibold text-sm mb-2">{title}</h3>
      <ul className="space-y-1.5 text-sm">
        {items.map((item, index) => {
          const id = `${idPrefix}-${index}`;
          return (
            <li key={item} className="flex gap-2">
              <input
                type="checkbox"
                id={id}
                className="mt-1 h-3.5 w-3.5 flex-shrink-0 accent-primary"
              />
              <label htmlFor={id} className="leading-relaxed">
                {item}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ClientsPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">
        Implement an AI Registry client
      </h1>

      <div className="mb-8">
        <BetaNotice />
      </div>

      <p className="mb-3 leading-relaxed">
        A client reads the registry, shows users which artifacts their
        organizations approved, and installs them. Implement any subset of the
        artifact types.
      </p>
      <p className="mb-3 leading-relaxed">
        The same guidance is packaged as an agent skill,{" "}
        <a
          href={SKILL_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline"
        >
          implement-registry-client
        </a>
        , if you want to hand it to a coding agent.
      </p>

      <DocsSection id="what-it-vouches-for">
        <p className="mb-3 leading-relaxed">
          The registry records that a named organization approved an artifact on
          a date. That is the whole claim. It does not test, audit, sandbox, or
          certify anything.
        </p>
        <p className="mb-3 leading-relaxed">
          Approval is per organization, not a registry-wide certification. A
          client can present its per-tool list as its own and never name another
          organization, or it can show the approval chain behind each artifact.
          Both are valid; the second gives the user something to evaluate.
        </p>
        <p className="mb-3 leading-relaxed">
          An organization approving an artifact it wrote itself leaves the same
          record as one approving somebody else's, and the registry does not
          check who owns the source.{" "}
          <strong>Do not read authorship into an approval</strong>, or into an
          organization's source repository matching its name. The one place a
          publisher is named is <InlineCode>selfPublished</InlineCode> on an MCP
          approval, which is the organization's own claim rather than anything
          verified.
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            MCP servers are described by configuration, not by content. The
            registry publishes the command or URL to run. Nothing covers the
            server's code, and that code can change under a stable command at
            any time.
          </li>
          <li className="leading-relaxed">
            Skills and plugins carry a content hash of their source as of the
            last consolidation run, and <InlineCode>source.commit</InlineCode>,
            the commit that run checked out and hashed. Both can also carry an
            optional <InlineCode>source.ref</InlineCode> (a git tag, branch, or
            full commit SHA) naming the revision the organization approved
            instead of the default branch. The ref says what was approved and
            the commit says what was hashed, so fetch{" "}
            <InlineCode>source.commit</InlineCode> to verify the hash. With no{" "}
            <InlineCode>source.ref</InlineCode>, the approval follows the
            default branch and <InlineCode>source.commit</InlineCode> moves with
            it on every run. <InlineCode>source.pinned</InlineCode> says whether
            the ref is a fixed point: <InlineCode>true</InlineCode> for a tag or
            a full commit SHA, <InlineCode>false</InlineCode> for a branch or no
            ref, and absent when consolidation couldn't tell. Each entry also
            carries <InlineCode>latestCommit</InlineCode> and{" "}
            <InlineCode>latestHash</InlineCode>, what the source ships at the
            same path now, whenever consolidation could find that out. They show
            when a pinned approval has fallen behind its source, and they are
            never something to install; see{" "}
            <a href="#staying-current" className="text-primary hover:underline">
              Staying current
            </a>
            .
          </li>
          <li className="leading-relaxed">
            Agents carry a content hash too, but of a single fetched Agent Card
            JSON file, not a directory — there is no path to pin.
          </li>
          <li className="leading-relaxed">
            Eclipse Enclave sandbox extensions, the entries without{" "}
            <InlineCode>format</InlineCode>, carry a content hash of their
            directory, a <InlineCode>source.commit</InlineCode>, and{" "}
            <InlineCode>latestCommit</InlineCode> and{" "}
            <InlineCode>latestHash</InlineCode>, all the same way. They can also
            name a specific revision: <InlineCode>source.ref</InlineCode> holds
            a git tag, branch, or full commit SHA when the organization approved
            one. A branch is still a moving target, so read{" "}
            <InlineCode>source.pinned</InlineCode> rather than treating the
            ref's presence as a pin. An entry with{" "}
            <InlineCode>format: "docker-kit-v3"</InlineCode> is a Docker Sandbox
            Kit approved by its published image: no git, no commit, and its{" "}
            <InlineCode>contentHash</InlineCode> is the image index's digest;
            see{" "}
            <a
              href="#docker-sandbox-kits"
              className="text-primary hover:underline"
            >
              Docker Sandbox Kits
            </a>
            .
          </li>
          <li className="leading-relaxed">
            Every approval on an entry named its <InlineCode>source</InlineCode>
            , so <InlineCode>source.pinned</InlineCode>,{" "}
            <InlineCode>contentHash</InlineCode>, and the latest fields describe
            what each of them approved. When organizations approve one ID at
            different sources, one source is published: a direct approval's
            before one from a marketplace, then the earliest. The others are
            left out of the feed. An organization missing from an entry may have
            approved a different source.
          </li>
          <li className="leading-relaxed">
            Withdrawing an approval removes the entry from the feed, but so does
            a source that was briefly unreachable when consolidation ran.
            Nothing in the data separates the two, so there is no revocation
            signal a client can act on.
          </li>
        </ul>
      </DocsSection>

      <DocsSection id="the-data">
        <p className="mb-3 leading-relaxed">
          <InlineCode>tools/&lt;tool-id&gt;.json</InlineCode> is all you need to
          browse and install. Add <InlineCode>organizations.json</InlineCode> if
          you want to name the approving organizations, since the per-tool view
          carries <InlineCode>organizationId</InlineCode> strings and nothing
          else about them. Field reference lives on the{" "}
          <Link to="/docs/api" className="text-primary hover:underline">
            API page
          </Link>
          .
        </p>
        <p className="mb-3 leading-relaxed">
          Use <InlineCode>all.json</InlineCode> when your tool has no registered
          tool id yet. It includes install configs aimed at other tools, so
          treat it as a browsing view rather than an install source.
        </p>
        <p className="mb-3 leading-relaxed">
          <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode> is the same idea,
          scoped to one organization instead of one tool — everything it
          approved, across every tool. <InlineCode>mcp.json</InlineCode>,{" "}
          <InlineCode>skills.json</InlineCode>,{" "}
          <InlineCode>plugins.json</InlineCode>, and{" "}
          <InlineCode>agents.json</InlineCode> scope the other way, to one
          artifact type across the whole registry. Reach for these when your
          client's boundary is an organization or a type rather than a tool.
        </p>
        <p className="mb-3 leading-relaxed">
          An organization-scoped feed exists whether or not that organization
          provides tools, which makes it the one to follow for a client whose
          boundary is a vetted list: an organization can approve artifacts
          purely to publish what it allows, with no{" "}
          <InlineCode>tools</InlineCode> and no install configuration anywhere.
          Such a feed carries no <InlineCode>installConfigs</InlineCode> to act
          on, so decide how your client installs what it finds there.
        </p>
        <p className="mb-3 leading-relaxed">
          Both keep every entry's <InlineCode>approvals</InlineCode> and{" "}
          <InlineCode>installConfigs</InlineCode> exactly as filed — an
          org-scoped or type-scoped file is not pre-filtered the way{" "}
          <InlineCode>tools/&lt;tool-id&gt;.json</InlineCode> is. Filter{" "}
          <InlineCode>approvals</InlineCode> by{" "}
          <InlineCode>organizationId</InlineCode> and{" "}
          <InlineCode>installConfigs[].tool</InlineCode> yourself before
          installing, or treat these as browsing views like{" "}
          <InlineCode>all.json</InlineCode>.
        </p>
        <InfoCallout>
          <strong>The base URL and tool id are product configuration.</strong>{" "}
          Both decide who the user trusts. A user who can point the tool at
          another registry can change their trust anchor without seeing that as
          the decision it is.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          Fetch on startup, cache in memory, and refetch when the user asks or
          before an update check. A fetch that fails leaves the previous state
          intact, because failure to reach the registry is not evidence that
          anything changed. Keep an empty response and a failed request
          distinct, because they mean opposite things.
        </p>
        <p className="mb-3 leading-relaxed">
          Every file carries <InlineCode>generatedAt</InlineCode>, an ISO 8601
          timestamp of when the consolidation run that produced it started.
          Everything in the file was read from its source after that, so it
          dates the whole file. Show it next to anything you derive from{" "}
          <InlineCode>latestCommit</InlineCode> or{" "}
          <InlineCode>latestHash</InlineCode>.
        </p>
      </DocsSection>

      <DocsSection id="core">
        <p className="mb-3 leading-relaxed">
          Every artifact type follows the same five steps.
        </p>
        <p className="mb-3 leading-relaxed">
          <strong>1. Read the entries you handle.</strong> Top-level keys are{" "}
          <InlineCode>organizations</InlineCode>, <InlineCode>tools</InlineCode>
          , <InlineCode>mcp</InlineCode>, <InlineCode>skills</InlineCode>,{" "}
          <InlineCode>plugins</InlineCode>, <InlineCode>agents</InlineCode>,{" "}
          <InlineCode>sandboxTools</InlineCode>, and{" "}
          <InlineCode>sandboxFeatures</InlineCode>, next to the{" "}
          <InlineCode>generatedAt</InlineCode> timestamp. New keys may appear.
        </p>
        <p className="mb-3 leading-relaxed">
          <strong>2. Resolve approvals.</strong> Each entry carries an{" "}
          <InlineCode>approvals</InlineCode> array, one element per approving
          organization. Keep every <InlineCode>organizationId</InlineCode>. Pick
          one <InlineCode>installConfig</InlineCode> to install from, sorting by{" "}
          <InlineCode>date</InlineCode> descending with{" "}
          <InlineCode>organizationId</InlineCode> ascending as the tie-break, so
          two clients given the same feed reach the same result.
        </p>
        <CodeBlock>{`{
  "serverId": "io.github.ChromeDevTools/chrome-devtools-mcp",
  "name": "Chrome DevTools",
  "mcpRegistryVerified": true,
  "approvals": [
    {
      "organizationId": "example-org",
      "date": "2026-05-12",
      "configHash": "a3f19c284b7e",
      "installConfigs": [
        {
          "tool": "example-tool",
          "config": {
            "servers": {
              "chrome-devtools": {
                "command": "npx",
                "args": ["-y", "chrome-devtools-mcp@latest"]
              }
            }
          }
        }
      ]
    }
  ]
}`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          <InlineCode>viaTrust</InlineCode> means the organization approved by
          trusting another organization rather than by filing its own approval.
          Attribute it to the organization in{" "}
          <InlineCode>organizationId</InlineCode>, and mention the delegation if
          you show approval detail.
        </p>
        <p className="mb-3 leading-relaxed">
          <strong>3. Decide how much of the approval chain to show.</strong>{" "}
          Presence in your per-tool view already means approved for your tool,
          so a list with no organization names is a legitimate client. If you do
          show them, show all of them rather than only the one whose config you
          picked, since several organizations approving the same artifact is a
          signal that disappears when it collapses to one name.
        </p>
        <p className="mb-3 leading-relaxed">
          <strong>4. Install.</strong> What that means depends on the type.
        </p>
        <p className="mb-3 leading-relaxed">
          <strong>5. Record provenance.</strong> Write a marker alongside every
          artifact you install, recording at minimum the registry id it came
          from and the hash you recorded at install time.
        </p>
        <InfoCallout>
          <strong>
            You must be able to tell an artifact you installed from one the user
            placed there, and never overwrite the latter.
          </strong>{" "}
          Adoption, update detection, drift detection, and safe uninstall all
          depend on it, and it cannot be added retroactively, because after the
          fact there is no way to tell which artifacts were yours.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          When the local slot is already occupied by something you did not
          install, offer to adopt it. Write your provenance marker without
          touching its content, rather than replacing it.
        </p>
      </DocsSection>

      <DocsSection id="mcp-servers">
        <p className="mb-3 leading-relaxed">
          The registry publishes configuration. Install means writing that
          configuration wherever your tool keeps MCP server definitions.
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            The key inside <InlineCode>config.servers</InlineCode> is the local
            name, chosen by the organization that filed the approval. Use it as
            the artifact's local identity. It can collide with a server the user
            configured by hand, which is what the adoption path is for.
          </li>
          <li className="leading-relaxed">
            <InlineCode>config.servers</InlineCode> may hold more than one
            entry. Install all of them or install none. Picking one silently
            gives the user a partial server set with no indication anything is
            missing.
          </li>
          <li className="leading-relaxed">
            <InlineCode>installConfigs[].instructions</InlineCode>, when
            present, is setup text for the person installing: what to put in
            place of a <InlineCode>&lt;name&gt;</InlineCode> placeholder in the
            config, and what a <InlineCode>{"${VAR}"}</InlineCode> reference
            must hold. Show it with the config, since the config may not work
            until those values are filled in. On an entry derived from an
            organization's generic config, it is that config's{" "}
            <InlineCode>notes</InlineCode>.
          </li>
          <li className="leading-relaxed">
            An install config is derived from an organization's generic config
            by its tool's transform in core. The tools with one today are Theia
            (<InlineCode>theia-ide</InlineCode>,{" "}
            <InlineCode>theia-ide-next</InlineCode>) and Kiro (
            <InlineCode>kiro</InlineCode>). Each handles a{" "}
            <InlineCode>{"${VAR}"}</InlineCode> reference the way its tool
            needs: Kiro's keeps <InlineCode>{"${VAR}"}</InlineCode> as written,
            since Kiro resolves it, and Theia's puts a{" "}
            <InlineCode>&lt;VAR&gt;</InlineCode> placeholder in its place.
          </li>
          <li className="leading-relaxed">
            <InlineCode>approvals[].genericConfig</InlineCode>, when present, is
            the organization's tool-agnostic connection info as filed. If you
            build your own config from it, its <InlineCode>notes</InlineCode> is
            the same kind of text as <InlineCode>instructions</InlineCode>, not
            connection info, so leave it out of what you write.
          </li>
          <li className="leading-relaxed">
            Store a server you build from <InlineCode>genericConfig</InlineCode>{" "}
            under its <InlineCode>serverKey</InlineCode>, which is also the key
            every install config derived from it uses, so your client stores it
            under the same name as a client installing from one of those.{" "}
            <InlineCode>serverKey</InlineCode> is not connection info either, so
            leave it out of the config too. When it's absent, use the last
            segment of the <InlineCode>serverId</InlineCode>, unless that
            segment is exactly <InlineCode>mcp</InlineCode>,{" "}
            <InlineCode>server</InlineCode> or{" "}
            <InlineCode>mcp-server</InlineCode>. In that case, use the nearest
            dot-separated part of the namespace that isn't one of those,
            lowercased (<InlineCode>com.stripe/mcp</InlineCode> →{" "}
            <InlineCode>stripe</InlineCode>,{" "}
            <InlineCode>aws.api.us-east-1.ecs-mcp/server</InlineCode> →{" "}
            <InlineCode>ecs-mcp</InlineCode>). If every part is one of those,
            use the last segment after all.
          </li>
          <li className="leading-relaxed">
            <InlineCode>mcpRegistryVerified</InlineCode> means the server is
            listed in the Anthropic MCP registry and its latest version isn't
            deleted there. It says nothing about the server's behaviour or
            safety.
          </li>
          <li className="leading-relaxed">
            <InlineCode>mcpRegistry</InlineCode>, when present, is the
            registry's status of the latest version:{" "}
            <InlineCode>status</InlineCode> is <InlineCode>active</InlineCode>,{" "}
            <InlineCode>deprecated</InlineCode> or{" "}
            <InlineCode>deleted</InlineCode>, with the registry's{" "}
            <InlineCode>message</InlineCode> when it gives one. Show{" "}
            <InlineCode>deprecated</InlineCode> and{" "}
            <InlineCode>deleted</InlineCode> with the message before install. A
            deprecated server is still listed, and its publisher usually names a
            successor. A deleted one usually broke the registry's moderation
            policy, though renames and merges are deleted too, which the message
            then says. The approvals stand either way: they are each
            organization's decision, not the registry's. Absent means the server
            isn't in the registry, the registry gave a status the feed doesn't
            know, or the feed predates the field.
          </li>
          <li className="leading-relaxed">
            <InlineCode>publisherClaimedBy</InlineCode> names an organization
            claiming to publish the server, not merely to approve it. Show it
            distinctly from approval if you show it at all.
          </li>
          <li className="leading-relaxed">
            Content hashing does not apply. <InlineCode>configHash</InlineCode>{" "}
            covers the approval, and update detection uses it.
          </li>
          <li className="leading-relaxed">
            <InlineCode>approvals[].version</InlineCode>, when present, is the
            MCP registry version the organization reviewed. It doesn't pin what
            runs, the config does, so never present it as the installed version.
          </li>
        </ul>
      </DocsSection>

      <DocsSection id="agent-skills">
        <p className="mb-3 leading-relaxed">
          The registry points at a skill's source; it does not host it. Install
          means downloading <InlineCode>source.path</InlineCode> from{" "}
          <InlineCode>source.url</InlineCode> at{" "}
          <InlineCode>source.commit</InlineCode> into wherever your tool keeps
          skills. <InlineCode>source.ref</InlineCode>, where set, is the
          revision the organization approved. With no{" "}
          <InlineCode>source.ref</InlineCode>, the default branch is what was
          approved and what a later update will follow.
        </p>
        <InfoCallout>
          <strong>
            Verify what you downloaded against <code>contentHash</code> before
            installing.
          </strong>{" "}
          Recompute the hash over the downloaded tree and compare.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          Fetch at <InlineCode>source.commit</InlineCode>, not at the branch or
          tag it came from, and never at <InlineCode>latestCommit</InlineCode>.
          It is published on every skill and plugin, pinned or not, and a tree
          fetched there should match <InlineCode>contentHash</InlineCode>{" "}
          exactly, so a mismatch at that commit is never upstream drift: the
          source is serving something other than what was hashed, or your hash
          implementation disagrees with the reference. If the commit can't be
          fetched, because history was rewritten or the host won't serve a bare
          SHA, fall back to <InlineCode>source.ref</InlineCode> or the default
          branch, where a mismatch is expected for up to a day after an upstream
          commit on a branch, since consolidation runs daily.
        </p>
        <p className="mb-3 leading-relaxed">
          If you hand the download to another tool, such as a CLI, rather than
          fetching yourself, that tool has to reach the approved revision. One
          that only clones the default branch installs something other than what
          was approved whenever <InlineCode>source.ref</InlineCode> is set, and
          a branch ref counts: the tool would clone the default branch, not the
          one named. So decide on the ref being present, not on whether it pins.
          Where the tool can't reach it, offer no install through it and say
          why, rather than a command that silently drops the ref. What you hand
          over does depend on whether it pins. For a pin, hand over{" "}
          <InlineCode>source.commit</InlineCode> rather than the tag, since a
          tag can be moved after it was hashed and a commit can't. A branch goes
          over by name, so the tool's own updates keep following it. As of this
          writing, the <InlineCode>skills</InlineCode> CLI (1.7.4) takes the
          path and a ref, a full commit SHA included, as{" "}
          <InlineCode>owner/repo/&lt;path&gt;#&lt;ref&gt;</InlineCode> for
          GitHub, as{" "}
          <InlineCode>
            https://gitlab.com/&lt;repo&gt;/-/tree/&lt;ref&gt;/&lt;path&gt;
          </InlineCode>{" "}
          for gitlab.com (a path needs a ref there, and one without a{" "}
          <InlineCode>/</InlineCode>), and only a ref, as{" "}
          <InlineCode>
            https://&lt;host&gt;/&lt;repo&gt;.git#&lt;ref&gt;
          </InlineCode>
          , for any other host. Pass the path: with{" "}
          <InlineCode>--skill &lt;name&gt;</InlineCode> alone it installs the
          first skill of that name anywhere in the repository. Pass{" "}
          <InlineCode>--full-depth</InlineCode> too, or it fetches some owners'
          files from skills.sh instead of cloning the source. It reads{" "}
          <InlineCode>github.com/</InlineCode> or{" "}
          <InlineCode>gitlab.com/</InlineCode> anywhere in its argument as the
          repository to install from, so offer nothing for a path or URL holding
          one past the host. The <InlineCode>plugins</InlineCode> CLI (1.3.4)
          takes no ref.
        </p>
        <p className="mb-3 leading-relaxed">
          On a mismatch you can't explain that way, tell the user the source has
          changed since the organization approved it, name the organization and
          the date, and let them install anyway with an explicit choice. It's
          also what a compromised source looks like, and the user is the one who
          gets to weigh that.
        </p>
        <p className="mb-3 leading-relaxed">
          Record the hash you computed, not the one from the feed. The recorded
          hash is the baseline for drift detection, and a baseline the local
          content never matched detects nothing.
        </p>
        <p className="mb-3 leading-relaxed">
          A skill's identity is the <InlineCode>name</InlineCode> in its{" "}
          <InlineCode>SKILL.md</InlineCode> frontmatter, because that is what
          the agent runtime and the model address it by. Two skills with the
          same name collide no matter which directories they occupy.
        </p>
      </DocsSection>

      <DocsSection id="agent-plugins">
        <p className="mb-3 leading-relaxed">
          A plugin is a directory holding a <InlineCode>plugin.json</InlineCode>{" "}
          manifest, optional{" "}
          <InlineCode>skills/&lt;name&gt;/SKILL.md</InlineCode> folders, and an
          optional <InlineCode>mcp.json</InlineCode>.{" "}
          <InlineCode>source.path</InlineCode> points at that directory; omit it
          and the plugin is at the repository root.
        </p>
        <p className="mb-3 leading-relaxed">
          A plugin that conforms to the{" "}
          <a
            href="https://agent-plugins.org"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            Agent Plugins specification
          </a>{" "}
          is an <strong>Agent Plugin</strong>. Not every plugin in the feed is
          one: conformance is not a condition of approval, and a plugin that
          doesn&apos;t conform stays in the registry with its approvals.
        </p>
        <h3 className="font-semibold mt-5 mb-2">Agent Plugin or not</h3>
        <p className="mb-3 leading-relaxed">
          <InlineCode>isAgentPlugin</InlineCode> is consolidation&apos;s verdict
          on whether the plugin conforms, checked at{" "}
          <InlineCode>source.commit</InlineCode> against the specification
          versions the registry bundles. It is <InlineCode>true</InlineCode>{" "}
          only when every check passes:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <InlineCode>plugin.json</InlineCode>, and{" "}
            <InlineCode>mcp.json</InlineCode> when present, name a known
            specification version in <InlineCode>$schema</InlineCode>. The
            registry never fetches the <InlineCode>$schema</InlineCode> URL, so
            a version it hasn&apos;t adopted yet counts as unknown, and an
            unknown version is not conformant.
          </li>
          <li className="leading-relaxed">
            Both files match that version&apos;s schema. One violation
            doesn&apos;t count: an unknown top-level field in{" "}
            <InlineCode>plugin.json</InlineCode>, which the specification has
            clients report and ignore while still loading the plugin. An unknown
            field anywhere else does count.
          </li>
          <li className="leading-relaxed">
            Every MCP server declares an explicit <InlineCode>type</InlineCode>.
          </li>
          <li className="leading-relaxed">
            No MCP server is one the specification tells clients to skip, such
            as a <InlineCode>command</InlineCode> that is a shell command line,
            a <InlineCode>cwd</InlineCode> or <InlineCode>./</InlineCode> path
            leaving the plugin root, a non-HTTPS <InlineCode>url</InlineCode> to
            a host other than loopback, or an <InlineCode>mcp.json</InlineCode>{" "}
            targeting a different version than{" "}
            <InlineCode>plugin.json</InlineCode>.
          </li>
          <li className="leading-relaxed">
            Every skill&apos;s <InlineCode>SKILL.md</InlineCode> frontmatter has
            a <InlineCode>name</InlineCode> and a{" "}
            <InlineCode>description</InlineCode>.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          When it is <InlineCode>false</InlineCode>,{" "}
          <InlineCode>agentPluginIssues</InlineCode> lists why, one readable
          message per failed check. They are the messages the vendor saw during
          validation, so show them as they are. The field is omitted when the
          plugin conforms.
        </p>
        <InfoCallout>
          <strong>A missing isAgentPlugin means unknown, never false.</strong>{" "}
          Feeds from before the verdict was published have neither field. Treat
          such a plugin as one you haven&apos;t checked: don&apos;t label it
          non-conforming, and don&apos;t show an empty issue list. To show only
          Agent Plugins, keep those with <code>isAgentPlugin === true</code>.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          The verdict is about the specification, not about any one tool.
          Whether a given tool can install a plugin depends on that tool&apos;s
          own rules, which the feed doesn&apos;t publish.
        </p>
        <p className="mt-3 mb-3 leading-relaxed">
          If you hand a plugin to another tool rather than installing it
          yourself, the registry website applies these rules you can reuse:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li>
            Offer the <InlineCode>plugins</InlineCode> CLI (
            <InlineCode>npx plugins add &lt;source&gt;</InlineCode>) only for a
            plugin that isn&apos;t an Agent Plugin, and only when the approval
            names no <InlineCode>source.ref</InlineCode>. The CLI clones the
            default branch with no way to target a ref, and an Agent Plugin has
            tools that install it at the endorsed commit instead. Say that it
            installs every plugin in the repository, not only this one: it takes
            a repository and can&apos;t select a plugin in it.
          </li>
          <li>
            Offer Kiro&apos;s <strong>Import power from GitHub</strong> only for
            an Agent Plugin on github.com, as the plugin&apos;s folder at{" "}
            <InlineCode>source.commit</InlineCode> (
            <InlineCode>
              {"https://github.com/<owner>/<repo>/tree/<commit>/<path>"}
            </InlineCode>
            ). Kiro rejects any other host and won&apos;t load a{" "}
            <InlineCode>plugin.json</InlineCode> without{" "}
            <InlineCode>$schema</InlineCode>. With no{" "}
            <InlineCode>source.commit</InlineCode>, offer nothing.
          </li>
          <li>
            Offer Codex only for an Agent Plugin with a{" "}
            <InlineCode>source.commit</InlineCode>, and only when the first of{" "}
            <InlineCode>.agents/plugins/marketplace.json</InlineCode>,{" "}
            <InlineCode>.agents/plugins/api_marketplace.json</InlineCode>,{" "}
            <InlineCode>.claude-plugin/marketplace.json</InlineCode> and{" "}
            <InlineCode>.cursor-plugin/marketplace.json</InlineCode> that
            appears in <InlineCode>marketplaceFiles</InlineCode> has an{" "}
            <InlineCode>entryName</InlineCode>. Codex reads that first file and
            no other, so a listing in a later one doesn&apos;t count. The
            commands are{" "}
            <InlineCode>
              {"codex plugin marketplace add <source> --ref <commit>"}
            </InlineCode>
            , then{" "}
            <InlineCode>
              {"codex plugin add <entryName>@<marketplaceName>"}
            </InlineCode>
            , where <InlineCode>&lt;source&gt;</InlineCode> is{" "}
            <InlineCode>owner/repo</InlineCode> on github.com and the git URL
            anywhere else. <InlineCode>--ref</InlineCode> pins the marketplace
            file, and the repository-relative entry inside it with it, so this
            installs the endorsed commit whatever ref the approval names.
          </li>
          <li>
            Offer VS Code (GitHub Copilot) only for an Agent Plugin on
            github.com, in one of two forms. VS Code also reads a plugin that
            isn&apos;t one, but the registry backs the specification, so for
            such a plugin it offers only Claude Code and the{" "}
            <InlineCode>plugins</InlineCode> CLI. When the first of{" "}
            <InlineCode>marketplace.json</InlineCode>,{" "}
            <InlineCode>.plugin/marketplace.json</InlineCode>,{" "}
            <InlineCode>.github/plugin/marketplace.json</InlineCode> and{" "}
            <InlineCode>.claude-plugin/marketplace.json</InlineCode> that
            appears in <InlineCode>marketplaceFiles</InlineCode> has an{" "}
            <InlineCode>entryName</InlineCode>, run{" "}
            <strong>Chat: Add Marketplace</strong> with{" "}
            <InlineCode>{"owner/repo#<source.commit>"}</InlineCode>, then
            install <InlineCode>&lt;entryName&gt;</InlineCode> from it. That
            pins the marketplace and its repository-relative entries, so it
            installs the endorsed commit whatever ref the approval names; with
            no <InlineCode>source.commit</InlineCode>, offer nothing. When none
            of those four files appears in{" "}
            <InlineCode>marketplaceFiles</InlineCode>, and only for a plugin at
            the repository root (no <InlineCode>source.path</InlineCode>) whose
            approval names no <InlineCode>source.ref</InlineCode>, run{" "}
            <strong>Chat: Install Plugin from Source</strong> with{" "}
            <InlineCode>owner/repo</InlineCode>. If the first file is there but
            has no <InlineCode>entryName</InlineCode>, offer neither form: VS
            Code reads the repository as that marketplace, not as this plugin.
            Offer neither form either when that first file has a non-empty{" "}
            <InlineCode>pluginRoot</InlineCode>: VS Code resolves every
            entry&apos;s path under it, and <InlineCode>entryName</InlineCode>{" "}
            was matched without it, so the entry could be another plugin&apos;s.
            Never append <InlineCode>{"#<sha>"}</InlineCode> there: VS Code
            ignores it, installs the default branch, and still displays the{" "}
            <InlineCode>{"#<sha>"}</InlineCode>. In both forms, warn when a{" "}
            <InlineCode>containedMcpServers</InlineCode> item has{" "}
            <InlineCode>usesPluginData</InlineCode>, naming those servers, since
            VS Code doesn&apos;t expand{" "}
            <InlineCode>{"${PLUGIN_DATA}"}</InlineCode>.
          </li>
          <li>
            Offer Claude Code once per record in{" "}
            <InlineCode>publishedMarketplaces</InlineCode>, Agent Plugin or not:{" "}
            <InlineCode>
              {
                "claude plugin marketplace add <base>/api/v1/orgs/<orgId>/marketplace.json"
              }
            </InlineCode>
            , then{" "}
            <InlineCode>
              {"claude plugin install <entryName>@<marketplaceName>"}
            </InlineCode>
            . The published entry pins <InlineCode>sha</InlineCode> to{" "}
            <InlineCode>source.commit</InlineCode>, so this installs the
            endorsed commit whatever ref the approval names. With no record, no{" "}
            <InlineCode>publishedMarketplaces</InlineCode>, or no{" "}
            <InlineCode>source.commit</InlineCode>, offer nothing: never build
            an entry name yourself, since the plugin may have been left out of
            that file. Claude Code reads a plugin&apos;s MCP servers only from{" "}
            <InlineCode>.mcp.json</InlineCode> and from{" "}
            <InlineCode>mcpServers</InlineCode> in{" "}
            <InlineCode>.claude-plugin/plugin.json</InlineCode>, never from{" "}
            <InlineCode>mcp.json</InlineCode>, so when{" "}
            <InlineCode>containedMcpServers</InlineCode> isn&apos;t empty and{" "}
            <InlineCode>mcpConfigFiles</InlineCode> is, warn on each of these
            instructions, naming the servers: the plugin installs without them.
            A missing <InlineCode>mcpConfigFiles</InlineCode> is unknown, so
            don&apos;t warn.
          </li>
        </ul>
        <p className="mt-3 mb-3 leading-relaxed">
          A missing <InlineCode>isAgentPlugin</InlineCode> is unknown, not
          false, so it passes the Agent Plugin half of the rules that have one.
          The ref, host, commit, path and marketplace-file conditions still
          apply.
        </p>
        <p className="mt-3 mb-3 leading-relaxed">
          Where a rule gives a command for someone to paste into a shell, check
          the values that go into it first. <InlineCode>entryName</InlineCode>{" "}
          and <InlineCode>marketplaceName</InlineCode> are whatever the
          plugin&apos;s repository put in its marketplace file, and a{" "}
          <InlineCode>;</InlineCode> is valid in{" "}
          <InlineCode>source.url</InlineCode>. The website leaves the command
          out when one holds anything but letters, digits and{" "}
          <InlineCode>._~:/@+-</InlineCode>, or starts with punctuation other
          than <InlineCode>_</InlineCode>. The same goes for a{" "}
          <InlineCode>skillId</InlineCode>, which can end in a folder name from
          the source repository. A client that runs the command itself, passing
          each value as its own argument without a shell, doesn&apos;t need
          this.
        </p>
        <p className="mt-3 mb-3 leading-relaxed">
          A client that runs on the user&apos;s machine can do better than the
          website for two of these tools, for the same plugins (an Agent Plugin,
          or a missing verdict) and always at{" "}
          <InlineCode>source.commit</InlineCode>, whatever ref the approval
          names:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li>
            Kiro: fetch the plugin&apos;s folder at{" "}
            <InlineCode>source.commit</InlineCode>, without{" "}
            <InlineCode>.git</InlineCode>, with the user&apos;s own{" "}
            <InlineCode>git</InlineCode>, from any host, and run{" "}
            <InlineCode>{"kiro-cli powers install <folder>"}</InlineCode>. It
            needs <InlineCode>kiro-cli</InlineCode> 3.0.0 or later; older
            versions&apos; chat ignores powers installed this way. Kiro keeps
            its own copy, so delete the folder afterwards. Installing again
            replaces the power, which is how to move it to a new approval. Fall
            back to the <strong>Import power from GitHub</strong> step above
            when <InlineCode>kiro-cli</InlineCode> can&apos;t run.
          </li>
          <li>
            VS Code: keep the plugin&apos;s folder at{" "}
            <InlineCode>source.commit</InlineCode> in a directory you own, keyed
            by <InlineCode>pluginId</InlineCode> and commit, and add it as{" "}
            <InlineCode>{'"<folder>": true'}</InlineCode> to{" "}
            <InlineCode>chat.pluginLocations</InlineCode> in the user{" "}
            <InlineCode>settings.json</InlineCode> of the default profile; other
            profiles don&apos;t load it. It needs VS Code 1.115.0 or later, and
            works for any host, path or ref, since nothing reads a marketplace
            file. Keep the folder: VS Code loads the plugin from it. After a new
            approval, add the new commit&apos;s folder and remove the entries
            for the plugin&apos;s other commits, so only one loads, and leave
            entries you didn&apos;t write alone. Don&apos;t write VS Code&apos;s
            internal plugin storage, whose format changes between releases.
          </li>
        </ul>
        <p className="mt-3 mb-3 leading-relaxed">
          <InlineCode>marketplaceFiles</InlineCode> lists the known marketplace
          files present in the plugin&apos;s repository at{" "}
          <InlineCode>source.commit</InlineCode>, one{" "}
          <InlineCode>
            {"{ path, marketplaceName, pluginRoot, entryName }"}
          </InlineCode>{" "}
          each, in no tool&apos;s order. The paths scanned are the four above
          plus <InlineCode>marketplace.json</InlineCode>,{" "}
          <InlineCode>.plugin/marketplace.json</InlineCode> and{" "}
          <InlineCode>.github/plugin/marketplace.json</InlineCode>; a file that
          isn&apos;t there has no record.{" "}
          <InlineCode>marketplaceName</InlineCode> is the file&apos;s own{" "}
          <InlineCode>name</InlineCode>. <InlineCode>pluginRoot</InlineCode> is
          the file&apos;s <InlineCode>metadata.pluginRoot</InlineCode> as
          written, present only when the file sets one; tools disagree about it,
          since Claude Code prepends it to a bare name, VS Code to every string
          source, and Codex doesn&apos;t read it.{" "}
          <InlineCode>entryName</InlineCode> is set only when the file has an
          entry whose source is a path in the repository (a bare string or a{" "}
          <InlineCode>local</InlineCode> source) resolving to the plugin&apos;s{" "}
          <InlineCode>source.path</InlineCode>, against the repository root and
          never against <InlineCode>pluginRoot</InlineCode>; an entry sourced
          from a git URL doesn&apos;t count, since it says nothing about{" "}
          <InlineCode>source.commit</InlineCode>. A file that can&apos;t be
          parsed has a record with neither name. These are facts about files,
          not tools: which tool reads which file, and which one first, is yours
          to apply. A missing <InlineCode>marketplaceFiles</InlineCode> means
          unknown.
        </p>
        <p className="mt-3 mb-3 leading-relaxed">
          <InlineCode>mcpConfigFiles</InlineCode> lists which of{" "}
          <InlineCode>.mcp.json</InlineCode>, and{" "}
          <InlineCode>.claude-plugin/plugin.json</InlineCode> when it declares{" "}
          <InlineCode>mcpServers</InlineCode>, the plugin directory has at{" "}
          <InlineCode>source.commit</InlineCode>, relative to the plugin. Empty
          means neither; missing means unknown.
        </p>
        <InfoCallout>
          <strong>Install the plugin whole.</strong> Download the plugin
          directory at <code>source.commit</code>, verify it against{" "}
          <code>contentHash</code> as for a skill, and place it in a root of
          your choosing, keyed by <code>pluginId</code>, and load its skills and
          MCP servers from inside that root. Do not extract components into your
          shared skills directory or merge its servers into your global MCP
          configuration.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          The plugin root is a boundary that agent-plugins.org builds on: files
          must resolve inside it, <InlineCode>PLUGIN_ROOT</InlineCode> and{" "}
          <InlineCode>PLUGIN_DATA</InlineCode> are defined relative to it,{" "}
          <InlineCode>./</InlineCode> commands resolve against it, and failure
          isolation is expressed per plugin, per component type, and per entry.
          A decomposed plugin can no longer find its own files.
        </p>
        <p className="mb-3 leading-relaxed">
          Keeping plugins whole also means plugins and standalone artifacts
          coexist. The same skill can appear twice in a client, once on its own
          and once inside a plugin, with different approvals and different
          content. That is not a duplicate to merge, and merging them would
          assert an equivalence the registry never published.
        </p>
        <h3 className="font-semibold mt-5 mb-2">Where the registry stops</h3>
        <p className="mb-3 leading-relaxed">
          The registry answers which plugin, approved by whom, from where, and
          whether it is current. Loading and running it is defined by
          agent-plugins.org, which leaves installation sources, registries,
          enablement, update experience, and trust policy to clients. That is
          the registry's half. The handoff is the verified plugin root on disk.
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <InlineCode>containedSkills</InlineCode> and{" "}
            <InlineCode>containedMcpServers</InlineCode> are what consolidation
            read from the plugin at the time it ran. Use them to tell the user
            what they are about to install. Discover components yourself from
            the plugin root, and let the root win if the two disagree.
          </li>
          <li className="leading-relaxed">
            <InlineCode>containedMcpServers</InlineCode> gives only a name and a
            transport, and the transport is empty when the entry declares no{" "}
            <InlineCode>type</InlineCode>.{" "}
            <InlineCode>usesPluginData: true</InlineCode> marks a server whose
            config references <InlineCode>{"${PLUGIN_DATA}"}</InlineCode>, which
            not every tool expands; a missing field in an older feed means
            unknown. The feed cannot tell you how to run anything.
          </li>
          <li className="leading-relaxed">
            Approval attaches to the plugin as a whole. No contained MCP server
            is approved independently, and since a plugin's MCP servers can run
            arbitrary local commands, say so before installing.
          </li>
        </ul>
      </DocsSection>

      <DocsSection id="a2a-agents">
        <p className="mb-3 leading-relaxed">
          An A2A agent's <InlineCode>source.url</InlineCode> points directly at
          its Agent Card, a single JSON file describing a remote agent — not a
          repository or a directory, and there is no{" "}
          <InlineCode>source.path</InlineCode>. <InlineCode>name</InlineCode>{" "}
          and <InlineCode>description</InlineCode> come from the card itself.
        </p>
        <InfoCallout>
          <strong>
            <InlineCode>contentHash</InlineCode> for agents covers the card's
            JSON text as fetched, not a directory.
          </strong>{" "}
          Recompute it as a SHA-256 of the raw response body and take the first
          12 hex characters — the same digest format as skills and plugins, but
          over one file instead of a walked tree. The{" "}
          <a href="#content-hash" className="text-primary hover:underline">
            Content hash
          </a>{" "}
          section below has the exact algorithm for skills and plugins; agents
          skip the walk and hash straight from the fetch.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          There is no plugin-root or skill-folder equivalent to download.
          Install means resolving the card from{" "}
          <InlineCode>source.url</InlineCode>, using it to reach the remote
          agent per the{" "}
          <a
            href="https://a2a-protocol.org"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            A2A protocol
          </a>
          , and registering that reference in your tool.{" "}
          <InlineCode>installConfigs[].config</InlineCode> carries whatever else
          your tool needs to do that — for a container-delivered agent, for
          example, an image, tag, port, or environment.
        </p>
        <p className="mb-3 leading-relaxed">
          Approval still attaches to the agent as a whole, the same as for
          plugins: there is nothing smaller inside an Agent Card to approve
          independently.
        </p>
      </DocsSection>

      <DocsSection id="sandbox-extensions">
        <p className="mb-3 leading-relaxed">
          A sandbox extension configures an agent sandbox: the container an
          agent runs inside, or a capability layered into one. Two lists carry
          them, and they are separate because their install verbs differ, not
          because their shapes do — <InlineCode>sandboxTools</InlineCode> holds{" "}
          <InlineCode>kind: sandbox</InlineCode> tool extensions (a runnable
          agent, with its entrypoint, network policy and credentials) and{" "}
          <InlineCode>sandboxFeatures</InlineCode> holds{" "}
          <InlineCode>kind: mixin</InlineCode> feature extensions (a capability
          such as a CLI or a language toolchain).
        </p>
        <InfoCallout>
          <strong>
            An extension is code that runs as root at container build and start
            time.
          </strong>{" "}
          It can install packages, run install and startup scripts, widen the
          sandbox's network allowlist, declare credentials it may hold, seed
          files into the user's project, and turn off the agent's own approval
          prompts. Say what it can do before installing one.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          The registry does not publish those capabilities today, and a
          description is not a substitute for them. Derive them from the
          extension's own <InlineCode>spec.yaml</InlineCode> once you have the
          directory, or defer to a host that does — the Enclave CLI prints a
          capability summary from the staged content before it writes anything.
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <InlineCode>source.path</InlineCode> points at the extension's own
            directory inside the repository. Its last segment equals{" "}
            <InlineCode>extensionName</InlineCode>, and both equal the{" "}
            <InlineCode>name</InlineCode> in the spec: the registry publishes
            nothing where those disagree.
          </li>
          <li className="leading-relaxed">
            <InlineCode>extensionName</InlineCode> is the identity, the way a
            skill's frontmatter name is. Two extensions of the same kind with
            the same name collide no matter which directories they occupy.
          </li>
          <li className="leading-relaxed">
            <InlineCode>name</InlineCode> is a display title from the spec's{" "}
            <InlineCode>displayName</InlineCode>. Do not address an extension by
            it.
          </li>
          <li className="leading-relaxed">
            An approval's <InlineCode>installConfigs</InlineCode> only name the
            tools that run the extension: each is{" "}
            <InlineCode>{'{ "tool": "<tool-id>" }'}</InlineCode>, with no{" "}
            <InlineCode>installUrl</InlineCode> or{" "}
            <InlineCode>config</InlineCode>. An extension appears in{" "}
            <InlineCode>tools/&lt;tool-id&gt;.json</InlineCode> when an approval
            names that tool, and an approval naming none leaves it in{" "}
            <InlineCode>orgs/&lt;org-id&gt;.json</InlineCode> only.
          </li>
          <li className="leading-relaxed">
            The registry publishes only extensions found at{" "}
            <InlineCode>tools/&lt;name&gt;/</InlineCode> and{" "}
            <InlineCode>features/&lt;name&gt;/</InlineCode> in a repository
            root. A host may accept other layouts; an approval here never covers
            one.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          Install means downloading <InlineCode>source.path</InlineCode> from{" "}
          <InlineCode>source.url</InlineCode> at{" "}
          <InlineCode>source.commit</InlineCode>, verifying it against{" "}
          <InlineCode>contentHash</InlineCode> as you would a skill, and placing
          it where your sandbox host keeps extensions.{" "}
          <InlineCode>source.ref</InlineCode>, where set, is the revision the
          organization approved. With no <InlineCode>source.ref</InlineCode>,
          the default branch is what was approved and what a later update will
          follow.
        </p>
        <h3
          id="docker-sandbox-kits"
          className="font-semibold mt-5 mb-2 scroll-mt-24"
        >
          Docker Sandbox Kits
        </h3>
        <p className="mb-3 leading-relaxed">
          An entry with <InlineCode>format: "docker-kit-v3"</InlineCode> is a
          Docker Sandbox Kit (spec v3) approved by its published image instead
          of a git repository. An entry without <InlineCode>format</InlineCode>{" "}
          is an Enclave extension, and everything above applies to it. Read{" "}
          <InlineCode>format</InlineCode> before <InlineCode>source</InlineCode>
          : the two sources have different fields. Skip an entry whose{" "}
          <InlineCode>format</InlineCode> you don't recognise rather than
          reading it as Enclave.
        </p>
        <CodeBlock>{`{
  "sandboxExtensionId": "io.docker/sbx/claude-sessions",
  "format": "docker-kit-v3",
  "kind": "mixin",
  "name": "Claude host sessions",
  "extensionName": "claude-sessions",
  "description": "Retain Claude session state on the host across sandbox removal",
  "version": "1.1.1",
  "requires": ["claude"],
  "source": {
    "image": "docker.io/sbx/claude-sessions",
    "tag": "latest",
    "digest": "sha256:ff30c101283d060ac296846657651019dfe62a7c8574ea64dd2a883247484b7c",
    "pinned": false
  },
  "contentHash": "sha256:ff30c101283d060ac296846657651019dfe62a7c8574ea64dd2a883247484b7c",
  "latestHash": "sha256:ff30c101283d060ac296846657651019dfe62a7c8574ea64dd2a883247484b7c",
  "approvals": [
    {
      "organizationId": "example-org",
      "date": "2026-12-07",
      "configHash": "3b8e0f1c6a2d",
      "installConfigs": [{ "tool": "docker-sandboxes" }]
    }
  ]
}`}</CodeBlock>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <InlineCode>kind</InlineCode> is <InlineCode>workload</InlineCode>{" "}
            (a kit that runs on its own as an agent sandbox, listed in{" "}
            <InlineCode>sandboxTools</InlineCode>) or{" "}
            <InlineCode>mixin</InlineCode> (one added to an agent, listed in{" "}
            <InlineCode>sandboxFeatures</InlineCode>). It,{" "}
            <InlineCode>name</InlineCode> (the descriptor's{" "}
            <InlineCode>displayName</InlineCode>, falling back to{" "}
            <InlineCode>extensionName</InlineCode>),{" "}
            <InlineCode>description</InlineCode>,{" "}
            <InlineCode>version</InlineCode> and{" "}
            <InlineCode>requires</InlineCode> all come from the kit's v3
            descriptor, which the image index carries in its{" "}
            <InlineCode>vnd.docker.sandbox.kit.descriptor</InlineCode>{" "}
            annotation.
          </li>
          <li className="leading-relaxed">
            <InlineCode>sandboxExtensionId</InlineCode> is the approval's own
            id: one approval covers one image.{" "}
            <InlineCode>extensionName</InlineCode> is the image repository's
            last segment.
          </li>
          <li className="leading-relaxed">
            <InlineCode>source.tag</InlineCode> is what the organization
            approved, and <InlineCode>source.digest</InlineCode> the image index
            digest it resolved to when consolidation ran. The approval follows
            the tag the way an Enclave approval can follow a branch, so{" "}
            <InlineCode>source.pinned</InlineCode> is always{" "}
            <InlineCode>false</InlineCode>, <InlineCode>latestHash</InlineCode>{" "}
            always equals <InlineCode>contentHash</InlineCode>, and there is no{" "}
            <InlineCode>source.commit</InlineCode> or{" "}
            <InlineCode>latestCommit</InlineCode>.
          </li>
          <li className="leading-relaxed">
            <InlineCode>contentHash</InlineCode> is that digest. Nothing about a
            kit is hashed by the registry's own algorithm.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          A kit is code that runs in the sandbox just as an Enclave extension
          is, so say what it can do before installing one. Its descriptor, in
          the index annotation, is where that is declared.
        </p>
        <p className="mb-3 leading-relaxed">
          Install means running the image by its digest,{" "}
          <InlineCode>&lt;source.image&gt;@&lt;source.digest&gt;</InlineCode>,
          never by the tag, which can have moved on to a build nobody approved.
          A digest is content-addressed, so the container runtime verifies the
          bytes against it as it pulls: there is no separate hash to check. With
          Docker's <InlineCode>sbx</InlineCode>:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            A workload:{" "}
            <InlineCode>
              sbx run docker.io/sbx/claude@sha256:&lt;digest&gt;
            </InlineCode>
            .
          </li>
          <li className="leading-relaxed">
            A mixin, added to an agent:{" "}
            <InlineCode>
              sbx run &lt;agent&gt; --kit
              docker.io/sbx/claude-sessions@sha256:&lt;digest&gt;
            </InlineCode>
            . When one of the kit's <InlineCode>requires</InlineCode> is exactly
            one of <InlineCode>sbx</InlineCode>'s built-in agents (claude,
            codex, copilot, cursor, devin, docker-agent, droid, kiro, opencode,
            shell), the first such one is the agent. A requirement with a
            version constraint (<InlineCode>glibc &gt;= 2.26</InlineCode>) or
            naming anything else is not. Without one, let the user pick the
            agent.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          <InlineCode>docker.io/</InlineCode> is in <InlineCode>sbx</InlineCode>
          's default <InlineCode>kit.allowedSources</InlineCode>, so no setup
          step comes first. An update is a new{" "}
          <InlineCode>contentHash</InlineCode>: the tag pointed to a new build
          when consolidation ran.
        </p>
      </DocsSection>

      <DocsSection id="disappearing-entries">
        <p className="mb-3 leading-relaxed">
          An installed artifact vanishing from the feed can mean an organization
          withdrew its approval, or that consolidation skipped the entry because
          its source was briefly unreachable, or that the organization
          retargeted the approval, or that an id was renamed. The data does not
          distinguish them.
        </p>
        <p className="mb-3 leading-relaxed">
          Surface it and act on nothing. Mark the artifact as no longer listed,
          and let the user keep it, dropping the registry link, or remove it.
        </p>
        <p className="mb-3 leading-relaxed">
          Removing artifacts automatically deletes working installations
          whenever a source repository has a bad morning. Skipping unreachable
          sources is normal consolidation behaviour, not an exception.
        </p>
      </DocsSection>

      <DocsSection id="staying-current">
        <p className="mb-3 leading-relaxed">
          An organization can revise an approval, either with a new config for
          an MCP server or with a source whose content moved on. Without update
          detection, users sit on whatever the registry said the day they
          installed.
        </p>
        <p className="mb-3 leading-relaxed">
          Compare a hash from the feed against the one you recorded at install:{" "}
          <InlineCode>approvals[].configHash</InlineCode> for MCP servers,{" "}
          <InlineCode>contentHash</InlineCode> for everything else. Different
          means an update is available. Refetch before checking, since a cached
          response cannot contain anything new.
        </p>
        <p className="mb-3 leading-relaxed">
          <InlineCode>version</InlineCode> is not an update signal. On an MCP
          approval it is informational: the MCP registry version the
          organization reviewed, present only when the approval gave one, and it
          doesn't pin what runs, since the server runs whatever its config
          starts. A plugin's is whatever its{" "}
          <InlineCode>plugin.json</InlineCode> declares at{" "}
          <InlineCode>source.commit</InlineCode>. A new version with an
          unchanged config gives the user nothing to apply, and a changed config
          under the same version is a real update that a version comparison
          misses. Show a plugin's version where it helps a user understand what
          they have, never present an MCP approval's as the version the user
          runs, and decide with the hash.
        </p>
        <p className="mb-3 leading-relaxed">
          An update replaces what the registry published and preserves what the
          user supplied: authentication tokens, enablement flags, environment
          entries the user added. When an update switches transport, drop the
          previous transport's fields rather than leaving both in place. For
          skills, plugins, and agents, updating is a clean replace, with the
          same hash verification as at install.
        </p>
        <p className="mb-3 leading-relaxed">
          Update only artifacts carrying your provenance marker. One the user
          placed by hand was never yours to replace.
        </p>
        <h3 className="font-semibold mt-5 mb-2">What the source ships now</h3>
        <p className="mb-3 leading-relaxed">
          Skills, plugins, and sandbox extensions carry two more fields next to{" "}
          <InlineCode>source.commit</InlineCode> and{" "}
          <InlineCode>contentHash</InlineCode>.{" "}
          <InlineCode>latestCommit</InlineCode> is the tip, when consolidation
          ran, of the branch the entry follows (the one{" "}
          <InlineCode>source.ref</InlineCode> names for a branch ref, the
          default branch otherwise), and <InlineCode>latestHash</InlineCode> is
          the content hash of the entry's own path at that commit, computed
          exactly as <InlineCode>contentHash</InlineCode> is. The first two say
          what was approved; these say what the source ships now.
        </p>
        <p className="mb-3 leading-relaxed">
          The approval is behind its source when{" "}
          <InlineCode>latestHash</InlineCode> differs from{" "}
          <InlineCode>contentHash</InlineCode>. Compare those two and nothing
          else:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <strong>Never compare commits.</strong> A repository holding twenty
            skills moves its default branch whenever any one of them changes, so{" "}
            <InlineCode>latestCommit</InlineCode> differs from{" "}
            <InlineCode>source.commit</InlineCode> on all twenty while only one
            of them changed.
          </li>
          <li className="leading-relaxed">
            <strong>Only a pinned approval can fall behind.</strong> One with no{" "}
            <InlineCode>source.ref</InlineCode>, or with a branch name, follows
            that branch, so its latest fields equal{" "}
            <InlineCode>source.commit</InlineCode> and{" "}
            <InlineCode>contentHash</InlineCode> by construction. A tag or a
            full commit SHA is a fixed point, and the default branch can move
            past it. Read <InlineCode>source.pinned</InlineCode> to tell them
            apart rather than guessing from the name, since{" "}
            <InlineCode>v1.2.0</InlineCode> can be a branch:{" "}
            <InlineCode>true</InlineCode> for a tag or full SHA,{" "}
            <InlineCode>false</InlineCode> for a branch or no ref. It is absent
            in feeds that predate it and when consolidation couldn't list the
            source's branches. Treat that as unknown, except that a full
            40-character SHA is always pinned.
          </li>
          <li className="leading-relaxed">
            <strong>A Docker Sandbox Kit is never behind.</strong> An entry with{" "}
            <InlineCode>format: "docker-kit-v3"</InlineCode> follows its image
            tag, which every run resolves again, so its{" "}
            <InlineCode>latestHash</InlineCode> always equals{" "}
            <InlineCode>contentHash</InlineCode> (the image index digest),{" "}
            <InlineCode>source.pinned</InlineCode> is{" "}
            <InlineCode>false</InlineCode>, and it has no commit fields. A new
            build behind the tag arrives as a new{" "}
            <InlineCode>contentHash</InlineCode>, which is an update like any
            other.
          </li>
          <li className="leading-relaxed">
            <strong>A marketplace's pin is the marketplace's.</strong> A plugin
            approval carrying <InlineCode>sourcedFrom</InlineCode> came from an
            organization approving a vendor's marketplace file, which
            consolidation reads again on every run. Its ref, and with it{" "}
            <InlineCode>source.pinned</InlineCode>, is whatever that marketplace
            lists now, and the vendor can move it to new content that nobody
            approved.
          </li>
          <li className="leading-relaxed">
            <strong>Absent means unknown.</strong> Both fields are missing when
            consolidation couldn't tell, because the source didn't answer or the
            default branch no longer has a valid artifact at that path. That is
            neither current nor behind, so claim nothing. In JavaScript,{" "}
            <InlineCode>undefined !== contentHash</InlineCode> is true, so a
            check that doesn't test for <InlineCode>latestHash</InlineCode>{" "}
            first reports every such entry as behind.
          </li>
          <li className="leading-relaxed">
            <strong>Different is not newer.</strong> A tag cut on a release
            branch can be ahead of the default branch or diverged from it. Say
            that the source ships something different now, not that a newer
            version exists.
          </li>
          <li className="leading-relaxed">
            <strong>
              A hash says that the content changed, not what it changed to.
            </strong>{" "}
            There is no version to name. "The source has changed since this was
            approved" is as far as it goes.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          State the approved revision and any change together: that the approval
          is at <InlineCode>v1.2.0</InlineCode>, say, and, when the hashes
          differ, that the source has changed since. Showing{" "}
          <InlineCode>latestCommit</InlineCode> beside{" "}
          <InlineCode>source.commit</InlineCode> hands the user the commit
          comparison above. Don't call the approval outdated or stale either: a
          pinned approval is still valid, and it is the newer content that
          nobody has reviewed. A plugin's <InlineCode>version</InlineCode>{" "}
          doesn't help. It is whatever <InlineCode>plugin.json</InlineCode>{" "}
          declares at <InlineCode>source.commit</InlineCode>, not a statement
          about <InlineCode>source.ref</InlineCode>, and a plugin approved at{" "}
          <InlineCode>2.6.0</InlineCode> can declare{" "}
          <InlineCode>1.0.0</InlineCode>.
        </p>
        <InfoCallout>
          <strong>
            This is for display and notification, never an update.
          </strong>{" "}
          Nothing at <code>latestCommit</code> has been approved, so never
          install from it and never verify a download against{" "}
          <code>latestHash</code>. Install at <code>source.commit</code> and
          verify against <code>contentHash</code> as always. Once you have the
          bytes, the hash you compute from them is the one that says what you
          got.
        </InfoCallout>
        <p className="mt-3 mb-3 leading-relaxed">
          Update detection doesn't change: an update is something newly
          approved, which arrives as a new <InlineCode>contentHash</InlineCode>.
          Show <InlineCode>generatedAt</InlineCode> wherever you show the latest
          fields, since a stored "latest" is only as current as the run that
          stored it.
        </p>
      </DocsSection>

      <DocsSection id="detecting-tampering">
        <p className="mb-3 leading-relaxed">
          Local content can change after installation. Recompute the content
          hash over the artifact directory and compare it against the hash in
          your provenance marker. Different means the local content has changed
          since install. This applies to skills, plugins, and sandbox
          extensions; MCP servers and agents have no local content to check — an
          agent's card lives at its source, not on disk.
        </p>
        <p className="mb-3 leading-relaxed">
          Offer to restore the artifact from its source, and leave it alone
          until the user asks. A local change is often deliberate, and a client
          that quietly reverts it destroys the user's work to satisfy a hash.
          Resolve drift before offering an update, since restoring already
          writes the current registry content and a single restore lands both.
        </p>
        <p className="mb-3 leading-relaxed">
          Recomputing reads every file and this check runs often, so cache the
          result against a signature built from the file paths, sizes, and
          modification times gathered while walking the directory.
        </p>
      </DocsSection>

      <DocsSection id="content-hash">
        <p className="mb-3 leading-relaxed">
          The hash published as <InlineCode>contentHash</InlineCode> for skills,
          plugins, and sandbox extensions. Reproduce it byte for byte or
          comparisons are meaningless. Consolidation computes it over the skill
          folder, the plugin directory, or the extension directory, checked out
          at the commit published next to it as{" "}
          <InlineCode>source.commit</InlineCode>, using the same algorithm for
          all three. Hash a tree fetched at any other commit and a mismatch
          tells you nothing.
        </p>
        <p className="mb-3 leading-relaxed">
          <InlineCode>latestHash</InlineCode> is the same algorithm over the
          same path, at <InlineCode>latestCommit</InlineCode>, which is what
          makes it comparable with <InlineCode>contentHash</InlineCode>. It
          describes what the source ships now rather than what was approved, so
          it is never what you verify an install against.
        </p>
        <ol className="mb-3 space-y-2 text-sm list-decimal pl-5">
          <li className="leading-relaxed">
            Walk the directory recursively. Skip every entry whose name begins
            with <InlineCode>.</InlineCode>, at every level. Skipping a
            directory skips everything under it.
          </li>
          <li className="leading-relaxed">
            For each remaining file, take its path relative to the directory
            root, with <InlineCode>/</InlineCode> as the separator regardless of
            platform.
          </li>
          <li className="leading-relaxed">
            Sort those relative paths in lexicographic byte order.
          </li>
          <li className="leading-relaxed">
            Create a SHA-256 hash. For each path in sorted order, feed the path
            as UTF-8 bytes, then the file's raw bytes. Nothing separates or
            delimits the two.
          </li>
          <li className="leading-relaxed">
            Take the hex digest and keep the first 12 characters.
          </li>
        </ol>
        <p className="mb-3 leading-relaxed">
          Name your provenance marker with a leading dot and the algorithm
          excludes it automatically. Written without one it changes the hash,
          and the artifact reads as tampered with the moment it is installed.
        </p>
        <p className="mb-3 leading-relaxed">
          Twelve hex characters is part of the format. A 48-bit prefix detects
          accidental change and is not a defence against a prepared collision.
        </p>
      </DocsSection>

      <DocsSection id="deep-links">
        <p className="mb-3 leading-relaxed">
          An organization declaring an install URL prefix in its{" "}
          <InlineCode>organization.json</InlineCode> causes consolidation to
          mint an <InlineCode>installUrl</InlineCode> for every approval
          targeting that tool. Handling these is optional, so ignore{" "}
          <InlineCode>installUrl</InlineCode> and everything else still works.
        </p>
        <CodeBlock>{`"installUrl": "example-tool://install-skill?id=io.github.anthropics/code-review"`}</CodeBlock>
        <p className="mb-3 leading-relaxed">
          A deep link arrives from a web page. It is untrusted input landing
          directly on an install path, so if you handle them:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <strong>Carry an identifier and nothing else.</strong> Resolve the
            source, name, hash, and approvals from the registry when you handle
            the link. Any field taken from URL parameters is a field an attacker
            chose.
          </li>
          <li className="leading-relaxed">
            <strong>Refuse ids your registry view does not list</strong>, and
            say which id you refused.
          </li>
          <li className="leading-relaxed">
            <strong>Confirm before installing.</strong> Show the source, and the
            approving organizations if you surface them at all. A deep link is
            the one entry point with no browsing context, so the confirmation is
            all the user has to go on.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          Declaring a prefix is a commitment: the registry mints URLs in that
          scheme for every approval targeting your tool and publishes them
          publicly. Ship the handler first.
        </p>
      </DocsSection>

      <DocsSection id="yours-to-decide">
        <p className="mb-3 leading-relaxed">
          The registry publishes data. What a client builds on top of it is the
          client's call, and the sketches below show what the data supports
          rather than prescribing an implementation.
        </p>
        <h3 className="font-semibold mt-5 mb-2">Organization filtering</h3>
        <p className="mb-3 leading-relaxed">
          A client that names approving organizations can go further and let the
          choice of organizations change what a user sees. Everything needed is
          already in the feed: <InlineCode>organizations.json</InlineCode> gives
          each organization an id, name, description, website, and colour, every
          approval carries an <InlineCode>organizationId</InlineCode>, and{" "}
          <InlineCode>viaTrust</InlineCode> names the organization whose
          judgment was delegated to. Some shapes this can take:
        </p>
        <ul className="mb-3 space-y-2 text-sm list-disc pl-5">
          <li className="leading-relaxed">
            <strong>Pinned in product configuration.</strong> A distribution
            ships an allowlist. Predictable, and the user cannot widen it.
          </li>
          <li className="leading-relaxed">
            <strong>Chosen by the user.</strong> Settings list the organizations
            present in the feed. Flexible, and it needs an answer for an
            artifact whose only approval comes from an organization the user
            later deselects while it is installed.
          </li>
          <li className="leading-relaxed">
            <strong>Ranking rather than filtering.</strong> Everything stays
            visible, and approvals from preferred organizations sort first. No
            empty-list state to design.
          </li>
          <li className="leading-relaxed">
            <strong>A threshold.</strong> Require more than one approval before
            an artifact is offered. Cheap, and it disadvantages artifacts that
            are simply new.
          </li>
        </ul>
        <p className="mb-3 leading-relaxed">
          The <InlineCode>inferred</InlineCode> flag is worth surfacing in any
          of these. It marks an organization pre-seeded from a public source
          rather than one participating in the registry directly, which is a
          different kind of approval than an organization filing its own.
        </p>
        <h3 className="font-semibold mt-5 mb-2">Auto-update policy</h3>
        <p className="mb-3 leading-relaxed">
          The registry tells you an update exists. Whether to apply it, whether
          to ask first, and whether that choice is global or per artifact are
          product decisions it has no opinion on.
        </p>
        <p className="mb-3 leading-relaxed">
          The one interaction worth knowing is with drift: an artifact whose
          local content has changed is a restore rather than an update, so it
          does not belong in whatever automatic path you build.
        </p>
        <h3 className="font-semibold mt-5 mb-2">Presentation</h3>
        <p className="mb-3 leading-relaxed">
          The registry has no opinion on how artifacts are browsed and searched,
          whether approval appears as a badge or a sentence, how a plugin's
          contained components are displayed, where installed artifacts are
          managed, or how updates are announced.
        </p>
      </DocsSection>

      <DocsSection id="checklist">
        <Checklist
          title="Core"
          idPrefix="core"
          items={[
            "Treat the base URL and tool id as product configuration, not user settings",
            "Keep a failed fetch distinct from an empty response, and change nothing on failure",
            "Ignore fields you do not recognise rather than rejecting the document",
            "Pick an install config by date descending, organizationId ascending",
            "Verify contentHash before installing anything that has one, and let the user override an explicit mismatch warning",
            "Download skills, plugins, and Enclave sandbox extensions at source.commit, so a hash mismatch means changed content rather than a newer commit",
            "Tell a Docker Sandbox Kit from an Enclave extension by format, and run a kit by source.digest, never by its tag",
            "Hand installation to another tool only if it can reach source.ref, and offer nothing rather than a command that drops it",
            "Record provenance for everything you install, and never overwrite what you did not",
            "Offer adoption when a local slot is already occupied",
            "Install plugins whole, keyed by pluginId, and load from inside the plugin root",
            'Read a missing isAgentPlugin as unknown, not as "not an Agent Plugin"',
            "Tell the user what a sandbox extension can do before installing it — it runs as root at build and start time",
            "Surface artifacts missing from the feed without removing them",
          ]}
        />
        <Checklist
          title="If you show approving organizations"
          idPrefix="orgs"
          items={[
            "Fetch organizations.json to resolve organizationId into a name",
            "Show every approving organization, not only the one whose config you used",
            "Attribute a viaTrust approval to its organizationId, noting the delegation",
          ]}
        />
        <Checklist
          title="If you implement updates"
          idPrefix="updates"
          items={[
            "Use configHash for MCP servers and contentHash for every other type",
            "Preserve user-supplied configuration across an update",
          ]}
        />
        <Checklist
          title="If you show whether an approval is current"
          idPrefix="current"
          items={[
            "Compare latestHash with contentHash, never latestCommit with source.commit",
            "Treat a missing latestHash as unknown rather than behind",
            "Tell a pin from a branch by source.pinned, not by the ref's name, and treat a missing one as unknown",
            "Word a difference without a direction, since the default branch can be behind a pinned tag",
            "State the approved revision and any change together, and never call a pinned approval outdated or stale",
            "Show generatedAt next to anything derived from the latest fields",
            "Never install from latestCommit or verify a download against latestHash",
          ]}
        />
        <Checklist
          title="If you implement deep links"
          idPrefix="deeplinks"
          items={[
            "Resolve everything from the registry by id, and install nothing from URL parameters",
            "Refuse ids absent from your registry view",
            "Confirm with the user, naming the source",
          ]}
        />
      </DocsSection>
    </div>
  );
}
