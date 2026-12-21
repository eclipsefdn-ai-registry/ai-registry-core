# MCP Server Research Pass

Research pass looking for MCP servers (both registry-listed and self-published) a vendor has
published since the last run, verified as genuinely vendor-published, staged as a local feature
branch per vendor repo (never pushed). Read `conventions.md` first — it covers repo hygiene,
branching/commit/validate, the cache file shape, the verification checklist, and the self-update
rule, shared across all three research passes (its non-GitHub-host gap note does not apply here —
see below for the MCP-specific equivalent). This file only covers what's specific to MCP servers.
Also read `create-mcp-approval` for the approval file format this pass produces, and
`create-inferred-vendor`'s "MCP servers — check both paths" section for the
registry-listed-vs-self-published distinction this pass leans on.

Unlike plugins and skills, MCP servers aren't discovered by scanning git repos for a manifest
filename — there is no fixed `mcp.json`/`SKILL.md`-style file convention to code-search for. The
canonical discovery path is the **official MCP registry** first, WebSearch second, for servers the
vendor publishes without ever registering.

## Workflow

1. **Load the cache** — read `cache/mcp-sources.json`. For each vendor: known GitHub orgs (for the
   self-published-search fallback), sources already approved (skip these), and previously rejected
   candidates (skip re-verifying unless `lastChecked` is more than ~90 days old).
