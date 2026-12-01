import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { ask, confirm } from "./confirm.js";

function confirmOn(input: PassThrough): Promise<boolean> {
  return confirm("Install it?", input, new PassThrough());
}

describe("confirm", () => {
  for (const answer of ["y", "yes", " YES "]) {
    it(`reads ${JSON.stringify(answer)} as yes`, async () => {
      const input = new PassThrough();
      const answered = confirmOn(input);
      input.write(`${answer}\n`);
      assert.equal(await answered, true);
    });
  }

  for (const answer of ["", "n", "sure"]) {
    it(`reads ${JSON.stringify(answer)} as no`, async () => {
      const input = new PassThrough();
      const answered = confirmOn(input);
      input.write(`${answer}\n`);
      assert.equal(await answered, false);
    });
  }

  // Ctrl-D closes the input; Ctrl-C closes the prompt. Either is a no, not a
  // stack trace.
  it("reads input that ends before an answer as no", async () => {
    const input = new PassThrough();
    const answered = confirmOn(input);
    input.end();
    assert.equal(await answered, false);
  });
});

describe("ask", () => {
  it("resolves to the line answered", async () => {
    const input = new PassThrough();
    const answered = ask("Which? ", input, new PassThrough());
    input.write(" 2 \n");
    assert.equal(await answered, " 2 ");
  });

  it("resolves to undefined when the input ends before an answer", async () => {
    const input = new PassThrough();
    const answered = ask("Which? ", input, new PassThrough());
    input.end();
    assert.equal(await answered, undefined);
  });
});
