import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "./consolidate.js";
import { indexDigest } from "./docker-kit-source.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

export const EXPECTED_DIR = resolve(ROOT, "fixtures/consolidation/expected");
export const FIXTURE_GENERATED_AT = "2026-01-01T00:00:00.000Z";

type Files = Record<string, string>;

type RepoStep =
  | { commit: string; files: Files }
  | { tag: string }
  | { checkoutNewBranch: string }
  | { checkout: string };

interface FixtureRepo {
  url: string;
  steps: RepoStep[];
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

function skillMd(name: string, description: string, body = "Steps."): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;
}

const PLUGIN_SCHEMA =
  "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";
const MCP_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json";

const GITHUB = "https://github.com/";

const SKILLS_REPO = `${GITHUB}fixture-acme/skills.git`;
const CONFLICTING_SKILLS_REPO = `${GITHUB}fixture-other/skills.git`;
const AGENT_PLUGIN_REPO = `${GITHUB}fixture-acme/agent-plugin.git`;
const LEGACY_PLUGIN_REPO = `${GITHUB}fixture-acme/legacy-plugin.git`;
const MARKETPLACE_REPO = `${GITHUB}fixture-acme/marketplace.git`;
const ENCLAVE_REPO = `${GITHUB}fixture-acme/enclave-extensions.git`;

const SOURCE_REPOS: FixtureRepo[] = [
  {
    url: SKILLS_REPO,
    steps: [
      {
        commit: "Add skills",
        files: {
          "README.md": "# Skills\n",
          "skills/pdf/SKILL.md": skillMd("pdf", "Fill in PDF forms"),
          "skills/pdf/reference.md": "Field types.\n",
          "skills/xlsx/SKILL.md": skillMd("xlsx", "Edit spreadsheets"),
          "skills/docs/SKILL.md": skillMd("docs", "Write documentation"),
          "skills/not-a-skill/README.md": "Not a skill.\n",
        },
      },
      { tag: "v1.0" },
      {
        commit: "Improve pdf",
        files: {
          "skills/pdf/SKILL.md": skillMd(
            "pdf",
            "Fill in and flatten PDF forms",
          ),
        },
      },
      { checkoutNewBranch: "next" },
      {
        commit: "Draft docs",
        files: {
          "skills/docs/SKILL.md": skillMd(
            "docs",
            "Write and review documentation",
          ),
        },
      },
      { checkout: "main" },
    ],
  },
  {
    url: CONFLICTING_SKILLS_REPO,
    steps: [
      {
        commit: "Add pdf",
        files: { "skills/pdf/SKILL.md": skillMd("pdf", "Another pdf skill") },
      },
    ],
  },
  {
    url: AGENT_PLUGIN_REPO,
    steps: [
      {
        commit: "Add plugin",
        files: {
          "plugin.json": json({
            $schema: PLUGIN_SCHEMA,
            name: "agent-plugin",
            description: "Reviews code",
            version: "2.0.0",
            author: { name: "Acme" },
            homepage: "https://acme.fixture.example/agent-plugin",
            keywords: ["review", "lint"],
          }),
          "mcp.json": json({
            $schema: MCP_SCHEMA,
            mcpServers: {
              cache: {
                type: "stdio",
                command: "./bin/cache",
                args: ["--dir", "${PLUGIN_DATA}/cache"],
              },
              search: {
                type: "streamable-http",
                url: "https://mcp.fixture.example/search",
              },
            },
          }),
          ".mcp.json": json({
            mcpServers: { cache: { command: "./bin/cache" } },
          }),
          "skills/review/SKILL.md": skillMd("review", "Review a change"),
          ".claude-plugin/marketplace.json": json({
            name: "acme-claude",
            plugins: [{ name: "agent-plugin", source: "./" }],
          }),
          ".agents/plugins/marketplace.json": json({
            name: "acme-codex",
            plugins: [
              {
                name: "agent-plugin",
                source: { source: "local", path: "." },
              },
            ],
          }),
          ".github/plugin/marketplace.json": json({
            name: "acme-vscode",
            metadata: { pluginRoot: "./plugins" },
            plugins: [{ name: "agent-plugin", source: "." }],
          }),
        },
      },
      { tag: "v2.0" },
    ],
  },
  {
    url: LEGACY_PLUGIN_REPO,
    steps: [
      {
        commit: "Add plugin",
        files: {
          "plugin.json": json({
            name: "legacy-plugin",
            description: "An older plugin",
            engines: { claude: ">=1" },
          }),
          ".claude-plugin/plugin.json": json({
            name: "legacy-plugin",
            mcpServers: { tracker: { command: "tracker" } },
          }),
        },
      },
    ],
  },
  {
    url: MARKETPLACE_REPO,
    steps: [
      {
        commit: "Add marketplace",
        files: {
          ".agents/plugins/marketplace.json": json({
            name: "acme-marketplace",
            plugins: [
              { name: "formatter", source: "./plugins/formatter" },
              {
                name: "linter",
                source: { source: "local", path: "./plugins/linter" },
              },
              {
                name: "legacy-plugin",
                source: { source: "url", url: "fixture-acme/legacy-plugin" },
              },
              {
                name: "npm-plugin",
                source: { source: "npm", package: "@acme/npm-plugin" },
              },
            ],
          }),
          "plugins/formatter/plugin.json": json({
            $schema: PLUGIN_SCHEMA,
            name: "formatter",
            description: "Formats code",
          }),
          "plugins/linter/plugin.json": json({
            name: "linter",
            description: "Lints code",
          }),
        },
      },
    ],
  },
  {
    url: ENCLAVE_REPO,
    steps: [
      {
        commit: "Add extensions",
        files: {
          "tools/node/spec.yaml":
            "name: node\ndisplayName: Node.js\ndescription: Node.js runtime\nkind: sandbox\n",
          "features/gh/spec.json": json({
            name: "gh",
            description: "GitHub CLI",
            kind: "mixin",
          }),
          "tools/kind-mismatch/spec.yaml":
            "name: kind-mismatch\ndescription: A mixin under tools\nkind: mixin\n",
        },
      },
      { tag: "v1" },
      {
        commit: "Update node",
        files: {
          "tools/node/spec.yaml":
            "name: node\ndisplayName: Node.js\ndescription: Node.js runtime, LTS\nkind: sandbox\n",
        },
      },
    ],
  },
];

