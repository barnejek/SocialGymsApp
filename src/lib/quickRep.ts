// The 60-second rep: one line, one change, the same line again. No camera, no
// scoring, no account, nothing saved. It is the shortest honest version of a
// session, and the first thing a new visitor is offered.
//
// Pure logic and prompts only; each app brings its own screen.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/quickRep.ts
// (enforced by `npm run check-drift`).

import type { Situation } from "./share";
import { SITUATION_CONTENT, type SituationContent } from "./situationContent";

/**
 * ready → try1 → feedback → try2 → result. `unheard` and `failed` are side exits
 * that lead back in.
 */
export type QuickStage = "ready" | "connecting" | "try1" | "feedback" | "try2" | "result" | "unheard" | "failed";

/** A pause this long after someone has spoken means they are done. */
export const QUICK_END_SILENCE_MS = 1_900;
/** Nobody has said anything for this long: stop and say so. */
export const QUICK_NO_VOICE_MS = 12_000;
export const QUICK_MAX_MS = 25_000;
/** How long Alex may take to start talking before we call it a failure. */
export const QUICK_COACH_TIMEOUT_MS = 12_000;
const MAX_WORDS_CHARS = 600;

/** Whether to close the current try. Called a few times a second. */
export const shouldEndTry = (s: { now: number; startedAt: number; lastVoiceAt: number }): boolean => {
  const heard = s.lastVoiceAt > s.startedAt;
  if (s.now - s.startedAt >= QUICK_MAX_MS) return true;
  return heard ? s.now - s.lastVoiceAt >= QUICK_END_SILENCE_MS : s.now - s.startedAt >= QUICK_NO_VOICE_MS;
};

export const quickContent = (s: Situation): SituationContent => SITUATION_CONTENT[s.slug];

/** Words the user really said, ready for a prompt or a quote. Null when there's nothing to work with. */
export const usableWords = (transcript: string): string | null => {
  // Fragments arrive with stray punctuation at the seams ("bear with me. .").
  const t = transcript.replace(/\s+/g, " ").replace(/(?:\s+[.,!?])+$/, "").trim();
  return /\p{L}{2,}/u.test(t) ? t.slice(0, MAX_WORDS_CHARS) : null;
};

/** For the result screen: a long answer is cut at a word. */
export const clipQuote = (text: string, max = 220): string => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6))}…`;
};

const sceneOf = (c: SituationContent) =>
  `${c.scene}${c.line ? ` The other person says: "${c.line}"` : ""} Their job: ${c.task}`;

/** Keeps the advice pointed at what works here, instead of whatever the model comes up with. */
const compassOf = (s: Situation, c: SituationContent) =>
  `What works here: ${s.line} A strong answer, for your eyes only (never quote it or hint that it exists): "${c.example.after}"
A coach's note to someone else in the same spot, to show the kind of advice that helps: "${c.example.coach}"`;

const RULES = `- Speak English, in plain spoken words. No greeting, no lists, no praise you can't back up.
- You only know their WORDS. Never comment on, or give advice about, voice, tone, speed, confidence, breathing, face or pauses.
- The words come from automatic transcription. If one looks garbled, ignore that word; never quote or correct it.`;

/** While they talk the coach only listens. The model never gets a turn. */
export const QUICK_LISTEN_PROMPT = "Listen silently. Do not reply.";

export const quickFeedbackPrompt = (s: Situation, words: string): string => `You are Alex, a warm, direct conversation coach. Someone is trying one line out loud, for the first time.
Situation: ${s.title}. ${sceneOf(quickContent(s))}
${compassOf(s, quickContent(s))}

What they said: "${words}"

Speak to them directly, as "you". Say exactly two short sentences, then the closing line. Under 40 words in total.
1. Start with two to six of their own words, quoted exactly, and say what those words do to the listener.
2. Give ONE change for the next try: something to say, add, cut or say first. Don't write the line for them. If the line already works, say what worked in 1 and make 2 a small step up; never tell them to drop something that helped. The change is always about WHICH words to say, never how to say them (no pauses, no pace).
Closing line, word for word: "Now say it again."

If what they said isn't an attempt at the situation (a test, a greeting, a question to you), skip 1 and 2: say in one friendly sentence what to say first, then the closing line.
${RULES}`;

export const quickVerdictPrompt = (s: Situation, first: string, second: string): string => `You are Alex, a warm, direct conversation coach. Someone just said the same line twice, with one piece of advice in between.
Situation: ${s.title}. ${sceneOf(quickContent(s))}
${compassOf(s, quickContent(s))}

First try: "${first}"
Second try: "${second}"

Speak to them directly, as "you". Say one or two short sentences, under 30 words, like a coach across the table, not a report. Name the one thing that changed between the tries and what it does for the listener.
Only claim a change you can point to in both quotes. Be honest: if it didn't get better, say so kindly and name the one thing to change. Don't ask a question and don't mention what comes next.
${RULES}`;

export const QUICK_KICKOFF = "That was my line. What do you think?";

export const QUICK_STATUS: Record<QuickStage, string> = {
  ready: "",
  connecting: "Getting the microphone ready",
  try1: "Listening",
  feedback: "Alex is listening back",
  try2: "Listening",
  result: "",
  unheard: "",
  failed: "",
};
