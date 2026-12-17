import assert from "node:assert/strict";
import test from "node:test";
import { countReactions, isReaction, REACTIONS, toggled } from "./reactions.ts";

test("only the five reactions are accepted", () => {
  assert.equal(REACTIONS.length, 5);
  for (const r of REACTIONS) assert.equal(isReaction(r), true);
  for (const r of ["💩", "", "❤", null, 1, "❤️❤️"]) assert.equal(isReaction(r), false);
});

test("counts reactions and spots your own", () => {
  const counts = countReactions(
    [{ emoji: "❤️", user_id: "me" }, { emoji: "❤️", user_id: "gran" }, { emoji: "😂", user_id: "gran" }],
    "me",
  );
  assert.deepEqual(counts.filter((c) => c.count).map((c) => [c.emoji, c.count, c.mine]), [
    ["❤️", 2, true], ["😂", 1, false],
  ]);
  assert.equal(counts.length, 5);
});

test("tapping adds or takes back your reaction", () => {
  const start = countReactions([{ emoji: "😂", user_id: "gran" }], "me");
  const added = toggled(start, "😂");
  assert.deepEqual(added.find((c) => c.emoji === "😂"), { emoji: "😂", count: 2, mine: true, people: ["You"] });
  const back = toggled(added, "😂");
  assert.deepEqual(back.find((c) => c.emoji === "😂"), { emoji: "😂", count: 1, mine: false, people: [] });
});

test("says who reacted: you first, then names, Someone if unnamed", () => {
  const names = new Map<string, string | null>([["me", "Mum"], ["g", "Grandma"], ["d", "Dad"], ["x", null]]);
  const counts = countReactions(
    [{ emoji: "❤️", user_id: "g" }, { emoji: "❤️", user_id: "me" }, { emoji: "❤️", user_id: "d" }, { emoji: "😂", user_id: "x" }],
    "me", names,
  );
  assert.deepEqual(counts[0].people, ["You", "Dad", "Grandma"]);
  assert.deepEqual(counts.find((c) => c.emoji === "😂")!.people, ["Someone"]);
  assert.deepEqual(toggled(counts, "😂").find((c) => c.emoji === "😂")!.people, ["You", "Someone"]);
});