interface FixtureVendor {
  id: string;
  files: Files;
}

function approvalFile(dir: string, id: string, data: unknown): Files {
  return { [`${dir}/${id.replaceAll("/", "--")}.json`]: json(data) };
}

function vendors(rev: (url: string, ref: string) => string): FixtureVendor[] {
  const activeMcpClaimingPublisher = approvalFile(
    "mcp",
    "io.github.fixture-acme/weather",
    {
      serverId: "io.github.fixture-acme/weather",
      date: "2026-01-10",
      version: "1.0.0",
      selfPublished: true,
      config: {
        type: "streamable-http",
        url: "https://mcp.fixture.example/weather",
        headers: { Authorization: "Bearer ${WEATHER_TOKEN}" },
        notes: "WEATHER_TOKEN is an API token from the weather dashboard.",
      },
      installConfigs: [{ tool: "theia-ide", config: "derived" }],
    },
  );
  const deprecatedMcp = approvalFile(
    "mcp",
    "io.github.fixture-acme/old-weather",
    { serverId: "io.github.fixture-acme/old-weather", date: "2026-01-10" },
  );
  const deletedMcp = approvalFile("mcp", "io.github.fixture-acme/removed", {
    serverId: "io.github.fixture-acme/removed",
    date: "2026-01-10",
  });
  const unlistedMcpWithOwnMetadata = approvalFile(
    "mcp",
    "io.github.fixture-acme/private",
    {
      serverId: "io.github.fixture-acme/private",
      date: "2026-01-10",
      metadata: { name: "Private", description: "An unlisted server" },
      config: {
        type: "stdio",
        command: "npx",
        args: ["-y", "@acme/private", "<workspace>"],
        env: { PRIVATE_KEY: "${PRIVATE_KEY}" },
      },
      installConfigs: [{ tool: "theia-ide", config: "derived" }],
    },
  );

  const skillOnePathWithInstallUrl = approvalFile(
    "skills",
    "io.github.fixture-acme/pdf",
    {
      skillId: "io.github.fixture-acme/pdf",
      date: "2026-01-10",
      source: { url: SKILLS_REPO, path: "skills/pdf" },
      installConfigs: [{ tool: "theia-ide" }],
    },
  );
  const skillBehindPinnedTag = approvalFile(
    "skills",
    "io.github.fixture-acme/pdf-tag",
    {
      skillId: "io.github.fixture-acme/pdf-tag",
      date: "2026-01-10",
      source: { url: SKILLS_REPO, path: "skills/pdf", ref: "v1.0" },
    },
  );
  const skillBehindPinnedCommit = approvalFile(
    "skills",
    "io.github.fixture-acme/pdf-commit",
    {
      skillId: "io.github.fixture-acme/pdf-commit",
      date: "2026-01-10",
      source: {
        url: SKILLS_REPO,
        path: "skills/pdf",
        ref: rev(SKILLS_REPO, "v1.0"),
      },
    },
  );
  const skillOnNonDefaultBranch = approvalFile(
    "skills",
    "io.github.fixture-acme/docs-next",
    {
      skillId: "io.github.fixture-acme/docs-next",
      date: "2026-01-10",
      source: { url: SKILLS_REPO, path: "skills/docs", ref: "next" },
    },
  );
  const skillGlobRepeatingOnePathId = approvalFile(
    "skills",
    "io.github.fixture-acme",
    {
      skillId: "io.github.fixture-acme",
      date: "2026-01-10",
      source: { url: SKILLS_REPO, path: "skills/*" },
    },
  );
  const skillPathArrayPinnedToTag = approvalFile(
    "skills",
    "io.github.fixture-office",
    {
      skillId: "io.github.fixture-office",
      date: "2026-01-10",
      source: {
        url: SKILLS_REPO,
        path: ["skills/xlsx", "skills/docs"],
        ref: "v1.0",
      },
    },
  );

  const agentPluginPinnedToTag = approvalFile(
    "plugins",
    "io.github.fixture-acme/agent-plugin",
    {
      pluginId: "io.github.fixture-acme/agent-plugin",
      date: "2026-01-10",
      source: { url: AGENT_PLUGIN_REPO, ref: "v2.0" },
      installConfigs: [{ tool: "theia-ide" }],
    },
  );
  const legacyPluginAlsoInMarketplace = approvalFile(
    "plugins",
    "io.github.fixture-acme/legacy-plugin",
    {
      pluginId: "io.github.fixture-acme/legacy-plugin",
      date: "2026-01-10",
      source: { url: LEGACY_PLUGIN_REPO },
    },
  );

  const readableAgentCard = approvalFile(
    "agents",
    "io.github.fixture-acme/weather-agent",
    {
      agentId: "io.github.fixture-acme/weather-agent",
      date: "2026-01-10",
      source: { url: "https://agents.fixture.example/weather/card.json" },
      installConfigs: [{ tool: "theia-ide" }],
    },
  );
  const unreadableAgentCard = approvalFile(
    "agents",
    "io.github.fixture-acme/gone-agent",
    {
      agentId: "io.github.fixture-acme/gone-agent",
      date: "2026-01-10",
      source: { url: "https://agents.fixture.example/gone/card.json" },
    },
  );

  const enclaveRepoPinnedToTag = approvalFile(
    "sandbox-extensions",
    "io.github.fixture-acme/enclave-extensions",
    {
      sandboxExtensionId: "io.github.fixture-acme/enclave-extensions",
      date: "2026-01-10",
      source: { url: ENCLAVE_REPO, ref: "v1" },
      installConfigs: [{ tool: "enclave" }],
    },
  );
  const dockerKit = (kit: string) =>
    approvalFile("sandbox-extensions", `io.docker/sbx/${kit}`, {
      sandboxExtensionId: `io.docker/sbx/${kit}`,
      date: "2026-01-10",
      format: "docker-kit-v3",
      source: { image: `docker.io/sbx/${kit}`, tag: "latest" },
    });

  const alpha: FixtureVendor = {
    id: "alpha",
    files: {
      "organization.json": json({
        id: "alpha",
        name: "Alpha",
        description: "An organization with tools",
        website: "https://alpha.fixture.example",
        color: "#123456",
        tools: [
          {
            id: "theia-ide",
            name: "Theia IDE",
            skillInstallUrlPrefix: "theia://install-skill?id=",
            mcpInstallUrlPrefix: "theia://install-mcp?id=",
            pluginInstallUrlPrefix: "theia://install-plugin?id=",
            agentInstallUrlPrefix: "theia://install-agent?id=",
          },
          { id: "enclave", name: "Enclave" },
        ],
      }),
      ...activeMcpClaimingPublisher,
      ...deprecatedMcp,
      ...deletedMcp,
      ...unlistedMcpWithOwnMetadata,
      ...skillOnePathWithInstallUrl,
      ...skillBehindPinnedTag,
      ...skillBehindPinnedCommit,
      ...skillOnNonDefaultBranch,
      ...skillGlobRepeatingOnePathId,
      ...skillPathArrayPinnedToTag,
      ...agentPluginPinnedToTag,
      ...legacyPluginAlsoInMarketplace,
      ...readableAgentCard,
      ...unreadableAgentCard,
      ...enclaveRepoPinnedToTag,
      ...dockerKit("fixture-agent"),
      ...dockerKit("fixture-mixin"),
      ...dockerKit("fixture-broken"),
    },
  };

  const laterPublisherClaimWithDerivedConfig = approvalFile(
    "mcp",
    "io.github.fixture-acme/weather",
    {
      serverId: "io.github.fixture-acme/weather",
      date: "2026-02-01",
      selfPublished: true,
      installConfigs: [{ tool: "kiro", config: "derived" }],
    },
  );
  const laterSkillFromConflictingSource = approvalFile(
    "skills",
    "io.github.fixture-acme/pdf",
    {
      skillId: "io.github.fixture-acme/pdf",
      date: "2026-02-01",
      source: { url: CONFLICTING_SKILLS_REPO, path: "skills/pdf" },
    },
  );

  const beta: FixtureVendor = {
    id: "beta",
    files: {
      "organization.json": json({
        id: "beta",
        name: "Beta",
        description: "An organization that trusts alpha",
        website: "https://beta.fixture.example",
        tools: [{ id: "kiro", name: "Kiro" }],
        trusts: [
          {
            org: "alpha",
            artifactTypes: {
              skills: {},
              mcp: {},
              plugins: {},
              agents: {},
              sandboxExtensions: {},
            },
          },
        ],
      }),
      ...laterPublisherClaimWithDerivedConfig,
      ...laterSkillFromConflictingSource,
    },
  };

  const skillAlphaApprovedFromSameSource = approvalFile(
    "skills",
    "io.github.fixture-acme/pdf",
    {
      skillId: "io.github.fixture-acme/pdf",
      date: "2026-01-20",
      source: { url: SKILLS_REPO, path: "skills/pdf" },
    },
  );

  const gamma: FixtureVendor = {
    id: "gamma",
    files: {
      "organization.json": json({
        id: "gamma",
        name: "Gamma",
        description: "An inferred organization",
        website: "https://gamma.fixture.example",
        inferred: true,
      }),
      "marketplaces/acme.json": json({
        date: "2026-01-20",
        source: { url: MARKETPLACE_REPO, format: "codex" },
      }),
      ...skillAlphaApprovedFromSameSource,
    },
  };

  return [alpha, beta, gamma];
}

