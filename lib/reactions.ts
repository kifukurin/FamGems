// Reactions: the five a person can tap on a memory (the database allows
// exactly these), and how they're counted for display.

export const REACTIONS = ["❤️", "😍", "😂", "🥹", "👏"] as const;
export type Reaction = (typeof REACTIONS)[number];

export const REACTION_NAMES: Record<Reaction, string> = {
  "❤️": "love", "😍": "adore", "😂": "funny", "🥹": "touching", "👏": "well done",
};

export function isReaction(x: unknown): x is Reaction {
  return typeof x === "string" && (REACTIONS as readonly string[]).includes(x);
}

// people: who chose it ("You" first, then names; "Someone" for anyone the
// owner hasn't named). Only filled in where names were looked up.
export type ReactionCount = { emoji: Reaction; count: number; mine: boolean; people: string[] };

/** Every reaction in the usual order, with how many people chose it, whether you did, and who. */
export function countReactions(
  rows: { emoji: string; user_id: string }[],
  myId: string,
  names?: Map<string, string | null>,
): ReactionCount[] {
  return REACTIONS.map((emoji) => {
    const these = rows.filter((r) => r.emoji === emoji);
    const mine = these.some((r) => r.user_id === myId);
    const others = names
      ? these.filter((r) => r.user_id !== myId).map((r) => names.get(r.user_id) || "Someone").sort((a, b) => a.localeCompare(b))
      : [];
    return { emoji, count: these.length, mine, people: names ? [...(mine ? ["You"] : []), ...others] : [] };
  });
}

/** The same counts after you tap one (used to show the change straight away). */
export function toggled(counts: ReactionCount[], emoji: Reaction): ReactionCount[] {
  return counts.map((c) =>
    c.emoji !== emoji ? c : {
      ...c,
      mine: !c.mine,
      count: Math.max(0, c.count + (c.mine ? -1 : 1)),
      people: c.mine ? c.people.filter((p) => p !== "You") : ["You", ...c.people],
    },
  );
}
