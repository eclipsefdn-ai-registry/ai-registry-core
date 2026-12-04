import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildIndex,
  parseSearchParams,
  search,
  type SearchParams,
} from "./search.js";
import type { Feed } from "./types.js";

const feed: Feed = {
  organizations: [{ id: "theia" }, { id: "eclipsesource" }, { id: "aws" }],
  mcp: [
    {
      serverId: "io.github.github/github-mcp-server",
      name: "GitHub",
      description: "Create issues and pull requests on GitHub.",
      approvals: [{ organizationId: "theia" }],
    },
    {
      serverId: "aws.api.us-east-1.ecs-mcp/server",
      name: "Amazon ECS",
      description: "Manage containers on Amazon ECS.",
      approvals: [{ organizationId: "aws" }],
    },
  ],
  skills: [
    {
      skillId: "io.github.anthropics/code-review",
      name: "code-review",
      description: "Review a pull request for bugs.",
      approvals: [{ organizationId: "eclipsesource" }],
    },
    {
      skillId: "io.github.example/kubernetes-deploy",
      name: "kubernetes-deploy",
      description: "Deploy services to a cluster.",
      approvals: [{ organizationId: "theia" }, { organizationId: "aws" }],
    },
  ],
  plugins: [
    {
      pluginId: "io.github.example/toolbox",
      name: "toolbox",
      description: "A collection of helpers.",
      keywords: ["terraform"],
      containedSkills: [{ name: "changelog-writer" }],
      approvals: [{ organizationId: "eclipsesource" }],
    },
  ],
  agents: [],
  sandboxTools: [
    {
      sandboxExtensionId:
        "io.github.eclipse-enclave/enclave-extensions/tools/amp",
      name: "amp",
      description: "The Amp coding agent.",
      approvals: [{ organizationId: "eclipsesource" }],
    },
  ],
  sandboxFeatures: [],
};

const index = buildIndex(feed);

function params(overrides: Partial<SearchParams> = {}): SearchParams {
  return { types: [], orgs: [], limit: 20, offset: 0, ...overrides };
}

function ids(p: SearchParams): string[] {
  return search(index, p).results.map((r) => r.id);
}

describe("search", () => {
  it("requires every term to match", () => {
    assert.deepEqual(ids(params({ q: "pull request github" })), [
      "io.github.github/github-mcp-server",
    ]);
    assert.deepEqual(ids(params({ q: "pull request amazon" })), []);
  });

  it("matches a prefix and a small typo", () => {
    assert.deepEqual(ids(params({ q: "kube" })), [
      "io.github.example/kubernetes-deploy",
    ]);
    assert.deepEqual(ids(params({ q: "kubernetis" })), [
      "io.github.example/kubernetes-deploy",
    ]);
  });

  it("matches plugin keywords and contained skill names", () => {
    assert.deepEqual(ids(params({ q: "terraform" })), [
      "io.github.example/toolbox",
    ]);
    assert.deepEqual(ids(params({ q: "changelog" })), [
      "io.github.example/toolbox",
    ]);
  });

  it("matches the meaningful parts of an id", () => {
    assert.deepEqual(ids(params({ q: "anthropics" })), [
      "io.github.anthropics/code-review",
    ]);
    assert.deepEqual(ids(params({ q: "ecs" })), [
      "aws.api.us-east-1.ecs-mcp/server",
    ]);
    // io.github starts nearly every id, so only the GitHub entries match
    assert.deepEqual(ids(params({ q: "github" })), [
      "io.github.github/github-mcp-server",
    ]);
  });

  it("returns the entry unchanged, with its type and a score", () => {
    const [result] = search(index, params({ q: "terraform" })).results;
    assert.equal(result.type, "plugin");
    assert.equal(result.entry, feed.plugins[0]);
    assert.ok(typeof result.score === "number" && result.score > 0);
  });

  it("lists every entry by name, without scores, when there is no query", () => {
    const response = search(index, params());
    assert.equal(response.total, 6);
    assert.deepEqual(
      response.results.map((r) => r.entry.name),
      [
        "Amazon ECS",
        "amp",
        "code-review",
        "GitHub",
        "kubernetes-deploy",
        "toolbox",
      ],
    );
    assert.ok(response.results.every((r) => r.score === undefined));
  });

  it("narrows by any of the given types", () => {
    assert.deepEqual(ids(params({ types: ["plugin", "sandbox-tool"] })), [
      "io.github.eclipse-enclave/enclave-extensions/tools/amp",
      "io.github.example/toolbox",
    ]);
  });

  it("narrows by any of the given approving organizations", () => {
    assert.deepEqual(ids(params({ orgs: ["aws"] })), [
      "aws.api.us-east-1.ecs-mcp/server",
      "io.github.example/kubernetes-deploy",
    ]);
    assert.deepEqual(ids(params({ q: "deploy", orgs: ["eclipsesource"] })), []);
  });

  it("pages with offset and limit, reporting the total", () => {
    const page = search(index, params({ limit: 2, offset: 2 }));
    assert.equal(page.total, 6);
    assert.deepEqual(
      page.results.map((r) => r.entry.name),
      ["code-review", "GitHub"],
    );
    assert.equal(search(index, params({ offset: 10 })).results.length, 0);
  });
});

describe("parseSearchParams", () => {
  const orgs = new Set(["theia", "aws"]);
  const parse = (query: string) =>
    parseSearchParams(new URLSearchParams(query), orgs);

  it("reads every parameter, repeated ones included", () => {
    assert.deepEqual(
      parse("q=git&type=skill&type=mcp&org=theia&limit=5&offset=10"),
      {
        ok: true,
        params: {
          q: "git",
          types: ["skill", "mcp"],
          orgs: ["theia"],
          limit: 5,
          offset: 10,
        },
      },
    );
  });

  it("defaults to the first 20 of everything", () => {
    assert.deepEqual(parse(""), {
      ok: true,
      params: { q: undefined, types: [], orgs: [], limit: 20, offset: 0 },
    });
    assert.deepEqual(parse("q=%20%20"), {
      ok: true,
      params: { q: undefined, types: [], orgs: [], limit: 20, offset: 0 },
    });
  });

  for (const [query, code] of [
    ["type=skills", "invalid_type"],
    ["org=nobody", "unknown_org"],
    ["limit=0", "invalid_limit"],
    ["limit=101", "invalid_limit"],
    ["limit=abc", "invalid_limit"],
    ["offset=-1", "invalid_offset"],
    ["offset=1.5", "invalid_offset"],
    ["q=" + "a".repeat(201), "invalid_query"],
    ["q=a&q=b", "invalid_query"],
    ["types=skill", "unknown_parameter"],
  ]) {
    it(`rejects ${query.slice(0, 30)} as ${code}`, () => {
      const result = parse(query);
      assert.equal(result.ok, false);
      assert.equal(!result.ok && result.error.code, code);
    });
  }
});