function vendorRepoUrl(id: string): string {
  return `${GITHUB}fixture-registry/ai-registry-${id}.git`;
}

const MCP_REGISTRY = "https://registry.modelcontextprotocol.io/v0.1";
const OCI_INDEX = "application/vnd.oci.image.index.v1+json";
const DOCKER_HUB_TOKEN_URL = "https://auth.docker.io/token?";

function mcpServer(
  name: string,
  version: string,
  description: string,
  status?: string,
  statusMessage?: string,
): unknown {
  return {
    server: { name, title: name.split("/").pop(), description, version },
    _meta: {
      "io.modelcontextprotocol.registry/official": {
        ...(status !== undefined && { status }),
        ...(statusMessage !== undefined && { statusMessage }),
      },
    },
  };
}

function imageIndex(descriptor?: unknown): string {
  return JSON.stringify({
    schemaVersion: 2,
    mediaType: OCI_INDEX,
    manifests: [],
    ...(descriptor !== undefined && {
      annotations: {
        "vnd.docker.sandbox.kit.descriptor": JSON.stringify(descriptor),
      },
    }),
  });
}

interface CannedResponse {
  status?: number;
  body: string;
  contentType?: string;
}

const HTTP: Record<string, CannedResponse> = {
  [`${MCP_REGISTRY}/servers`]: { body: json({ servers: [] }) },
  [`${MCP_REGISTRY}/servers/${encodeURIComponent("io.github.fixture-acme/weather")}/versions/latest?include_deleted=true`]:
    {
      body: json(
        mcpServer(
          "io.github.fixture-acme/weather",
          "1.2.0",
          "Weather forecasts",
          "active",
        ),
      ),
    },
  [`${MCP_REGISTRY}/servers/${encodeURIComponent("io.github.fixture-acme/old-weather")}/versions/latest?include_deleted=true`]:
    {
      body: json(
        mcpServer(
          "io.github.fixture-acme/old-weather",
          "0.9.0",
          "Old weather forecasts",
          "deprecated",
          "Use io.github.fixture-acme/weather",
        ),
      ),
    },
  [`${MCP_REGISTRY}/servers/${encodeURIComponent("io.github.fixture-acme/removed")}/versions/latest?include_deleted=true`]:
    {
      body: json(
        mcpServer(
          "io.github.fixture-acme/removed",
          "0.1.0",
          "Removed server",
          "deleted",
          "Removed for a policy violation",
        ),
      ),
    },
  [`${MCP_REGISTRY}/servers/${encodeURIComponent("io.github.fixture-acme/private")}/versions/latest?include_deleted=true`]:
    { status: 404, body: json({ title: "Not Found" }) },

  "https://agents.fixture.example/weather/card.json": {
    body: json({
      name: "Weather Agent",
      description: "Answers weather questions",
      url: "https://agents.fixture.example/weather",
      version: "1.0.0",
    }),
  },
  "https://agents.fixture.example/gone/card.json": {
    status: 404,
    body: "Not Found",
  },

  "https://registry-1.docker.io/v2/sbx/fixture-agent/manifests/latest": {
    contentType: OCI_INDEX,
    body: imageIndex({
      schemaVersion: "3",
      kind: "workload",
      displayName: "Fixture Agent",
      description: "An agent to run in a sandbox",
      version: "1.0.0",
    }),
  },
  "https://registry-1.docker.io/v2/sbx/fixture-mixin/manifests/latest": {
    contentType: OCI_INDEX,
    body: imageIndex({
      schemaVersion: "3",
      kind: "mixin",
      description: "Adds a tool to an agent's sandbox",
      requires: ["claude", "other"],
    }),
  },
  "https://registry-1.docker.io/v2/sbx/fixture-broken/manifests/latest": {
    contentType: OCI_INDEX,
    body: imageIndex(),
  },
};

