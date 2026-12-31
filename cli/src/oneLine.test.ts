import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { oneLine } from "./oneLine.js";

describe("oneLine", () => {
  it("leaves ordinary text as it is, tabs and other scripts included", () => {
    for (const text of [
      "Approved by:    Acme, 2026-01-02",
      "a\tb",
      "Zoë 日本語 עברית 👩‍💻",
    ]) {
      assert.equal(oneLine(text), text);
    }
  });

  it("shows what would break the line, move the cursor or reorder text", () => {
    assert.equal(
      oneLine("a\nb\rc\u001b[2Kd\u0085e\u2028f\u202eg"),
      "a\\u000ab\\u000dc\\u001b[2Kd\\u0085e\\u2028f\\u202eg",
    );
  });
});
