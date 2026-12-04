import MiniSearch from "minisearch";
import type { Feed, FeedEntry } from "./types.js";

export const ENTRY_TYPES = [
  "mcp",
  "skill",
  "plugin",
  "agent",
  "sandbox-tool",
  "sandbox-feature",
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const MAX_QUERY_LENGTH = 200;
const PARAMETERS = new Set(["q", "type", "org", "limit", "offset"]);

interface IndexedEntry {
  key: string;
  type: EntryType;
  id: string;
  entry: FeedEntry;
}

export interface SearchIndex {
  entries: Map<string, IndexedEntry>;
  // every entry, sorted by name, for a search without a query
  byName: IndexedEntry[];
  text: MiniSearch<IndexedEntry>;
  orgIds: ReadonlySet<string>;
}

export interface SearchParams {
  q?: string;
  types: EntryType[];
  orgs: string[];
  limit: number;
  offset: number;
}

export interface SearchResult {
  type: EntryType;
  id: string;
  // relevance to q, higher is better; absent without a query
  score?: number;
  entry: FeedEntry;
}

export interface SearchResponse {
  total: number;
  offset: number;
  limit: number;
  results: SearchResult[];
}

export interface ApiError {
  code: string;
  message: string;
}

function indexedEntries(feed: Feed): IndexedEntry[] {
  const typed = <T extends FeedEntry>(
    type: EntryType,
    entries: T[] | undefined,
    id: (e: T) => string,
  ): IndexedEntry[] =>
    (entries ?? []).map((entry) => ({
      key: `${type}:${id(entry)}`,
      type,
      id: id(entry),
      entry,
    }));
  return [
    ...typed("mcp", feed.mcp, (e) => e.serverId),
    ...typed("skill", feed.skills, (e) => e.skillId),
    ...typed("plugin", feed.plugins, (e) => e.pluginId),
    ...typed("agent", feed.agents, (e) => e.agentId),
    ...typed("sandbox-tool", feed.sandboxTools, (e) => e.sandboxExtensionId),
    ...typed(
      "sandbox-feature",
      feed.sandboxFeatures,
      (e) => e.sandboxExtensionId,
    ),
  ];
}

function byNameThenId(a: IndexedEntry, b: IndexedEntry): number {
  return (
    a.entry.name.localeCompare(b.entry.name, "en", { sensitivity: "base" }) ||
    a.id.localeCompare(b.id)
  );
}

// The parts of an id worth matching: the last part of its reverse-domain
// namespace and everything after it. io.github.anthropics/code-review gives
// "anthropics code-review", since io and github start almost every id and
// would match nearly everything.
function idTerms(id: string): string {
  const slash = id.indexOf("/");
  const namespace = slash === -1 ? id : id.slice(0, slash);
  const rest = slash === -1 ? "" : id.slice(slash + 1);
  return `${namespace.slice(namespace.lastIndexOf(".") + 1)} ${rest}`;
}

export function buildIndex(feed: Feed): SearchIndex {
  const all = indexedEntries(feed);
  const text = new MiniSearch<IndexedEntry>({
    idField: "key",
    fields: ["name", "id", "keywords", "containedSkills", "description"],
    extractField: (doc, field) => {
      switch (field) {
        case "key":
          return doc.key;
        case "id":
          return idTerms(doc.id);
        case "name":
          return doc.entry.name;
        case "description":
          return doc.entry.description;
        case "keywords":
          return (doc.entry.keywords ?? []).join(" ");
        case "containedSkills":
          return (doc.entry.containedSkills ?? []).map((s) => s.name).join(" ");
        default:
          return "";
      }
    },
    searchOptions: {
      boost: { name: 3, id: 2, keywords: 2, containedSkills: 1.5 },
      combineWith: "AND",
      prefix: true,
      // a typo is only forgiven in a word long enough that it can't turn
      // into a different short word
      fuzzy: (term) => (term.length >= 5 ? 0.2 : false),
    },
  });
  text.addAll(all);
  return {
    entries: new Map(all.map((e) => [e.key, e])),
    byName: [...all].sort(byNameThenId),
    text,
    orgIds: new Set((feed.organizations ?? []).map((o) => o.id)),
  };
}

function passesFilters(e: IndexedEntry, params: SearchParams): boolean {
  return (
    (params.types.length === 0 || params.types.includes(e.type)) &&
    (params.orgs.length === 0 ||
      e.entry.approvals.some((a) => params.orgs.includes(a.organizationId)))
  );
}

export function search(
  index: SearchIndex,
  params: SearchParams,
): SearchResponse {
  let matches: SearchResult[];
  if (params.q === undefined) {
    matches = index.byName
      .filter((e) => passesFilters(e, params))
      .map(({ type, id, entry }) => ({ type, id, entry }));
  } else {
    matches = index.text
      .search(params.q, {
        filter: (r) => passesFilters(index.entries.get(r.id)!, params),
      })
      .map((r) => {
        const { type, id, entry } = index.entries.get(r.id)!;
        return { type, id, score: Math.round(r.score * 1000) / 1000, entry };
      });
  }
  return {
    total: matches.length,
    offset: params.offset,
    limit: params.limit,
    results: matches.slice(params.offset, params.offset + params.limit),
  };
}

function parseInteger(value: string | null): number | undefined {
  return value !== null && /^\d+$/.test(value) ? Number(value) : undefined;
}

export function parseSearchParams(
  query: URLSearchParams,
  orgIds: ReadonlySet<string>,
): { ok: true; params: SearchParams } | { ok: false; error: ApiError } {
  const fail = (code: string, message: string) => ({
    ok: false as const,
    error: { code, message },
  });

  for (const name of query.keys()) {
    if (!PARAMETERS.has(name)) {
      return fail(
        "unknown_parameter",
        `Unknown parameter "${name}". Supported: ${[...PARAMETERS].join(", ")}.`,
      );
    }
  }

  const qs = query.getAll("q");
  if (qs.length > 1) return fail("invalid_query", "Give q at most once.");
  const q = qs[0]?.trim() || undefined;
  if (q !== undefined && q.length > MAX_QUERY_LENGTH) {
    return fail(
      "invalid_query",
      `q is longer than ${MAX_QUERY_LENGTH} characters.`,
    );
  }

  const types = query.getAll("type");
  const badType = types.find((t) => !ENTRY_TYPES.includes(t as EntryType));
  if (badType !== undefined) {
    return fail(
      "invalid_type",
      `Unknown type "${badType}". Supported: ${ENTRY_TYPES.join(", ")}.`,
    );
  }

  const orgs = query.getAll("org");
  const badOrg = orgs.find((o) => !orgIds.has(o));
  if (badOrg !== undefined) {
    return fail(
      "unknown_org",
      `No organization with the id "${badOrg}" is in the registry.`,
    );
  }

  const limitParam = query.get("limit");
  const limit =
    limitParam === null ? DEFAULT_LIMIT : (parseInteger(limitParam) ?? -1);
  if (limit < 1 || limit > MAX_LIMIT) {
    return fail(
      "invalid_limit",
      `limit must be a whole number from 1 to ${MAX_LIMIT}.`,
    );
  }

  const offsetParam = query.get("offset");
  const offset = offsetParam === null ? 0 : parseInteger(offsetParam);
  if (offset === undefined) {
    return fail("invalid_offset", "offset must be a whole number from 0.");
  }

  return {
    ok: true,
    params: { q, types: types as EntryType[], orgs, limit, offset },
  };
}
