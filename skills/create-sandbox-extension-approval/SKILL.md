---
name: create-sandbox-extension-approval
description: >
  Generate sandbox extension approval files for the AI Registry.
  Use this when a user wants to approve, from their vendor repository, the sandbox tool and
  feature extensions in a git repository, or a published Docker Sandbox Kit image.
argument-hint: "<source-url> [ref] | <docker.io/image> [tag] — a git repo URL holding Enclave extensions and an optional tag, branch, or commit SHA; or a Docker Sandbox Kit image and an optional tag"
---

# AI Registry — Sandbox Extension Approval Generator

You are helping the user create a sandbox extension approval file for the AI Registry.

## What is the AI Registry?

The AI Registry is a vendor-neutral, federated trust registry for AI artifacts.
Vendors maintain their own repositories with approval files for the artifacts they endorse.

## What is a sandbox extension?

A sandbox extension is a directory in a git repository holding a `spec.yaml` (or `spec.json`)
that configures an AI agent sandbox. [Eclipse Enclave](https://enclave.eclipse.dev/) installs
them; the format follows Docker's sandbox kit format, so it is not tied to one vendor.

The spec's `kind` field decides which of two registry types the extension is published as:

| spec `kind` | Registry type             | Repository directory | Enclave verb           |
| ----------- | ------------------------- | -------------------- | ---------------------- |
| `sandbox`   | Sandbox tool extension    | `tools/<name>/`      | `enclave tools add`    |
| `mixin`     | Sandbox feature extension | `features/<name>/`   | `enclave features add` |

**One approval covers a whole repository.** There is no path field: consolidation clones the
repository, publishes every extension it finds under `tools/*` and `features/*`, and creates
one registry entry per extension.

**Two kinds of approval** share this schema and the `sandbox-extensions/` directory:

- **An Enclave git repository** (no `format`): everything below up to
  [Approving a Docker Sandbox Kit image](#approving-a-docker-sandbox-kit-image).
- **A published Docker Sandbox Kit image** (`"format": "docker-kit-v3"`): one approval per kit
  image. Go to [Approving a Docker Sandbox Kit image](#approving-a-docker-sandbox-kit-image).

Decide by what the user gives you: a git URL is an Enclave repository, an image reference
(`docker.io/sbx/claude`) is a Docker kit.

## Read this before writing an approval

An extension is code that runs **as root** at container build and start time. It can install
apt packages, run install and startup scripts, widen the sandbox's network allowlist, declare
credentials it may hold, seed files into the user's project directory, and turn off the
agent's own approval prompts (`sandbox.yoloFlag`).

Approving a repository endorses **every** extension in it, and it is re-read on every
consolidation run — so extensions added upstream later are published under this approval too.
Pin `source.ref` to a tag if the organization means to endorse a fixed release rather than
whatever the default branch becomes, or to a full commit SHA for a pin that must never move: a
tag can be moved, and a branch of the same name takes precedence over it.

## Your Workflow

1. **Identify the repository** — The user provides a git repository URL, and optionally a tag,
   branch, or commit SHA.
2. **Read the extensions** — Clone the repository (at the ref, if given) and list the
   directories under `tools/` and `features/`. Read each `spec.yaml` and report the `kind`,
   `name`, `displayName` and `description` to the user, along with what each one does at
   build and start time, so they know what they are endorsing.
3. **Check the layout** — The registry publishes only `tools/*` and `features/*` at the
   repository root, and skips any extension whose `kind` contradicts its directory or whose
   `name` differs from its directory name. If the repository is laid out some other way, say
   so: the approval will publish nothing.
4. **Determine the sandboxExtensionId** — A reverse-domain prefix naming the **repository**,
   not just the owner: `io.github.<owner>/<repo>`. Consolidation appends each extension's
   path, so `io.github.eclipse-enclave/enclave-extensions` yields
   `io.github.eclipse-enclave/enclave-extensions/tools/openclaw`. A prefix naming only the
   owner collides as soon as that owner has a second kit repository.
5. **Read the vendor's organization.json** — Find `organization.json` in the repo root to
   confirm the vendor ID.
6. **Read the approval schema** — Fetch
   `https://ai.open-vsx.org/schemas/sandbox-extension-approval.schema.json` to follow the
   current contract.
7. **Generate the approval file** — Create a JSON file in the `sandbox-extensions/` directory
   following the schema and the naming convention below.
8. **Validate** — Run `npm run validate` to check the file. Phase 7 resolves the repository
   and lists exactly which extensions the approval will publish.

## Naming Convention

The approval file must be named `<sandboxExtensionId>.json` with all `/` characters replaced
by `--`.

Example: `io.github.eclipse-enclave/enclave-extensions` becomes
`io.github.eclipse-enclave--enclave-extensions.json`.

## Key Rules

- **sandboxExtensionId** (required): Reverse-domain prefix for the repository (e.g.
  `io.github.eclipse-enclave/enclave-extensions`). Each published extension appends its own
  repository path.
- **date** (required): Today's date in ISO format (YYYY-MM-DD).
- **source** (required): Object with `url` (git repo URL) and optionally `ref`.
  - **ref**: A git tag, branch, or full commit SHA to read and hash instead of the default
    branch. Omit `ref` to follow the default branch, which is also what `enclave add` does
    with no `--ref`.
  - There is **no** `path`. The two directory prefixes are the convention.
- **installConfigs** (optional): the vendor's tools that run the extensions, as
  `[{ "tool": "<tool-id>" }]`, each a tool id from their `organization.json`. Every extension
  the approval publishes then appears in those tools' `tools/<tool-id>.json`. Each entry holds
  `tool` and nothing else: the website builds the `enclave` command from the published
  metadata. Omit it when the vendor provides no tool that runs Enclave extensions.

## Example: Approving a repository at its default branch

```json
{
  "sandboxExtensionId": "io.github.eclipse-enclave/enclave-extensions",
  "date": "2026-09-09",
  "source": {
    "url": "https://github.com/eclipse-enclave/enclave-extensions.git"
  }
}
```

## Example: Approving a fixed release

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

## Approving a Docker Sandbox Kit image

A Docker Sandbox Kit (spec v3) published as an image carries its whole v3 descriptor in the
image index's `vnd.docker.sandbox.kit.descriptor` annotation. The approval names the image
and a tag; there is no git repository, path, or ref. Like an Enclave extension, a kit is code
that runs in the sandbox, so report what it does before the user approves it.

1. **Identify the image** — The user provides an image on Docker Hub, such as
   `docker.io/sbx/claude`, and optionally a tag (default `latest`). Only Docker Hub is read:
   the image must start with `docker.io/` and carry no tag or digest of its own. Prefer
   `docker.io/sbx/<kit>` for Docker's catalog kits over `dhi.io/<kit>`, which can need a
   login.
2. **Read the descriptor** — Run
   `docker buildx imagetools inspect --raw <image>:<tag>` and read the
   `vnd.docker.sandbox.kit.descriptor` annotation (a JSON string) from the index. Without
   Docker, make the two anonymous requests consolidation makes:
   `curl -s "https://auth.docker.io/token?service=registry.docker.io&scope=repository:sbx/claude:pull"`
   for a token, then
   `curl -s -H "Authorization: Bearer <token>" -H "Accept: application/vnd.oci.image.index.v1+json" https://registry-1.docker.io/v2/sbx/claude/manifests/latest`.
   Report its
   `kind`, `displayName`, `description`, `version` and `requires` to the user. `kind` must be
   `workload` (published as a sandbox tool) or `mixin` (published as a sandbox feature); an
   image without the annotation, or of another kind, publishes nothing.
3. **Determine the sandboxExtensionId** — The id of the one kit the approval publishes, in
   reverse-domain notation from the image: `docker.io/sbx/claude` becomes
   `io.docker/sbx/claude`. Nothing is appended to it.
4. **Read the vendor's organization.json** and **the approval schema**, as for a repository.
5. **Generate the approval file** — `sandbox-extensions/<id with / replaced by -->.json`, e.g.
   `sandbox-extensions/io.docker--sbx--claude.json`. One file per kit image.
6. **Validate** — `npm run validate`. Phase 7 resolves the tag on Docker Hub and prints the
   kit's kind, name and the digest it resolved to. Docker Hub allows 100 anonymous requests an
   hour per IP, so a validation run over many images can hit the limit: that shows as a
   warning on the images it couldn't read, not as an error.

Key rules:

- **format** (required for an image): `"docker-kit-v3"`. An image source without it fails the
  schema, and an approval without it is an Enclave git approval.
- **source** (required): `image` and `tag`, both required, nothing else.
- **The approval follows the tag.** Every consolidation run resolves the tag to the image
  index's digest and publishes that digest, so a rebuild pushed under the tag is published
  under this approval. The website's `sbx` command pins the digest. Approving an exact digest
  is not supported.
- **installConfigs** (optional): as for a repository, `[{ "tool": "<tool-id>" }]` naming the
  vendor's tools that run the kit (for Docker, the tools that run `sbx`).

```json
{
  "sandboxExtensionId": "io.docker/sbx/claude",
  "date": "2026-12-07",
  "format": "docker-kit-v3",
  "source": {
    "image": "docker.io/sbx/claude",
    "tag": "latest"
  }
}
```

## Trusting another organization instead

An organization that would rather delegate than file its own approvals can add a trust entry
to its `organization.json`. One key covers both kinds — an approval yields tool and feature
extensions together, so they cannot be delegated apart:

```json
{
  "trusts": [
    { "org": "eclipsesource", "artifactTypes": { "sandboxExtensions": {} } }
  ]
}
```