2. **For each vendor in `vendors.json`** (parallelizable — dispatch one subagent per vendor for
   the research step, since vendors are fully independent; keep branch/commit work in the
   dispatching thread so git state stays predictable), do the following:
   - **Get a clean local repo and read current state** — per `conventions.md`. Read
     `organization.json` and every `mcp/*.json`. Build the set of already-approved `serverId`s
     (registry-listed) and self-published server identities (by `config`/`metadata`, since a
     self-published entry has no `serverId` to key off of the same way) so you never re-suggest
     something already there.
   - **Registry-listed path (primary)**: query
     `https://registry.modelcontextprotocol.io/v0.1/servers?search=<vendor-name-or-org>` for
     servers whose `serverId` namespace matches this vendor (e.g. `io.github.<vendor-org>/*`).
     Anything returned that isn't already in `mcp/*.json` is a candidate — for these, a normal
     approval is just `serverId` + `date`, since consolidation enriches name/description/version
     from the registry automatically.
     **A registry search that hangs is transient, not an empty result.** Under parallel load on
     2026-10-09 several `?search=` queries timed out past 120s and the identical query then returned
     instantly on retry. Retry before recording "no results"; recording a timeout as an empty search
     silently drops a vendor's whole registry-listed path for that run. `?limit=` appears
     unsupported and makes the request hang on its own. **Page with `cursor`**: one third-party
     server's 30 versions filled page 1 of `?search=gitlab` on 2026-11-20, and 15 more ids were
     behind it. **Search the bare vendor name as well as its namespaces.** `?search=google` found
     `io.github.google/three-live` and `io.github.google/agentmesh`, from new repos that no
     `com.googleapis` search reaches. **And search the vendor's product domains, not only its
     corporate one.** Anthropic registered `com.claude.platform/docs` (product domain claude.com)
     on 2026-10-20; runs searching only `com.anthropic` and `io.github.anthropics` missed it for two
     months. For Google, `firebase` and `gemini` reach ids (`io.github.firebase/*`) that
     `?search=google` doesn't. Record a search's size as distinct ids, not versions: the same
     `?search=openai` gave 92 and 136 results a month apart, both counting versions.
     **Also check already-approved registry-listed servers that carry their own `config`.** A
     search for new serverIds never notices a version bump that moves the endpoint:
     `com.atlassian/atlassian-mcp-server` 2.0.0 lists `https://mcp.atlassian.com/v2/mcp`, while the
     approval still says `/v1/mcp` (found 2026-10-16). One call per server,
     `/v0.1/servers/<id>/versions/latest?include_deleted=true`, and compare its
     `remotes[].url`/`packages` against the approval's `config`. Report a drift as a pre-existing
     issue rather than folding the fix into the audit commit.
     **Read the status in that same response** (`_meta["io.modelcontextprotocol.registry/official"]`).
     For a candidate, a `deleted` latest version is a reject unless its `statusMessage` explains a
     harmless removal (a rename or a merge, in which case the candidate is the server it names), and
     a `deprecated` one is a reject in favour of the successor its `statusMessage` names, if any.
     For an already-approved server, report either as a pre-existing issue. Without
     `include_deleted=true` a deleted server 404s like one that was never registered.
     **A `server.json` in the vendor's repo does not mean the server is registered.**
     `docker/hub-mcp` has declared `io.github.docker/hub-mcp` since 2026-08-27, but a direct
     `/versions/latest` lookup still 404s. Look the id up directly before treating it as registry-listed.
     **The converse also happens: a registry hit can be a server already approved under a minted
     id.** On 2026-10-16 the registry carried six `com.googleapis.<service>/mcp` entries whose
     endpoints were identical to existing self-published `com.googleapis/<slug>` approvals. Match
     a registry hit's remote URL against every approval's `config.url` before calling it new;
     the same match tells a genuinely different server apart (`memorystore.googleapis.com` is
     Valkey, not the approved `redis.googleapis.com`). **A match means the approval moves to the
     registry id, not that the registry entry is rejected.** Rename the file and `serverId`,
     keeping `date`, `metadata`, `config` and `selfPublished` as they are, in its own PR rather
     than the audit commit (`ai-registry-google#9` moved 13 this way). Recording the registry
     entry as a rejected duplicate instead keeps the minted id unverified every week: the 10-16
     and 10-30 runs did exactly that.
   - **Self-published path (secondary, bounded)** — a vendor can ship a working MCP server (often
     bundled into a product, or a scoped npm/PyPI package) without ever submitting it to the
     registry; don't skip this just because the registry search came back empty. Aim for ≤4
     queries/vendor:
     - WebSearch for the vendor name plus `MCP server`, and separately plus Model Context
       Protocol, and check the vendor's own developer blog/docs for a server announcement.
     - Check package registries for a scoped package under the vendor's own namespace (e.g.
       `@vendor/mcp-server` on npm) — useful both as a lead and as the actual connection config.
     - `gh api search/code -f q='mcpServers org:<org>'` per known GitHub org, as a precise
       supplement — many self-published servers ship an example `mcpServers` config block in
       their README or a sample config file. This only reaches github.com; a vendor bundling a
       closed-source server (nothing on GitHub at all) has to be found via the web/docs route
       above instead — there's no code-search equivalent for that case, so don't report "nothing
       found" without having tried the web route too.
     - Scope one WebSearch to the vendor's docs domains. On 2026-11-20 that found the NVIDIA
       Run:ai MCP server in product docs and release notes, where neither the registry nor GitHub
       showed it. It also found a documented docs server whose endpoint answered "MCP requires Ask
       AI, which is disabled" — a docs page is a lead, the handshake below is the proof.
       The converse holds too: one handshake against `/docs/mcp` on each vendor docs host is cheap
       and found three Anthropic servers on 2026-12-21, but a server that answers is approved only
       when a vendor page documents it (`claude.com/docs/mcp` answered and was rejected; the
       other two were documented). Where WebFetch returns an empty page, the docs site's
       `llms.txt` is usually readable and counts as the docs-domain listing
       (`atlassian.design/llms.txt`).
     - Check for a vendor-published "supported products"/"managed servers" catalog page (one
       WebFetch) — this can be a single high-yield source enumerating dozens of servers at once
       (see `docs.cloud.google.com/mcp/supported-products`, which alone surfaced 41 servers on
       2026-09-18); don't undercount this path's potential yield just because it's nominally
       "secondary" to the registry search. For a self-published server family sharing one apex API
       domain, mint serverIds as `<reverse-domain-of-apex>/<product-slug>` (e.g.
       `com.googleapis/bigquery` for `bigquery.googleapis.com`), analogous to the
       `com.gitlab.<group>/<name>` plugin-id convention for non-GitHub hosts. **When the vendor
       has registered a sibling server under a subdomain namespace, follow its pattern instead**:
       Anthropic registered `com.claude.platform/docs` for `platform.claude.com/docs/mcp`, so the
       unregistered `code.claude.com/docs/mcp` became `com.claude.code/docs`, not
       `com.claude/code-docs` (review, 2026-12-21). Google Workspace endpoints have the shape
       `<product>mcp.googleapis.com/mcp/v1` (`classroommcp`, `tasksmcp`), which a
       `<service>.googleapis.com` guess misses; the catalog page names them. **Before minting
       any such id, search the registry for that namespace** (`?search=com.googleapis`) — a vendor
       can register the same managed server under a per-service namespace
       (`com.googleapis.<service>/mcp`: confirmed for `composer`, `monitoring`, `run`, `sqladmin`,
       `container`, `compute`, `firestore`, `memorystore`, `datastream`, 2026-10-02). A registry
       hit avoids a duplicate id and dissolves the REGION-placeholder problem, since a bare
       registry-listed `serverId` needs no `config` at all. Then check the endpoints themselves
       per "Verifying a remote endpoint" at the end of this file.
     - A package registry is not only a lead and a source of connection config — it's the cheapest
       **ownership proof** when `api.github.com/orgs/<org>` isn't available because the vendor
       isn't on GitHub. One `registry.npmjs.org/<pkg>` fetch gave both `repository.url` (→ the
       gitlab.com project) and a `@gitlab.com` maintainer email for `lazy-mcp`, 2026-10-02.
     - A repo literally named `<vendor>-registry`/`<vendor>-catalog`/`mcp-registry` (e.g.
       `docker/mcp-registry`) needs the same open-submission check marketplace files get in the
       plugin pass — read its README before treating any listed entry as vendor-authored; an
       aggregator that accepts community PRs for third-party servers isn't a single self-published
       vendor server and doesn't fit the marketplace schema either.
     - Exclude a candidate that is a **framework/SDK building block** for embedding MCP-server
       capability into a downstream product, rather than a standalone artifact with a fixed,
       connectable config (no fixed command/serverUrl — availability is per-deployment). Example:
       `@theia/ai-mcp-server` lets _other_ Theia-based applications expose an MCP endpoint at a
       deployment-specific port; it isn't itself an installable server. Same exclusion class as
       `.claude-plugin/`-style tool-specific manifests for plugins/skills.
       **The test is "is this a building block for _other_ vendors' products", not "is the host
       per-deployment".** A server you install into your own instance of the vendor's own product
       is a real, approvable artifact — it just can't carry a `config`.
       `mcp-server-config.schema.json`'s `url` is `format: uri`, and ajv rejects
       `https://<your-teamcity>/app/mcp` and `https://{host}/app/mcp` alike (verified directly,
       2026-10-09). Publish `metadata` + `selfPublished: true` with **no** `config` — the same shape
       a bare registry-listed entry has — rather than fabricating an `example.com` host or rejecting
       the server. `com.jetbrains/teamcity-mcp` is the worked example.
       **Open for the January 2027 run:** the nvidia cache still rejects four servers of exactly this
       kind (Config Manager, Inference Builder, the Nemotron Speech MCP server, GeoNeMo's), on the
       older reading. Review on 2026-12-21 deferred them: re-evaluate all four under this rule
       together, rather than one at a time.
   - **Drop anything already approved** (registry-listed `serverId` match, or a self-published
     entry whose `config`/`metadata` clearly describes the same server already in `mcp/*.json`) or
     already in the cache's `rejected` list.
   - **Drop anything already covered by an approved (or marketplace-fanned-out) Agent Plugin's
     `mcp.json`.** Per `AGENTS.md`, a plugin's bundled MCP servers are surfaced as read-only
     `containedMcpServers` metadata through the plugin approval, not as separate standalone MCP
     entries — same principle as the skill research pass's equivalent rule for a plugin's
     `containedSkills`. Cross-check candidates against this vendor's `plugins/*.json` (and any
     fanned-out marketplace entries) before treating a plugin-bundled MCP server as a new finding.
     This applies even when the containing plugin isn't agent-plugins.org-approvable — a
     Claude Code-native plugin bundle's `.mcp.json` (a `.claude-plugin/plugin.json` sibling) is
     still tool-packaging detail, not a standalone self-published server, for the same reason a
     Claude Code-native plugin's `SKILL.md` files aren't standalone skills. **Unless the vendor
     publishes it standalone as well.** Client-neutral setup instructions or a listing on the
     vendor's own docs domain make it a standalone candidate. The rule was settled at review on
     2026-12-21 with Atlassian's Forge and Design System servers, both bundled in the approved
     forge-skills plugin and both documented for standalone setup on Atlassian's domains
     (`com.atlassian/forge-mcp-server`, `com.atlassian/ads-mcp-server`). Docker's docs server
     (`com.docker/docs-mcp`, 2026-10-30) was the first case, but its PR closed unmerged when Docker
     took over its own repository, so it was never decided and is not a precedent. **Re-check
     `knownSources` lines marked "covered via … containedMcpServers"** when this rule applies:
     the Atlassian pair sat recorded that way from 2026-10-09 until 2026-12-21.
   - **Vendor skills are a cheap source of unlisted servers.** Grep newly found skill folders'
     `scripts/` and `references/` for `/mcp`, `mcpServers` and `127.0.0.1`. On 2026-10-30 this
     surfaced two Merchant API servers absent from Google's Cloud catalog page (their docs live on
     developers.google.com/merchant) and the local server built into NVIDIA App
     (`nvidia-app/references/connection.md`). A loopback URL passes `format: uri`; put port-fallback
     caveats in the config's `notes`.
   - **Verify every remaining candidate** against `conventions.md`'s checklist, plus: only treat a
     self-published candidate as the vendor's own if the vendor is the actual publisher/maintainer
     (confirmed via the checklist), never merely a recommended or bundled third-party server —
     this maps directly to `selfPublished: true` in the approval, which is exactly the field that
     makes that claim. Anything that doesn't clearly clear the bar goes to the reject pile with a
     one-line reason; it does not become an approval, and does not get asked about.
   - **A GitHub-hosted server's repo being archived is a separate check from ownership/authorship
     and the checklist above doesn't cover it** — `gh api repos/<owner>/<repo>` and check
     `"archived"`. A server can still be genuinely vendor-owned, registry-listed, and even
     technically installable while its source repo is archived (i.e. the vendor themselves marked
     it deprecated/unmaintained); treat that as a reject, not a pass, even though it clears every
     other bar (caught 2026-09-18 on `awslabs/mcp-server-for-oscal` — registry-listed at v0.4.0,
     ownership and authorship both clean, but archived since 2026-06-23).
   - **Stage genuine findings** — for a registry-listed server, write `mcp/<serverId>.json` with
     just `serverId` + `date` (no `metadata`/`config` needed) — consolidation enriches
     name/description/version from the registry, and the registry lookup (`lookupServer` in
     `src/anthropic-registry.ts`) never pulls connection info (`packages`/`remotes`), so a bare
     registry-listed entry genuinely has no connection instructions surfaced anywhere by default.
     For a self-published server, write `mcp/<serverId>.json` with `metadata: { name, description
}`, a `config` (`GenericMcpConfig`) built from the vendor's own published connection
     instructions, and `selfPublished: true` when the vendor is the actual publisher — see
     `com.jetbrains/mcp-server` in `ai-registry-jetbrains/mcp/` for a worked example.
     `selfPublished` is the publisher claim, not a marker for "absent from the registry": it is
     just as valid on a registry-listed approval, and absence alone never justifies it.
     **Before treating a candidate as absent from the registry, search the vendor's namespaces
     and match remote URLs**, not just a direct lookup of the id you'd mint. A
     `/v0.1/servers/<url-encoded-serverId>/versions/latest` 404 only proves that one id isn't
     registered, and a minted id always 404s: the 2026-09-18 run confirmed 13 Google servers
     "absent" that way, while Google had registered them as `com.googleapis.<service>/mcp` since
     March/April 2026. Search (`?search=<namespace>`, retrying a hang) and compare every hit's
     `remotes[].url` against the candidate's endpoint; only no match means absent.
     **`type` is required on every `config` variant, and the canonical remote spelling is
     `streamable-http` — never `http`.** Since ai-registry-core#95 the enum is
     `streamable-http`/`sse` for HTTP remotes, `ws` for WebSocket (header auth only, no OAuth),
     `stdio` for local; `oauth.scopes` is an **array**, not a space-joined string. `"http"` is the
     mcp.json/Claude Code spelling and is _deliberately rejected_ so the registry carries one
     canonical value per transport — translating to a tool's own spelling is a transform's job.
     **Read the current schema file before writing a batch of configs**; don't infer the enum from
     a neighbouring approval, and don't trust a remembered value. The 2026-10-02 run got this
     backwards in both directions at once: six vendor repos had correctly migrated to
     `streamable-http` ahead of the core change, the audit ran from a core checkout that predated
     it, concluded the _vendors_ were broken, and wrote 30+ new Google configs as `"http"` — all
     of which had to be migrated back. Two compounding failure modes to avoid: reading only
     `validate-vendor`'s summary verdict instead of the per-file lines, and validating against a
     core checkout behind `origin/main` (`git fetch && git log origin/main -- schemas/`).
     Create the `mcp/`
     directory first if the vendor repo has no prior MCP approvals. Branch, commit, and validate
     per `conventions.md`. A registry-not-found WARNING during validation is expected and fine for
     a still-propagating registry entry; any ERROR is not — drop and reject on ERROR.
   - **Check the vendor's own maturity label (GA / Preview / Beta / Developer Preview / etc.) when
     their docs distinguish one** — the schema has no field to carry that distinction through to
     the website, so an early-access entry shows up looking identical to a GA one. Not
     automatically a reject (it's still genuinely vendor-published), but flag mixed-maturity
     batches in the report explicitly rather than silently approving everything at the same
     confidence level — e.g. Google's official MCP catalog page separates a "Google Workspace MCP
     Servers (Developer Preview)" table from its GA/Preview Cloud tables; approved 2026-09-18
     without distinguishing the two in the commit message, caught on review 2026-09-21.
     **The converse goes stale too.** A self-published approval's hand-written
     `metadata.description` can carry the old label after the vendor moves the server to GA:
     `com.gitlab/orbit` still said "Beta" on 2026-10-30, after docs.gitlab.com announced Orbit as
     generally available in 19.5. When release notes announce a maturity change, re-read the
     descriptions of approved self-published servers and report the drift.
   - **If you do add a `config` (or `installConfigs`) to a registry-listed entry to fill that
     connection-info gap, don't build it from the registry's own `packages`/`packageArguments`
     data alone — cross-check the vendor's own current getting-started/setup docs page.** The
     registry submission can be stale or incomplete relative to what the vendor actually
     documents: AWS's registry entries for `aws.api.us-east-1.ecs-mcp/server` and
     `aws.api.us-east-1.eks-mcp/server` list only a bare `uvx mcp-proxy-for-aws <url>` positional
     invocation, but AWS's own getting-started pages (`docs.aws.amazon.com/.../ecs-mcp-getting-started.html`,
     `.../eks-mcp-getting-started.html`) show every example additionally requires a `--service
<name>` flag with no default — omitted, the config silently doesn't work. Caught 2026-09-20/21
     only by fetching the vendor's live docs, not from the registry data.
   - **A region embedded in a `serverId` (e.g. `aws.api.us-east-1.ecs-mcp/server`) does not by
     itself mean the region should be hardcoded in the config.** Check whether the vendor's own
     docs present it as a fixed value or a `{region}`/`<region>`-style placeholder the user is
     instructed to replace — AWS's docs do the latter for these entries even though the one
     registered `serverId` happens to say `us-east-1`, because the underlying service spans
     multiple regions and only one region's entry has been registered so far.
   - **The generic root `config` (`GenericMcpConfig`) currently has no field to explain what a
     `<placeholder>` means** (tracked as ai-registry-core#122; `GenericConfigView` on the website
     only renders one fixed, generic caveat, never anything placeholder-specific). Until that's
     resolved, when a connection command has a non-obvious placeholder (region, profile, endpoint,
     etc.) that a reader needs explained, prefer a tool-specific `installConfigs` entry with an
     `instructions` string over the bare root `config` — see the `kiro` entries added to
     `aws.api.us-east-1.ecs-mcp--server.json`/`eks-mcp--server.json` for a worked example. If the
     placeholder is genuinely self-evident (a bare URL, an npm/PyPI package name with no
     variables), the plain root `config` is still fine.
   - **Update the vendor's cache entry** — confirmed `githubOrgs`, `lastChecked` = today, newly
     approved sources appended to `knownSources.mcpServers`, new rejections appended with reason
     and date.
