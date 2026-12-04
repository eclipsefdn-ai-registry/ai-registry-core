import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHandler, type FunctionUrlEvent } from "./handler.js";
import { buildIndex } from "./search.js";
import type { FeedLoader } from "./feed.js";

const index = buildIndex({
  organizations: [{ id: "theia" }],
  mcp: [],
  skills: [
    {
      skillId: "io.github.example/code-review",
      name: "code-review",
      description: "Review a pull request.",
      approvals: [{ organizationId: "theia" }],
    },
  ],
  plugins: [],
  agents: [],
  sandboxTools: [],
  sandboxFeatures: [],
});

const loader: FeedLoader = { current: async () => index };
const handler = createHandler(loader);

function request(method: string, path: string, query = ""): FunctionUrlEvent {
  return {
    rawPath: path,
    rawQueryString: query,
    requestContext: { http: { method } },
  };
}

describe("handler", () => {
  it("answers a search with JSON", async () => {
    const response = await handler(
      request("GET", "/api/v1/search", "q=review&type=skill"),
    );
    assert.equal(response.statusCode, 200);
    assert.equal(
      response.headers["content-type"],
      "application/json; charset=utf-8",
    );
    const body = JSON.parse(response.body);
    assert.equal(body.total, 1);
    assert.equal(body.results[0].id, "io.github.example/code-review");
  });

  it("answers an invalid request with 400 and the reason", async () => {
    const response = await handler(
      request("GET", "/api/v1/search", "type=skills"),
    );
    assert.equal(response.statusCode, 400);
    assert.equal(JSON.parse(response.body).error.code, "invalid_type");
  });

  it("answers an unknown path with 404 and a known one with another method with 405", async () => {
    assert.equal(
      (await handler(request("GET", "/api/v1/nothing"))).statusCode,
      404,
    );
    const response = await handler(request("POST", "/api/v1/search"));
    assert.equal(response.statusCode, 405);
    assert.equal(response.headers.allow, "GET");
  });

  it("answers 503 when the feed can't be read", async () => {
    const failing = createHandler({
      current: async () => {
        throw new Error("down");
      },
    });
    const response = await failing(request("GET", "/api/v1/search"));
    assert.equal(response.statusCode, 503);
    assert.equal(JSON.parse(response.body).error.code, "feed_unavailable");
  });
});
