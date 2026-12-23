# AI Registry

> **Beta** — The registry is in beta. The API and metadata schema may still change.

A vendor-neutral, federated trust registry for AI artifacts, hosted at the Eclipse Foundation. Supports [Model Context Protocol](https://modelcontextprotocol.io) (MCP) servers, [Agent Skills](https://agentskills.io), [Agent Plugins](https://agent-plugins.org), [A2A agents](https://a2a-protocol.org), and sandbox extensions for [Eclipse Enclave](https://enclave.eclipse.dev/).

## How It Works

The registry follows a federated model: **organizations** maintain their own repositories with approval files for AI artifacts (MCP servers, Agent Skills, Agent Plugins, A2A agents, and sandbox extensions) they endorse. A **central repository** consolidates all of that data into a single JSON file that tools can consume.

```
Org Repos                       Central Repo                    Consumers
┌──────────────┐
│ Theia IDE    │──┐
│ (approvals)  │  │         ┌─────────────────┐          ┌──────────────┐
└──────────────┘  ├──────►  │  Consolidation  │────────► │  all.json    │
┌──────────────┐  │         │  + Validation   │          │  Website     │
│ Org B        │──┘         │  + Metadata     │          │  Tools/IDEs  │
│ (approvals)  │            └─────────────────┘          └──────────────┘
└──────────────┘
```

**Organization repos** contain:

- `organization.json` — organization identity and (optionally) tools
- `mcp/*.json` — one approval file per approved MCP server, with optional tool-specific install configurations
- `skills/*.json` — one approval file per approved Agent Skill, pointing to the skill's source repository
- `plugins/*.json` — one approval file per approved Agent Plugin, pointing to the plugin's source repository
- `agents/*.json` — one approval file per approved A2A agent, pointing directly at its Agent Card URL
- `marketplaces/*.json` — one approval file per trusted plugin marketplace file, whose every entry becomes a plugin approval
- `sandbox-extensions/*.json` — one approval file per repository of sandbox extensions

**The central repo** provides:

- JSON schemas that define the contract for all participants
- A consolidation pipeline that pulls, validates, and merges each organization's data
- Metadata enrichment from each artifact's source: the Anthropic MCP registry for MCP servers, and the source repository or Agent Card for everything else, with a content hash of what was approved (see [Reliability](#reliability))
- A static website deployed to GitHub Pages for browsing the registry
- Claude Code skills for generating [MCP](skills/create-mcp-approval/SKILL.md), [skill](skills/create-skill-approval/SKILL.md), [plugin](skills/create-plugin-approval/SKILL.md), [agent](skills/create-agent-approval/SKILL.md), [marketplace](skills/create-marketplace-approval/SKILL.md), and [sandbox extension](skills/create-sandbox-extension-approval/SKILL.md) approval files
- Guidance for implementing clients — as a [website page](https://ai.open-vsx.org/docs/clients) and as a [Claude Code skill](skills/implement-registry-client/SKILL.md)

## Repositories

| Repository                                                                       | Purpose                                                                                        |
| :------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| [ai-registry-core](https://github.com/eclipsefdn-ai-registry/ai-registry-core)   | Central repo — schemas, consolidation, website, AI skill ([development guide](DEVELOPMENT.md)) |
| [ai-registry-theia](https://github.com/eclipsefdn-ai-registry/ai-registry-theia) | Theia IDE organization repo — the reference implementation for organization repositories       |

## Data Flow

1. An organization creates approval files (manually or using the Claude Code skills for [MCP](skills/create-mcp-approval/SKILL.md), [skills](skills/create-skill-approval/SKILL.md), [plugins](skills/create-plugin-approval/SKILL.md), [agents](skills/create-agent-approval/SKILL.md), [marketplaces](skills/create-marketplace-approval/SKILL.md), or [sandbox extensions](skills/create-sandbox-extension-approval/SKILL.md))
2. The organization commits and pushes — CI validates against the central schemas
3. On successful push to main, the organization's CI triggers the central consolidation workflow
4. Consolidation pulls all registered organization repos, validates them, and enriches every approval from its source (see [Reliability](#reliability) for what happens when a step hits a problem)
5. The website and consolidated JSON are built and deployed to GitHub Pages
6. Tools (e.g., Theia IDE) consume the consolidated JSON at a stable URL

## Organization Guide

### Repository structure

An organization repo is a pure data repository — no dependencies, no build steps. It contains:

```
organization.json          # organization identity and tools
mcp/
  <server-id>.json         # one file per approved MCP server
skills/
  <skill-id>.json          # one file per approved Agent Skill, or per folder of skills (see below)
plugins/
  <plugin-id>.json         # one file per approved Agent Plugin
agents/
  <agent-id>.json          # one file per approved A2A agent
marketplaces/
  <name>.json              # one file per trusted plugin marketplace file
sandbox-extensions/
  <id>.json                # one file per approved repository of sandbox extensions
.github/workflows/
  validate.yml             # CI that runs the central validation
```

### organization.json

Declares your organization and, if applicable, the tools you provide. Organizations that only approve artifacts without providing tools can omit the `tools` field. Set the optional `inferred` field to `true` for organizations pre-seeded from an official public source rather than participating directly in the registry — the website marks them with a distinct "Inferred" badge and a dashed-border treatment, with an explanatory tooltip on hover. See the [organization schema](schemas/organization.schema.json) for the full field reference.

```json
{
  "id": "your-org",
  "name": "Your Organization",
  "description": "Short description",
  "website": "https://example.com",
  "color": "#1a1f71",
  "tools": [
    {
      "id": "your-tool",
      "name": "Your Tool",
      "skillInstallUrlPrefix": "your-tool://install-skill?id=",
      "mcpInstallUrlPrefix": "your-tool://install-mcp?id=",
      "pluginInstallUrlPrefix": "your-tool://install-plugin?id=",
      "agentInstallUrlPrefix": "your-tool://install-agent?id="
    }
  ]
}
```

When a tool declares `skillInstallUrlPrefix`, `mcpInstallUrlPrefix`, `pluginInstallUrlPrefix`, or `agentInstallUrlPrefix`, consolidation auto-generates `installUrl` for any approval that targets that tool but omits it — `prefix + artifactId`. Explicit `installUrl` values in approval files always take precedence.

An organization can also delegate to other organizations' judgment instead of filing its own approval per skill, via `trusts`:

```json
{
  "id": "theia",
  "name": "Theia IDE",
  "trusts": [
    { "org": "anthropic", "artifactTypes": { "skills": {} } },
    { "org": "openai", "artifactTypes": { "skills": {} } }
  ]
}
```

Every skill a trusted organization directly approves is automatically treated as approved by the trusting organization too — no separate `skills/*.json` file needed. Trust is single-hop only (no transitive trust) and covers each artifact type listed in `artifactTypes`: `skills`, `mcp`, `plugins`, `agents` and `sandboxExtensions`. A trust-derived MCP approval also gets install configs for the trusting organization's own tools, derived from the generic `config` described below. Trust-derived approvals are tagged with `viaTrust` (the trusted org's id) in the consolidated output for API consumers, but render identically to direct approvals on the website.

### MCP approval files

One JSON file per approved MCP server, stored in `mcp/`. The filename must be `<serverId>.json` with `/` replaced by `--`. See the [approval schema](schemas/mcp-approval.schema.json) for the full field reference.

Example: `mcp/io.github.ChromeDevTools--chrome-devtools-mcp.json`

```json
{
  "serverId": "io.github.ChromeDevTools/chrome-devtools-mcp",
  "date": "2026-05-12",
  "installConfigs": [
    {
      "tool": "your-tool",
      "config": {
        "servers": {
          "chrome-devtools": {
            "command": "npx",
            "args": ["-y", "chrome-devtools-mcp@latest"]
          }
        }
      },
      "instructions": "Starts the Chrome DevTools MCP server via npx"
    }
  ]
}
```

The `serverId` must reference a server in the [Anthropic MCP registry](https://registry.modelcontextprotocol.io). Server metadata (name, description) is retrieved automatically during consolidation — you only supply the ID and optionally install configurations. Approvals without `installConfigs` are valid and indicate the organization approves the server without providing tool-specific configuration.

#### The generic `config` — one server, no tool wrapper

Alongside `installConfigs`, an approval can carry a root-level `config`: generic, tool-agnostic connection info for the server itself. It describes **one server** and deliberately omits the outer `mcpServers`/`servers` wrapper that client config files use — adding that wrapper, and translating field names, is a per-tool transform's job (`src/mcp-config-templates/`). See the [config schema](schemas/mcp-server-config.schema.json) for the full field reference.

It is worth supplying, because it is what lets other organizations set `"config": "derived"` on an `installConfigs` entry and have their tool's config generated from it — including organizations that approve the same server later, and tools that don't exist yet. An approval with no root `config` can only ever offer hand-written install configs.

The tools with a transform today are Theia (`theia-ide`, `theia-ide-next`) and Kiro (`kiro`), registered in `src/mcp-config-templates/registry.ts`. An install config for any other tool is still written by hand.

```json
{
  "serverId": "io.example/some-server",
  "date": "2026-09-08",
  "config": {
    "type": "streamable-http",
    "url": "https://mcp.example.com/mcp",
    "headers": { "Authorization": "Bearer ${EXAMPLE_API_TOKEN}" }
  }
}
```

- **`type`** is **required** on every variant, and is what selects the variant: `streamable-http` or `sse` for a remote server, `ws` for WebSocket, `stdio` for a local command. Note that mcp.json-style client files (Claude Code, VS Code and derivatives) spell Streamable HTTP as `"http"` — that spelling is **not** accepted here, so the registry has exactly one canonical value per transport.
- **Remote** (`streamable-http` / `sse`) takes `url`, optional `headers`, and optional `oauth`. **`ws`** takes `url` and `headers` only — WebSocket auth is header-only.
- **Local** (`stdio`) takes `command`, optional `args`, `env` and `cwd`.
- **Every variant** also takes optional `notes` and `serverKey`, described below.

##### Two placeholder conventions

They are not interchangeable, and which one to use depends on **who resolves the value**:

| Form                        | Meaning                                                                              | Used in                                       |
| :-------------------------- | :----------------------------------------------------------------------------------- | :-------------------------------------------- |
| `${VAR}`, `${VAR:-default}` | A reference something else resolves — from the environment, or by prompting the user | `headers`, `env`, `oauth.clientSecret`, `cwd` |
| `<name>`                    | A value a human has to choose; nothing resolves it automatically                     | `args`, and other free strings                |

Secrets **must** be written as `${VAR}` references, never as literals. `oauth.clientSecret` enforces this with a pattern; `headers` and `env` cannot enforce it (a header value is typically `"Bearer ${TOKEN}"`, so the reference is embedded rather than the whole value) and rely on review.

A tool that has no `${VAR}` expansion of its own gets these rewritten by its transform — Theia's, for instance, turns `${TOKEN}` into a `<TOKEN>` placeholder for the user to fill in. A tool that expands them itself gets them as written — Kiro's transform keeps `${TOKEN}`, and Kiro resolves it.

##### Explaining placeholders with `notes`

A placeholder says that a value is needed, not what it is. `notes` is plain text for the person setting the server up: what each `<name>` placeholder should be replaced with, what each `${VAR}` reference must hold and where to get it, and any prerequisites.

```json
{
  "serverId": "aws.api.us-east-1.ecs-mcp/server",
  "date": "2026-10-07",
  "config": {
    "type": "stdio",
    "command": "uvx",
    "args": [
      "mcp-proxy-for-aws@latest",
      "https://ecs-mcp.<region>.api.aws/mcp",
      "--service",
      "ecs-mcp",
      "--profile",
      "<profile>",
      "--region",
      "<region>"
    ],
    "notes": "Replace <region> with your AWS region (e.g. us-east-1) and <profile> with your AWS CLI profile name (e.g. default). Requires AWS CLI credentials configured locally."
  }
}
```

`notes` is not connection info, so no transform copies it into a tool's config, and the website leaves it out of what the generic config's copy button copies. It is shown next to the generic config, and it becomes the `instructions` of every `installConfigs` entry derived from this config that has none of its own — including the entries trust delegation creates, which otherwise have no instructions at all.

Since the same text appears for every tool, keep it tool-neutral, and name a `${VAR}` reference by its bare name (`GITHUB_TOKEN`, not `${GITHUB_TOKEN}`): Theia's transform turns the reference into `<GITHUB_TOKEN>`, Kiro's keeps `${GITHUB_TOKEN}`, and the bare name reads correctly either way. `<name>` placeholders reach every tool unchanged.

##### Naming the server key with `serverKey`

A client stores an installed server under a key in its own settings, e.g. the name under `mcpServers`. Two servers with the same key overwrite each other. Every `installConfigs` entry derived from a generic config stores the server under the same key, whether it was derived in the same approval, in another organization's approval, or through trust.

Without `serverKey`, core picks the key from the `serverId`:

- the last segment, unless it is exactly `mcp`, `server` or `mcp-server`;
- in that case, the nearest dot-separated part of the namespace that isn't one of those, lowercased;
- if every part is one of those, the last segment after all.

| `serverId`                         | Key           |
| :--------------------------------- | :------------ |
| `com.stripe/mcp`                   | `stripe`      |
| `com.cloudflare.mcp/mcp`           | `cloudflare`  |
| `io.github.e2b-dev/mcp-server`     | `e2b-dev`     |
| `aws.api.us-east-1.ecs-mcp/server` | `ecs-mcp`     |
| `io.github.grafana/mcp-grafana`    | `mcp-grafana` |

Set `serverKey` when you replace hand-written install configs with derived ones, so users who already installed the server keep one entry under the key they have instead of getting a second one. Set it too when the default reads badly, e.g. `"serverKey": "grafana"` for `io.github.grafana/mcp-grafana`.

```json
{
  "serverId": "io.github.grafana/mcp-grafana",
  "date": "2026-10-19",
  "config": {
    "type": "stdio",
    "command": "mcp-grafana",
    "env": { "GRAFANA_API_KEY": "${GRAFANA_API_KEY}" },
    "serverKey": "grafana"
  }
}
```

Like `notes`, `serverKey` is not connection info: no transform copies it into a tool's config.

Validation fails when two of your approvals give the same key for one of your tools, whether the keys are derived or hand-written. Core reads the key where each tool's config keeps its servers, e.g. under `servers` for Theia and `mcpServers` for Kiro, listed per tool in `mcpServerPaths` in `src/mcp-config-templates/registry.ts`. Configs for a tool that isn't listed there aren't checked. If approvals from different organizations collide, consolidation warns and still publishes.

#### MCP registry status

Consolidation reads the status the MCP registry gives the server's latest version and publishes it as `mcpRegistry: { status, message? }`. A `deprecated` server stays verified, and its publisher usually names a successor in the message. A `deleted` one, which usually broke the registry's moderation policy but can also be a rename or a merge, is published with `mcpRegistryVerified: false`. The approvals stay in both cases, the website shows the status with the message, and validation and consolidation warn. An approval's own `version` plays no part: the status is always the latest version's.

#### Organization-supplied metadata for servers not in the Anthropic registry

Not every MCP server an organization wants to approve is registered with Anthropic yet. For these, an approval can optionally include `metadata` and `selfPublished`:

```json
{
  "serverId": "io.github.some-org/not-yet-registered-server",
  "date": "2026-07-01",
  "metadata": {
    "name": "Not Yet Registered Server",
    "description": "Does something useful, pending registration with the Anthropic MCP registry."
  },
  "selfPublished": true
}
```

- **`metadata`** (`{ name, description }`) — a fallback name/description used only while the server is absent from the Anthropic registry. Once the server appears there, registry data always takes precedence and `metadata` is ignored.
- **`selfPublished`** (boolean) — set this only if your organization actually publishes/maintains the server (not merely approves or recommends it). It renders a distinct "Publisher claim" badge on the website, separate from Anthropic-registry verification; the claiming organization's name appears in the badge's tooltip, not the badge text itself.

These two fields are independent: any approving organization may supply `metadata` as a suggestion without self-attesting, and self-attestation implies stronger trust in that organization's `metadata` if supplied.

Resolution when a server has no registry entry:

1. If an organization set `selfPublished: true`, that organization's `metadata` (if present) wins, and the website shows a "Publisher claim" badge (the claiming organization's name is in the tooltip). A server has one publisher, so when several organizations claim it, the earliest claim (by `date`, then organization ID) stands, and the others are dropped with a build warning. Their approvals stay.
2. Otherwise, among organizations that supplied plain `metadata`, the earliest-`date` approval wins (organization ID alphabetically as a tie-break on an exact date match). This is a deterministic, non-fatal fallback — organizations can't see each other's data before filing, so disagreement here is expected and only logged as a warning, not a build failure.

### Skill approval files

One JSON file per approved Agent Skill (or group of skills from the same repo), stored in `skills/`. The filename must be `<skillId>.json` with `/` replaced by `--`. See the [skill approval schema](schemas/skill-approval.schema.json) for the full field reference.

**Single skill** — `source.path` is a string pointing to the skill folder:

```json
{
  "skillId": "io.github.anthropics/code-review",
  "date": "2026-06-01",
  "source": {
    "url": "https://github.com/anthropics/skills.git",
    "path": "skills/code-review"
  },
  "installConfigs": [{ "tool": "your-tool" }]
}
```

If `your-tool` declares `skillInstallUrlPrefix` in `organization.json`, the `installUrl` is generated automatically during consolidation. You can also set it explicitly if the tool has no prefix or you need a custom URL.

**Multiple skills** — `source.path` can be an array of paths or a glob pattern (`"skills/*"`) to approve many skills from the same repo in a single file. In this case, `skillId` acts as a prefix — each discovered path's last segment is appended (e.g., `io.github.anthropics` + `skills/pdf` → `io.github.anthropics/pdf`), so two literal paths ending in the same folder name fail validation:

```json
{
  "skillId": "io.github.anthropics",
  "date": "2026-06-01",
  "source": {
    "url": "https://github.com/anthropics/skills.git",
    "path": "skills/*"
  }
}
```

Consolidation expands multi-path approvals into individual skill entries — the output format is unchanged. Consumers are not affected.

The `source` points to a git repository containing the skill folder(s). Skill metadata (name, description) and a content hash are extracted automatically during consolidation.

### Plugin approval files

One JSON file per approved [Agent Plugin](https://agent-plugins.org), stored in `plugins/`. The filename must be `<pluginId>.json` with `/` replaced by `--`. See the [plugin approval schema](schemas/plugin-approval.schema.json) for the full field reference.

Example: `plugins/io.github.gemini-cli-extensions--bigquery-data-analytics.json`

```json
{
  "pluginId": "io.github.gemini-cli-extensions/bigquery-data-analytics",
  "date": "2026-08-07",
  "source": {
    "url": "https://github.com/gemini-cli-extensions/bigquery-data-analytics.git"
  },
  "installConfigs": [{ "tool": "your-tool" }]
}
```

`source.path` points to the plugin's directory within the repository (containing `plugin.json`); omit it if the plugin lives at the repository root, as in the example above.

If `your-tool` declares `pluginInstallUrlPrefix` in `organization.json`, the `installUrl` above is generated automatically during consolidation. You can also set it explicitly if the tool has no prefix or you need a custom URL.

During consolidation, the plugin's directory is fetched to read its `plugin.json` manifest (name, description, version, author, homepage, keywords) and to enumerate its contents: skills under `skills/*/SKILL.md` and MCP servers declared in `mcp.json`. These are surfaced as read-only metadata (`containedSkills`, `containedMcpServers`) on the plugin entry — approving a plugin does not create separate standalone skill or MCP server entries. A content hash covering the whole plugin directory is also computed.

### Agent approval files

One JSON file per approved [A2A agent](https://a2a-protocol.org), stored in `agents/`. The filename must be `<agentId>.json` with `/` replaced by `--`. See the [agent approval schema](schemas/agent-approval.schema.json) for the full field reference.

Example: `agents/eu.mosaico-project--ip-solution-agent.json`

```json
{
  "agentId": "eu.mosaico-project/ip-solution-agent",
  "date": "2026-08-11",
  "source": {
    "url": "https://gitlab.eclipse.org/eclipse-research-labs/mosaico-project/mosaico-ip-agent/-/raw/main/src/mosaico_ip_agent/agent_card.json"
  }
}
```

Unlike skill and plugin approvals, `source` has no `path` field — `source.url` must point directly at a fetchable `agent_card.json` file (the standard A2A Agent Card format), not at a repository or directory. Agent metadata (name, description) and a content hash are derived automatically from the fetched card during consolidation — you only supply the ID, the card URL, and optionally install configurations.

### Sandbox extension approval files

One JSON file per approved **repository** of sandbox extensions, stored in `sandbox-extensions/`. The filename must be `<sandboxExtensionId>.json` with `/` replaced by `--`. See the [sandbox extension approval schema](schemas/sandbox-extension-approval.schema.json) for the full field reference.

Example: `sandbox-extensions/io.github.eclipse-enclave--enclave-extensions.json`

```json
{
  "sandboxExtensionId": "io.github.eclipse-enclave/enclave-extensions",
  "date": "2026-09-09",
  "source": {
    "url": "https://github.com/eclipse-enclave/enclave-extensions.git",
    "ref": "v1.2.0"
  }
}
```

Unlike every other approval type, one file covers a whole repository and there is no `source.path`. During consolidation the repository is cloned (at `ref`, or the default branch when it is omitted) and every extension under `tools/*` and `features/*` is published as its own entry, with its id, name, description, and content hash read from its `spec.yaml` or `spec.json`. The spec's `kind` decides which list it lands in: `sandbox` for a **tool extension** (`sandboxTools`), `mixin` for a **feature extension** (`sandboxFeatures`).

Those two directories are a registry convention, stricter than what [Eclipse Enclave](https://enclave.eclipse.dev/) itself accepts — an extension elsewhere in the repository, or one whose `kind` or `name` contradicts its own directory, is skipped with a warning rather than published.

An approval can name the organization's tools that run what it approves, as `installConfigs: [{ "tool": "<tool-id>" }]` with nothing else in each entry. Every entry it publishes then appears in those tools' `tools/<tool-id>.json` and on their tool pages. There is no `installUrl`: the website builds the `enclave tools add` / `enclave features add` command (or the `sbx` command, for a Docker kit) from the published metadata. Without `installConfigs`, the approval appears in `orgs/<org-id>.json` but in no tool's file.

### Validation

Validation runs in CI by checking out the central repo and running its CLI against your organization repo.

To validate locally from the organization repo:

```bash
npm run validate           # standalone — clones core repo automatically
npm run validate:local     # fast — requires core repo checked out as sibling
```

See the [Theia organization repo](https://github.com/eclipsefdn-ai-registry/ai-registry-theia) for a complete reference implementation including the CI workflow.

### Registering an organization

Three reasons to register, all of them first-class and all using the files described above:

- **You provide a tool.** Declare it in `tools` and give your approvals install configurations, and your tool reads its own feed at `tools/<tool-id>.json`.
- **You want to publish an allowlist for your own organization.** Approve what you have vetted and it is published at `orgs/<org-id>.json` and on your organization page. Note that the registry is public, so a list you curate for internal use is visible to everyone.
- **You publish your own artifacts.** Approving them here lists them in the registry with their source.

Only the first needs a `tools` array; it is optional, and leaving it out is supported rather than a workaround. The registry does not distinguish the last two — both are an organization and its approvals.

**Listing or approving an artifact does not make an organization its author or owner.** The registry does not verify who wrote an artifact or who owns its source. An approval says only that the organization stands behind the artifact, and an organization approving its own work leaves exactly the same record as one approving somebody else's.

Participating organizations publish their approvals under the [AI Registry Publisher Agreement](https://ai.open-vsx.org/publisher-agreement-v1.0).

1. Request an organization repository by [opening an issue](https://github.com/eclipsefdn-ai-registry/ai-registry-core/issues) on this repo describing your organization and the artifacts you plan to approve
2. We create a new repository for you from a template, with the structure above and CI (the [validate workflow](https://github.com/eclipsefdn-ai-registry/ai-registry-theia/blob/main/.github/workflows/validate.yml)) already set up — you only need to fill in your `organization.json` and add approval files in `mcp/`, `skills/`, `plugins/`, `agents/`, `marketplaces/`, and/or `sandbox-extensions/`
3. Comment on your issue once that's done, and we register your organization by adding it to `vendors.json` (named for the registry's earlier vocabulary; it lists every participating organization, tools or not)

## API

The registry is served as static JSON files from the registry website. Base URL:

```
https://ai.open-vsx.org/api/v1/
```

| Endpoint                                                                  | Description                                                                                                                                    |
| :------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| [`all.json`](https://ai.open-vsx.org/api/v1/all.json)                     | Full registry — organizations, tools, MCP servers, skills, plugins, agents, and sandbox extensions with merged approvals                       |
| [`organizations.json`](https://ai.open-vsx.org/api/v1/organizations.json) | All organizations and their tools                                                                                                              |
| `tools/<tool-id>.json`                                                    | Per-tool view — servers, skills, plugins, agents, and sandbox extensions approved for that tool, with install configs for other tools stripped |

Every file carries `generatedAt`, the time the consolidation run that produced it started.

Schemas are also available at `/schemas/` (e.g., [`mcp-approval.schema.json`](https://ai.open-vsx.org/schemas/mcp-approval.schema.json), [`skill-approval.schema.json`](https://ai.open-vsx.org/schemas/skill-approval.schema.json), [`plugin-approval.schema.json`](https://ai.open-vsx.org/schemas/plugin-approval.schema.json), [`agent-approval.schema.json`](https://ai.open-vsx.org/schemas/agent-approval.schema.json), [`sandbox-extension-approval.schema.json`](https://ai.open-vsx.org/schemas/sandbox-extension-approval.schema.json)).

A tool integration typically fetches `organizations.json` + its own `tools/<tool-id>.json`. See the [client implementation guidance](skills/implement-registry-client/SKILL.md) for what to do with them: resolving approvals, showing who approved an artifact, verifying content, installing, and keeping it current.

## Reliability

Consolidation runs as a fixed sequence of steps, listed in order in [AGENTS.md](AGENTS.md#data-flow). What happens to your approvals depends on which step hits a problem:

- **Collecting** the organization repos fails the build on any error (repo unreachable, invalid data).
- **The MCP registry lookup** retries a server error, a rate limit or a network error with backoff, and fails the build on an error that persists. A server not found in the registry is fine — it's included with `mcpRegistryVerified: false`, then falls back to any organization-supplied `metadata`/`selfPublished` (see [Organization-supplied metadata](#organization-supplied-metadata-for-servers-not-in-the-anthropic-registry)).
- **Every later step** (skills, marketplaces, plugins, agents, sandbox extensions) skips a source it can't read with a warning: the artifact is omitted from the output until its source is reachable again.
- **Conflicting approvals** never fail the build (see [Conflicting approvals](#conflicting-approvals)).

Skills, plugins, and sandbox extensions also record whether their approval is pinned (`source.pinned`: `true` for a tag or full commit SHA, `false` for a branch or no ref) and what their source ships at the same path now (`latestCommit`, `latestHash`). For a pinned one, a difference there is what shows that the source has moved past the pin. Whatever can't be found out is left out. The entry is never dropped for it.

If collection or MCP enrichment fails, the build stops and the previous deployment stays live.

### Conflicting approvals

Organizations can't see each other's files before filing, so two of them can approve the same ID with different sources. An entry carries one source, so one approval's source stands and the approvals that named another are left out of the entry, never published as if they approved what stands. The build continues and warns, as a GitHub annotation on the run. The established approval decides: a direct approval before one from a marketplace, then the earliest `date`, then the organization ID. Order in `vendors.json` plays no part. The same rule applies when expansion produces one ID twice (a globbed skill directory growing a folder upstream, or two marketplaces listing one plugin): entries with the same source are merged, otherwise the established one stays, even if it only now collides with an approval that held the ID until then. One organization's approval files are read in file name order (`io.example--pdf.json` before `io.example.json`), and when two of them produce the same ID, that order settles what the rule leaves open: from the same source, the approval read first is the one published; from different sources with the same `date`, the source read first stands. An organization left out isn't put back through trust either, even when it trusts the organization whose approval stands. Two publisher claims for one MCP server are settled the same way (see above).

## Security

See [SECURITY.md](SECURITY.md). Report security issues privately to security@open-vsx.org, never in a public issue.

## Links

- [Development guide](DEVELOPMENT.md) — scripts, local development, GitHub Actions
- [Runbook](RUNBOOK.md) — incidents, rebuilding the site, and taking down an artifact or organization
- [Theia organization repo](https://github.com/eclipsefdn-ai-registry/ai-registry-theia) — reference organization implementation
- [MCP approval skill](skills/create-mcp-approval/SKILL.md) — AI agent skill for generating MCP approval files
- [Skill approval skill](skills/create-skill-approval/SKILL.md) — AI agent skill for generating skill approval files
- [Plugin approval skill](skills/create-plugin-approval/SKILL.md) — AI agent skill for generating plugin approval files
- [Agent approval skill](skills/create-agent-approval/SKILL.md) — AI agent skill for generating agent approval files
- [Client implementation guidance](skills/implement-registry-client/SKILL.md) — AI agent skill for implementing an AI Registry client in a tool
- [JSON schemas](schemas/) — organization and approval file schemas

## License

This project is licensed under the [Eclipse Public License 2.0](LICENSE).
