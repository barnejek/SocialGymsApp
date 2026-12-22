// What the results screen leads with: the user's own words, first try next to
// second, the homework Alex set, and the one next step. Pure and shared.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/recap.ts
// (enforced by `npm run check-drift`).

interface Line {
  role: "user" | "assistant";
  content: string;
}

export interface BeforeAfter {
  before: string;
  after: string;
  /** "moment": the same moment in both tries, picked by the grader. "opening": how each try began. */
  kind: "moment" | "opening";
}

const MAX_QUOTE = 180;
const MIN_WORDS = 3;

const bare = (s: string): string =>
  s.toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}'\s]/gu, " ").replace(/\s+/g, " ").trim();

const unquote = (s: string): string => s.trim().replace(/^["“”'‘’\s]+|["“”'‘’\s]+$/g, "");

/** The quote, only if the user really said it. A model's paraphrase is never shown as their words. */
export const verbatim = (quote: string | null | undefined, said: Line[]): string | null => {
  const q = unquote(quote ?? "");
  const b = bare(q);
  if (b.split(" ").length < MIN_WORDS || q.length > MAX_QUOTE * 1.5) return null;
  const all = ` ${bare(said.filter((m) => m.role === "user").map((m) => m.content).join(" "))} `;
  return all.includes(` ${b} `) ? q : null;
};

/** First thing said that is more than a greeting, cut at a sentence when it runs long. */
const openingLine = (said: Line[]): string | null => {
  for (const m of said) {
    if (m.role !== "user") continue;
    const t = m.content.replace(/\s+/g, " ").trim();
    if (bare(t).split(" ").length < MIN_WORDS + 1) continue;
    if (t.length <= MAX_QUOTE) return t;
    const cut = t.slice(0, MAX_QUOTE);
    const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    return stop > MAX_QUOTE * 0.4 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
  }
  return null;
};

/** Null unless both tries hold real words to put side by side. */
export const beforeAfter = (
  attempt1: Line[],
  attempt2: Line[],
  picked?: { quoteBefore?: string | null; quoteAfter?: string | null } | null,
): BeforeAfter | null => {
  const b = verbatim(picked?.quoteBefore, attempt1);
  const a = verbatim(picked?.quoteAfter, attempt2);
  if (b && a && bare(b) !== bare(a)) return { before: b, after: a, kind: "moment" };
  const o1 = openingLine(attempt1);
  const o2 = openingLine(attempt2);
  return o1 && o2 && bare(o1) !== bare(o2) ? { before: o1, after: o2, kind: "opening" } : null;
};

/**
 * The homework sentence from the spoken debrief ("Your homework is this: …").
 * Null when the marker isn't there: never guessed from the rest.
 */
export const extractHomework = (debrief: string): string | null => {
  const m = debrief.match(/your homework is(?: this)?\s*[:,.]\s*([\s\S]+)/i);
  if (!m) return null;
  const rest = m[1].split(/(?:and |then |so )?your golden rule/i)[0].replace(/\*/g, "").replace(/\s+/g, " ").trim();
  const first = rest.match(/^.+?[.!?]["”’']?(?=\s+["“]?\p{Lu}|$)/u)?.[0] ?? rest;
  const h = unquote(first).trim();
  if (h.length < 8) return null;
  return h.charAt(0).toUpperCase() + h.slice(1);
};

/** Scores at or under this mean the same situation is worth another go before a new one. */
const REPEAT_AT_OR_UNDER = 60;

/** The one button that gets the emphasis. */
export const nextStep = (overall: number | null): "repeat" | "another" =>
  overall != null && overall <= REPEAT_AT_OR_UNDER ? "repeat" : "another";
