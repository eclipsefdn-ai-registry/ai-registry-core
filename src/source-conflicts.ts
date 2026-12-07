// Several organizations approving one id with different sources. One entry
// carries one source, and everything enrichment resolves later (contentHash,
// source.commit, the latest fields) describes that source alone, so only the
// approvals that named it can be published on the entry. The rest are left
// out, and the build says so.
//
// Which source stands is decided by its established approval, never by the
// order vendors are collected in: a direct approval before one fanned out of
// a marketplace file, then the earliest date, then the organization id. That
// holds however the conflict arose, so a glob that grows a folder upstream
// takes the id from a later-dated approval that held it until then.

export interface RankedApproval {
  organizationId: string;
  date: string;
  sourcedFrom?: unknown;
}

export function byEstablished(a: RankedApproval, b: RankedApproval): number {
  return (
    Number(a.sourcedFrom !== undefined) - Number(b.sourcedFrom !== undefined) ||
    a.date.localeCompare(b.date) ||
    a.organizationId.localeCompare(b.organizationId)
  );
}

// What a conflict compares: where the content comes from, not what
// enrichment found there. A git source, or a Docker kit image and the tag it
// follows.
export type ComparableSource = GitComparableSource | ImageComparableSource;

export interface GitComparableSource {
  url: string;
  path?: string | string[];
  ref?: string;
}

export interface ImageComparableSource {
  image: string;
  tag: string;
  format?: string;
}

function isImage(source: ComparableSource): source is ImageComparableSource {
  return "image" in source;
}

export function sameSource(a: ComparableSource, b: ComparableSource): boolean {
  if (isImage(a) || isImage(b)) {
    return (
      isImage(a) &&
      isImage(b) &&
      a.image === b.image &&
      a.tag === b.tag &&
      a.format === b.format
    );
  }
  return (
    a.url === b.url &&
    JSON.stringify(a.path) === JSON.stringify(b.path) &&
    a.ref === b.ref
  );
}

export interface LeftOutApproval {
  id: string;
  organizationId: string;
  source: ComparableSource;
  // the organization whose approval decided the source that stands, and that
  // source
  keptOrganizationId: string;
  keptSource: ComparableSource;
}

// Whether trust must skip `organizationId` on the entry `id` from `source`:
// settling left that organization out of `id`, or out of a prefix `id` was
// expanded from (a glob, a sandbox extension repository) while `source` is
// the one that won there. Without it, trust would copy an approval back in,
// onto the source the organization didn't approve. An unrelated entry under
// the same prefix, from another repository, is left alone. The prefix match
// compares url and ref but not path, so an entry from the same repository
// that came from a separate approval is skipped too: that errs towards
// withholding trust, never towards granting it. A Docker kit image
// is never expanded, so only its own id matches.
export function leftOutLookup(
  leftOut: readonly LeftOutApproval[],
): (id: string, organizationId: string, source: ComparableSource) => boolean {
  return (id, organizationId, source) =>
    leftOut.some(
      (l) =>
        l.organizationId === organizationId &&
        (l.id === id ||
          (id.startsWith(`${l.id}/`) &&
            !isImage(l.keptSource) &&
            !isImage(source) &&
            l.keptSource.url === source.url &&
            l.keptSource.ref === source.ref)),
    );
}

function sourceText(source: ComparableSource): string {
  if (isImage(source)) {
    return `image ${source.image}:${source.tag}`;
  }
  const { url, path, ref } = source;
  return [
    url,
    path !== undefined && `path ${JSON.stringify(path)}`,
    ref !== undefined && `ref ${ref}`,
  ]
    .filter(Boolean)
    .join(", ");
}

export type SourceKind = "skill" | "plugin" | "agent" | "sandbox extension";

export function leftOutMessage(
  kind: SourceKind,
  leftOut: LeftOutApproval,
): string {
  const { id, organizationId, source, keptOrganizationId, keptSource } =
    leftOut;
  if (organizationId === keptOrganizationId) {
    return `${kind} "${id}": "${organizationId}"'s approvals expand to this id from two sources; kept ${sourceText(keptSource)}, left out ${sourceText(source)}`;
  }
  return `${kind} "${id}": left out "${organizationId}"'s approval, whose source (${sourceText(source)}) differs from the one "${keptOrganizationId}" approved first`;
}

