// Names the owner gives family members ("Grandma", "Dad"). Optional.

export const MAX_NAME = 40;

/**
 * Tidies a typed name: spaces trimmed and runs of spaces made single.
 * Empty means "no name" (null). Too long gives an error message.
 */
export function cleanName(raw: unknown): string | null | { error: string } {
  if (raw == null) return null;
  if (typeof raw !== "string") return { error: "Please type a name." };
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return null;
  if ([...name].length > MAX_NAME) return { error: `Names can be up to ${MAX_NAME} characters.` };
  return name;
}