const fixtureFetch: typeof fetch = (input) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  if (url.startsWith(DOCKER_HUB_TOKEN_URL)) {
    return Promise.resolve(Response.json({ token: "fixture-token" }));
  }
  const canned = HTTP[url];
  if (!canned) {
    return Promise.reject(
      new Error(`The fixture world has no response for ${url}`),
    );
  }
  const headers: Record<string, string> = {
    "content-type": canned.contentType ?? "application/json",
  };
  if (canned.contentType === OCI_INDEX) {
    headers["docker-content-digest"] = indexDigest(
      new TextEncoder().encode(canned.body),
    );
  }
  return Promise.resolve(
    new Response(canned.body, { status: canned.status ?? 200, headers }),
  );
};

const COMMIT_EPOCH = Date.parse("2026-01-01T00:00:00Z") / 1000;

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv): string {
  return execFileSync("git", args, {
    cwd,
    env,
    stdio: "pipe",
    encoding: "utf-8",
  }).trim();
}

function buildRepo(dir: string, steps: RepoStep[], env: NodeJS.ProcessEnv) {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "--quiet", "--object-format=sha1", "-b", "main"], env);
  let commits = 0;
  for (const step of steps) {
    if ("commit" in step) {
      for (const [path, content] of Object.entries(step.files)) {
        const file = join(dir, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      const date = `@${COMMIT_EPOCH + 60 * commits++} +0000`;
      git(dir, ["add", "-A"], env);
      git(dir, ["commit", "--quiet", "-m", step.commit], {
        ...env,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      });
    } else if ("tag" in step) {
      git(dir, ["tag", step.tag], env);
    } else if ("checkoutNewBranch" in step) {
      git(dir, ["checkout", "--quiet", "-b", step.checkoutNewBranch], env);
    } else {
      git(dir, ["checkout", "--quiet", step.checkout], env);
    }
  }
}

function localPath(hostsDir: string, url: string): string {
  return join(hostsDir, url.slice("https://".length));
}

// Environment variables that would make a run depend on the machine, or
// reach outside it: a token that changes the clone URL (and so the insteadOf
// match), local vendor checkouts, GitHub annotations, and every GIT_*
// variable. Those include the caller's repository (GIT_DIR, GIT_INDEX_FILE,
// GIT_WORK_TREE, set for a hook or `rebase --exec`), which the fixture
// commits would otherwise land in, and configuration (GIT_CONFIG_COUNT,
// GIT_DEFAULT_HASH) that changes the hashes the snapshot records.
function isolatedEnvNames(): string[] {
  return Object.keys(process.env).filter(
    (name) =>
      name.startsWith("GIT_") ||
      ["GH_TOKEN", "LOCAL_VENDORS_DIR", "GITHUB_ACTIONS"].includes(name),
  );
}

/**
 * Builds the fixture world in a temporary directory and consolidates it into
 * `outputDir`, which is emptied first. Process-wide state (the environment
 * and global fetch) is swapped for the run and restored after it.
 */
export async function consolidateFixtures(outputDir: string): Promise<void> {
  const workDir = mkdtempSync(join(tmpdir(), "ai-registry-fixtures-"));
  const hostsDir = join(workDir, "hosts");
  const gitConfig = join(workDir, "gitconfig");
  writeFileSync(
    gitConfig,
    `[url "file://${hostsDir}/github.com/"]\n\tinsteadOf = ${GITHUB}\n` +
      `[user]\n\tname = Fixture\n\temail = fixture@fixture.example\n` +
      `[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n`,
  );

  const savedEnv = Object.fromEntries(
    isolatedEnvNames().map((name) => [name, process.env[name]]),
  );
  const savedFetch = globalThis.fetch;
  for (const name of Object.keys(savedEnv)) delete process.env[name];
  process.env.GIT_CONFIG_GLOBAL = gitConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.GIT_TERMINAL_PROMPT = "0";

  try {
    const env = { ...process.env };
    for (const repo of SOURCE_REPOS) {
      buildRepo(localPath(hostsDir, repo.url), repo.steps, env);
    }
    const rev = (url: string, ref: string) =>
      git(localPath(hostsDir, url), ["rev-parse", `${ref}^{commit}`], env);

    const vendorList = vendors(rev);
    for (const vendor of vendorList) {
      buildRepo(
        localPath(hostsDir, vendorRepoUrl(vendor.id)),
        [{ commit: "Approvals", files: vendor.files }],
        env,
      );
    }
    const vendorsFile = join(workDir, "vendors.json");
    writeFileSync(
      vendorsFile,
      json(vendorList.map(({ id }) => ({ id, repo: vendorRepoUrl(id) }))),
    );

    globalThis.fetch = fixtureFetch;
    rmSync(outputDir, { recursive: true, force: true });
    await main({
      vendorsFile,
      outputDir,
      // Inside outputDir, so the snapshot covers the ARD manifest too.
      wellKnownDir: join(outputDir, ".well-known"),
      generatedAt: FIXTURE_GENERATED_AT,
    });
  } finally {
    globalThis.fetch = savedFetch;
    for (const name of isolatedEnvNames()) delete process.env[name];
    Object.assign(process.env, savedEnv);
    rmSync(workDir, { recursive: true, force: true });
  }
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

export function diffDirs(expectedDir: string, actualDir: string): string[] {
  const expected = new Set(listFiles(expectedDir));
  const actual = new Set(listFiles(actualDir));
  const differences: string[] = [];
  for (const file of expected) {
    if (!actual.has(file)) differences.push(`missing: ${file}`);
    else if (
      readFileSync(join(expectedDir, file), "utf-8") !==
      readFileSync(join(actualDir, file), "utf-8")
    ) {
      differences.push(`changed: ${file}`);
    }
  }
  for (const file of actual) {
    if (!expected.has(file)) differences.push(`added: ${file}`);
  }
  return differences;
}
