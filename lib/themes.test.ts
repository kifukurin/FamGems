import assert from "node:assert/strict";
import test from "node:test";
import { isTheme, THEME_KEY, themeScript } from "./themes.ts";

test("knows its colours", () => {
  assert.equal(isTheme("mint"), true);
  assert.equal(isTheme("neon"), false);
  assert.equal(isTheme(null), false);
});

test("the early script applies a saved choice and ignores anything else", () => {
  const run = (saved: string | null) => {
    const html = { dataset: {} as Record<string, string> };
    const meta = { content: "", setAttribute(_: string, v: string) { this.content = v; } };
    const store = { getItem: (k: string) => (k === THEME_KEY ? saved : null) };
    new Function("localStorage", "document", themeScript)(store, {
      documentElement: html,
      querySelector: () => meta,
    });
    return { theme: html.dataset.theme, colour: meta.content };
  };
  assert.deepEqual(run("mint"), { theme: "mint", colour: "#eef8f3" });
  assert.deepEqual(run("<script>"), { theme: undefined, colour: "" });
  assert.deepEqual(run(null), { theme: undefined, colour: "" });
  assert.deepEqual(run("constructor"), { theme: undefined, colour: "" });
});
