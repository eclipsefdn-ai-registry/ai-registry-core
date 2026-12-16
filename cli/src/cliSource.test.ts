import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sourceTreeUrl } from "./cliSource.js";

const commit = "7b4a44e40e0112233445566778899aabbccddeef";

describe("sourceTreeUrl", () => {
  it("percent-encodes each path segment, keeping the separators", () => {
    assert.equal(
      sourceTreeUrl({
        url: "https://github.com/acme/kits.git",
        path: "skills/C# tutorial?",
        commit,
      }),
      `https://github.com/acme/kits/tree/${commit}/skills/C%23%20tutorial%3F`,
    );
  });
});
