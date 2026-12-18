---
name: create-vendor-repo
description: >
  Scaffold a brand-new vendor repo for the AI Registry, in either of two modes: **direct**, for an
  organization that is participating itself and self-approving its own artifacts (Agent Skills, MCP
  servers, Agent Plugins, A2A agents), or **inferred**, for pre-seeding a vendor that hasn't joined
  yet from public research, with a disclaimer. Use this when onboarding any new organization — e.g.
  "create a vendor repo for Acme Corp", "onboard our own project as a vendor", "add Example Corp as an
  inferred vendor", "do the same research for another vendor". Also covers turning an inferred organization
  into a participating one when the vendor joins.
argument-hint: '<vendor-id-or-name> [direct|inferred] — e.g. "ai-registry" direct, "example-corp" inferred'
---

# AI Registry — Vendor Repo Generator

You are scaffolding a new vendor repo. Everything mechanical — repo setup, file templates,
approval-file conventions, validation, commit — is the same either way. What differs is where the
content comes from, and that is the **mode**.

## Step 0 — Pick the mode

**Direct** — the organization is participating itself, self-declaring its identity and
self-approving its own artifacts. Once its request is vetted, what it tells you is authoritative,
so there is no research phase. `ai-registry-eclipsesource` and `ai-registry-theia` are existing
examples.

**Inferred** — the AI Registry project maintains the repo, not the vendor, pre-seeding the registry
with artifacts the vendor published through official public channels, with a disclaimer that the
vendor hasn't endorsed the listing. Any organization repo whose `organization.json` has
`"inferred": true` is an example.

An external organization usually asks to join by opening an issue on `ai-registry-core` with the
"Request an organization" form
(https://github.com/eclipsefdn-ai-registry/ai-registry-core/issues/new?template=3-organization-request.yml,
defined in `.github/ISSUE_TEMPLATE/3-organization-request.yml`), which asks for
everything the vetting needs. A request through the form is always direct. A direct organization that asked to join this way maintains its own
repo: scaffold it **without approvals** and let the organization add them. Only prefill
approvals when the organization asks you to, or for our own projects.

Infer the mode from the request. The user asking on the organization's behalf ("our project", "we
publish", "set up a repo for us"), or naming artifact sources directly, means direct. The user
asking about a third party they don't speak for ("add Example Corp", "do the same research for X")
means inferred. If it's genuinely ambiguous, ask the user — the disclaimer and the
whole verification phase hang on this, so don't guess quietly.

Read one existing repo of the chosen mode end-to-end before starting if you want a concrete
reference.

## An organization's request at a glance

1. The organization opens a request with the form on `ai-registry-core`.
2. Vet the request (see "Vetting a request"). If something is missing, ask on the request issue and
   wait.
3. Open the internal approval issue from the "AI Registry organization request" issue template,
   fill in what you checked, and wait for the +1.
4. Create the organization's repository without approvals, invite its maintainers, and open the
   registration in `vendors.json` as a draft pull request. The organization isn't listed yet.
5. The organization reviews its info, adds its approvals and confirms on the request issue.
6. Merge the registration. Once the organization is live, close the request and the internal issue.

The workflow below has the details. The steps from 4 on are in "Publishing the organization".

## Workflow

0. **Direct, requested by an external organization: check the request first.** See "Vetting a
   request". Onboarding needs an internal +1 from the Eclipse Foundation, tracked in an internal
   approval issue opened from the "AI Registry organization request" issue template; don't create anything public before that.
1. **Gather organization metadata**: `id` (lowercase, alphanumeric, hyphens), `name`,
   `description`, `website`, `color`, and optionally `tools`. See "`organization.json`" below.
2. **Gather artifact sources** — which Agent Skill/MCP server/Agent Plugin/A2A agent repos (and
   paths within them) to approve. Skip this for an organization that asked to join: it adds its own
   approvals (see Step 0).
   - **Direct**: the user tells you, or you read the organization's own repo structure (e.g. a
     `skills/` directory of `SKILL.md` folders) to find them. The source is already known and
     self-declared, so there's no need to search the wider web.
   - **Inferred**: this is the research-heavy part of the job. **Read
     `references/inferred-research.md` now** and work through it in order — where to look, how to
     verify official vs. community, how to resolve MCP servers, and how to scope conservatively.
     Don't skip the verification phase to get to scaffolding faster; a wrong "official" claim is
     worse than a missing artifact.
