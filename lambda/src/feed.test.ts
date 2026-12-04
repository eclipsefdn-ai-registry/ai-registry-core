import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createFeedLoader } from "./feed.js";
import type { Feed } from "./types.js";

const URL = "https://example.org/api/v1/all.json";

function feedWith(name: string): Feed {
  return {
    organizations: [{ id: "theia" }],
    mcp: [],
    skills: [
      {
        skillId: `io.github.example/${name}`,
        name,
        description: "",
        approvals: [{ organizationId: "theia" }],
      },
    ],
    plugins: [],
    agents: [],
    sandboxTools: [],
    sandboxFeatures: [],
  };
}

// Answers each request with the next response, and records the request's
// If-None-Match header.
function scriptedFetch(responses: (() => Response)[]) {
  const sentEtags: (string | null)[] = [];
  const fetchImpl = async (
    _url: string | URL | Request,
    init?: RequestInit,
  ) => {
    sentEtags.push(new Headers(init?.headers).get("if-none-match"));
    const next = responses.shift();
    if (!next) throw new Error("unexpected request");
    return next();
  };
  return { fetchImpl: fetchImpl as typeof fetch, sentEtags };
}

const ok = (feed: Feed, etag: string) => () =>
  new Response(JSON.stringify(feed), { status: 200, headers: { etag } });
const notModified = () => new Response(null, { status: 304 });

function skillNames(index: { byName: { entry: { name: string } }[] }) {
  return index.byName.map((e) => e.entry.name);
}

describe("createFeedLoader", () => {
  it("checks the feed on every call and reuses the index while it is unchanged", async () => {
    const { fetchImpl, sentEtags } = scriptedFetch([
      ok(feedWith("first"), '"v1"'),
      notModified,
      ok(feedWith("second"), '"v2"'),
    ]);
    const loader = createFeedLoader(URL, fetchImpl);

    const first = await loader.current();
    assert.deepEqual(skillNames(first), ["first"]);
    assert.equal(await loader.current(), first);
    assert.deepEqual(skillNames(await loader.current()), ["second"]);
    assert.deepEqual(sentEtags, [null, '"v1"', '"v1"']);
  });

  it("keeps serving the last index when the feed can't be read", async () => {
    const { fetchImpl } = scriptedFetch([
      ok(feedWith("first"), '"v1"'),
      () => new Response("oops", { status: 502 }),
      () => {
        throw new TypeError("fetch failed");
      },
      () => new Response("{not json", { status: 200 }),
    ]);
    const loader = createFeedLoader(URL, fetchImpl);
    const first = await loader.current();
    assert.equal(await loader.current(), first);
    assert.equal(await loader.current(), first);
    assert.equal(await loader.current(), first);
  });

  it("fails when the feed has never been read", async () => {
    const { fetchImpl } = scriptedFetch([
      () => new Response("oops", { status: 502 }),
      () => new Response(JSON.stringify({ skills: "no" }), { status: 200 }),
    ]);
    const loader = createFeedLoader(URL, fetchImpl);
    await assert.rejects(loader.current(), /502/);
    await assert.rejects(loader.current(), /not a registry feed/);
  });
});
