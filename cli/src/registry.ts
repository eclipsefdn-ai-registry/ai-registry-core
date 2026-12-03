import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { OrganizationsFeed, PluginsFeed, SkillsFeed } from "./types.js";

export const DEFAULT_REGISTRY = "https://ai.open-vsx.org/api/v1/";

/**
 * The registry to read, from the first of: the --registry flag, the
 * AI_REGISTRY_URL variable, and the default. An empty value reads as unset:
 * kept, it would read the feed out of the working directory.
 */
export function resolveRegistry(
  flag: string | undefined,
  env: Record<string, string | undefined>,
): string {
  return flag || env.AI_REGISTRY_URL || DEFAULT_REGISTRY;
}

/** Whether a registry is an http(s) base URL rather than a local directory. */
export function isUrlRegistry(registry: string): boolean {
  return /^https?:\/\//.test(registry);
}

/**
 * Where a file of the published feed is in a registry: its URL under a base
 * URL, with or without a trailing slash, or its path in a local directory.
 */
export function feedLocation(registry: string, file: string): string {
  return isUrlRegistry(registry)
    ? new URL(file, registry.endsWith("/") ? registry : `${registry}/`).href
    : join(registry, file);
}

/**
 * Reads one file of the published feed from a registry: an http(s) base URL,
 * or a local directory such as the dist/api/v1/ consolidation writes. Throws
 * an error naming the location it couldn't read.
 */
async function readFeedFile(registry: string, file: string): Promise<unknown> {
  const isUrl = isUrlRegistry(registry);
  const location = feedLocation(registry, file);
  let text: string;
  try {
    if (isUrl) {
      const response = await fetch(location);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      text = await response.text();
    } else {
      text = await readFile(location, "utf-8");
    }
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Could not read ${location}: ${(error as Error).message}`);
  }
}

// Checks only the array each caller iterates; the entries are trusted to be
// shaped as the feed publishes them.
async function readFeedList<T>(
  registry: string,
  file: string,
  key: string,
): Promise<T> {
  const feed = await readFeedFile(registry, file);
  if (
    typeof feed !== "object" ||
    feed === null ||
    !Array.isArray((feed as Record<string, unknown>)[key])
  ) {
    throw new Error(`${file} in ${registry} has no "${key}" list`);
  }
  return feed as T;
}

export function loadSkillsFeed(registry: string): Promise<SkillsFeed> {
  return readFeedList(registry, "skills.json", "skills");
}

export function loadPluginsFeed(registry: string): Promise<PluginsFeed> {
  return readFeedList(registry, "plugins.json", "plugins");
}

export function loadOrganizationsFeed(
  registry: string,
): Promise<OrganizationsFeed> {
  return readFeedList(registry, "organizations.json", "organizations");
}