3. **Write back `cache/mcp-sources.json`** with all vendor updates from the previous step.
4. **Report a summary**: per vendor — branch created (if any) and files added, candidates
   rejected and why, or "nothing new" / "skipped: dirty working tree". This is a staged proposal;
   pushing and opening PRs is a separate, human decision.
5. **Self-update** — per `conventions.md`'s rule, every run, no exceptions.

## MCP-specific gap: unreachable self-published servers

There's no `unsupportedHost` equivalent here the way there is for git-hosted plugins/skills — the
registry-listed path works identically regardless of where a vendor is otherwise hosted. The real
gap is a self-published server with **no public trace at all** (closed-source product, no README
config sample, no blog post): if the registry search and the bounded web search both come back
empty, report "nothing new" for that vendor, not a special gap category — there's nothing further
to try boundedly, and an unbounded crawl isn't this skill's job.

## Verifying a remote endpoint

**Prove the endpoint actually speaks MCP — a status code is not proof.** A bare `GET` returning
405 only shows something is listening and the method is wrong. Send a real handshake:

```
curl -s -X POST -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"ai-registry-check","version":"1"}}}' \
  <url>
```

A conformant server returns `result.serverInfo` and `result.capabilities` (confirmed 2026-10-04
against `https://api.klibs.io/mcp` → `serverInfo.name: klibs-mcp-server`). The
`Accept: application/json, text/event-stream` header is mandatory per the Streamable HTTP spec —
omitting it yields a 400 that reads like a broken endpoint.

