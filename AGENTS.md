# AI Registry — Agent Guide

Vendor-neutral, federated trust registry for MCP servers, Agent Skills, Plugins, A2A agents, and sandbox extensions, hosted at the Eclipse Foundation. This is the core repo — it contains schemas, validation, consolidation, and the website. Approval files live in separate organization-specific vendor repos (e.g., `ai-registry-theia`). How organizations write approval files, and what happens to an approval that conflicts or can't be read, is in `README.md`; this file covers the pipeline order and the rules for working on the code.

## Architecture

Five artifact types, same approval model:

- **MCP servers** — referenced by `serverId` in the Anthropic MCP registry. Name, description, latest version and the registry's status are read from the latest version only. `deprecated` stays verified; `deleted` is published unverified; the approvals stay either way. An approval's own `version` is informational and published only as written, since the config, not the version, decides what runs.
- **Agent Skills** — referenced by `skillId` pointing to a git repo + path. `source.path` can be a string, an array of paths, or a glob (`"skills/*"`); consolidation expands the last two into one entry per path, each carrying the approval's `source.ref`. A ref pins consolidation to that revision instead of the default branch, and a glob expands against the folders that exist there.
- **Plugins** — referenced by `pluginId` pointing to a git repo + one directory (no glob/array). Contained skills and MCP servers are read-only metadata on the plugin entry, never standalone entries. Rules:
  - A Plugin that conforms to the [agent-plugins.org](https://agent-plugins.org) specification is an **Agent Plugin** (`isAgentPlugin`). One pure function decides it, `agentPluginIssues` in `src/agent-plugin-conformance.ts`, against the specification versions bundled verbatim under `schemas/agent-plugins/`. A version not bundled is unknown, and the `$schema` URL is never fetched.
  - An unknown top-level field in `plugin.json` is left out of the verdict, since the specification has clients report and ignore it (1.0.0 §5.2, where the text overrides the closed schema). Validation and consolidation print those fields as warnings; they are never published.
  - A non-conforming Plugin stays in the registry, unbadged.
  - `marketplaceFiles` and `mcpConfigFiles` are facts about files in the repository at the approved commit, read from the same checkout at no extra network cost, never about tools: a tool changing which file it reads costs a website change, not a schema change and re-consolidation. `pluginRoot` is published as written and plays no part in `entryName`, since Claude Code, VS Code and Codex each treat it differently. Vendor validation and the default-branch fetch behind `latestHash` read neither.
- **A2A agents** — referenced by `agentId` pointing directly at a fetchable `agent_card.json` URL (no repo, no path).
- **Sandbox extensions** ([Eclipse Enclave](https://enclave.eclipse.dev/)) — referenced by `sandboxExtensionId` pointing at a git repo, optional `source.ref`, **no path**. One approval covers the whole repository: each extension under `tools/*` or `features/*` is published on its own, as `sandboxTools` (spec `kind: sandbox`) or `sandboxFeatures` (spec `kind: mixin`). An approval's `installConfigs`, git or image, only name tools (`{ tool }`, no `installUrl`): every entry it publishes goes into those tools' `tools/<id>.json`, and a trust-derived approval names the trusting organization's own tools. The install command is built in the website only. The two prefixes are a registry convention, stricter than Enclave's own repo-wide scan; extensions elsewhere, or whose `kind`/`name` contradicts their directory, are skipped with a warning.
  - **Docker Sandbox Kits approved by image** — `"format": "docker-kit-v3"` with `source: { image, tag }` instead of a repository, one approval per kit, publishing one entry under the approval's own id. An image source requires that `format`; absent `format` means Enclave, on approvals and entries alike. Consolidation resolves the tag to the image index's digest and reads everything about the kit from the v3 descriptor in the index's `vnd.docker.sandbox.kit.descriptor` annotation (`src/docker-kit-source.ts`). A `workload` goes with `sandboxTools`, a `mixin` with `sandboxFeatures`, and the entry carries `source: { image, tag, digest, pinned: false }` with the digest as `contentHash` and `latestHash`. An image that can't be read, has no v3 descriptor, or declares another kind is skipped with a warning.

**Marketplace sources** are not a sixth artifact type: a `marketplaces/*.json` approval trusts a vendor-published marketplace file instead of a single plugin, and every entry it lists is fanned out into an ordinary Plugin approval at consolidation, tagged with `sourcedFrom`. It is re-resolved on every run, so entries the vendor adds are picked up automatically.

`installConfigs` is optional on every type that has it, and a sandbox extension's carry only a `tool`. Organizations can approve without providing a tool.

**Latest.** Skill, plugin, and sandbox extension entries publish `source.commit` and `contentHash` (what was approved) and `latestCommit` and `latestHash` (what the source ships at the entry's path now: the tip of the ref's own branch for a branch ref, of the default branch otherwise).

- Only an approval whose `source.ref` pins a tag or commit can differ, and only once the branch moves off it.
- One `git ls-remote` per repository decides. Only when the branch has moved is the path fetched and hashed again, with no ref.
- `source.pinned` comes from that same `ls-remote`: `true` for a tag or full commit SHA, `false` for a branch or no ref. MCP approvals carry none.
- Behind is `latestHash !== contentHash`. Every consumer derives it; it is never stored, and never a commit comparison.
- A Docker kit approved by image follows its tag the way a branch approval follows its branch: every run resolves the tag again, so `latestHash` equals `contentHash`, `pinned` is `false`, and there is no `source.commit` or `latestCommit`.
- Every published file carries `generatedAt`, except the marketplace files, whose schema is not ours, and the APM policies, which are YAML and carry the time in their header comment.

## Published marketplaces

The registry publishes its approved plugins back out as Claude Code plugin marketplaces: `marketplace.json` (aggregate) and `orgs/<id>/marketplace.json` (one per organization with a plugin to list; `orgs/<id>.json` records `hasMarketplace`). Per-organization is the form to subscribe to, since trust is held by an organization and a merged catalog flattens it. `src/marketplace-output.ts` writes these; `src/marketplace-source.ts` reads vendors' marketplace files — opposite directions.

- A plugin whose id makes no valid entry name, or the same one as another plugin's, is skipped with a warning.
- Entry `name` is the `pluginId` with `/` replaced by `.`; the plugin's own name goes to `displayName`. Consolidation is a stateless rebuild and can't emit the `renames` map, so names must never move, which a name derived from the id never does.
- Entries pin `sha` to `source.commit` (full 40-character SHAs only), alongside `ref` where the approval names one, so an install is what `contentHash` covers.
- Approval provenance goes in each entry's free-form `metadata`, which Claude Code ignores at load. An inferred organization's approval carries `inferred: true` there, and its own file's description says listed for, not approved by, since the file reaches a client without the organization list.
- Each Plugin entry publishes `publishedMarketplaces`, read off the built files before anything is written, so entries and files can't disagree. Empty means listed nowhere; absent (an older feed) means unknown.
- Claude Code's format, since it is the only agent tool that adds a marketplace from a URL. Codex and Copilot read one out of a git repository, which a static API isn't. APM reads the same files from a URL (see below).

## Published APM policies

The registry also publishes `orgs/<id>/apm-policy.yml`: one organization's approvals as an [APM](https://github.com/microsoft/apm) policy, for `apm install --policy <url>` and `apm audit --ci --policy <url>`. `src/apm-policy-output.ts` builds it (`buildApmPolicy`, pure) and consolidation writes it next to the organization's marketplace file; `orgs/<id>.json` records `hasApmPolicy`. Every rule below was checked against APM 1.0.0, the oldest version the policy works with.

- Which approvals count follows the marketplace: every approval on an entry, trust-derived included, and an inferred organization gets a policy whose header says listed for, not approved by.
- `marketplace.allow` names the organization's marketplace file under the base URL the build is served at: production's, unless consolidation is given `REGISTRY_SITE_URL`, which CI sets for the GitHub Pages preview and `build.sh` for the Jenkins builds, pull request previews included, so their policies match the URLs their own pages show.
- An organization gets one when any of the three lists has an entry. All three lists are always written, since to APM a missing list is no opinion and an empty one allows nothing.
- `dependencies.allow` holds `host/owner/repo[/path]` per approved skill and plugin, case as written, taken from `source.url`. A pattern is exact, so a source carrying a wildcard character, or not http(s), gets none and a warning.
- A plugin installed from the organization's marketplace needs no pattern of its own: APM matches it against its repository, at install and in the audit. The audit does so only since 1.0.0; on 0.42.0 and older it refuses such a plugin, while install works.
- `mcp.allow` holds the approved `serverId`s, plus the `containedMcpServers` names of plugins that aren't known Agent Plugins: APM refuses such a plugin unless each server name is allowed, and never matches an Agent Plugin's servers at all.
- `mcp.self_defined` is `deny`, so a server a project defines itself is refused under an approved name too. The key is left out for an organization that approved a plugin which isn't a known Agent Plugin and contains an MCP server: APM counts that server as self-defined and would refuse the plugin whatever `mcp.allow` says.
- What the policy doesn't enforce is stated in the file's header comment (`header` in `src/apm-policy-output.ts`), on `/docs/apm` (`website/src/pages/docs/ApmPage.tsx`) and, shortened, in the organization page's "Use with APM" block (`website/src/components/UseWithApm.tsx`). A rule that changes needs all three changed. APM warns about unknown top-level keys, so nothing but policy goes into the YAML itself.

The organization page shows a "Use with APM" block for an organization with both `hasMarketplace` and `hasApmPolicy`: the marketplace declared in `apm.yml` with one of its plugins as the example, then the two policy commands and `export APM_POLICY_SOURCE=<url>`, which sets the policy once. `apmSetup` in `website/src/apmSetup.ts` builds it (pure).

- No block when the organization's marketplace lists none of its plugins. Names come from the plugins' `publishedMarketplaces` records, never rebuilt.
- The example is the first Agent Plugin listed, else the first plugin. An Agent Plugin example adds `targets: [copilot]`, the only target APM installs one for.
- When the example isn't a known Agent Plugin, the page adds a hint. APM goes by the `$schema` in `plugin.json` alone, so it can take for an Agent Plugin one our stricter check rejects (agentcoffeebreak), and then installs it for `copilot` only. The policy errs on the loose side for such a plugin: its server names are listed and `self_defined` is left out.
- The snippet is lines for an existing `apm.yml`, not a whole file: APM also requires `name` and `version`.

## Published ARD manifest

`/.well-known/ard.json` lists every published entry as an [ARD](https://github.com/ards-project/ard-spec) (v0.91) entry, built by `src/ard-output.ts`. It is a preview for the ARD maintainers' feedback: identifiers and types may still change, and `/docs/ard` says so.

- Identifier `urn:air:<publisher>:<name>:<kind>`, kind being the approval type (`mcp`, `skill`, `plugin`, `agent`, `sandbox`). The first rule that applies picks the publisher: (1) an MCP server the MCP registry verified: `io.github.<user>` → `github.com` with `<user>/` (lowercased) leading the name, any other namespace → its domain (reversed), rest of the ID as name; (2) a URL we hold (MCP remote URL, agent card, Docker kit image) on the domain the namespace names or a subdomain of it → that domain, rest of the ID as name (`io.github.*` never matches); (3) a git source → the repository host, with the owner leading the name when the ID namespace is the one `deriveRepoNamespace` gives (case-insensitive), the whole repository path otherwise (an ID without `/` falls through); (4) `ai.open-vsx.org` with the registry ID as the name. Every rule only reads fields already in the consolidated output. A second entry deriving an identifier already taken is left out with an annotation. Clients key on the identifier; `ai-registry:registryId` is for looking an entry up here and can be shared across types.
- Only A2A agents get a standard type. Everything else gets `application/ai-registry.<type>+json`, `<type>` being `mcp-server`, `skill`, `plugin`, `sandbox-tool` or `sandbox-feature` (a Docker kit by the list it is published in), with `url` at the source tree at the approved commit (`sourceTreeUrl`'s rule), the MCP registry API, our page for an unverified MCP server, or Docker Hub for a kit.
- Our own terms are under the `ai-registry:` prefix, IRI `https://ai.open-vsx.org/vocab#<term>`, which nginx redirects to the term's row in `/docs/ard` (`approvals`, `registryId`, `page`, `source`, `mcpRegistryVerified`, `isAgentPlugin`). `tags` are a plugin's keywords. No `representativeQueries` and no `trustManifest` yet.
- CI checks the built file with the ARD conformance tool pinned to the spec commit, and `.github/workflows/ard-conformance.yml` checks the live site daily. Errors fail; warnings (one per entry for the missing example questions) don't.

## Data flow

Consolidation runs in this order:

1. **Collect** (clones every vendor repo, fatal on error) — validate and read each one. An approval that names a different source for an ID already collected is set aside, not added.
2. **Enrich MCP** (network, retried, then fatal) — look up each server's latest version; then resolve vendor metadata and publisher claims, MCP trust, and derived configs.
3. **Settle source conflicts** for skills, agents and sandbox extensions (`src/source-conflicts.ts`).
4. **Enrich skills** (network, skip on error) — expand globs and arrays, then settle IDs the expansion produced twice; then skill trust.
5. **Expand marketplaces** into plugin approvals (network, skip a marketplace on error), then **settle plugin source conflicts**.
6. **Enrich plugins** (network, skip on error) — manifest, contents, `isAgentPlugin`, marketplace and MCP config files; then plugin trust.
7. **Enrich agents** (network, skip on error); then agent trust.
8. **Expand sandbox extension repositories** into per-extension entries (network, skip on error), and **read Docker kit images** (network, skip an image on error); then sandbox extension trust. Expansion can't produce one ID twice, since each ID is `<approval id>/<tools|features>/<name>`.
9. **Write** the static JSON, which the website build deploys, and the ARD manifest (`dist/.well-known/ard.json`, served at `/.well-known/ard.json`).

Failure and conflict rules:

- Only collection and MCP enrichment fail the build. Everything else skips the entry (or for a sandbox repository, the whole repository; for one bad spec, that extension) with a warning. Failing to find out what the source ships now costs an entry only `latestCommit`/`latestHash`, plus `source.pinned` for a named ref.
- A Docker kit image is read from Docker Hub anonymously: one token for the whole run (it carries every image's repository scope), then one index request per image, since Docker Hub allows 100 anonymous requests an hour per IP and a run reads ~46 images. A token that can't be had skips every kit, never the run.
- An MCP server not in the registry, or whose latest version it deleted, gets `mcpRegistryVerified: false`.
- **Conflicting sources never fail the build.** Which approval stands and what is left out is the rule in [README.md § Conflicting approvals](README.md#conflicting-approvals); the ranking is `byEstablished` in `src/source-conflicts.ts`, never `vendors.json` order.
- Settling runs before enrichment reads a source and before trust copies approvals. The left-out approvals go to the `resolve*Trust` functions, which skip each left-out organization for that ID, and for every ID under it that comes from the source that won there, so nobody trusts their way back onto a source they didn't approve while unrelated entries under the same prefix keep their trust.
- Only what changes what is published becomes a GitHub annotation (`src/annotate.ts`): left-out approvals, dropped publisher claims, `deprecated`/`deleted` MCP servers, and entries left out of the ARD manifest. Every other warning stays a `console.warn`, since GitHub shows only ten annotations per step.

## Key conventions

- **IDs**: Reverse-domain notation with `/` separator (e.g., `io.github.anthropics/code-review`)
- **Filenames**: ID with `/` replaced by `--` + `.json` (e.g., `io.github.anthropics--code-review.json`)
- **Directories**: `mcp/`, `skills/`, `plugins/`, `agents/`, `marketplaces/` (fan out into plugin approvals), `sandbox-extensions/` (a git approval fans out into per-extension entries; an image approval is one file per Docker kit, e.g. `io.docker--sbx--claude.json`)
- **Schemas**: `schemas/*.schema.json` — source of truth for all approval formats
- **Pure functions**: Core validation and consolidation logic has no I/O for testability. I/O wrappers are thin layers on top.

## Project layout

```
schemas/                    JSON Schema definitions (agent-plugins/: bundled Agent Plugins spec schemas, verbatim)
src/
  validate.ts               Validation (schema + cross-checks)
  consolidate.ts            Consolidation pipeline (collect, enrich, write)
  source-conflicts.ts       Approvals of one ID naming different sources (which one stands, what is left out)
  annotate.ts               Warnings that change what is published, as GitHub annotations in Actions
  skill-source.ts           Skill enrichment (sparse checkout, frontmatter, hashing)
  plugin-source.ts          Plugin enrichment (sparse checkout, manifest + contents, Agent Plugin verdict)
  agent-plugin-conformance.ts  Agent Plugin conformance (pure, over plugin.json, mcp.json and SKILL.md contents)
  agent-source.ts           Agent enrichment (HTTP fetch, parse, hash)
  marketplace-source.ts     Marketplace expansion (parse marketplace file, resolve + derive plugin IDs)
  marketplace-output.ts     Marketplace files the registry publishes (Claude Code format, aggregate + per org)
  apm-policy-output.ts      APM policies the registry publishes (one apm-policy.yml per org, from its approvals)
  ard-output.ts             ARD manifest the registry publishes (pure, from the consolidated output)
  sandbox-source.ts         Sandbox extension enrichment (clone, discover tools/* and features/*, parse spec, hash)
  docker-kit-source.ts      Docker kit enrichment by image (Docker Hub token, resolve tag to index digest, parse descriptor annotation)
  git-source.ts             Shared git helpers (clone at a ref, list remote branches, decide whether latest needs a second fetch and record it)
  server-key.ts             Server keys (deriving one from a generic config, reading a config's key, grouping collisions)
  anthropic-registry.ts     MCP server lookup (latest version and its status)
  cli-validate.ts           CLI entry: validate a vendor repo
  cli-consolidate.ts        CLI entry: consolidate all vendors
  check-updates.ts          Approvals behind their source, read from a consolidated feed
  cli-check-updates.ts      CLI entry: report approvals behind their source
  consolidation-fixtures.ts Fixture world for the consolidation snapshot (repos, approvals, canned HTTP)
  cli-consolidate-fixtures.ts  CLI entry: check or update the consolidation snapshot
fixtures/consolidation/expected/  Consolidation snapshot: what the fixture world publishes, committed
website/                    React + Vite static website
cli/                        `ai-registry` CLI: installs approved skills and plugins (plugins at the approved commit, per tool) through their own installers
skills/                     Claude Code skills for generating approvals
vendors.json                Registered vendor repos
```

## Commands

```bash
npm run check               # typecheck + lint + format check + tests
npm test                    # tests only (Node.js built-in test runner via tsx)
npm run validate-vendor -- <path>   # validate a vendor repo
npm run consolidate         # consolidate all vendors to dist/api/v1/
npm run consolidate:fixtures [-- --update]   # check (or update) the consolidation snapshot
npm run check-updates -- [path|url]   # report approvals behind their source, from dist/api/v1/all.json by default
npm run dev                 # consolidate + start website dev server
npm run format              # auto-format with Prettier
```

## Testing

Tests use Node.js built-in `node:test` with `assert/strict`. Pure functions are tested directly; the few network calls are mocked at `fetch`, and git work runs against local fixture repositories. Run with `npm test`.

**Consolidation snapshot.** `src/consolidation-fixtures.ts` defines a fixed world (organizations, source repositories built with stable SHAs, canned MCP registry, agent card and Docker Hub responses), and `fixtures/consolidation/expected/` holds everything consolidation publishes for it. A test fails whenever the code publishes something else, so every change to the published output shows up as a diff of that directory, and CI labels the PR `changes-consolidation`. The snapshot only covers what the fixture world exercises.

## Before committing

**MANDATORY: run `npm run format` before every commit.** Do not skip this, even for small or "obviously fine" changes — unformatted code must never be committed. After formatting, run `npm run check` (typecheck, lint, format verification, and tests) and confirm it passes before committing.

**Consolidation changes:**

- A change to what consolidation publishes adds or adjusts a case in `src/consolidation-fixtures.ts`, so the snapshot exercises it, then regenerates the snapshot with `npm run consolidate:fixtures -- --update` and commits it. Never edit `fixtures/consolidation/expected/` by hand.
- When the snapshot changes, the PR description's **Consolidation output changes** section, under **Breaking changes** (`.github/pull_request_template.md`), says what changes in the published output and why, and its box is ticked if clients have to follow. Leave the section empty when it doesn't change.

## When editing

- Schemas are the contract — change schemas first, then update validation and consolidation to match.
- `installConfigs` and `tools` are optional. Handle missing values with `?? []`.
- Validation phases: 1 schema, 2 MCP registry (warns on a deprecated or deleted server), 3 skill sources, 4 plugin manifests (Agent Plugin issues as warnings), 5 agent cards, 6 marketplace expansion, 7 sandbox extension sources (Docker kit images too). Phases 2–7 warn and never block.
- The skill, plugin, and sandbox extension steps record latest only when given a `RemoteBranchesLookup` (`src/git-source.ts`). Consolidation passes one shared lookup. Vendor validation passes none, so it does no extra network work. Docker kits need no lookup: their latest is the digest just resolved, in validation too.
- The second fetch that computes `latestHash` must go through the same function that produced `contentHash`, or the two stop being comparable.
- Website types in `website/src/types.ts` mirror but don't import from `src/consolidate.ts` — keep them in sync manually.
- `cli/` is a client of the published feed only: it imports nothing from `src/` or `website/`. Its types, `approvedTarget`, `cliSource`, skills command rules (`cli/src/skillsAdd.ts`) and plugin tools (`cli/src/pluginTools.ts` and the per-Tool planners it lists) mirror the website's by hand, so a change to `website/src/types.ts`, `installCommand.ts` (its plugin install rules included), `approvedTarget.ts` or `cliSource.ts` needs the CLI edited too. Each website file names its mirror.
- Guidance for implementing clients exists twice on purpose: `skills/implement-registry-client/` for agents, `/docs/clients` (`website/src/pages/docs/ClientsPage.tsx`) for people. Each is complete and neither links to the other, so a rule that changes needs both edited. Drift here is accepted, not a bug to fix by merging them. `/docs/apm` is about one tool, not about implementing a client, so it has no twin.
- `src/marketplace-output.ts` and `src/apm-policy-output.ts` are the two tool-specific renderings outside the website, deliberately: `installCommand.ts` and `enclaveCommand.ts` produce a string for a human to copy, while a marketplace file or an APM policy has to exist at a URL in the API surface. The commands that use one are still website-only, in `website/src/marketplaceCommand.ts`, `website/src/apmSetup.ts` and `website/src/apmCommand.ts`.
- Install commands live only in the website, never in the consolidated JSON: skills and plugins in `website/src/installCommand.ts`, Enclave sandbox extensions (`enclave tools|features add ...`) in `website/src/enclaveCommand.ts`, Docker kits in `website/src/sbxCommand.ts`, APM's skill install in `website/src/apmCommand.ts`.
  - A command holds a value from the feed only when it is safe to paste into a shell: `isShellSafe` in `website/src/shellSafe.ts`, mirrored in `cli/src/shellSafe.ts` for the steps the CLI prints (`apmCommand.ts` and `sbxCommand.ts` have their own, narrower checks). Otherwise there is no command, never a quoted one, since quoting differs between shells.
  - The skill page shows the registry CLI's `npx @eclipsefdn/ai-registry install skill <skillId>` (`registryCliSkillCommand`), never `npx skills add`, and only where `skillsCommand` builds a command, since the CLI hands the skill to the skills CLI by the same rules.
  - `skillsCommand` and the Enclave command carry `source.ref` (`#<ref>`, `--ref <ref>`), or `source.commit` in its place when `approvedTarget` says pinned, since a tag can be moved and the commit is what was hashed. The Enclave command is undefined for non-GitHub sources, since Enclave's `owner/repo` shorthand assumes github.com, and for a Docker kit.
  - The skill page also shows `apm install <folder URL>` (`apmSkillCommand`, checked against APM 1.0.0): `https://github.com/<owner>/<repo>/tree/<source.commit>/<source.path>`, or `/-/tree/` on gitlab.com, built from `source.url` and `source.path` as written (less a leading `./`, which the policy's pattern drops too), since an organization's APM policy lists the same and matches the path case-sensitively. Website-only: `cli/` installs skills through its own route and has no mirror of it.
    - Always `source.commit`, never the ref. Undefined without a full SHA, on any other host, and for a skill at the repository root, which APM installs as a plugin when the repository also holds a plugin manifest.
    - No `--skill`, which makes the whole repository the install's identity, so a path-level policy blocks it. No `--target`: APM picks the tools the project is set up for and stops in a project with none, which the page's note says.
    - The plugin page gets no APM tab in `pluginInstallOptions`. It links each organization in `publishedMarketplaces` to that organization's "Use with APM" block (`apmBlockLink`: `/orgs/<id>?tab=plugins#use-with-apm`; `OrgPage.tsx` reads `tab`).
  - A Docker kit's command pins `source.digest`, never the tag, since the tag can move on to a build nobody approved: `sbx run docker.io/sbx/<kit>@sha256:<digest>` for a workload (`sbxRunCommand`), `sbx run <agent> --kit docker.io/sbx/<kit>@sha256:<digest>` for a mixin (`sbxMixinCommand`). A mixin's agent is the first of the descriptor's `requires` that is exactly one of `SBX_BUILT_IN_AGENTS`; otherwise the command keeps `<agent>` and the page lists the built-in agents. No workspace argument (`sbx` mounts the current directory) and no allowlist step (`docker.io/` is in `sbx`'s default `kit.allowedSources`).
- Plugin install rules all sit behind `pluginInstallOptions`, which returns the ordered per-tool instructions the plugin detail page renders as tabs; a new tool or rule goes there. Above the tabs the page shows the registry CLI's `npx @eclipsefdn/ai-registry install plugin <pluginId>` (`registryCliPluginCommand`) for every plugin, ungated, since the CLI asks which tool to install into and says why one can't take it; the tabs stay for anyone who'd rather not run it. Which tools it returns follows the verdict, since the registry backs the Agent Plugins specification: Kiro, Claude Code, Codex and VS Code for an Agent Plugin; Claude Code and `npx plugins` for one that isn't; all five when `isAgentPlugin` is missing, which means unknown and passes every verdict check (the ref, host, commit, path and marketplace-file checks still apply). Per tool:
  - **Kiro** — the `sourceTreeUrl` for "Import power from GitHub", pinned to `source.commit`: Agent Plugin on github.com with a commit, ref or not.
  - **Claude Code** — one entry per `publishedMarketplaces` record (add the organization's published marketplace, then install `<entryName>@<marketplaceName>`), Agent Plugin or not and ref or not, since the published entry pins `sha`; none without the field or `source.commit`. Warns, naming the servers, when `containedMcpServers` isn't empty and `mcpConfigFiles` is (empty, not missing): Claude Code would install the plugin without them.
  - **Codex** — Agent Plugin with a commit whose first-found Codex marketplace file (order in `CODEX_MARKETPLACE_FILES`) has an `entryName`: `codex plugin marketplace add <owner/repo or git URL> --ref <commit>`, then `codex plugin add <entryName>@<marketplaceName>`, ref or not, since `--ref` pins the `local` entry with the file.
  - **VS Code (GitHub Copilot)** — Agent Plugin on github.com only. When the first-found VS Code marketplace file (order in `VS_CODE_MARKETPLACE_FILES`) has an `entryName`: **Chat: Add Marketplace** with `owner/repo#<commit>`, then install `<entryName>`, needing a commit, ref or not, and unavailable when that file sets a non-empty `pluginRoot`, under which VS Code resolves every entry. When none of those files is present (or `marketplaceFiles` is missing), for a root Plugin with no ref: **Chat: Install Plugin from Source** with `owner/repo`, never `#<sha>`, which VS Code ignores but still displays. Both warn, naming the servers, when a contained MCP server has `usesPluginData` (`${PLUGIN_DATA}` isn't expanded by VS Code).
  - **`npx plugins`** — only for a Plugin that isn't an Agent Plugin, and replaced by a note whenever the approval names a ref, branch included, because the plugins CLI can't target one (the suppression goes away once it can). Warns that it installs every plugin in the repository, since the CLI can't select one. For a Plugin known not to be an Agent Plugin, its lead says, without naming the specification, that the plugin isn't in the format agents share.
  - A returned tool that the rules above give no entry comes back `unavailable` with the first reason that stops it, and its tab is marked instead of hidden. Tools that can install come first, then the unavailable ones, each group in the order Kiro, Claude Code, Codex, VS Code, `npx plugins`.
  - The reasons, and the "Not an Agent Plugin" line between the Install heading and the CLI command, say that a tool can't install the plugin, never that the plugin is risky: it is approved either way.
- `ai-registry install plugin` follows the plugin install rules above except where a terminal does better, and only there: a plugin that isn't an Agent Plugin gets Claude Code only, Kiro installs through `kiro-cli powers install` on a snapshot of the approved commit from any host (the IDE import step only as the github.com fallback), VS Code installs through `chat.pluginLocations` on a kept snapshot for any host, path or ref, in the default profile only, and Claude Code uses one organization's marketplace, the first the guardrail accepts, rather than one entry per `publishedMarketplaces` record.
- Docs pages live under `/docs` with a sidebar driven by `website/src/components/docs/docsNav.ts`. Section titles come from that file via `DocsSection`, so a section is added by adding it there and rendering `<DocsSection id="...">` on the page.
