import { createFeedLoader, type FeedLoader } from "./feed.js";
import {
  parseSearchParams,
  search,
  type ApiError,
  type SearchIndex,
} from "./search.js";

const FEED_URL =
  process.env.FEED_URL ?? "https://ai.open-vsx.org/api/v1/all.json";

// The parts of a Lambda Function URL request (payload format 2.0) the handler
// reads.
export interface FunctionUrlEvent {
  rawPath: string;
  rawQueryString: string;
  requestContext: { http: { method: string } };
}

export interface FunctionUrlResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

type Route = (
  event: FunctionUrlEvent,
  index: SearchIndex,
) => FunctionUrlResponse;

function json(
  statusCode: number,
  body: unknown,
  headers: Record<string, string> = {},
): FunctionUrlResponse {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // every answer reflects the feed at the time of the request
      "cache-control": "no-cache",
      ...headers,
    },
    body: JSON.stringify(body),
  };
}

function error(
  statusCode: number,
  apiError: ApiError,
  headers?: Record<string, string>,
): FunctionUrlResponse {
  return json(statusCode, { error: apiError }, headers);
}

// Keyed by path, then method. The ARD search API (#146) is added here as
// POST /api/ard/search.
const ROUTES: Record<string, Record<string, Route>> = {
  "/api/v1/search": {
    GET: (event, index) => {
      const parsed = parseSearchParams(
        new URLSearchParams(event.rawQueryString),
        index.orgIds,
      );
      return parsed.ok
        ? json(200, search(index, parsed.params))
        : error(400, parsed.error);
    },
  },
};

export function createHandler(loader: FeedLoader) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResponse> => {
    const methods = ROUTES[event.rawPath];
    if (!methods) {
      return error(404, {
        code: "not_found",
        message: `No endpoint at ${event.rawPath}.`,
      });
    }
    const route = methods[event.requestContext.http.method];
    if (!route) {
      const allowed = Object.keys(methods).join(", ");
      return error(
        405,
        {
          code: "method_not_allowed",
          message: `${event.rawPath} accepts ${allowed} only.`,
        },
        { allow: allowed },
      );
    }

    let index: SearchIndex;
    try {
      index = await loader.current();
    } catch (e) {
      console.error(e);
      return error(503, {
        code: "feed_unavailable",
        message: "The registry feed can't be read right now. Try again later.",
      });
    }
    return route(event, index);
  };
}

// The Lambda's entry point, configured as index.handler.
export const handler = createHandler(createFeedLoader(FEED_URL));