**A `401` carrying `WWW-Authenticate: Bearer realm=…, scope=…, resource_metadata=https://…/.well-known/oauth-protected-resource/<path>`
is itself positive proof the endpoint speaks MCP.** That header is the MCP authorization spec's
RFC 9728 protected-resource response, and no plain REST 401 emits it (confirmed 2026-10-09 against
`https://gitlab.com/api/v4/orbit/mcp` → `scope="mcp_orbit"`). An OAuth-gated server can never
complete the handshake above anonymously, so without this signal it would read as unverifiable.

**When the vendor publishes a catalogue page, cross-check every minted id's endpoint against that
page rather than trusting a transcription.** Extract the URL from each approval file and grep the
fetched page for it; all 31 new Google entries were re-verified this way on 2026-10-04. **Diff the
page week over week by distinct product name, not by row** — `docs.cloud.google.com/mcp/supported-products`
returns 594 rows but only 80 distinct products, and collapsing the regional duplicates (`awk` on
`section | product`) made the 2026-10-09 diff against `knownSources` exactly one line long. Key the
duplicate check on the **endpoint URL, not the product slug**: a product name need not match its
host (`Service Metadata API` → `cloud.googleapis.com`). A bare registry-listed approval has no
`config.url` to match, so match the page against the registry's `remotes[].url` for those, or it
shows up as a false "new" (memorystore, 2026-11-20). Google's managed servers answer an anonymous
`tools/list`, which gives an accurate description for free.

**A vendor's "AI tools" docs pages are a cheap lead.** kotlinlang.org/docs/ai-for-development.html
led to the Compose Hot Reload MCP server on 2026-11-20.

**Distinguish enumerable from combinatorial endpoint sets.** A product with a small, fixed set of
global hosts and one toolset path each is approvable as one entry per toolset — Security Command
Center ships `securitycenter…/mcp/investigate` plus `securitycentermanagement…/mcp/manage-services`
and was approved as two. A product whose endpoints multiply across regions × toolsets is not:
Gemini Enterprise Agent Platform shows **432** distinct `aiplatform` URLs on that same page, and
Secure Source Manager is per-region × per-toolset. Count the matches on the page before deciding.

A hostname containing a region (e.g. `ces.us.rep.googleapis.com`) is still approvable when it is
the _only_ one published, since there is nothing for a user to substitute — but say so explicitly
in the commit and flag it for recheck if the vendor adds regions.