3. **Scaffold the repo, and generate approval files if step 2 applied** — the rest of this file.
4. **Validate and commit locally only** — see "Validate" and "Commit".
5. **Wire up trust, if asked** — see "Trust relationships".
6. **Publish the organization** — see "Publishing the organization", which starts with a stop to
   confirm with the user. The order of its steps matters.

## Vetting a request

Onboarding verifies the organization, not its artifacts: whether an artifact is any good stays the
responsibility of the organizations that approve it. Before asking for the internal +1, establish
that the requester controls the identity they claim and may act for it, and record what you
checked, the evidence, and the outcome in the internal approval issue. Check in this order, and
stop at the first one that holds:

1. The requester is a public member of a verified GitHub organization for the organization's
   domain. GitHub verifies the domain before showing the badge (`is_verified` on the
   organization).
2. The organization's website links to the requester's GitHub account or organization, and the
   account links back to the website. A link that only the domain's owner can place counts too, even
   if it isn't visible on the page: e.g. the `sameAs` of the site's schema.org `Organization`
   metadata, or an `llms.txt` served from the domain.
3. MCP servers in the official MCP Registry under the organization's domain namespace (e.g.
   `com.example/*`), whose `repository` points at the requester's GitHub account. Publishing there
   needs a DNS TXT record `v=MCPv1; …` on the domain, or the same value served at
   `/.well-known/mcp-registry-auth`. Not every organization publishes MCP servers, so this is never
   a prerequisite.
4. Other credible evidence, or the organization is known to us or to the Eclipse Foundation.

