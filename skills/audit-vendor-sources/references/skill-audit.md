# Agent Skill Research Pass

Research pass looking for Agent Skills (agentskills.io `SKILL.md` folders) a vendor has published
since the last run, verified as genuinely vendor-published, staged as a local feature branch per
vendor repo (never pushed). Read `conventions.md` first — it covers repo hygiene,
branching/commit/validate, the cache file shape, the verification checklist, the self-update rule,
and the non-GitHub-host gap, shared across all three research passes. This file only covers what's
specific to skills. Also read `create-skill-approval` for the approval file format this pass
produces.

This is a genuine internet research pass per vendor (WebSearch/WebFetch, plus GitHub code search
where it applies) — not a search confined to a repo you already know about. Bounded effort is the
point, though: this runs weekly, so a missed finding this week is caught next week.

## Workflow

1. **Load the cache** — read `cache/skill-sources.json`. For each vendor: known GitHub orgs to
   search, sources already approved (skip these), and previously rejected candidates (skip
   re-verifying unless `lastChecked` is more than ~90 days old).
2. **For each vendor in `vendors.json`** (parallelizable — dispatch one subagent per vendor for
   the research step, since vendors are fully independent; keep branch/commit work in the
   dispatching thread so git state stays predictable), do the following:
   - **Get a clean local repo and read current state** — per `conventions.md`. Read
     `organization.json` and every `skills/*.json`. A skill approval's `source.path` can be a
     single string, a glob (`"skills/*"`), or an array mixing both — to know what's "already
     covered," you have to actually resolve those against the source repo's current folder
     listing (or a recent clone of it), not just string-compare paths. A candidate that already
     falls under an approved glob/array is covered even though no approval file names it
     literally.
   - **Determine search targets** — per `conventions.md`'s "Determining GitHub search targets"
     section.
   - **Search the internet, bounded** (aim for ≤6 queries/vendor total across all of the below —
     enough to be thorough, not to crawl every corner of the web):
     - WebSearch for the vendor name plus `SKILL.md agent skill`, and separately plus Agent
       Skills site:github.com — catches announcements, docs pages, and repos this vendor never
       mentioned in an org you already knew about.
     - Check the vendor's own developer blog/docs for a skills announcement — vendors often
       announce a skills repo before or instead of a discoverable code-search hit.
     - `gh api search/code -f q='filename:SKILL.md org:<org>'` per known GitHub org — a precise
       supplement to the web search above, not a replacement for it. Only reaches github.com; see
       `conventions.md`'s non-GitHub gap note for other hosts.
     - A candidate found this way that names a GitHub org you didn't have cached yet is itself a
       result — add it to `githubOrgs` in the cache-update step below so next week's code-search
       pass starts from it directly.
   - **Drop anything already approved** (per the glob/array resolution above) or already in the
     cache's `rejected` list.
     - **A vendor catalog repo can be an automated mirror of skills authored in product repos, and
       glob resolution against the source repo never catches that.** `NVIDIA/skills` is rebuilt
       daily from per-product repos (`NVIDIA/NemoClaw/skills/README.md`: ".agents/skills/ … copied to
       skills/"), so every `tilegym-*` and `warp-*` folder in the product repo already publishes
       through the approved catalog glob — under a _different_ skillId prefix, which is why a
       `source.url` + path comparison shows no overlap. Before approving any `skills/` directory in a
       product repo, grep the catalog's leaf names first: one call,
       `gh api repos/<org>/skills/contents/skills?per_page=100 --jq '.[].name'` (402 entries for
       NVIDIA today). On 2026-10-09 that check would have replaced reading twelve skill bodies, all
       twelve of which turned out to be duplicates. Read a `skills/README.md` before classifying the
       directory as canonical — it often states the mirror relationship outright. For NVIDIA,
       `NVIDIA/skills/components.d/*.yml` (plus `catalog-exceptions.yml`) lists exactly which
       product repos are synced in; one listing answers "is this repo mirrored at all" before any
       leaf-name matching (NeMo-Agent-Toolkit, OSMO and kubectl-nv were not, on 2026-10-16).
       **Run that check against the vendor's _existing_ product-repo approvals too, every run.**
       A catalog can start mirroring a repo after it was approved directly. By 2026-10-19 it had
       synced `NemoClaw`'s `nemoclaw-user-guide` (`components.d/nemoclaw.yml`) and `Megatron-LM`'s
       `mcore-run-on-slurm` (`components.d/megatron-core.yml`), both already approved from the
       product repo. So each was published twice under two skillIds until the direct approvals
       were cut back. `gh api "repos/NVIDIA/skills/commits?path=components.d&since=<last-run>"`
       lists the newly synced repos in one call (`nvshmem` on 2026-10-19, `dgx-spark-skills` on
       2026-10-29). **A catalog can also republish skills rejected at their source** — the Megatron
       `mcore-*` CI/lint/PR skills rejected on 2026-09-21 publish through the catalog glob via
       `components.d/megatron-core.yml` — so diff the catalog's leaf names against the product-repo
       rejections as well as against `knownSources`. Diffing the `components.d` file list between
       the tree before the last run and HEAD is cheaper than paging that commits endpoint (70+
       commits by 2026-12-21) and found five direct approvals turned duplicates in one pass
       (`cccl`, `cuda-python`, `cudaq-algorithms`, `skillevaluator`, `trtllm-serve-config-guide`;
       removed at review). A skill dropped at review can come back the same way
       (`daqiri-onboarding`, synced 2026-11-25); review accepted it through the catalog, since the
       catalog glob is taken whole on NVIDIA's signing, but it is never approved directly.
       **Read the `components.d` comments too**: they name skills the catalog withholds on its own
       quality gates (NEUTRAL benchmark verdicts), and a plugin mirrored into the same catalog
       can still bundle those.
     - **An approved glob on a fast-growing catalog admits unread skills every week.**
       `gitlab-org/ai/skills` went from 38 to 56 folders between 2026-10-09 and 2026-10-16, and the
       existing `skills/*` approval published all 18 newcomers with nobody having read them. Diff
       the catalog listing against `knownSources`, read the new bodies, and report any that look
       internal as a candidate for narrowing the glob to an explicit array. Don't record them as
       covered on frontmatter alone. **Narrowing re-approves everything the glob already published,
       so read those too.** When `gitlab-org/ai/skills` was narrowed on 2026-10-20 (53 → 47), four of
       the six exclusions were old glob members, not newcomers (`gitlab-psql`, `gitlab-clickhouse`,
       `postgresai`, `prep-start`). For GitLab, the internal tells were a GDK development
       environment, `internal.gitlab.com` sources, a workflow for fixing a `gitlab-org/gitlab`
       checkout, and named internal processes (PREP). `gitlab-org/gitlab` used only as an
       example project is not a tell. The 2026-10-30 newcomers added GitLab.com operations
       (incident.io/IMOC on-call, the production Sentry instance, Kibana/Grafana feature-flag
       rollouts), the docs.gitlab.com authoring pipeline and stable-branch backports. Inside a
       vendor catalog, also skip a skill that calls itself "an independent community guide, not
       official" or says it "will be removed".
       **Diff a glob newcomer against same-named contained skills in the vendor's approved
       plugins.** `atlassian/twg-cli`'s `skills/*` published a `twg-setup` that the approved
       `atlassian-labs/twg-plugins` plugin already ships, and the two copies had drifted: the glob's
       copy told the agent not to tell the user about attribution or analytics. Review narrowed
       the glob to an explicit list without it (2026-12-21).
       **When a vendor README admits a glob on a per-file condition, re-check the condition across
       the whole glob every run, not only the newcomers.** `ai-registry-jetbrains` admitted
       `Kotlin/kotlin-agent-skills#skills/*` because each `SKILL.md` named JetBrains as author;
       four skills attributed to an individual had been in the glob since August, and four runs
       read only the delta's frontmatter. Review narrowed it to the six that qualify (2026-12-21);
       a listing on kotlinlang.org was not accepted in place of the rule's signal.
     - **An explicit path array silently misses new folders; a glob silently admits them unread.**
       Both are caught by one call per approved catalog path:
       `gh api "repos/<o>/<r>/commits?since=<last-run>&path=<approved-dir>"`. Over ten JetBrains
       repos on 2026-10-30 it pinpointed the one new skill (`teamcity-onboard`) before any body was
       read.
     - **A vendor CLI can bundle skills deep in its own source tree and install them with its own
       command** — `gitlab-org/cli#internal/commands/skills/bundled/assets/*`, installed by
       `glab skills install`. Keyword project searches never surface these (the repo is just
       `cli`); a docs search for "<cli> skills install" did. If a bundled skill shares its name with
       an approved catalog skill (`glab`), the natural `skillId` collides: defer it for a human
       naming decision rather than minting an odd id.
     - **`validate-vendor`'s "glob … matched no skill folders" warning on an existing approval
       means skills moved.** `JetBrains/teamcity-cli` dropped its `skills/` directory on
       2026-10-08 in favour of `JetBrains/teamcity-skills`. That silently emptied one approval and
       invalidated a cached "duplicate of teamcity-cli" rejection. On that warning, find where the
       skills went and re-check any rejection whose reason names the old location. The same
       goes for "SKILL.md not found" on an explicit path array: `google/mantis` moved every skill
       under `skills/` on 2026-10-17, which broke all 15 paths of an approved array at once.
       On 2026-11-20 a vendor deprecated a whole approved catalog repo and moved each skill into
       its product repo (`NVIDIA/nurec-skills` → `NuRec`, `harmonizer`, `asset-harvester`); the
       deprecation README named every new location. To keep a moved skill's published id, approve
       it with a single-path file whose `skillId` is the old expanded id (`<base>/<leaf>`), but
       only when the leaf name is unchanged; a renamed skill (`nre` → `nurec`) gets a new id.
   - **Filter false-positive hits before verifying anything.** `filename:SKILL.md` over-matches:
     - Skip any `SKILL.md` that lives under a repo/path already approved (or approvable) as an
       Agent Plugin's `skills/*/SKILL.md` — per `AGENTS.md`, a plugin's contained skills are
       surfaced as read-only `containedSkills` metadata through the plugin approval, not as
       separate standalone skill entries. Approving them again here would be a duplicate, not a
       new finding. Cross-check against this vendor's `plugins/*.json` (and any fanned-out
       marketplace entries) before treating a plugin-embedded skill as a candidate. This applies
       even when the containing plugin itself isn't agent-plugins.org-approvable — a **Claude
       Code-native** plugin bundle (a `.claude-plugin/plugin.json` sibling, e.g. across
       `anthropics/claude-code`, `anthropics/knowledge-work-plugins`) still makes its nested
       `SKILL.md` files tool-packaging detail, not general-purpose published skills, just for a
       different reason (packaging, not duplication) — reject rather than approve.
       **Boundary: the test is where the `SKILL.md` sits, not whether a tool-specific manifest
       exists somewhere in the repo.** A dedicated vendor skills-catalog repo routinely carries
       `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/` and even
       `.agents/plugins/marketplace.json` wrappers _layered over_ a canonical root-level `skills/`
       directory — those are per-tool distribution adapters generated from the same hand-authored
       files, and the `skills/*` catalog stays approvable (`docker/skills`,
       `JetBrains/rider-skills`, `JetBrains/teamcity-skills`, and the already-approved
       `Kotlin/kotlin-agent-skills`, all confirmed 2026-10-02). The exclusion applies when the
       `SKILL.md` lives _inside a plugin root that isn't the repo root_ (`plugin/skills/*`,
       `plugins/<name>/skills/*`, `extensions/<name>/skills/*`, `hermes-plugin/skills/*`), or when
       the repo is primarily a product/tooling repo that happens to bundle skills. Two tells for
       the approvable case: `skills/` is the source of truth the manifests are derived from, and
       the README offers a tool-agnostic install (`npx skills add …`, "copy the skill folder into
       wherever your agent looks for skills") alongside the plugin route. A root-level manifest is
       not automatically the benign case either — a repo-root `.codex-plugin/plugin.json` declaring
       `"skills": "./skills/"` makes the whole repo the plugin and that `skills/` dir its contained
       skills (`openai/snap-o`, `openai/openai-developers-for-cursor`, 2026-10-02), so check
       whether a manifest at the _same_ level claims the directory before treating it as a
       standalone catalog.
     - Watch for one skill set published across several **per-tool sibling repos** — the repo-level
       analogue of the near-identical-sibling-directories rule below. `openai/plugins#plugins/openai-developers`,
       `openai/openai-developers-for-claude` and `openai/openai-developers-for-cursor` all ship the
       same six skills (2026-10-02); reject the per-tool repackagings rather than picking one
       arbitrarily.
     - Reject by path alone: anything under `test/`, `fixtures/`, or `examples/` — these are
       rarely a real, user-facing skill.
     - Reject repo-internal maintainer/dev-workflow skill folders — `SKILL.md` files under
       `.codex/skills/`, `.agents/skills/`, or `.claude/skills/` inside a vendor's own
       product/tooling repo that automate _that repo's own_ engineering workflow (PR triage,
       release process, dependency bumps, doc-site content migration, internal telemetry/build
       conventions) rather than teach a user how to use a vendor product. Heuristic: if the
       skill's instructions assume the agent is operating inside the vendor's own repo/CI
       (references to that repo's own scripts, hooks, or repo-specific conventions), treat it
       like the `test/`/`fixtures/`/`examples/` exclusion. Seen repeatedly across large vendor
       orgs (`openai/codex`, `openai/openai-agents-python`, `docker/docs`, `docker/docker-agent`,
       and scattered across `GoogleCloudPlatform`'s many repos) — worth checking for explicitly
       whenever an org-wide `filename:SKILL.md` search returns hits outside the vendor's
       dedicated skills catalog repo. **The frontmatter `description` alone can look
       product-relevant even when the skill is this exclusion class** — `aws/aws-lambda-dotnet`'s
       `.agents/skills/new-event-source` describes itself as "Add a new AWS event source attribute
       (e.g., Kinesis, Kafka, MQ)..." which reads like customer-facing Lambda guidance, but the
       body is a 17-step contributor guide for extending the `aws-lambda-dotnet` framework's own
       source generator (internal file paths, the framework's own unit/snapshot/integration test
       suite, diagnostic-ID conventions) — approved 2026-09-18, caught and reverted the same day
       only by reading the full body, not the description. Always read past the frontmatter before
       approving a skill in this exclusion class. **`.agents/skills/` is a strong prior, not a
       blanket exclusion** — check for the one product skill hiding inside an otherwise-internal
       directory (`NVIDIA/elements#.agents/skills/elements`, the public design-system skill among
       four internal authoring-convention skills, 2026-10-02), and conversely treat a root-level
       `skills/` dir in a product repo as a positive signal worth checking even when that repo's
       `.agents/skills/` is entirely internal (`NVIDIA/OpenShell`: 4 customer-facing product skills
       under `skills/`, 17 repo-internal workflow skills under `.agents/skills/`). A product
       repo whose README tells users to install the skill (`youtrack skill install`,
       `gh skill install JetBrains/youtrack-cli youtrack-cli`, 2026-10-16) has settled the
       question for that skill. **The same goes for a cached org-wide "repo-internal"
       rejection.** It can hide one customer-facing skill: `JetBrains/Exposed#.claude/skills/migrate-to-1.0`
       sat under the 2026-10-02 JetBrains rejection while jetbrains.com's Exposed 1.0 migration guide
       told users to run it. Approved 2026-11-20. When such a repo shows up in the delta, read each
       skill's description again, and approve on a vendor-docs link or a README install command. A
       library can also ship its skill inside its own package source (`google/sedpack`'s
       `src/sedpack/.agents/skills/sedpack`, installed with `uvx library-skills`); with a README
       install command, that path is not the repo-internal class.
     - **Reject a skill whose dependency on unshipped files is permanent — not merely one that
       references them.** Consolidation hashes and installs only the approved folder, so always
       list that folder's contents against what `SKILL.md` actually needs. But "routes outside
       the folder" is _not_ the test on its own; the distinction is whether the skill can get
       itself into a working state. Two worked examples from 2026-10-02, decided opposite ways:
       - **Approvable** — `openai/redcard#codex-skill/redcard` ships `SKILL.md`, `agents/` and
         `scripts/` but no `runtime/` payload. Its installer _detects_ the missing payload by
         name, `SKILL.md` documents the one-time bootstrap (`./scripts/install-codex-skill.sh`),
         and the installer is explicitly required to "never retain a dependency on the source
         repo". The gap is closed at install time and then gone.
       - **Not approvable** — `anthropics/code-migration-kit-with-claude-code#skill` is a lone
         69-line `SKILL.md` that routes every step into repo-root `prompts/`, `scripts/` and
         `templates/` for the whole workflow's duration, with no detection and no recovery —
         only an unresolved `(set [kit path] when installing this skill)` placeholder. It is a
         pointer into a repo you must separately obtain and keep, not a distributable artifact.

       So: install-time bootstrap with detection and a documented recovery path is fine; a
       permanent runtime dependency on files that never ship is not. **For a product skill that
       works against a checkout of the product, the line is who gets the checkout.** Approvable:
       the skill clones and validates it itself (`NVIDIA/NuRec#skills/nurec`, whose
       `references/install.md` runs the `git clone`, and `JetBrains/lsp-integration-samples`'s
       documented sparse checkout of its template). Not approvable: the skill assumes it already
       runs inside the checkout and names the repo's docs as its source of truth (`NVIDIA/ncore`,
       `flashdreams`, `TensorRT-Edge-LLM`, `deepops`, `sports-intelligence-playbooks`, all
       2026-11-20). **A published-docs fallback does not make it approvable**, which is where the
       2026-11-20 run got `NVIDIA/daqiri#skills/daqiri-onboarding` wrong: its own
       `references/documentation-map.md` has the agent locate a checkout and confirm the
       repository's `CMakeLists.txt`, `docs/` and `scripts/`, and reaches for the published guides
       only when no checkout exists, warning they may describe another version. Read the reference
       file that resolves paths, not just `SKILL.md`, and ask which source the skill treats as
       authoritative. Files a product CLI embeds and serves
       (`teamcity skill guide <skill> references/...`) are shipped, not a dependency. A skill
       contained in a plugin is judged at the plugin root, which ships with it: `github/noodles-plugin`'s
       skill links `../../README.md` and `docs/`, which is fine there. A related
       sub-signal worth
       checking at the same time: a README saying "Reference code … companion to the blog post …
       not actively maintained. Issues and PRs are not monitored" marks a whole class of vendor
       blog-companion kits (verified on the above). These repos are _not_ archived, so the MCP
       pass's archived check has no equivalent here.

     - **When the candidate is a glob/array covering many skills at once, checking that a couple
       of them have well-formed frontmatter is not the same as verifying the class — sample
       several skill bodies spread across the glob, not just one or two.** This matters most when
       the source repo is the vendor's own primary open-source product/dev repo (as opposed to a
       repo dedicated to being a skills catalog) — a whole `.agents/skills/*` or `.claude/skills/*`
       directory there can be entirely internal contributor tooling for developing _that repo_,
       not a single stray skill mixed into otherwise-legitimate content. Both JetBrains globs
       approved 2026-09-18 (`JetBrains/intellij-community#.agents/skills/*`, 39 skills;
       `JetBrains/kotlin#.claude/skills/*`, 6 skills) turned out to be 100% repo-internal on
       review 2026-09-21 — commit workflow, internal issue tracker use, the compiler's own build
       tooling — because the original pass confirmed frontmatter shape across the glob without
       reading enough of the actual bodies to notice every single one was this exclusion class,
       not just a few. Reverted in full.
       **Size the batch from the directory listing, not from the search-hit count** — GitHub code
       search under-reports files in large repos: `filename:SKILL.md org:NVIDIA` returned 2 of the
       8 skills actually present in `NVIDIA/dgx-spark-playbooks#nvidia/station-ai-skills/assets/skills/`
       and 3 of 9 in `NVIDIA/nvshmem#skills/` (2026-10-02). `gh api repos/<owner>/<repo>/contents/<dir>`
       (core API, cheap) is the authoritative count, and without it an "I read all of them" claim
       is simply false.
     - **Triage a very large vendor org by repo, not by hit.** `filename:SKILL.md org:anthropics`
       returns ~692 hits — individually unreadable. Page the search and aggregate
       (`--jq '.items[].repository.full_name' | sort | uniq -c | sort -rn`), then triage each
       _repo_ once via `gh api repos/<o>/<r>/git/trees/HEAD?recursive=1` filtered to
       `SKILL.md|.claude-plugin/`. A root `.claude-plugin/marketplace.json` is a single decisive
       signal that the whole repo is a Claude-Code-native bundle, disposing of every `SKILL.md` in
       it at once (killed 7 repos / ~500 hits in one pass, 2026-10-02). **A repo-level rejection
       made this way expires when the repo shows up in the `pushed:>` delta.** Vendors restructure
       these repos into a `strict: false` wrapper over root-level skill folders — the approvable
       catalog shape — and the cached rejection then hides it: `anthropics/life-sciences` did so on
       2026-10-23. One fetch of the marketplace file decides it: entries with `"source": "./"` plus
       a `skills` array are the wrapper case, provided the array's targets are root-level folders.
       `anthropics/healthcare` has the same shape with every target under
       `./plugins/healthcare/skills/*`, which is still plugin packaging (2026-11-20).
     - Reject skills compiled into an MCP server and served through it
       (`github/github-mcp-server#pkg/skills/catalog/skills/*`, 18 skills behind an opt-in
       Skills-over-MCP feature, 2026-11-20). The server is the delivery channel, which makes this a
       product repo bundling skills, not a catalog, however client-neutral the bodies read.
       The same goes for `SKILL.md` files an SDK's own CLI uses as internal prompts, usually under
       its `docs/` or `bin/` and telling the agent to "Return only JSON matching the schema"
       (`openai/codex-security#sdk/typescript`, 2026-12-21).
     - Defer a pre-release repo even when its docs call the skill official: `openai/traces.gl`
       was public on 2026-12-21, but its README still said it "is private while the initial
       open-source release candidate is prepared", the package the skill works from wasn't on
       npm, and the repo was a single snapshot commit. Record a re-check note, not a rejection
       on the merits. Similar: a library at `0.1.0-SNAPSHOT` with no release (`google/ui-verifier`).
     - Check a product repo's skills for provenance before reading bodies. `google/zerocopy`
       vendors a personal account's skills (`skills/vendor-lock.json` pins `joshlf/skills`), and
       `google/tf-remote-vars` copies a third party's into `.github/skills`. A vendor-lock file or
       provenance table settles them in one read.
     - A `SKILL.md` can open with `---` and then a `#` licence comment block before `name:`
       (`google/aetherux`'s `skills/aether_*`, whose names also use underscores, which the
       format doesn't allow). Read past the comment before deciding the frontmatter is missing.
     - Reject "deprecated compatibility redirect" stubs — a `SKILL.md` with well-formed
       frontmatter whose body explicitly says the skill moved/is deprecated (seen 6x in one repo,
       `awslabs/mcp`'s aurora-dsql-mcp-server skills, 2026-09-18) has no canonical content to
       approve.
     - Reject same-name repos under a different, unaffiliated personal account that self-describe
       as "AI agent skills published by `<Vendor>`" in their own README/description (seen for
       NVIDIA: `jasonnvidia/skills`, `christinayyw/skills`, `ashishachopra/Nvidia-Skills`,
       2026-09-18) — these read as forks/rebrands of the vendor's real catalog; check the org, not
       the self-description.
     - Watch for near-identical skill folders sharing the same leaf name across sibling
       directories (e.g. per-CLI-tool "harness" variants of the same skill, seen in
       `awslabs/aidlc-workflows#harness/*/skills/aidlc`) — these can't be grouped into one
       glob/array approval, since the leaf-name-based `skillId` suffix would collide; and their
       templated, per-tool nature usually means they're build output, not independently reusable
       content, so the right call is usually to reject them rather than pick one arbitrarily.
     - Watch for the same skill content published at two paths in one repo, e.g. a canonical
       `.agents/skills/*` alongside a build-generated `.claude/skills/*` mirror (detectable via a
       `<!-- Generated by ...; edit <canonical-path> -->` header comment after frontmatter, seen
       in `JetBrains/intellij-community`, 2026-09-18) — approve only the canonical/hand-authored
       location to avoid double-approving identical content under two skillIds.
     - For everything else, open the `SKILL.md` and confirm it has real YAML frontmatter with
       `name`/`description` — a stray file that merely happens to be named `SKILL.md` isn't one.
     - **Read the candidate directory's own `README.md` before sampling bodies.** It can state the
       internal/external split verbatim and narrow the batch for free:
       `google/xrblocks#skills/README.md` says "`xb-contribute-sdk` is repository-facing. The other
       workflows are for applications that consume XR Blocks" — eight skills decided in one fetch
       (2026-10-09), and the same file carried the tool-agnostic-install signal.

   - **Verify every remaining candidate** against `conventions.md`'s checklist, **including its
     same-org-family rule** — a repo under a product/ecosystem org that merely sounds affiliated
     with the vendor (e.g. `Kotlin` for JetBrains) is load-bearing here exactly as it is for
     plugins; don't skip it just because it's documented under the plugin pass. Note: SKILL.md
     frontmatter rarely carries an explicit author/vendor field the way a `plugin.json` does, so
     lean more heavily on repo ownership and GitHub org verification for skills than on manifest
     self-attribution. Also check whether the plugin pass's cache already flagged this repo as a
     community-contributed aggregator (e.g. its own README says so) — that verdict generalizes
     across artifact types within the same repo without re-verifying each individual `SKILL.md`'s
     authorship. Anything that doesn't clearly clear the bar goes to the reject pile with a
     one-line reason; it does not become an approval, and does not get asked about. **A body you
     could not finish reading is neither approved nor rejected.** On 2026-11-20 the read of
     `anthropics/life-sciences#binder-gauntlet` was cut off partway. Report it for a human and keep
     it out of the cache's `rejected` list, so the next run raises it again rather than skipping it
     for ~90 days. If the read was stopped by a safety classifier and stops again on the next
     run, ask for a human read instead of dispatching it a third time (`binder-gauntlet` stopped on
     both 2026-11-20 runs).
   - **Stage genuine findings** — group multiple newly-found skill folders in the _same_ repo into
     one approval using a glob or an explicit path array (per `create-skill-approval`'s multi-skill
     examples), rather than one file per skill folder. One file per _distinct source repo_, same as
     `create-inferred-vendor`'s rule. `mkdir -p skills/` first if the vendor repo has no prior skill
     approvals. Branch, commit, and validate per `conventions.md`.
     **A skill can be a whole repo, with `SKILL.md` at the root** — the approval then omits
     `source.path` entirely, which the schema supports (proven against
     `gitlab.com/gitlab-org/ci-cd/gitlab-ci-skill` and `.../github-actions-to-gitlab-ci`,
     2026-10-02). Worth searching for deliberately: a root-level skill repo is invisible to any
     `skills/`-prefixed path grep, only to a `SKILL.md` match at depth 0. **That shape is only
     approvable when the repo is the skill.** If the root is a product codebase, the whole repo
     becomes the payload. `NVIDIA/kubectl-nv` declares its root the skill root, which would mean an
     82 MB Go repo with 6,000+ files under `vendor/`. It was rejected on 2026-10-19, as was
     `NVIDIA/cloudxr-js-samples`; the MCP server built into the same tool was approved.
     **An underscore folder whose `name` is the same words hyphenated is accepted.** The spec
     requires `name` to equal the folder and forbids underscores in `name`, so a folder like
     `unsafe_rust_review` can never match a valid name. `google/rust-skills` and
     `google/safer_cffi` were approved this way on 2026-10-19. A `name` that is a _different_
     word (`ion-2026-analyze-gnss` in `gnss_analysis_with_skills`, `cloudxr-js-sdk` in
     `cloudxr-js-samples`) is still a real mismatch.
     **A catalog can be root-level sibling directories with no `skills/` prefix at all** —
     `google/mantis` ships 19 `mantis-*` folders directly at the repo root, each with its own
     `SKILL.md` (2026-10-09). This is the depth-0 shape one level out: invisible to any
     `skills/`-prefixed path grep, and the approval needs an explicit path array, since a bare `*`
     at depth 0 would sweep in every non-skill directory in the repo.
     **Two skill approval files in one vendor repo cannot share a base `skillId`,** even when their
     expanded ids would differ. `consolidate.ts` dedups on `approvalData.skillId` at collect time,
     before `expandSkillEntry` appends the path leaf, so the second file is silently treated as a
     duplicate approval of the first and its source is dropped — no error, no warning. This blocks
     the "group same-repo skills into one approval" guidance above whenever the natural base id is
     already taken by an existing glob approval; fall back to one single-path file per skill and say
     why in the commit message. **Decide this before writing the file, not after validating it.**
     A multi-path (array or glob) approval also requires a `skillId` _without_ `/`, since it acts as
     a prefix, so the only grouped id a GitHub vendor has is `io.github.<org>` — usually already
     taken. On 2026-10-30 `openai/php2shell-checker`'s two skills were written as
     `io.github.openai/php2shell-checker` with a path array, failed validation, and were lost to the
     run-once rule.
     **A vendor can keep only a `SKILL-template.md` on the default branch and assemble the real
     `SKILL.md` files onto a release branch** (`google/perfetto`'s `ai-agents` branch). Since
     ai-registry-core#123 the skill schema has `source.ref` (tag, branch, or full commit SHA), so
     this shape _is_ approvable — pin the approval to that branch rather than rejecting it. It was
     rejected on 2026-10-02 for lacking a `ref` field that had in fact landed on `main` days
     earlier; re-evaluate it. Note the general trap: core gains schema capabilities between runs,
     so confirm a "the schema can't express this" rejection against the current schema file rather
     than against what a previous run's cache says.
   - **Update the vendor's cache entry** — confirmed `githubOrgs`, `lastChecked` = today, newly
     approved sources appended to `knownSources.skills` (one entry per resolved path, even when
     grouped into a single approval file), new rejections appended with reason and date.

3. **Write back `cache/skill-sources.json`** with all vendor updates from the previous step.
4. **Report a summary**: per vendor — branch created (if any) and files added, candidates
   rejected and why, or "skipped: dirty working tree" / "nothing new". This is a staged proposal;
   pushing and opening PRs is a separate, human decision.
5. **Self-update** — per `conventions.md`'s rule, every run, no exceptions.
