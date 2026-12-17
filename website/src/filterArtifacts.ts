// Matches the name, description and id, and a plugin's keywords, which the
// website shows as tags.
export function filterByNameDescId<
  T extends { name: string; description: string; keywords?: string[] },
>(items: T[], search: string, getId: (item: T) => string): T[] {
  const q = search.toLowerCase();
  return items
    .filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        getId(item).toLowerCase().includes(q) ||
        (item.keywords ?? []).some((k) => k.toLowerCase().includes(q)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Whether an organization passes the organization filter. Selecting none
// means no filter, so then every organization does.
export function passesOrgFilter(
  orgIds: readonly string[],
  orgId: string,
): boolean {
  return orgIds.length === 0 || orgIds.includes(orgId);
}

// Keeps the entries any of the organizations approved, the same test
// buildOrgEntryView in src/consolidate.ts applies to write orgs/<id>.json, so
// filtering the home page by one organization shows what its page lists, and
// by several, what their pages list between them. An approval held via trust
// counts too: its organizationId is the trusting org. No orgIds means no
// filter.
export function filterByOrgs<
  T extends { approvals: { organizationId: string }[] },
>(items: T[], orgIds: readonly string[]): T[] {
  if (orgIds.length === 0) return items;
  return items.filter((item) =>
    item.approvals.some((a) => orgIds.includes(a.organizationId)),
  );
}

// Keeps the entries with an approval that installs into the tool, the same
// test buildToolEntryView in src/consolidate.ts applies to write
// tools/<id>.json.
export function filterByTool<
  T extends { approvals: { installConfigs: { tool: string }[] }[] },
>(items: T[], toolId: string): T[] {
  return items.filter((item) =>
    item.approvals.some((a) =>
      a.installConfigs.some((ic) => ic.tool === toolId),
    ),
  );
}

// Keeps the plugins that are Agent Plugins when onlyAgentPlugins is set, and
// every plugin otherwise. A plugin from a feed that predates the verdict has
// no isAgentPlugin, which is unknown rather than false, but the filter only
// keeps what is known to conform, so it drops those too.
export function filterAgentPlugins<T extends { isAgentPlugin?: boolean }>(
  items: T[],
  onlyAgentPlugins: boolean,
): T[] {
  if (!onlyAgentPlugins) return items;
  return items.filter((item) => item.isAgentPlugin === true);
}
