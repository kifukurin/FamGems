import assert from "node:assert/strict";
import test from "node:test";
import { cleanName } from "./names.ts";

test("tidies names", () => {
  assert.equal(cleanName("  Grandma  "), "Grandma");
  assert.equal(cleanName("Uncle   Ben"), "Uncle Ben");
  assert.equal(cleanName("👵 Nana"), "👵 Nana");
});

test("empty means no name", () => {
  assert.equal(cleanName(""), null);
  assert.equal(cleanName("   "), null);
  assert.equal(cleanName(null), null);
});

test("too long is refused", () => {
  assert.deepEqual(cleanName("x".repeat(41)), { error: "Names can be up to 40 characters." });
  assert.equal(cleanName("x".repeat(40)), "x".repeat(40));
});