interface Rival<S, A> {
  source: S;
  approvals: A[];
}

// Approvals set aside while collecting because their source differs from the
// one their entry was created with, grouped by source.
export class SourceRivals<S extends ComparableSource, A> {
  private readonly byId = new Map<string, Rival<S, A>[]>();

  add(id: string, source: S, approval: A): void {
    const rivals = this.byId.get(id) ?? [];
    const rival = rivals.find((r) => sameSource(r.source, source));
    if (rival) rival.approvals.push(approval);
    else rivals.push({ source, approvals: [approval] });
    this.byId.set(id, rivals);
  }

  get(id: string): readonly Rival<S, A>[] {
    return this.byId.get(id) ?? [];
  }
}

// The group whose established approval comes first, and every approval of
// the others as left out.
function decide<G extends Rival<ComparableSource, RankedApproval>>(
  id: string,
  groups: G[],
): { kept: G; leftOut: LeftOutApproval[] } {
  const established = (g: G): RankedApproval =>
    [...g.approvals].sort(byEstablished)[0];
  const ranked = [...groups].sort((a, b) =>
    byEstablished(established(a), established(b)),
  );
  const [kept, ...others] = ranked;
  const keptOrganizationId = established(kept).organizationId;
  const leftOut = others.flatMap((g) =>
    g.approvals.map((a) => ({
      id,
      organizationId: a.organizationId,
      source: g.source,
      keptOrganizationId,
      keptSource: kept.source,
    })),
  );
  return { kept, leftOut };
}

// Decides each entry that has rivals: the entry ends up with the source that
// stands and only the approvals that named it. Must run before enrichment,
// which reads the source, and before trust, so no organization trusts its
// way onto a source it didn't approve.
export function settleRivals<
  S extends ComparableSource,
  A extends RankedApproval,
  E extends { source: S; approvals: A[] },
>(
  entries: E[],
  idOf: (entry: E) => string,
  rivals: SourceRivals<S, A>,
): LeftOutApproval[] {
  const leftOut: LeftOutApproval[] = [];
  for (const entry of entries) {
    const id = idOf(entry);
    const contenders = rivals.get(id);
    if (contenders.length === 0) continue;
    const decided = decide(id, [
      { source: entry.source, approvals: entry.approvals },
      ...contenders,
    ]);
    entry.source = decided.kept.source;
    entry.approvals = decided.kept.approvals;
    leftOut.push(...decided.leftOut);
  }
  return leftOut;
}

// Entries that came out of expansion (a glob, an array of paths) with an id
// another entry already has. With the same source they
// are one artifact, and their approvals are merged; otherwise the established
// one stands, as with rivals. Must run before trust, so a trust-derived
// approval isn't counted twice.
export function settleDuplicateIds<
  A extends RankedApproval,
  E extends { source: ComparableSource; approvals: A[] },
>(
  entries: E[],
  idOf: (entry: E) => string,
): { entries: E[]; leftOut: LeftOutApproval[] } {
  const byId = new Map<string, E[]>();
  for (const entry of entries) {
    const id = idOf(entry);
    byId.set(id, [...(byId.get(id) ?? []), entry]);
  }

  const kept = new Set<E>();
  const leftOut: LeftOutApproval[] = [];
  for (const [id, group] of byId) {
    const merged: E[] = [];
    for (const entry of group) {
      const same = merged.find((m) => sameSource(m.source, entry.source));
      if (!same) {
        merged.push(entry);
        continue;
      }
      same.approvals.push(
        ...entry.approvals.filter(
          (a) =>
            !same.approvals.some((b) => b.organizationId === a.organizationId),
        ),
      );
    }
    const decided = decide(id, merged);
    kept.add(decided.kept);
    leftOut.push(...decided.leftOut);
  }
  return { entries: entries.filter((e) => kept.has(e)), leftOut };
}
