# Development Guide

## Structure

- **`schemas/`** — JSON Schema definitions for organization and approval files
- **`vendors.json`** — Registered vendor repositories
- **`src/`** — TypeScript scripts for consolidation and validation
- **`website/`** — React static website (Vite + TypeScript)
- **`cli/`** — the `ai-registry` command-line client (see [`cli/README.md`](cli/README.md))
- **`skills/`** — AI agent skills (e.g., `create-mcp-approval`, `create-skill-approval`)

## Local vendor repos

For local development, the consolidation step needs access to vendor repositories. Instead of cloning them from GitHub, you can point it to local checkouts via the `LOCAL_VENDORS_DIR` environment variable.

By default (when `LOCAL_VENDORS_DIR` is not set), the consolidation step clones vendor repos from GitHub. When set, it looks for vendor repos at `<LOCAL_VENDORS_DIR>/ai-registry-<vendor-id>/`.

The recommended setup is to check out vendor repos as siblings of the core repo. The `dev` script picks them up automatically:

```
parent/
├── ai-registry-core/     # this repo
└── ai-registry-theia/    # vendor repo
```

## Scripts

```bash
npm install

# Run lint and tests
npm run check

# Validate a vendor repo
npm run validate-vendor -- /path/to/vendor-repo

# Consolidate all vendor repos (outputs to dist/api/v1/)
npm run consolidate

# Check the consolidation snapshot, or regenerate it with --update
npm run consolidate:fixtures -- --update

# Report approvals whose pinned source has changed, grouped by vendor repo
# (reads dist/api/v1/all.json, or another path, or a published feed's URL)
npm run check-updates -- https://ai.open-vsx.org/api/v1/all.json

# Run consolidation + start local dev server (uses LOCAL_VENDORS_DIR=.. by default)
npm run dev

# Build the website
npm run website:build

# Auto-format all files
npm run format

# Lint only
npm run lint

# Tests only
npm test
```

### Checking for updates

`npm run check-updates` lists every direct approval of a skill, plugin, or sandbox extension whose source has changed since it was approved, meaning `latestHash` differs from `contentHash`. Only an approval pinned to a tag or commit can be in that state. It ends with two counts over the same directly approved entries it lists: entries behind their source, and pinned entries consolidation couldn't check, meaning they name a ref but have no `latestHash` and aren't known to track a branch. That way an empty list can't be read as "every pin is current". The command does no network work beyond reading the feed, and exits 0 whatever it finds. Vendor repos come from this checkout's `vendors.json`.

Trust-derived and marketplace-derived approvals are left out, because neither has an approval file of its own to change. MCP servers and agents are left out too: an MCP approval's `version` is informational, and an agent records nothing about what was approved.

### Consolidation snapshot

A PR that changes what consolidation publishes needs a careful review, and the consolidation snapshot makes such a PR visible. `src/consolidation-fixtures.ts` defines a made-up world: three organizations, the git repositories their approvals name (built locally with fixed commit dates, so every SHA is stable), and canned responses for the MCP registry, agent cards and Docker Hub. Consolidating it never touches the network, so its output changes only when the code does. That output, every file consolidation writes, is committed under `fixtures/consolidation/expected/`.

- `npm run check` includes a test that consolidates the fixture world and fails when the result differs from the snapshot. To fix it, run `npm run consolidate:fixtures -- --update` and commit the result. Never edit the snapshot by hand.
- A change to the published output therefore shows up in the PR as a diff of `fixtures/consolidation/expected/`. The `Label` workflow adds the `changes-consolidation` label, and the `build` job adds a notice and a summary listing the changed files. Neither fails the PR.
- Fill in the **Consolidation output changes** section, under **Breaking changes** in the PR template: what changes in the published feed, why, and whether its clients need to follow. Leave it empty when the snapshot doesn't change. If clients have to follow, also tick the section's box.
- The snapshot only covers what the fixture world exercises. A change to a case it doesn't cover adds that case to `src/consolidation-fixtures.ts`.

### Local development

`npm run dev` consolidates from local sibling vendor repos (defaults to `LOCAL_VENDORS_DIR=..`) and starts the Vite dev server. To use a different path:

```bash
LOCAL_VENDORS_DIR=/path/to/parent/dir npm run dev
```

### Environment variables

| Variable            | Used by              | Description                                                                                             |
| ------------------- | -------------------- | ------------------------------------------------------------------------------------------------------- |
| `LOCAL_VENDORS_DIR` | `consolidate`, `dev` | Path to parent directory containing vendor repos                                                        |
| `GH_TOKEN`          | `consolidate`        | GitHub PAT for cloning private vendor repos. Injected into clone URL. Not needed once repos are public. |
| `BASE_PATH`         | `website:build`      | Base path for GitHub Pages deployment. Defaults to `/`. Set by CI from `configure-pages` output.        |

## GitHub Actions

| Workflow    | Trigger                                        | Purpose                                                                                                                               |
| ----------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `build.yml` | Push / PR to main, vendor dispatch, daily cron | Check + consolidate + build website. Deploys to GitHub Pages on main. On a PR, reports consolidation snapshot changes as a notice.    |
| `label.yml` | PR to main                                     | Labels a PR `changes-consolidation` when it changes the consolidation snapshot (skipped for forks and Dependabot, whose token can't). |

### Jenkins deployment

After deploying to GitHub Pages, `build.yml` calls an Eclipse Foundation Jenkins job (via `JENKINS_API_TOKEN`) that publishes the site to [ai.open-vsx.org](https://ai.open-vsx.org). Check its build status/logs here:

https://foundation.eclipse.org/ci/webdev/job/public/job/ai.open-vsx.org/

For incidents and takedowns on the live site, see the [runbook](RUNBOOK.md).

## Adding a vendor

1. Create a vendor repository following the [vendor template](https://github.com/eclipsefdn-ai-registry/ai-registry-theia)
2. Add an entry to `vendors.json` with the vendor ID and repository URL
3. The consolidation workflow will automatically include the new vendor
