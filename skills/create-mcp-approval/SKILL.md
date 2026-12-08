---
name: create-mcp-approval
description: >
  Generate MCP server approval files for the AI Registry.
  Use this when a user wants to add an MCP server approval to their vendor repository.
argument-hint: "<serverId> — the MCP server identifier (e.g., io.github.ChromeDevTools/chrome-devtools-mcp)"
---

# AI Registry — Approval Generator

You are helping the user create an MCP server approval file for the AI Registry.

## What is the AI Registry?

The AI Registry is a vendor-neutral, federated trust registry for Model Context Protocol (MCP) servers.
Vendors maintain their own repositories with approval files for MCP servers they endorse.

## Your Workflow

1. **Identify the MCP server** — The user provides a server ID (e.g., `io.github.ChromeDevTools/chrome-devtools-mcp`).
2. **Verify the server exists** — Fetch `https://registry.modelcontextprotocol.io/v0.1/servers/<serverId>/versions/latest?include_deleted=true` (URL-encode the serverId). If the server is not found (404), warn the user but allow them to proceed. In this case, offer to add `metadata` (see below) so the server shows a real name/description instead of the raw serverId. If `_meta["io.modelcontextprotocol.registry/official"].status` is `deprecated` or `deleted`, show the user its `statusMessage` and ask whether to go ahead: a deprecated server's publisher usually names a successor to approve instead, and a deleted one is published unverified. Also offer `metadata` when the server is found but its latest version has no `title`, since it would otherwise be named by its raw serverId.
3. **Read the vendor's organization.json** — Find `organization.json` in the repo root to determine the vendor ID and available tools.
4. **Read the approval schema** — Fetch the schema from `https://ai.open-vsx.org/schemas/mcp-approval.schema.json` to ensure you follow the current contract.
5. **Read tool-specific config docs** — Check `ai-docs/mcp-approval.md` in the repo. If it exists, read it to understand how to construct the `config` and `installUrl` for this vendor's tools.
6. **Read an existing approval as reference** — Look for existing files in the `mcp/` directory. If none exist, fetch the example from `https://raw.githubusercontent.com/eclipsefdn-ai-registry/ai-registry-theia/main/mcp/io.github.ChromeDevTools--chrome-devtools-mcp.json`.
7. **Write the generic `config`** — Unless the server's connection details are genuinely unknown, always include a root-level `config` (see "The Generic Root `config`" below). Fetch `https://ai.open-vsx.org/schemas/mcp-server-config.schema.json` for the current contract. If it contains placeholders, add `notes` explaining them (see "Explaining Placeholders with `notes`" below). Decide whether it needs a `serverKey` (see "Naming the Server Key with `serverKey`" below). This is separate from, and in addition to, the tool-specific configs in `installConfigs`.
8. **Generate the approval file** — Create a JSON file in the `mcp/` directory following the schema, the tool-specific docs, and the naming convention below.
9. **Validate** — Run `npm run validate` to check the file.

## Naming Convention

The approval file must be named `<serverId>.json` with all `/` characters replaced by `--`.

Example: Server ID `io.github.ChromeDevTools/chrome-devtools-mcp` becomes filename `io.github.ChromeDevTools--chrome-devtools-mcp.json`.

## Key Rules

- **serverId** (required): Must match a server in the Anthropic MCP registry.
- **date** (required): Today's date in ISO format (YYYY-MM-DD).
- **version** (optional): Informational. The MCP registry version the organization reviewed (e.g., `1.0.1`). It doesn't change what runs: `config` and `installConfigs` do, and nothing ties them to this field. Omit it unless the organization wants to record which version it looked at.
- **config** (optional, but include it whenever you can): Generic, tool-agnostic connection info for the server — **not** tool-specific, and **not** wrapped in `mcpServers`/`servers`. See "The Generic Root `config`" below.
- **installConfigs** (optional): Tool-specific installation configurations. Include one entry per tool declared in organization.json. Omit entirely if the organization has no tools (approval-only without install configuration).
  - **tool**: Tool ID this config targets (must match a tool in organization.json).
  - **config**: Tool-specific configuration object (e.g., MCP server settings for stdio). Note this is a _different_ field from the root-level `config` above — this one follows the target tool's own format, described in that vendor's `ai-docs/mcp-approval.md`.
  - **instructions**: Human-readable setup instructions. On an entry with `"config": "derived"`, omit it to inherit the generic config's `notes`; set it only when the tool needs something the notes don't say, since it replaces them rather than adding to them.
  - **installUrl**: Deep-link URL for one-click install (optional). **Omit if the tool declares `mcpInstallUrlPrefix` in `organization.json`** — consolidation generates it automatically as `prefix + serverId`. Set it explicitly only when the tool has no prefix or you need a non-standard URL.
  - **openVsxUrl**: Link to an Open VSX extension (optional).
