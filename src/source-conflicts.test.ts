import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  byEstablished,
  leftOutLookup,
  leftOutMessage,
  sameSource,
  settleDuplicateIds,
  settleRivals,
  SourceRivals,
  type ComparableSource,
  type RankedApproval,
} from "./source-conflicts.js";

interface Entry {
  id: string;
  source: ComparableSource;
  approvals: RankedApproval[];
}

const A = { url: "https://github.com/acme/repo.git" };
const B = { url: "https://github.com/fork/repo.git" };
const MARKETPLACE = {
  marketplaceUrl: "https://example.com/m",
  format: "codex",
};

function approval(
  organizationId: string,
  date: string,
  sourcedFrom?: object,
): RankedApproval {
  return sourcedFrom
    ? { organizationId, date, sourcedFrom }
    : { organizationId, date };
}

function orgs(entry: Entry): string[] {
  return entry.approvals.map((a) => a.organizationId);
}

describe("byEstablished", () => {
  it("orders by date, then organization id", () => {
    const sorted = [
      approval("zebra", "2026-05-01"),
      approval("acme", "2026-05-02"),
      approval("acme", "2026-05-01"),
    ].sort(byEstablished);

    assert.deepEqual(
      sorted.map((a) => `${a.organizationId}@${a.date}`),
      ["acme@2026-05-01", "zebra@2026-05-01", "acme@2026-05-02"],
    );
  });

  it("puts a direct approval before a marketplace-derived one, whatever the dates", () => {
    const sorted = [
      approval("early", "2026-01-01", MARKETPLACE),
      approval("late", "2026-12-01"),
    ].sort(byEstablished);

    assert.equal(sorted[0].organizationId, "late");
  });
});

describe("sameSource", () => {
  it("compares url, path and ref, and ignores what enrichment adds", () => {
    assert.equal(
      sameSource(
        { url: A.url, path: ["a", "b"] },
        { url: A.url, path: ["a", "b"] },
      ),
      true,
    );
    assert.equal(sameSource({ ...A, ref: "v1" }, A), false);
    assert.equal(sameSource({ ...A, path: "a" }, { ...A, path: "b" }), false);
    const enriched = { ...A, commit: "abc", pinned: false };
    assert.equal(sameSource(enriched, A), true);
  });
});

describe("settleRivals", () => {
  it("keeps the entry's source when its approval is the established one", () => {
    const entry: Entry = {
      id: "x",
      source: A,
      approvals: [approval("acme", "2026-05-01")],
    };
    const rivals = new SourceRivals<ComparableSource, RankedApproval>();
    rivals.add("x", B, approval("fork", "2026-06-01"));

    const leftOut = settleRivals([entry], (e) => e.id, rivals);

    assert.deepEqual(entry.source, A);
    assert.deepEqual(orgs(entry), ["acme"]);
    assert.deepEqual(leftOut, [
      {
        id: "x",
        organizationId: "fork",
        source: B,
        keptOrganizationId: "acme",
        keptSource: A,
      },
    ]);
  });

  it("switches to a rival collected later but approved earlier", () => {
    const entry: Entry = {
      id: "x",
      source: A,
      approvals: [
        approval("acme", "2026-06-01"),
        approval("aws", "2026-07-01"),
      ],
    };
    const rivals = new SourceRivals<ComparableSource, RankedApproval>();
    rivals.add("x", B, approval("fork", "2026-05-01"));
    rivals.add("x", B, approval("google", "2026-08-01"));

    const leftOut = settleRivals([entry], (e) => e.id, rivals);

    assert.deepEqual(entry.source, B);
    assert.deepEqual(orgs(entry), ["fork", "google"]);
    assert.deepEqual(
      leftOut.map((l) => l.organizationId),
      ["acme", "aws"],
    );
    assert.equal(leftOut[0].keptOrganizationId, "fork");
  });

  it("keeps a direct approval over an earlier marketplace-derived one", () => {
    const entry: Entry = {
      id: "x",
      source: A,
      approvals: [approval("google", "2026-01-01", MARKETPLACE)],
    };
    const rivals = new SourceRivals<ComparableSource, RankedApproval>();
    rivals.add("x", B, approval("acme", "2026-09-01"));

    settleRivals([entry], (e) => e.id, rivals);

    assert.deepEqual(entry.source, B);
    assert.deepEqual(orgs(entry), ["acme"]);
  });

  it("leaves entries without rivals alone", () => {
    const entry: Entry = {
      id: "x",
      source: A,
      approvals: [approval("acme", "2026-05-01")],
    };

    const leftOut = settleRivals(
      [entry],
      (e) => e.id,
      new SourceRivals<ComparableSource, RankedApproval>(),
    );

    assert.deepEqual(leftOut, []);
    assert.deepEqual(orgs(entry), ["acme"]);
  });
});

