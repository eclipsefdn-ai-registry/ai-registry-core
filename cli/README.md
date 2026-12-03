# ai-registry CLI

Installs what the AI Registry holds through each ecosystem's own installer,
after printing who approved it and what the approval targets. Detecting tools
and their config paths stays with that installer: this CLI adds the lookup in
the published feed and the guardrails around it. Run it with
`npx @eclipsefdn/ai-registry` in place of `ai-registry` below (see
[Run it](#run-it)).

```bash
ai-registry install skill <id> [--yes] [--agent <name>...] [--global] [--registry <url|path>] [--require-approval-from <org,...|off>]
ai-registry install plugin <id> [--tool <tool>...] [--yes] [--registry <url|path>] [--require-approval-from <org,...|off>]
```

- `install skill <id>` looks the id up in `skills.json` and installs it with
  the [skills CLI](https://www.npmjs.com/package/skills), at the revision the
  approval names. An id the registry doesn't hold fails without running
  anything, and so does an approval the skills CLI can't install at that
  revision: it never falls back to the default branch.
- `--yes` skips the confirmation and is forwarded to the skills CLI, which then
  installs to the agents it detects. Without a terminal to confirm on, the CLI
  fails rather than wait for an answer.
- `--registry` (or `AI_REGISTRY_URL`) points it at another registry, either a
  base URL or a local directory such as the `dist/api/v1/` that `npm run
consolidate` writes. Default: `https://ai.open-vsx.org/api/v1/`.

Everything the CLI says goes to stderr; stdout is the installer's own output.

## Installing a plugin

`install plugin <id>` looks the id up in `plugins.json` and installs the plugin
at the commit that was approved (`source.commit`), whether the approval names a
tag, a branch or no ref, into each Tool you choose: `kiro`, `claude-code`,
`codex` or `vscode`.

- `--tool <tool>` names a Tool; repeat it for several. Without `--tool`, on a
  terminal, the CLI lists the Tools that can take the plugin, marked "manual
  step needed" or "already installed" where so, and those that can't, with why,
  and asks which to install into: answer with numbers or `all`. Without a
  terminal, or with `--yes`, it needs `--tool`. It never picks a Tool for you.
- An Agent Plugin, or one whose verdict the feed doesn't give, can go into all
  four Tools. A plugin that isn't an Agent Plugin goes into Claude Code only.
- Before anything runs, the CLI describes the plugin (name, id, source, approved
  commit, who approved it) and applies the [approval
  guardrail](#approval-guardrail). Then it asks once, listing every command it
  will run and every file it will write; `--yes` skips that, and without a
  terminal it is needed.
- It ends with one line per Tool: `installed`, `already installed`,
  `manual step needed` (with the steps to take), `unavailable` (with why) or
  `failed` (with the command that failed and its error). It exits 0 only when
  every Tool ends installed or already installed, and 1 otherwise.

What each Tool needs, and what the CLI does with it:

| Tool        | Needs                                                                            | What the CLI does                                                                                                                                                                               |
| ----------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kiro        | `git`, and `kiro-cli` 3.0.0 or later on PATH                                     | Fetches the plugin's folder at the approved commit, runs `kiro-cli powers install` on it, and deletes the folder, since Kiro keeps its own copy. Any git host.                                  |
| Claude Code | `claude` on PATH                                                                 | Adds (or updates) the marketplace the registry publishes for an organization that approved the plugin, then installs the plugin from it at user scope.                                          |
| Codex       | `codex` 0.131.0 or later on PATH                                                 | `codex plugin marketplace add <repository> --ref <commit>`, then `codex plugin add <entry>@<marketplace>`.                                                                                      |
| VS Code     | `git`, VS Code's user settings folder, and 1.115.0 or later if `code` is on PATH | Keeps the plugin's folder at the approved commit (a full 40-character SHA) and adds it to `chat.pluginLocations` in the user `settings.json` of the default profile. Any git host, path or ref. |

When a Tool's CLI is missing, too old, or its version can't be read, the CLI prints the steps for you to
take instead, where there are any: for Kiro, the Kiro IDE's **Import power from
GitHub** step for a plugin on github.com; for Claude Code and Codex, the
commands. Otherwise the Tool is unavailable, with why.

- **Snapshots.** For Kiro and VS Code, the CLI fetches only the plugin's folder,
  without `.git`, with your own `git` and credentials, into
  `$XDG_DATA_HOME/ai-registry/plugins/<id>/<commit>/` (default
  `~/.local/share/ai-registry/`, on every OS; `/` in the id becomes `--`). It
  is fetched at most once per run, into a `.partial-*` folder first. Kiro's
  copy is deleted afterwards, unless VS Code keeps it in the same run, along
  with the plugin's `<id>/` folder if nothing else is left in it, and a
  folder already in the store is used as is and never deleted; VS Code's
  stays, since VS Code reads it from there, and installing a newer approval
  removes the older commit's entry from `chat.pluginLocations`, but not its
  folder.
- **Claude Code's organization.** It is the first organization whose published
  marketplace lists the plugin and that `--require-approval-from` accepts. With
  the guardrail off and several to choose from, you are asked on a terminal,
  after the Tool menu and only if you picked Claude Code, or the first is taken
  with `--yes`. From a local registry
  directory, the organization's marketplace file is copied to
  `$XDG_DATA_HOME/ai-registry/marketplaces/<org>/.claude-plugin/marketplace.json`
  and added from there. A plugin already installed at another commit has to be
  uninstalled first; the CLI says how.
- **Codex.** A marketplace with the same name added earlier from the same
  repository at another commit is moved to the approved commit. One added from
  elsewhere, or following a branch, is left alone, and the CLI prints the
  command that removes it.

The CLI applies the website's per-Tool install rules, except where a terminal
can do better: Kiro installs from any git host, VS Code installs without its
Command Palette, for any host, path or ref, Claude Code installs from one
organization's marketplace rather than offering each, and a plugin that isn't an
Agent Plugin isn't offered `npx plugins`.

## Approval guardrail

`install skill` and `install plugin` check who approved what they install
before running anything.
`--require-approval-from eclipse,anthropic` installs only what one of those
organizations approved, and otherwise exits 1, naming the organizations that
did approve it so you can decide whether to override. `off`, the default,
installs anything the registry holds and prints who approved it.

A trust-derived approval counts as the trusting organization's, since it
delegated that judgement: if you require `theia` and Theia trusts AWS's
approvals, an AWS approval passes, and the output says it rests on AWS.

The setting comes from the first of:

1. `--require-approval-from <org,...|off>`
2. `AI_REGISTRY_REQUIRE_APPROVAL_FROM`
3. `.ai-registry.json` in the working directory
4. `$XDG_CONFIG_HOME/ai-registry/config.json`, by default
   `~/.config/ai-registry/config.json`
5. `off`

Both config files hold JSON:

```json
{ "requireApprovalFrom": ["eclipse", "anthropic"] }
```

or `{ "requireApprovalFrom": "off" }`. A file without the key is skipped; one
that can't be read as above fails the install rather than read as `off`.

The guardrail binds installs that go through this CLI only. It can't stop
anyone running `npx skills add`, or a Tool's own installer, directly.

## Run it

The CLI's npm package is `@eclipsefdn/ai-registry`, so `npx` runs it with
nothing installed first:

```bash
npx @eclipsefdn/ai-registry install plugin <id> --tool claude-code
npx @eclipsefdn/ai-registry install skill <id>
```

The CLI, and the skills CLI it runs, need Node.js 22.20 or later; what
`install plugin` needs is per Tool, above.

## Run from source

For contributors, from the repository root:

```bash
npm install                 # also builds cli/dist
npm install -g ./cli        # puts `ai-registry` on your PATH
```

Or run it in place with `node cli/dist/cli.js`.

Windows isn't fully supported or tested yet, and full support is underway.
Until then, `install plugin` can report a Tool's CLI as not on PATH when npm
installed it as a `.cmd` shim, as it does `codex`.

The CLI is a client of the published feed and nothing more: it imports nothing
from `src/` or `website/`, and mirrors the types and install rules it needs by
hand.