The maintainers named in the request must also have signed the Eclipse Contributor Agreement. The
checkbox in the request form isn't enough: confirm it with Eclipse's public account API
(`https://api.eclipse.org/github/profile/<github-handle>`, or `https://api.eclipse.org/account/profile/<eclipse-username>`
when the account isn't linked to GitHub, shows `eca.signed`). A signature can take an hour or so to
show up there.

If none of the checks above holds, or the ECA or other required information is missing, ask the requester on the
request issue, and don't forward the request until it's in place. Before the internal +1, comment
on the request issue only to ask for missing information, never to say how the review is going.
Raise anything unclear in the internal approval issue, so the Eclipse Foundation decides it.

Account age, stars, forks or project maturity are not criteria: new projects are welcome. They can
justify a closer look, nothing more.

## Repo setup

Create the new repo as a sibling directory to the other vendor repos (same parent directory as
`ai-registry-core`), so relative paths and `AI_REGISTRY_CORE_DIR` defaults work:

```bash
mkdir -p ../ai-registry-<id>/.github/workflows   # add skills/ mcp/ plugins/ agents/ marketplaces/ sandbox-extensions/ only for the approvals you add
cd ../ai-registry-<id>
git init
git branch -M main
git remote add origin git@github.com:eclipsefdn-ai-registry/ai-registry-<id>.git
```

## `organization.json`

Always include `id`, `name`, `description`, `website`, and `color` — never omit `color` for a new
vendor, even when it takes a little more digging. Try, in order, stopping at the first hit:

1. The vendor homepage's `theme-color` meta tag:
   `curl -s https://vendor.com | grep -io 'theme-color[^>]*content="[^"]*"'`.
2. A primary/accent brand color pulled from the vendor's own site CSS if step 1 turns up nothing
   (e.g. a `--color-primary`-style custom property, or the color used for primary buttons/links) —
   `curl -s https://vendor.com/path/to/style.css | grep -i primary` is a reasonable starting point;
   for a vendor whose site is built from a known repo, reading the source CSS directly is faster
   than reverse-engineering it from a compiled bundle.
   Sites built with Next.js keep their CSS under `/_next/static/css/*.css`; the most frequent
   non-grey hex in it is usually the accent color.
3. If neither turns up anything quickly, pick a hex that visibly matches the vendor's actual brand
   (e.g. a color sampled from their logo) rather than a generic default — a wrong-but-plausible
   guess is worse than spending one more minute looking, but the field must never end up omitted.

Only include `tools` if the organization provides an installable tool itself — most vendors don't;
they just publish artifacts that other tools install.

The two modes differ only in `description` and the `inferred` flag:

- **Inferred**: set `"inferred": true` and use this description verbatim: `"This entry is based
solely on information published through the organisation's official public channels. The
organisation has not endorsed, approved or validated this listing, and is not necessarily
participating in the AI Registry."`
- **Direct**: omit `inferred` entirely (schema defaults to `false`) and use a plain, factual
  description of the organization/project itself — see `ai-registry-eclipsesource/organization.json`
  for the shape. For an organization that joined through an issue, prefill description and color from
  its website (the homepage's `description` meta tag works well) and ask it to review both before
  it is registered; see "Publishing the organization".

## `package.json`

Copy verbatim (matches every existing vendor repo):

```json
{
  "private": true,
  "scripts": {
    "validate": "CORE=$(mktemp -d) && git clone --depth 1 https://github.com/eclipsefdn-ai-registry/ai-registry-core.git \"$CORE\" && npm --prefix \"$CORE\" ci --silent && npm run --prefix \"$CORE\" validate-vendor -- \"$PWD\"; CODE=$?; rm -rf \"$CORE\"; exit $CODE",
    "validate:local": "npm run --prefix ${AI_REGISTRY_CORE_DIR:-../ai-registry-core} validate-vendor -- $PWD"
  }
}
```

## `.github/workflows/validate.yml`

Copy verbatim — the plain version, without a `schedule:` trigger or a "Stale skill references"
step (dead code some older vendor repos still carry; don't reintroduce it):

```yaml
name: Validate

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout vendor repo
        uses: actions/checkout@v5
        with:
          path: vendor

      - name: Checkout central repo
        uses: actions/checkout@v5
        with:
          repository: eclipsefdn-ai-registry/ai-registry-core
          ref: main
          path: core

      - name: Setup Node.js
        uses: actions/setup-node@v5
        with:
          node-version: "22"

      - name: Install core dependencies
        run: cd core && npm ci

      - name: Validate vendor repo
        run: cd core && npm run validate-vendor -- ../vendor

      - name: Trigger consolidation
        if: github.event_name == 'push' && github.ref == 'refs/heads/main'
        run: |
          if [ -z "$GH_TOKEN" ]; then
            echo "::warning::CORE_REGISTRY_DISPATCH_TOKEN not set — skipping consolidation trigger"
            exit 0
          fi
          gh api repos/eclipsefdn-ai-registry/ai-registry-core/actions/workflows/build.yml/dispatches \
            -f ref=main
        env:
          GH_TOKEN: ${{ secrets.CORE_REGISTRY_DISPATCH_TOKEN }}
```

## `LICENSE`

Copy the Eclipse Public License v2.0 text verbatim from any existing vendor repo (e.g.
`ai-registry-eclipsesource/LICENSE`).

## `README.md`

Both modes: a title (`# AI Registry — <Vendor Display Name>`, with `(Inferred)` appended for
inferred vendors), a short body, and a closing "Documentation" section linking the central
repository's Organization Guide:

```markdown
## Documentation

See the [Organization Guide](https://github.com/eclipsefdn-ai-registry/ai-registry-core#organization-guide) in the central repository for how organization repos work, how to add approvals, and how validation runs.
```

- **Inferred**: lead with a blockquote disclaimer that this is an AI-Registry-maintained, not
  vendor-maintained, repo (see any inferred organization's README), then a "What this repo contains"
  section naming each source repo/product per artifact type and _why_ it qualified — including
  anything considered and rejected.
- **Direct**: keep it minimal: one paragraph naming who maintains the repo, then the
  "Documentation" section above. Don't explain approval files, directories, skills or validation
  in the vendor README: the Organization Guide is the single place for that, and copies in vendor
  repos go stale (the older vendor READMEs still say "one file per artifact"). If something is
  missing from the guide, add it there.

## Approval files

One file per distinct upstream source (not one file per vendor): if the org publishes skills from
three different repos, that's three skill approval files with three different base IDs, even though
they all live under one vendor's `skills/` directory. Follow `create-skill-approval`/
`create-mcp-approval`/`create-plugin-approval`'s ID and naming-convention rules exactly
(reverse-domain ID, `/` → `--` in the filename). A2A agents, marketplace files and sandbox extensions have their own skills
(`create-agent-approval`, `create-marketplace-approval`, `create-sandbox-extension-approval`). Approvals surfaced purely through a `trusts` relationship (see below) never need
`installConfigs`: inferred organizations' approvals carry none, relying entirely on the trusting
org's own tool configuration.

## Validate

From `ai-registry-core`:

```bash
npm run validate-vendor -- /path/to/ai-registry-<id>
```

Expect PASS on every file. A WARNING like "not found in Anthropic MCP registry" on a self-published
MCP approval is expected and fine. Any ERROR means a schema or cross-check problem to fix before
moving on.

## Commit

```bash
git add -A
git commit -m "<plain, factual message describing the actual content>"
```

Keep messages plain and factual, matching every existing vendor repo's commit history.

## Trust relationships

A new vendor repo — either mode — is often something existing vendors want to delegate trust to
(see the `trusts` field in `schemas/organization.schema.json`). `ai-registry-theia` trusts both
inferred and direct organizations, so don't treat this as a direct-mode-only step.

Only do this when the user asks for it. For each vendor repo that should trust the new org:

- `git status` first — if it's dirty or not on a clean `main`, skip it and report, don't touch it.
- Otherwise `git checkout main && git pull --ff-only`, then create a new feature branch off main —
  don't commit trust changes directly to `main`.
- Add an entry to that vendor's `organization.json` `trusts` array:
  `{ "org": "<new-vendor-id>", "artifactTypes": { "<type>": {} } }` — if an entry for this org
  already exists, add the missing artifact type to it instead of adding a duplicate entry.
- If a direct approval file for this org's content already exists in the trusting vendor's own
  `skills/`/`mcp/`/`plugins/`/`agents/` directory (predating the new vendor repo), remove it as
  part of the same commit — the new `trusts` entry supersedes it.
- Commit locally only, same plain, factual messages as everywhere else. Never
  push someone else's vendor repo without being asked to.

## Turning an inferred organization into a participating one

When an inferred vendor joins, keep its repo instead of creating a new one:

- Give the vendor's maintainers write access after the internal +1, like for any new organization.
- Open a pull request in the vendor repo that removes `"inferred": true`, replaces the disclaimer
  description with a factual one (e.g. from the vendor's website), and replaces the README's
  inferred disclaimer with a note that the approvals were compiled by the AI Registry maintainers
  and the vendor maintains the repo from now on.
- List the existing approvals in that pull request and ask the vendor to review them, and to merge
  it themselves: once merged, the approvals are shown as the vendor's own. Their entry in
  `vendors.json` stays as it is.
- Organizations that trust the inferred vendor keep trusting it, so they follow the vendor's own
  approvals from then on.

## Publishing the organization

**Stop here and confirm with the user before continuing.** Everything from here on is visible
outside: the repository is public, the maintainers are invited, and merging the registration lists
the organization on the site. For an organization that asked to join, the internal +1 must be given
first.

Two things never happen early: pushing before the GitHub repository exists, and merging the
`vendors.json` registration before the organization has confirmed (registering makes the shared
consolidation start cloning the repository, and lists the organization).

1. The repository `eclipsefdn-ai-registry/ai-registry-<id>` exists on GitHub, public, described as
   "AI Registry vendor repository for <name>".
2. The local `main` is pushed. **Before** the ruleset in step 3: the ruleset enforces the `validate`
   check on branch creation too, so it would block the initial push.
3. The repository has the same branch ruleset as an existing organization repository, so all of them
   stay alike: pull request required with 0 approvals and resolved review threads, squash-only,
   required `validate` check from GitHub Actions with the branch up to date, no force pushes or
   deletion, no bypass. Copying an existing ruleset's definition is the easiest way.
4. The repository receives the organization secret `CORE_REGISTRY_DISPATCH_TOKEN` (it may be limited
   to selected repositories). Without it, CI warns "CORE_REGISTRY_DISPATCH_TOKEN not set" and a push
   to `main` doesn't trigger consolidation.
5. The organization's maintainers are invited with write access. GitHub invitations expire after
   7 days: say so in the reply, check after about a week that they were accepted, and invite again
   if one has expired.
6. A pull request on `ai-registry-core` adds
   `{ "id": "<id>", "repo": "https://github.com/eclipsefdn-ai-registry/ai-registry-<id>.git" }` to
   `vendors.json`. For an organization that joined through an issue, open it as a **draft**.
7. A reply on the request issue says where the repository is, asks to accept the invitation, to
   review `organization.json` and to add approvals (pointing to the Organization Guide and the
   skills, and that a file can cover more than one artifact), and to confirm there when done (see
   "Replies on the request issue"). If a
   maintainer's Eclipse account isn't linked to their GitHub account, mention that the ECA check on
   their pull requests needs that link, or commits made with the Eclipse account's email address.
8. Once the organization has confirmed: validate its repository, take the pull request out of draft
   and have it reviewed by another maintainer of `ai-registry-core`, bring it up to date with `main` (registration pull requests conflict in
   `vendors.json` whenever another one is merged first: keep both entries), and merge it.
9. Once the organization is live at `https://ai.open-vsx.org/orgs/<id>` (a few minutes after the
   merge), say so on the request issue and close it, and close the internal approval issue.

## How to work

Carry out the steps with the tools available to you, as far as they and your permissions allow.
Where you can't, ask the user to do the step: say what its result must be and how to get there by
hand, as a ready-to-run command or as the steps in the web interface. Before posting anything or
changing anything outside the local repository, show the user what you'll do and wait for their go.
Check each result before moving on, and keep the order of the steps.

## Replies on the request issue

Keep replies short and friendly, and adjust them to the case. Replace the placeholders.

**Missing information** (before the internal +1, the only kind of comment allowed):

> Thanks for the request! Before we can forward it, we need <what is missing, e.g. "the GitHub
> handles of the maintainers and confirmation that they have signed the
> [Eclipse Contributor Agreement](https://www.eclipse.org/legal/eca/)", or "a link from <website>
> to your GitHub account or organization">. Please comment here once that's done.

**Approved** (after creating the repository, inviting the maintainers and opening the draft
registration pull request):

> Thanks @<maintainer>, your request has been approved. Welcome!
>
> Your organization repository is ready: https://github.com/eclipsefdn-ai-registry/ai-registry-<id>.
> You've been invited with write access; please accept the invitation here within the next 7 days:
> https://github.com/eclipsefdn-ai-registry/ai-registry-<id>/invitations
>
> Next steps:
>
> 1. **Review your organization info** in `organization.json`. We prefilled the description and the
>    color; please adjust both to what you'd like to show on your organization page.
> 2. **Add your approvals** as JSON files, e.g. your MCP servers in `mcp/`. One file can cover
>    several artifacts. The [Organization Guide](https://github.com/eclipsefdn-ai-registry/ai-registry-core#organization-guide)
>    explains how, and links to agent skills that generate these files for you.
>
> Every change goes through a pull request, which validates your files automatically; you can merge
> it yourself once the check is green.
>
> Once your organization info is updated, just comment here. We'll then register your repository in
> the registry (<registration pull request>), and <name> will appear on https://ai.open-vsx.org.

**Live** (after the registration is merged and the organization page is up):

> <name> is now live as a participating organization: https://ai.open-vsx.org/orgs/<id> 🎉 Thanks
> for the quick setup! Closing this issue. If anything comes up, feel free to open a new one.
