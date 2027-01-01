---
name: implement-registry-client
description: >
  Implement an AI Registry client in an agent, IDE, or development tool.
  Use when adding registry support for MCP servers, Agent Skills, Agent Plugins, A2A agents,
  or sandbox extensions, or when a tool needs to browse, install, update, or verify
  registry-approved artifacts.
---

# Implement an AI Registry client

A client reads the registry, shows users which artifacts their organizations endorsed, and installs them.

Implement any subset of the artifact types.

## What the registry vouches for

The registry records that a named organization **endorsed** an artifact on a date. That is the whole claim.

It does not test, audit, sandbox, or certify anything. Endorsement is per organization, not a registry-wide certification. A client can present its per-tool list as its own and never name another organization, or it can show the endorsement chain behind each artifact. Both are valid; the second gives the user something to evaluate.

An organization endorsing an artifact it wrote itself leaves the same record as one endorsing somebody else's, and the registry does not check who owns the source. **Do not read authorship into an endorsement**, or into an organization's source repository matching its name. The one place a publisher is named is `selfPublished` on an MCP endorsement, which is the organization's own claim rather than anything verified.

Six limits shape everything below:

- MCP servers are described by configuration, not by content. The registry publishes the command or URL to run. Nothing in the feed covers the server's code, and that code can change under a stable command at any time.
- Skills and plugins carry a content hash of their source as of the last consolidation run, which happens daily and whenever an organization pushes, and `source.commit`, the commit that run checked out and hashed. Both can also carry an optional `source.ref` (a git tag, branch, or full commit SHA) naming the revision the organization endorsed instead of the default branch. The ref says what was endorsed and the commit says what was hashed, so fetch `source.commit` to verify the hash. With no `source.ref`, the endorsement follows the default branch and `source.commit` moves with it on every run. `source.pinned` says whether the ref is a fixed point: `true` for a tag or a full commit SHA, `false` for a branch or no ref, and absent when consolidation couldn't tell. Each entry also carries `latestCommit` and `latestHash`, what the source ships at the same path now, whenever consolidation could find that out. They show when a pinned endorsement has fallen behind its source, and they are never something to install. See [what the source ships now](references/staying-current.md#what-the-source-ships-now).
- Agents carry a content hash too, but of a single fetched Agent Card JSON file, not a directory — there is no path to pin.
- Eclipse Enclave sandbox extensions, the entries without `format`, carry a content hash of their directory, a `source.commit`, and `latestCommit` and `latestHash`, all the same way. They can also name a revision: `source.ref` holds a git tag, branch, or full commit SHA when the organization endorsed one. A branch ref is still a moving target, so read `source.pinned` rather than treating the ref's presence as a pin. An entry with `format: "docker-kit-v3"` is a Docker Sandbox Kit endorsed by its published image: no git, no commit, and its `contentHash` is the image index's digest. See [Docker Sandbox Kits](#docker-sandbox-kits).
- Every endorsement on an entry named its `source`, so `source.pinned`, `contentHash`, and the latest fields describe what each of them endorsed. When organizations endorse one ID at different sources, one source is published: a direct endorsement's before one from a marketplace, then the earliest. The others are left out of the feed. An organization missing from an entry may have endorsed a different source.
- Withdrawing an endorsement removes the entry from the feed, but so does a source that was briefly unreachable when consolidation ran. Nothing in the data separates the two, so there is no revocation signal a client can act on. See [Disappearing entries](#disappearing-entries).

## The data

Base URL: `https://ai.open-vsx.org/api/v1/`

| Endpoint                                                                                                | What it gives you                                                                                                                                         |
| :------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools/<tool-id>.json`                                                                                  | Artifacts endorsed for your tool, with other tools' install configs stripped                                                                              |
| `orgs/<org-id>.json`                                                                                    | Artifacts endorsed by one organization, across every tool, full install configs kept                                                                      |
| `organizations.json`                                                                                    | Organization identity: name, description, website, colour                                                                                                 |
| `mcp.json`, `skills.json`, `plugins.json`, `agents.json`, `sandbox-tools.json`, `sandbox-features.json` | Every endorsed artifact of one type, across every tool, full install configs kept — each keyed by its type, e.g. `{ "generatedAt": "...", "mcp": [...] }` |
| `all.json`                                                                                              | Everything, unfiltered                                                                                                                                    |

`tools/<tool-id>.json` is all you need to browse and install. Add `organizations.json` if you want to name the endorsing organizations, since the per-tool view carries `organizationId` strings and nothing else about them.

Reach for `orgs/<org-id>.json` or the per-type files when your client's boundary is an organization or an artifact type rather than a tool — for example, an organization publishing its own curated allowlist, or a client that only ever handles one artifact type.

An organization-scoped feed exists whether or not that organization provides tools. An organization can endorse artifacts purely to publish what it allows, with no `tools` and no install configuration anywhere, so such a feed carries no `installConfigs` to act on. Decide how your client installs what it finds there.

Both keep every entry's `approvals` and `installConfigs` exactly as filed, unlike `tools/<tool-id>.json`. Filter `approvals` by `organizationId` and `installConfigs[].tool` yourself before installing, or treat these as browsing views like `all.json`.

Use `all.json` when your tool has no registered tool id yet. It carries every artifact any organization endorsed, including install configs aimed at other tools, so treat it as a browsing view rather than an install source.

### Base URL and tool id are product configuration

Both decide who the user trusts. Bind them in product code and keep them out of user-facing settings. A user who can point the tool at another registry can change their trust anchor without seeing that as the decision it is.

### Refreshing

Fetch on startup, cache in memory, and refetch when the user asks or before an update check. A fetch that fails leaves the previous state intact: **failure to reach the registry is not evidence that anything changed.** Keep an empty response and a failed request distinct, because they mean opposite things.

Every file carries `generatedAt`, an ISO 8601 timestamp of when the consolidation run that produced it started. Everything in the file was read from its source after that, so it dates the whole file. Show it next to anything you derive from `latestCommit` or `latestHash`.

## Core

Every artifact type follows the same five steps.

### 1. Read the entries you handle

Top-level keys are `organizations`, `tools`, `mcp`, `skills`, `plugins`, `agents`, `sandboxTools`, and `sandboxFeatures`, next to the `generatedAt` timestamp. New keys may appear, so ignore what you do not implement.

### 2. Resolve endorsements

Each entry carries an `approvals` array, one element per endorsing organization:

```json
{
  "serverId": "io.github.ChromeDevTools/chrome-devtools-mcp",
  "name": "Chrome DevTools",
  "description": "Debug and inspect pages in Chrome.",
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
}
```

Keep every `organizationId`. Pick one `installConfig` to install from by sorting on `date` descending, with `organizationId` ascending as the tie-break, so two clients given the same feed reach the same result.

`viaTrust` on an approval means the organization endorsed it by trusting another organization rather than by filing its own approval. Attribute it to the organization named in `organizationId`, and mention the delegation if you show approval detail.

### 3. Decide how much of the endorsement chain to show

Presence in your per-tool view already means endorsed for your tool, so a list with no organization names is a legitimate client. If you do show them, show all of them rather than only the one whose config you picked, since several organizations endorsing the same artifact is a signal that disappears when it collapses to one name.

### 4. Install

See the per-type sections below for what installing means.

### 5. Record provenance

Write a marker alongside every artifact you install, recording at minimum the registry id it came from and the hash you recorded at install time.

**You must be able to tell an artifact you installed from one the user placed there, and never overwrite the latter.** Adoption of pre-existing artifacts, update detection, drift detection, and safe uninstall all depend on it. It cannot be added retroactively, because after the fact there is no way to tell which artifacts were yours.

When the local slot is already occupied by something you did not install, offer to adopt it. Write your provenance marker without touching its content, rather than replacing it.

## MCP servers

The registry publishes configuration. Install means writing that configuration wherever your tool keeps MCP server definitions.

```json
"config": {
  "servers": {
    "chrome-devtools": { "command": "npx", "args": ["-y", "chrome-devtools-mcp@latest"] }
  }
}
```

- The key inside `servers` is the local name, chosen by the organization that filed the approval. Use it as the artifact's local identity. It can collide with a server the user configured by hand, which is what the adoption path in step 5 is for.
- `config.servers` may hold more than one entry. Install all of them or install none. Picking one silently gives the user a partial server set with no indication anything is missing.
- `installConfigs[].instructions`, when present, is setup text for the person installing: what to put in place of a `<name>` placeholder in the config, and what a `${VAR}` reference must hold. Show it with the config, since the config may not work until those values are filled in. On an entry derived from an organization's generic config, it is that config's `notes`.
- An install config is derived from an organization's generic config by its tool's transform in core. The tools with one today are Theia (`theia-ide`, `theia-ide-next`) and Kiro (`kiro`). Each handles a `${VAR}` reference the way its tool needs: Kiro's keeps `${VAR}` as written, since Kiro resolves it, and Theia's puts a `<VAR>` placeholder in its place.
- `approvals[].genericConfig`, when present, is the organization's tool-agnostic connection info as filed. If you build your own config from it, its `notes` is the same kind of text as `instructions`, not connection info, so leave it out of what you write.
- Store a server you build from `genericConfig` under its `serverKey`, which is also the key every install config derived from it uses, so your client stores it under the same name as a client installing from one of those. `serverKey` is not connection info either, so leave it out of the config too. When it's absent, use the last segment of the `serverId`, unless that segment is exactly `mcp`, `server` or `mcp-server`. In that case, use the nearest dot-separated part of the namespace that isn't one of those, lowercased (`com.stripe/mcp` → `stripe`, `aws.api.us-east-1.ecs-mcp/server` → `ecs-mcp`). If every part is one of those, use the last segment after all.
- `mcpRegistryVerified` means the server is listed in the Anthropic MCP registry and its latest version isn't deleted there. It says nothing about the server's behaviour or safety.
- `mcpRegistry`, when present, is the registry's status of the latest version: `status` is `active`, `deprecated` or `deleted`, with the registry's `message` when it gives one. Show `deprecated` and `deleted` with the message before install. A deprecated server is still listed, and its publisher usually names a successor. A deleted one usually broke the registry's moderation policy, though renames and merges are deleted too, which the message then says. The approvals stand either way: they are each organization's decision, not the registry's. Absent means the server isn't in the registry, the registry gave a status the feed doesn't know, or the feed predates the field.
- `publisherClaimedBy` names an organization that claims to publish the server, not merely to endorse it. Show it distinctly from endorsement if you show it at all.
- Content hashing does not apply here. `configHash` covers the approval, and update detection uses it.
- `approvals[].version`, when present, is the MCP registry version the organization reviewed. It doesn't pin what runs, the config does, so never present it as the installed version.

## Agent Skills

The registry points at a skill's source; it does not host it. Install means downloading `source.path` from `source.url` at `source.commit` into wherever your tool keeps skills. `source.ref`, where set, is the revision the organization endorsed. With no `source.ref`, the default branch is what was endorsed and what a later update will follow.

```json
{
  "skillId": "io.github.anthropics/code-review",
  "name": "code-review",
  "description": "Review code changes for correctness.",
  "source": {
    "url": "https://github.com/anthropics/skills.git",
    "path": "skills/code-review",
    "commit": "3f9a1c07d2b84e6a5c1f0e9d8b7a6c5d4e3f2a1b"
  },
  "contentHash": "7c1e4b9d02af",
  "latestCommit": "3f9a1c07d2b84e6a5c1f0e9d8b7a6c5d4e3f2a1b",
  "latestHash": "7c1e4b9d02af",
  "approvals": [
    {
      "organizationId": "example-org",
      "date": "2026-06-01",
      "installConfigs": []
    }
  ]
}
```

**Verify what you downloaded against `contentHash` before installing.** Recompute the hash over the downloaded tree using the algorithm in [`references/content-hash.md`](references/content-hash.md) and compare.

Fetch at `source.commit`, not at the branch or tag it came from, and never at `latestCommit`. It is published on every skill and plugin, pinned or not, and a tree fetched there should match `contentHash` exactly, so a mismatch at that commit is never upstream drift: the source is serving something other than what was hashed, or your hash implementation disagrees with the reference. If the commit can't be fetched, because history was rewritten or the host won't serve a bare SHA, fall back to `source.ref` or the default branch, where a mismatch is expected for up to a day after an upstream commit on a branch, since consolidation runs daily.

If you hand the download to another tool, such as a CLI, rather than fetching yourself, that tool has to reach the endorsed revision. One that only clones the default branch installs something other than what was endorsed whenever `source.ref` is set, and a branch ref counts: the tool would clone the default branch, not the one named. So decide on the ref being present, not on whether it pins. Where the tool can't reach it, offer no install through it and say why, rather than a command that silently drops the ref. What you hand over does depend on whether it pins. For a pin, hand over `source.commit` rather than the tag, since a tag can be moved after it was hashed and a commit can't. A branch goes over by name, so the tool's own updates keep following it. As of this writing, the `skills` CLI (1.7.4) takes the path and a ref, a full commit SHA included, as `owner/repo/<path>#<ref>` for GitHub, as `https://gitlab.com/<repo>/-/tree/<ref>/<path>` for gitlab.com (a path needs a ref there, and one without a `/`), and only a ref, as `https://<host>/<repo>.git#<ref>`, for any other host. Pass the path: with `--skill <name>` alone it installs the first skill of that name anywhere in the repository. Pass `--full-depth` too, or it fetches some owners' files from skills.sh instead of cloning the source. It reads `github.com/` or `gitlab.com/` anywhere in its argument as the repository to install from, so offer nothing for a path or URL holding one past the host. The `plugins` CLI (1.3.4) takes no ref.

On a mismatch you can't explain that way, tell the user the source has changed since the organization endorsed it, name the organization and the date, and let them install anyway with an explicit choice. It's also what a compromised source looks like, and the user is the one who gets to weigh that.

Record the hash you computed, not the one from the feed. The recorded hash is the baseline for drift detection, and a baseline the local content never matched detects nothing.

A skill's identity is the `name` in its `SKILL.md` frontmatter, because that is what the agent runtime and the model address it by. Two skills with the same name collide no matter which directories they occupy.

## Plugins

A plugin is a directory holding a `plugin.json` manifest, optional `skills/<name>/SKILL.md` folders, and an optional `mcp.json`. `source.path` points at that directory; omit it and the plugin is at the repository root.

A plugin that conforms to the [Agent Plugins specification](https://agent-plugins.org) is an **Agent Plugin**. Not every plugin in the feed is one: conformance is not a condition of approval, and a plugin that doesn't conform stays in the registry with its approvals.

```json
{
  "pluginId": "io.github.gemini-cli-extensions/bigquery-data-analytics",
  "name": "BigQuery Data Analytics",
  "version": "1.2.0",
  "source": {
    "url": "https://github.com/gemini-cli-extensions/bigquery-data-analytics.git",
    "commit": "8c2e4f6a0b1d3c5e7f9a2b4c6d8e0f1a3b5c7d9e"
  },
  "contentHash": "5b8ad3f0e174",
  "latestCommit": "8c2e4f6a0b1d3c5e7f9a2b4c6d8e0f1a3b5c7d9e",
  "latestHash": "5b8ad3f0e174",
  "containedSkills": [
    {
      "name": "query-builder",
      "description": "Build SQL.",
      "path": "skills/query-builder"
    }
  ],
  "containedMcpServers": [{ "name": "bigquery", "transport": "stdio" }],
  "isAgentPlugin": true,
  "publishedMarketplaces": [
    {
      "orgId": "example-org",
      "marketplaceName": "ai-registry-example-org",
      "entryName": "io.github.gemini-cli-extensions.bigquery-data-analytics"
    }
  ],
  "marketplaceFiles": [
    {
      "path": ".agents/plugins/marketplace.json",
      "marketplaceName": "bigquery-data-analytics",
      "entryName": "bigquery-data-analytics"
    }
  ],
  "mcpConfigFiles": [".mcp.json"],
  "approvals": [
    {
      "organizationId": "example-org",
      "date": "2026-08-07",
      "installConfigs": []
    }
  ]
}
```

### Agent Plugin or not

`isAgentPlugin` is consolidation's verdict on whether the plugin conforms to the Agent Plugins specification, checked at `source.commit` against the specification versions the registry bundles. It is `true` only when every check passes:

- `plugin.json`, and `mcp.json` when present, name a known specification version in `$schema`. The registry never fetches the `$schema` URL, so a version it hasn't adopted yet counts as unknown, and an unknown version is not conformant.
- Both files match that version's schema. One violation doesn't count: an unknown top-level field in `plugin.json`, which the specification has clients report and ignore while still loading the plugin. An unknown field anywhere else does count.
- Every MCP server declares an explicit `type`.
- No MCP server is one the specification tells clients to skip, such as a `command` that is a shell command line, a `cwd` or `./` path leaving the plugin root, a non-HTTPS `url` to a host other than loopback, or an `mcp.json` targeting a different version than `plugin.json`.
- Every skill's `SKILL.md` frontmatter has a `name` and a `description`.

When it is `false`, `agentPluginIssues` lists why, one readable message per failed check. They are the messages the vendor saw during validation, so show them as they are rather than rewording them. The field is omitted when the plugin conforms.

**A missing `isAgentPlugin` means unknown, never `false`.** Feeds from before the verdict was published have neither field. Treat such a plugin as you would one you haven't checked: don't label it non-conforming, and don't show an empty issue list. If you want to show only Agent Plugins, keep only those with `isAgentPlugin === true`.

The verdict is about the specification, not about any one tool. Whether a given tool can install a plugin depends on that tool's own rules, which the feed doesn't publish.

If you hand a plugin to another tool rather than installing it yourself, the registry website applies these rules you can reuse:

- Offer the `plugins` CLI (`npx plugins add <source>`) only for a plugin that isn't an Agent Plugin, and only when the approval names no `source.ref`. The CLI clones the default branch with no way to target a ref, and an Agent Plugin has tools that install it at the endorsed commit instead. Say that it installs every plugin in the repository, not only this one: it takes a repository and can't select a plugin in it.
- Offer Kiro's **Import power from GitHub** only for an Agent Plugin on github.com, as the plugin's folder at `source.commit` (`https://github.com/<owner>/<repo>/tree/<commit>/<path>`). Kiro rejects any other host and won't load a `plugin.json` without `$schema`. With no `source.commit`, offer nothing.
- Offer Codex only for an Agent Plugin with a `source.commit`, and only when the first of `.agents/plugins/marketplace.json`, `.agents/plugins/api_marketplace.json`, `.claude-plugin/marketplace.json` and `.cursor-plugin/marketplace.json` that appears in `marketplaceFiles` has an `entryName`. Codex reads that first file and no other, so a listing in a later one doesn't count. The commands are `codex plugin marketplace add <source> --ref <commit>`, then `codex plugin add <entryName>@<marketplaceName>`, where `<source>` is `owner/repo` on github.com and the git URL anywhere else. `--ref` pins the marketplace file, and the repository-relative entry inside it with it, so this installs the endorsed commit whatever ref the approval names.
- Offer VS Code (GitHub Copilot) only for an Agent Plugin on github.com, in one of two forms. VS Code also reads a plugin that isn't one, but the registry backs the specification, so for such a plugin it offers only Claude Code and the `plugins` CLI. When the first of `marketplace.json`, `.plugin/marketplace.json`, `.github/plugin/marketplace.json` and `.claude-plugin/marketplace.json` that appears in `marketplaceFiles` has an `entryName`, run **Chat: Add Marketplace** with `owner/repo#<source.commit>`, then install `<entryName>` from it. That pins the marketplace and its repository-relative entries, so it installs the endorsed commit whatever ref the approval names; with no `source.commit`, offer nothing. When none of those four files appears in `marketplaceFiles`, and only for a plugin at the repository root (no `source.path`) whose approval names no `source.ref`, run **Chat: Install Plugin from Source** with `owner/repo`. If the first file is there but has no `entryName`, offer neither form: VS Code reads the repository as that marketplace, not as this plugin. Offer neither form either when that first file has a non-empty `pluginRoot`: VS Code resolves every entry's path under it, and `entryName` was matched without it, so the entry could be another plugin's. Never append `#<sha>` there: VS Code ignores it, installs the default branch, and still displays the `#<sha>`. In both forms, warn when a `containedMcpServers` item has `usesPluginData`, naming those servers, since VS Code doesn't expand `${PLUGIN_DATA}`.
- Offer Claude Code once per record in `publishedMarketplaces`, Agent Plugin or not: `claude plugin marketplace add <base>/api/v1/orgs/<orgId>/marketplace.json`, then `claude plugin install <entryName>@<marketplaceName>`. The published entry pins `sha` to `source.commit`, so this installs the endorsed commit whatever ref the approval names. With no record, no `publishedMarketplaces`, or no `source.commit`, offer nothing. Never build an entry name yourself: the plugin may have been left out of that file. Claude Code reads a plugin's MCP servers only from `.mcp.json` and from `mcpServers` in `.claude-plugin/plugin.json`, never from `mcp.json`, so when `containedMcpServers` isn't empty and `mcpConfigFiles` is, warn on each of these instructions, naming the servers: the plugin installs without them. A missing `mcpConfigFiles` is unknown, so don't warn.

A missing `isAgentPlugin` is unknown, not `false`, so it passes the Agent Plugin half of the rules that have one. The ref, host, commit, path and marketplace-file conditions still apply.

Where a rule gives a command for someone to paste into a shell, check the values that go into it first. `entryName` and `marketplaceName` are whatever the plugin's repository put in its marketplace file, and a `;` is valid in `source.url`. The website leaves the command out when one holds anything but letters, digits and `._~:/@+-`, or starts with punctuation other than `_`. The same goes for a `skillId`, which can end in a folder name from the source repository. A client that runs the command itself, passing each value as its own argument without a shell, doesn't need this.

A client that runs on the user's machine can do better than the website for two of these tools, for the same plugins (an Agent Plugin, or a missing verdict) and always at `source.commit`, whatever ref the approval names:

- Kiro: fetch the plugin's folder at `source.commit`, without `.git`, with the user's own `git`, from any host, and run `kiro-cli powers install <folder>`. It needs `kiro-cli` 3.0.0 or later; older versions' chat ignores powers installed this way. Kiro keeps its own copy, so delete the folder afterwards. Installing again replaces the power, which is how to move it to a new approval. Fall back to the **Import power from GitHub** step above when `kiro-cli` can't run.
- VS Code: keep the plugin's folder at `source.commit` in a directory you own, keyed by `pluginId` and commit, and add it as `"<folder>": true` to `chat.pluginLocations` in the user `settings.json` of the default profile; other profiles don't load it. It needs VS Code 1.115.0 or later, and works for any host, path or ref, since nothing reads a marketplace file. Keep the folder: VS Code loads the plugin from it. After a new approval, add the new commit's folder and remove the entries for the plugin's other commits, so only one loads, and leave entries you didn't write alone. Don't write VS Code's internal plugin storage, whose format changes between releases.

### Marketplace files in the plugin's repository

`marketplaceFiles` lists the known marketplace files present in the plugin's repository at `source.commit`, one `{ path, marketplaceName, pluginRoot, entryName }` each, in no tool's order. The paths scanned are `.agents/plugins/marketplace.json`, `.agents/plugins/api_marketplace.json`, `.claude-plugin/marketplace.json`, `.cursor-plugin/marketplace.json`, `marketplace.json`, `.plugin/marketplace.json` and `.github/plugin/marketplace.json`. A file that isn't there has no record.

- `marketplaceName` is the file's own `name`.
- `pluginRoot` is the file's `metadata.pluginRoot` as written, present only when the file sets one. Tools disagree about it: Claude Code prepends it to a bare name, VS Code to every string source, and Codex doesn't read it.
- `entryName` is set only when the file has an entry whose source is a path in the repository (a bare string or a `local` source) resolving to the plugin's `source.path`. The path is resolved against the repository root, never against `pluginRoot`. An entry sourced from a git URL doesn't count, since the tool fetches that itself and it says nothing about `source.commit`.
- A file that can't be parsed has a record with neither name.

These are facts about files, not tools. Which tool reads which file, and which one first, is yours to apply, as the Codex rule above does. A missing `marketplaceFiles` means unknown.

`mcpConfigFiles` lists which of `.mcp.json`, and `.claude-plugin/plugin.json` when it declares `mcpServers`, the plugin directory has at `source.commit`, relative to the plugin. Empty means neither; missing means unknown.

### Install the plugin whole

Download the plugin directory into a root of your choosing, keyed by `pluginId`, and load its skills and MCP servers from inside that root. Do not extract components into your shared skills directory or merge its servers into your global MCP configuration.

The plugin root is a boundary that agent-plugins.org builds on. Files must resolve inside it, `PLUGIN_ROOT` and `PLUGIN_DATA` are defined relative to it, `./` commands resolve against it, and failure isolation is expressed per plugin, per component type, and per entry. A decomposed plugin can no longer find its own files.

Keeping plugins whole also means plugins and standalone artifacts coexist. The same skill can appear twice in a client, once on its own and once inside a plugin, with different endorsements and different content. That is not a duplicate to merge, and merging them would assert an equivalence the registry never published.

Download at `source.commit` and verify `contentHash` over the plugin directory exactly as for skills, using the same algorithm.

### Where the registry stops

The registry answers which plugin, endorsed by whom, from where, and whether it is current. Loading and running it is defined by agent-plugins.org, which deliberately leaves installation sources, registries, enablement, update experience, and trust policy to clients. That is the registry's half.

The handoff is the verified plugin root on disk. From there, follow [Implement an Agent Plugins client](https://agent-plugins.org).

Two facts about the feed belong on this side of the line:

- `containedSkills` and `containedMcpServers` are what consolidation read from the plugin at the time it ran. Use them to tell the user what they are about to install. Discover components yourself from the plugin root, and let the root win if the two disagree.
- `containedMcpServers` gives only `name` and `transport`, and `transport` is empty when the entry declares no `type`. `usesPluginData: true` marks a server whose config references `${PLUGIN_DATA}`, which not every tool expands; a missing field in an older feed means unknown. The feed cannot tell you how to run anything.

Endorsement attaches to the plugin as a whole. No contained MCP server is endorsed independently, and since a plugin's MCP servers can run arbitrary local commands, say so before installing.

## Agents

An A2A agent's `source.url` points directly at its Agent Card, a single JSON file describing a remote agent — not a repository or a directory, and there is no `source.path`. `name` and `description` come from the card itself.

```json
{
  "agentId": "eu.mosaico-project/ip-solution-agent",
  "name": "IP Solution Agent",
  "description": "Answers questions about IP licensing.",
  "source": {
    "url": "https://example.com/agents/ip-solution/agent_card.json"
  },
  "contentHash": "4d881ac8a3bd",
  "approvals": [
    {
      "organizationId": "example-org",
      "date": "2026-08-01",
      "installConfigs": []
    }
  ]
}
```

**`contentHash` covers the card's JSON text as fetched, not a directory.** Recompute it as a SHA-256 of the raw response body and take the first 12 hex characters — the same digest format [content hash](references/content-hash.md) documents for skills and plugins, but over one file instead of a walked tree.

There is no plugin-root or skill-folder equivalent to download. Install means resolving the card from `source.url`, using it to reach the remote agent per the [A2A protocol](https://a2a-protocol.org), and registering that reference in your tool. `installConfigs[].config` carries whatever else your tool needs to do that — for a container-delivered agent, for example, an image, tag, port, or environment.

Endorsement attaches to the agent as a whole, the same as for plugins: there is nothing smaller inside an Agent Card to endorse independently.

## Sandbox extensions

A sandbox extension configures an agent sandbox: the container an agent runs inside, or a capability layered into one. Two lists carry them, separated by their install verb rather than by their shape — `sandboxTools` holds `kind: sandbox` **tool extensions** (a runnable agent, with its entrypoint, network policy and credentials) and `sandboxFeatures` holds `kind: mixin` **feature extensions** (a capability such as a CLI or a language toolchain).

```json
{
  "sandboxExtensionId": "io.github.eclipse-enclave/enclave-extensions/tools/openclaw",
  "kind": "sandbox",
  "name": "OpenClaw",
  "extensionName": "openclaw",
  "description": "OpenClaw personal assistant.",
  "source": {
    "url": "https://github.com/eclipse-enclave/enclave-extensions.git",
    "path": "tools/openclaw",
    "ref": "v1.2.0",
    "commit": "b7d9f1a3c5e7092b4d6f8a0c2e4f6a8b0d2c4e6f"
  },
  "contentHash": "9f2c1ba7d340",
  "latestCommit": "e4a6c8b0d2f4061a3c5e7b9d1f3a5c7e9b1d3f50",
  "latestHash": "9f2c1ba7d340",
  "approvals": [
    {
      "organizationId": "example-org",
      "date": "2026-09-09",
      "installConfigs": [{ "tool": "example-sandbox-host" }]
    }
  ]
}
```

Here the default branch has moved past `v1.2.0`, but not in this extension's directory: `latestCommit` differs, `latestHash` still matches, and the endorsement is current.

**An extension is code that runs as root at container build and start time.** It can install packages, run install and startup scripts, widen the sandbox's network allowlist, declare credentials it may hold, seed files into the user's project directory, and turn off the agent's own approval prompts. Say what it can do before installing one.

The registry does not publish those capabilities today, and the description is not a substitute for them. Derive them from the extension's own `spec.yaml` once you have the directory, or defer to a host that does — the Enclave CLI prints a capability summary from the staged content before it writes anything.

- `source.path` points at the extension's own directory inside the repository. Its last segment equals `extensionName`, and both equal the `name` in the spec: the registry publishes nothing where those disagree.
- `extensionName` is the identity, the way a skill's frontmatter name is. Two extensions of the same kind with the same name collide no matter which directories they occupy.
- `name` is a display title, taken from the spec's `displayName`. Do not address an extension by it.
- An approval's `installConfigs` only name the tools that run the extension: each is `{ "tool": "<tool-id>" }`, with no `installUrl` or `config`. An extension appears in `tools/<tool-id>.json` when an approval names that tool, and an approval naming none leaves it in `orgs/<org-id>.json` only.
- The registry publishes only extensions found at `tools/<name>/` and `features/<name>/` in a repository root. A host may accept other layouts; an endorsement here never covers one.

Install means downloading `source.path` from `source.url` at `source.commit`, verifying it against `contentHash` exactly as for a skill, and placing it where your sandbox host keeps extensions. `source.ref`, where set, is the revision the organization endorsed. With no `source.ref`, the default branch is what was endorsed and what a later update will follow.

### Docker Sandbox Kits

An entry with `format: "docker-kit-v3"` is a Docker Sandbox Kit (spec v3) endorsed by its published image instead of a git repository. An entry without `format` is an Enclave extension, and everything above applies to it. Read `format` before `source`: the two sources have different fields. Skip an entry whose `format` you don't recognise rather than reading it as Enclave.

```json
{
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
}
```

- `kind` is `workload` (a kit that runs on its own as an agent sandbox, listed in `sandboxTools`) or `mixin` (one added to an agent, listed in `sandboxFeatures`). It, `name` (the descriptor's `displayName`, falling back to `extensionName`), `description`, `version` and `requires` all come from the kit's v3 descriptor, which the image index carries in its `vnd.docker.sandbox.kit.descriptor` annotation.
- `sandboxExtensionId` is the endorsement's own id: one endorsement covers one image. `extensionName` is the image repository's last segment.
- `source.tag` is what the organization endorsed, and `source.digest` the image index digest it resolved to when consolidation ran. The endorsement follows the tag the way an Enclave endorsement can follow a branch, so `source.pinned` is always `false`, `latestHash` always equals `contentHash`, and there is no `source.commit` or `latestCommit`.
- `contentHash` is that digest. Nothing about a kit is hashed by the registry's own algorithm.

A kit is code that runs in the sandbox just as an Enclave extension is, so say what it can do before installing one. Its descriptor, in the index annotation, is where that is declared.

Install means running the image by its digest, `<source.image>@<source.digest>`, never by the tag, which can have moved on to a build nobody endorsed. A digest is content-addressed, so the container runtime verifies the bytes against it as it pulls: there is no separate hash to check. With Docker's `sbx`:

- A workload: `sbx run docker.io/sbx/claude@sha256:<digest>`.
- A mixin, added to an agent: `sbx run <agent> --kit docker.io/sbx/claude-sessions@sha256:<digest>`. When one of the kit's `requires` is exactly one of `sbx`'s built-in agents (claude, codex, copilot, cursor, devin, docker-agent, droid, kiro, opencode, shell), the first such one is the agent. A requirement with a version constraint (`glibc >= 2.26`) or naming anything else is not. Without one, let the user pick the agent.

`docker.io/` is in `sbx`'s default `kit.allowedSources`, so no setup step comes first. An update is a new `contentHash`: the tag pointed to a new build when consolidation ran.

## Disappearing entries

An installed artifact vanishing from the feed can mean an organization withdrew its endorsement. It can also mean consolidation skipped the entry because its source was briefly unreachable, or the organization retargeted the endorsement, or an id was renamed. The data does not distinguish them.

Surface it and act on nothing. Mark the artifact as no longer listed, and let the user keep it, dropping the registry link, or remove it.

Removing artifacts automatically deletes working installations whenever a source repository has a bad morning. Skipping unreachable sources is normal consolidation behaviour, not an exception.

## Going further

- [Staying current](references/staying-current.md), on detecting and applying updates, and on telling when a source has moved past its endorsement
- [Detecting tampering](references/detecting-tampering.md), on local drift against the recorded hash
- [Deep links](references/deep-links.md), on handling `installUrl` safely
- [Content hash](references/content-hash.md), the algorithm byte for byte
- [Yours to decide](references/client-owned.md), on organization filtering, auto-update policy, and presentation

## Checklist

**Core**

- [ ] Treat the base URL and tool id as product configuration, not user settings
- [ ] Keep a failed fetch distinct from an empty response, and change nothing on failure
- [ ] Ignore fields you do not recognise rather than rejecting the document
- [ ] Pick an install config by `date` descending and `organizationId` ascending
- [ ] Verify `contentHash` before installing anything that has one, and let the user override an explicit mismatch warning
- [ ] Download skills, plugins, and Enclave sandbox extensions at `source.commit`, so a hash mismatch means changed content rather than a newer commit
- [ ] Tell a Docker Sandbox Kit from an Enclave extension by `format`, and run a kit by `source.digest`, never by its tag
- [ ] Hand installation to another tool only if it can reach `source.ref`, and offer nothing rather than a command that drops it
- [ ] Record provenance for everything you install, and never overwrite what you did not
- [ ] Offer adoption when a local slot is already occupied
- [ ] Install plugins whole, keyed by `pluginId`, and load from inside the plugin root
- [ ] Read a missing `isAgentPlugin` as unknown, not as "not an Agent Plugin"
- [ ] Tell the user what a sandbox extension can do before installing it — it runs as root at build and start time
- [ ] Surface artifacts missing from the feed without removing them

**If you show endorsing organizations**

- [ ] Fetch `organizations.json` to resolve `organizationId` into a name
- [ ] Show every endorsing organization, not only the one whose config you used
- [ ] Attribute a `viaTrust` approval to its `organizationId`, noting the delegation

**If you implement updates**

- [ ] Use `configHash` for MCP servers and `contentHash` for every other type
- [ ] Preserve user-supplied configuration across an update

**If you show whether an endorsement is current**

- [ ] Compare `latestHash` with `contentHash`, never `latestCommit` with `source.commit`
- [ ] Treat a missing `latestHash` as unknown rather than behind
- [ ] Tell a pin from a branch by `source.pinned`, not by the ref's name, and treat a missing one as unknown
- [ ] Word a difference without a direction, since the default branch can be behind a pinned tag
- [ ] State the endorsed revision and any change together, and never call a pinned endorsement outdated or stale
- [ ] Show `generatedAt` next to anything derived from the latest fields
- [ ] Never install from `latestCommit` or verify a download against `latestHash`

**If you implement deep links**

- [ ] Resolve everything from the registry by id, and install nothing from URL parameters
- [ ] Refuse ids absent from your registry view
- [ ] Confirm with the user, naming the source
      </content>
