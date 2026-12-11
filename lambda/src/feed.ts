import { buildIndex, type SearchIndex } from "./search.js";
import type { Feed } from "./types.js";

const FEED_ARRAYS = [
  "organizations",
  "mcp",
  "skills",
  "plugins",
  "agents",
  "sandboxTools",
  "sandboxFeatures",
] as const;

export interface FeedLoader {
  // The index over the feed as it is now.
  current(): Promise<SearchIndex>;
}

function asFeed(value: unknown): Feed {
  const feed = value as Record<string, unknown> | null;
  // An array missing from an older feed is fine; one of the wrong kind isn't.
  if (
    typeof feed !== "object" ||
    feed === null ||
    FEED_ARRAYS.some((k) => feed[k] !== undefined && !Array.isArray(feed[k]))
  ) {
    throw new Error("The response is not a registry feed.");
  }
  return feed as unknown as Feed;
}

// Reads the feed on every call, as a conditional GET: while the feed keeps its
// ETag the server answers 304 without a body and the index already built is
// reused, so each search sees the latest consolidation at the cost of one
// small request. When the feed can't be read, the last index is served rather
// than failing the search.
export function createFeedLoader(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
): FeedLoader {
  let cached: { etag: string | null; index: SearchIndex } | undefined;

  async function refresh(): Promise<SearchIndex> {
    const headers: Record<string, string> = {};
    if (cached?.etag) headers["If-None-Match"] = cached.etag;
    const response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 304 && cached) return cached.index;
    if (!response.ok) {
      throw new Error(`Reading ${url} failed with HTTP ${response.status}.`);
    }
    const index = buildIndex(asFeed(await response.json()));
    cached = { etag: response.headers.get("etag"), index };
    return index;
  }

  return {
    async current() {
      try {
        return await refresh();
      } catch (error) {
        if (!cached) throw error;
        console.warn(
          `Serving the last index read: ${error instanceof Error ? error.message : String(error)}`,
        );
        return cached.index;
      }
    },
  };
}