describe("settleDuplicateIds", () => {
  it("merges entries with one id and one source, once per organization", () => {
    const fromGlob: Entry = {
      id: "x/a",
      source: { ...A, path: "skills/a", commit: "abc" } as ComparableSource,
      approvals: [approval("acme", "2026-05-01")],
    };
    const single: Entry = {
      id: "x/a",
      source: { ...A, path: "skills/a" },
      approvals: [
        approval("aws", "2026-06-01"),
        approval("acme", "2026-07-01"),
      ],
    };

    const { entries, leftOut } = settleDuplicateIds(
      [fromGlob, single],
      (e) => e.id,
    );

    assert.deepEqual(entries, [fromGlob]);
    assert.deepEqual(orgs(fromGlob), ["acme", "aws"]);
    assert.deepEqual(leftOut, []);
  });

  it("keeps the established entry when one id has two sources", () => {
    const newer: Entry = {
      id: "x/a",
      source: A,
      approvals: [approval("acme", "2026-07-01")],
    };
    const older: Entry = {
      id: "x/a",
      source: B,
      approvals: [approval("fork", "2026-05-01")],
    };
    const other: Entry = {
      id: "x/b",
      source: A,
      approvals: [approval("acme", "2026-07-01")],
    };

    const { entries, leftOut } = settleDuplicateIds(
      [newer, older, other],
      (e) => e.id,
    );

    assert.deepEqual(entries, [older, other]);
    assert.deepEqual(leftOut, [
      {
        id: "x/a",
        organizationId: "acme",
        source: A,
        keptOrganizationId: "fork",
        keptSource: B,
      },
    ]);
  });
});

describe("leftOutLookup", () => {
  const KEPT = { url: "https://github.com/acme/skills.git" };
  const isLeftOut = leftOutLookup([
    {
      id: "io.x/s",
      organizationId: "fork",
      source: B,
      keptOrganizationId: "acme",
      keptSource: A,
    },
    {
      id: "io.acme",
      organizationId: "fork",
      source: B,
      keptOrganizationId: "acme",
      keptSource: KEPT,
    },
  ]);

  it("matches the id and organization that were left out, whatever the source", () => {
    assert.equal(isLeftOut("io.x/s", "fork", A), true);
    assert.equal(isLeftOut("io.x/s", "acme", A), false);
    assert.equal(isLeftOut("io.x/other", "fork", A), false);
  });

  it("matches ids under a left-out prefix that come from the source that won", () => {
    assert.equal(isLeftOut("io.acme/pdf", "fork", KEPT), true);
    assert.equal(isLeftOut("io.acme/kits/tools/node", "fork", KEPT), true);
    assert.equal(isLeftOut("io.acmex/pdf", "fork", KEPT), false);
  });

  it("leaves an unrelated entry under the prefix, from another repository, alone", () => {
    assert.equal(isLeftOut("io.acme/other", "fork", A), false);
    assert.equal(
      isLeftOut("io.acme/pdf", "fork", { ...KEPT, ref: "v2" }),
      false,
    );
  });
});

describe("leftOutMessage", () => {
  it("names both sources when one organization's approvals expand to the same id", () => {
    assert.equal(
      leftOutMessage("skill", {
        id: "io.acme/foo",
        organizationId: "acme",
        source: { ...A, path: "b/foo" },
        keptOrganizationId: "acme",
        keptSource: { url: "https://github.com/acme/foo.git" },
      }),
      `skill "io.acme/foo": "acme"'s approvals expand to this id from two sources; kept https://github.com/acme/foo.git, left out https://github.com/acme/repo.git, path "b/foo"`,
    );
  });

  it("names the id, both organizations and the left-out source", () => {
    assert.equal(
      leftOutMessage("skill", {
        id: "x/a",
        organizationId: "fork",
        source: { ...B, path: "skills/a", ref: "v1" },
        keptOrganizationId: "acme",
        keptSource: A,
      }),
      `skill "x/a": left out "fork"'s approval, whose source (https://github.com/fork/repo.git, path "skills/a", ref v1) differs from the one "acme" approved first`,
    );
  });
});