- **metadata** (optional): `{ "name": "...", "description": "..." }` — relevant when the server was not found in the Anthropic MCP registry (step 2). Provides a fallback name/description so the server doesn't show up as a raw serverId with no description. Once the server appears in the registry the registry's metadata wins, except that `name` still names an entry whose registry version has no `title`.
- **selfPublished** (optional, boolean): Set to `true` only when the vendor filing this approval is the actual publisher/maintainer of the MCP server — never set this on behalf of a server you merely use or recommend. Do not set it just because you're supplying `metadata`. It drives a distinct "Publisher claim" badge on the website (the claiming vendor's name appears in the tooltip, not the badge text). When two vendors self-attest for the same server, the earliest claim (by date, then organization ID) stands and the later one is dropped with a build warning, so only set this when you're confident it's accurate.

## The Generic Root `config`

The root-level `config` describes **one server**, tool-agnostically, with no outer `mcpServers`/`servers` wrapper. Other vendors can then set `"config": "derived"` on an `installConfigs` entry and have their tool's own config generated from yours — including vendors who approve the same server later, and tools that don't exist yet. An approval without one can only ever offer hand-written install configs, so write one whenever the connection details are known.

The tools that support `"config": "derived"` today are the ones with a transform in core's `src/mcp-config-templates/registry.ts`: Theia (`theia-ide`, `theia-ide-next`) and Kiro (`kiro`). Any other tool still needs a hand-written install config.

`type` is **required** and selects the variant:

| `type`                   | Other fields                                                            |
| :----------------------- | :---------------------------------------------------------------------- |
| `streamable-http`, `sse` | `url` (required), `headers`, `oauth`                                    |
| `ws`                     | `url` (required), `headers` — WebSocket auth is header-only, no `oauth` |
| `stdio`                  | `command` (required), `args`, `env`, `cwd`                              |
| any                      | `notes` — see "Explaining Placeholders with `notes`" below              |
| any                      | `serverKey` — see "Naming the Server Key with `serverKey`" below        |

`"http"` is **not** accepted, even though Claude Code, VS Code and other mcp.json derivatives use it for Streamable HTTP. Write `streamable-http`; translating to a tool's own spelling is the transform's job.

### Placeholders: `${VAR}` vs `<name>`

Which one you use depends on **who resolves the value**:

- **`${VAR}` / `${VAR:-default}`** — a reference something else resolves, from the environment or by prompting the user. Use in `headers`, `env`, `oauth.clientSecret` and `cwd`. Prefer the real environment variable name the server documents (e.g. `${GITHUB_PERSONAL_ACCESS_TOKEN}`), not a description of it.
- **`<name>`** — a value a human has to choose, with nothing to resolve it from. Use in `args` and other free strings, e.g. `"--prebuilt=<database>"`.

Each tool's transform decides what a `${VAR}` becomes. Kiro resolves `${VAR}` itself, so its transform keeps the reference as written. Theia doesn't, so its transform turns `${TOKEN}` into a `<TOKEN>` placeholder for the user to fill in.

**Never write a literal secret.** `oauth.clientSecret` rejects anything that isn't a `${VAR}` reference. `headers` and `env` can't enforce it — a header value is usually `"Bearer ${TOKEN}"`, so the reference is embedded rather than the whole value — so it's on you to get right.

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

The generic `oauth` object takes `clientId`, `clientSecret`, `scopes` (string array), `authServerMetadataUrl` and `resource`. Note it is **not** identical to the tool-specific `oauth` described in the next section: the generic one spells the metadata URL `authServerMetadataUrl` (Theia, for one, calls it `authorizationServer`) and requires `${VAR}` for `clientSecret`. An empty `oauth: {}` is meaningful — it says the server expects OAuth but has nothing to pre-configure, so clients should discover everything.

### Explaining Placeholders with `notes`

A placeholder says that a value is needed, not what it is. Whenever the config contains one, add `notes`: plain text telling the person setting the server up what each `<name>` should be replaced with, what each `${VAR}` must hold and where to get it (the page or console that issues it), and any prerequisites (a running local service, required permissions or scopes). Leave it out when there is nothing to explain.

```json
{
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
```

The same text is shown for every tool: next to the generic config, and as the `instructions` of every install config derived from it, trust-derived ones included. So:

- **Keep it tool-neutral.** Don't name a tool's own fields (`serverAuthToken`) or behaviour ("Theia opens a browser"); that belongs in a tool-specific entry's `instructions`.
- **Name a `${VAR}` by its bare name** — `GITHUB_TOKEN`, not `${GITHUB_TOKEN}`. A tool with no `${VAR}` expansion rewrites the reference into its own placeholder (Theia shows `<GITHUB_TOKEN>`), one that expands it keeps it as written (Kiro shows `${GITHUB_TOKEN}`), and the bare name reads correctly either way. `<name>` placeholders reach every tool unchanged, so name those as written.
- **Explain, don't configure.** Anything a client needs in order to connect belongs in the config fields; transforms never read `notes`.

### Naming the Server Key with `serverKey`

A client stores an installed server under a key in its own settings (e.g. the name under `mcpServers`), and two servers with the same key overwrite each other. Every install config derived from the generic config, in any vendor's approval or through trust, stores the server under one key: `serverKey` if set, otherwise core's fallback:

- the last segment of the `serverId`, unless it is exactly `mcp`, `server` or `mcp-server`;
- in that case, the nearest dot-separated part of the namespace that isn't one of those, lowercased: `com.stripe/mcp` → `stripe`, `io.github.e2b-dev/mcp-server` → `e2b-dev`, `aws.api.us-east-1.ecs-mcp/server` → `ecs-mcp`;
- if every part is one of those, the last segment after all.

Set `serverKey` when:

- **You are converting hand-written install configs to `"derived"`.** Set it to the key the hand-written configs use today, so users who already installed the server keep one entry instead of getting a second one under a new key.
- **The fallback reads badly.** `io.github.grafana/mcp-grafana` falls back to `mcp-grafana`; `"serverKey": "grafana"` reads better.

Otherwise leave it out. An empty string is rejected. Like `notes`, it is not connection info, and transforms never copy it into a tool's config.

Validation fails when two of your approvals give one of your tools the same key, derived or hand-written. It can only check tools whose config format core knows (`mcpServerPaths` in core's `src/mcp-config-templates/registry.ts`); for any other tool, make sure the keys differ yourself.

## Remote Servers and OAuth (tool-specific configs)

This section is about the `config` inside an **`installConfigs` entry** — the target tool's own format — not the generic root `config` above.

Some MCP servers are remote (HTTP/SSE) rather than local (stdio). In most tools' formats a remote server is configured with a `serverUrl` instead of a `command`. Remote servers commonly protect access with OAuth 2.x. When a tool's config supports it, you can declare the OAuth parameters with an `oauth` object nested in the server entry. Always confirm the exact field support in `ai-docs/mcp-approval.md` for the target tool before adding it — field names differ between tools.

### `oauth` fields

All fields are optional — include only the ones the server actually requires. Read the MCP server's own documentation to determine which fields are needed (many servers support dynamic client registration and need none of them):

- **clientId** (string): OAuth client ID issued to your application. Use the placeholder `<clientId>` so the user knows to replace it.
- **clientSecret** (string): OAuth client secret. Use the placeholder `<clientSecret>`. Never embed a real secret in an approval file.
- **scopes** (string[]): OAuth scopes the client should request (e.g., `["read", "write"]`). Include only when the server requires specific scopes.
- **authorizationServer** (string): URL of the OAuth authorization server. Set this only when it cannot be discovered automatically or differs from the resource.
- **resource** (string): The protected resource indicator (RFC 8707), typically the base URL of the MCP deployment (e.g., `https://mcp.example.com/v2`).

### Example (remote server with OAuth)

```json
{
  "servers": {
    "example": {
      "serverUrl": "https://mcp.example.com/v2/mcp",
      "oauth": {
        "clientId": "<clientId>",
        "clientSecret": "<clientSecret>",
        "resource": "https://mcp.example.com/v2"
      }
    }
  }
}
```

When you add `clientId`, `clientSecret`, or `scopes`, the user must obtain those values themselves. Document the concrete steps to retrieve them in the `instructions` field — for example, which provider dashboard or developer console to open, the page where an OAuth app/client is registered, the redirect URI to configure, and which scopes to grant. Keep the placeholders (`<clientId>`, `<clientSecret>`) in `config` and explain in `instructions` exactly what to replace them with.

## Version Behavior

`version` is informational, and consolidation publishes it exactly as written:

- **No `version` field** (default): The approval is published without one. The registry's latest version is published once, on the server entry, as `latestVersion`.
- **`version` set**: It is published as given, as a record of what the organization reviewed. It doesn't pin anything. A client installs whatever `config` and `installConfigs` start, so a command using `@latest` runs the latest release whatever this field says.
