// Speech Lab — rehearse a real upcoming speech, one section at a time.
//
// Same evidence-based loop as the Trinity session (rehearsal → performance
// feedback → modeling → re-rehearsal) and the same 6-phase clock, but the
// "conversation" is a monologue:
//   1. setup     — coach frames the section + today's one focus
//   2. take 1    — you deliver. Coach is a SILENT listener. Timed.
//   3. feedback  — coach breaks it down from the transcript + measured delivery stats
//   4. demo      — coach delivers a model version of your weakest passage (untimed)
//   5. take 2    — you deliver again. Silent listener. Timed.
//   6. debrief   — before/after, rehearsal homework, Golden Rule
//
// During the two takes Gemini Live runs with automatic voice-activity
// detection DISABLED (see useGeminiLive `listenOnly`): the model never audibly
// takes a turn, so a pause for effect is never "answered" — but input
// transcription keeps streaming, which is what the feedback and the stats are
// built from.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/speech.ts
// (enforced by `npm run check-drift`).

import {
  PHASE_HINT,
  PHASE_LABEL,
  PHASE_SHORT_LABEL,
  isTimedPhase,
  phaseDurationSec,
} from "./phases";
import type { LessonLength, TrinityPhase } from "./phases";
import {
  KICKOFF_FEEDBACK,
  KICKOFF_FINAL,
  advanceOnCap,
  advanceOnTimerEnd,
  advanceOnTranscript,
  detectFeedbackComplete,
  detectSetupComplete,
  untimedPhaseCapMs,
} from "./phaseMachine";
import type { PhaseAdvance } from "./phaseMachine";
import type { SpeechBrief, SpeechSectionId, Topic } from "./topics";
import type { PhaseContext } from "./trinity";

// ── Sections ─────────────────────────────────────────────────────────────────

export interface SpeechSection {
  id: SpeechSectionId;
  label: string;
  shortLabel: string;
  /** One line shown on the picker. */
  description: string;
  /** The ONE thing trained and graded when rehearsing this section. */
  focus: string;
  /** Which passage the coach re-delivers in the demo phase. */
  demoTarget: string;
  defaultTakeSec: number;
}

export const SPEECH_SECTIONS: SpeechSection[] = [
  {
    id: "opening",
    label: "The opening",
    shortLabel: "Opening",
    description: "The first 60–90 seconds — where the room decides whether to listen.",
    focus:
      "the cold open — the first sentence is a story, a number or a question (never a thank-you, an apology or an agenda), and within thirty seconds the audience knows why this matters to them.",
    demoTarget: "their first three or four sentences",
    defaultTakeSec: 90,
  },
  {
    id: "core",
    label: "The core message",
    shortLabel: "Core message",
    description: "Your one big idea and the story or proof that makes it stick.",
    focus:
      "one idea, one story — say the point in a single plain sentence, land it with one concrete story or example, then say the point again.",
    demoTarget: "the passage where they state the main point and move into the story",
    defaultTakeSec: 120,
  },
  {
    id: "closing",
    label: "The close",
    shortLabel: "Close",
    description: "The last minute — the ask, the final line, and stopping cleanly.",
    focus:
      "the landing — one clear ask or takeaway, then a final line delivered slowly, then stop. No trailing off, no \"so, yeah, that's it, thank you\".",
    demoTarget: "their last three or four sentences",
    defaultTakeSec: 90,
  },
  {
    id: "full",
    label: "Full run-through",
    shortLabel: "Full run",
    description: "The whole speech (or as much as fits) against the clock.",
    focus:
      "pace and pauses — an unhurried, steady pace, and a real pause after each key line so it can land.",
    demoTarget: "the thirty seconds where the pace or structure slipped the most",
    defaultTakeSec: 300,
  },
  {
    id: "qa",
    label: "Audience Q&A",
    shortLabel: "Q&A",
    description: "Your coach plays the audience — fair questions first, then the pointed ones.",
    focus:
      "acknowledge-then-answer — name the fair concern inside the question, then answer just that in two sentences.",
    demoTarget: "",
    defaultTakeSec: 0,
  },
];

export const getSpeechSection = (id: SpeechSectionId): SpeechSection => {
  const s = SPEECH_SECTIONS.find((x) => x.id === id);
  if (!s) throw new Error(`getSpeechSection: unknown section "${id}"`);
  return s;
};

/** Per-take time limits offered on the picker (seconds). */
export const SPEECH_TAKE_LENGTHS_SEC = [60, 90, 120, 180, 300, 600];

export const SPEECH_OCCASION_MIN_CHARS = 15;
export const SPEECH_OCCASION_MAX_CHARS = 400;
export const SPEECH_SCRIPT_MAX_CHARS = 6000;

export const DEFAULT_SPEECH_BRIEF: SpeechBrief = {
  section: "opening",
  occasion: "",
  script: "",
  takeSec: 90,
  daysUntil: null,
};

export const isSpeechBriefReady = (b: SpeechBrief): boolean =>
  b.occasion.trim().length >= SPEECH_OCCASION_MIN_CHARS;

/** "1:30" */
export const formatClock = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
};

/** "90 seconds" / "5 minutes" — how the coach should SAY a time limit. */
export const spokenDuration = (sec: number): string =>
  sec < 120 ? `${sec} seconds` : sec % 60 === 0 ? `${sec / 60} minutes` : `${Math.floor(sec / 60)} and a half minutes`;

/** "90 sec" / "2 min" — for the take-length pills. */
export const formatTakeLength = (sec: number): string =>
  sec % 60 === 0 ? `${sec / 60} min` : `${sec} sec`;

/** The current choices as one line, so nobody has to open the options to know them. */
export const describeSpeechPlan = (b: SpeechBrief): string => {
  const label = getSpeechSection(b.section).label;
  const extras = b.script?.trim() ? ", with your notes" : "";
  return b.section === "qa" ? `${label}${extras}` : `${label}, ${formatTakeLength(b.takeSec)} a take${extras}`;
};

// ── Topic builder ────────────────────────────────────────────────────────────

/**
 * What "good" looks like for the grader. score-conversation's rubric is written
 * for dialogue (engagement / comfort / openness); this re-anchors the three
 * dimensions for a monologue so a speech isn't marked down for "not asking
 * questions". The results screens relabel the rings to match
 * (SPEECH_DIMENSION_LABELS).
 */
const speechNorthStar = (section: SpeechSection): string =>
  `THIS SESSION IS A SOLO SPEECH REHEARSAL — a monologue to an audience, not a dialogue. There is no other speaker; never mark the user down for not asking questions or not taking turns. Each "attempt" is one take of the same section of the speech ("${section.label}"). ` +
  `Re-anchor the three dimensions for a speech: ` +
  `ENGAGEMENT = audience pull — would a room keep listening? Concrete stories, numbers and images over abstractions; a clear point; a strong first and last line. ` +
  `COMFORT = delivery ease — fluent sentences that finish, few filler words and restarts, a steady pace (use the measured words-per-minute and filler counts given in the scenario). ` +
  `OPENNESS = connection — speaks TO the audience ("you", "we"), shares something personal or specific, sounds like a person rather than a document. ` +
  `The one thing being trained this session: ${section.focus}`;

const scriptBlock = (script: string | undefined, max: number): string => {
  const s = (script ?? "").trim();
  return s ? s.slice(0, max) : "";
};

/**
 * Build the session Topic from the picker's brief. Every section except Q&A
 * runs in speech mode (silent listener); Q&A is a normal Trinity dialogue with
 * the coach as the audience, seeded with the real occasion.
 */
export const makeSpeechTopic = (brief: SpeechBrief): Topic => {
  const section = getSpeechSection(brief.section);
  const occasion = brief.occasion.trim().slice(0, SPEECH_OCCASION_MAX_CHARS);
  const script = scriptBlock(brief.script, SPEECH_SCRIPT_MAX_CHARS);

  if (section.id === "qa") {
    return {
      id: "speech",
      label: "Speech Q&A",
      shortLabel: "Speech Q&A",
      description: occasion,
      tag: "Stage",
      icon: "mic",
      persona: "b2c_user",
      scenarioSeed:
        `THE USER HAS A REAL SPEECH COMING UP — do NOT invent a different occasion. In their words: "${occasion}". ` +
        (script ? `Their script or notes: """${script.slice(0, 1500)}""". ` : "") +
        `The speech has just ended and the floor is open for questions. You play audience members asking what THIS audience would really ask: open with a fair question, then get more pointed — a skeptical challenge, then a question with a wrong assumption inside it. One question at a time, short, the way people ask at a microphone.`,
      northStar:
        "Lets the question finish, acknowledges the legitimate core before answering, answers the question actually asked in two or three sentences, stays warm under pressure, never gets defensive, and bridges back to the speech's main message.",
      subSkill: section.focus,
    };
  }

  return {
    id: "speech",
    label: `Speech rehearsal — ${section.label}`,
    shortLabel: section.shortLabel,
    description: occasion,
    tag: "Stage",
    icon: "mic",
    persona: "b2c_user",
    scenarioSeed: occasion,
    northStar: speechNorthStar(section),
    subSkill: section.focus,
    mode: "speech",
    speech: {
      section: section.id,
      occasion,
      script,
      takeSec: brief.takeSec > 0 ? brief.takeSec : section.defaultTakeSec,
      daysUntil:
        typeof brief.daysUntil === "number" && brief.daysUntil >= 0 ? Math.round(brief.daysUntil) : null,
    },
  };
};

export const isSpeechTopic = (topic: Topic): boolean =>
  topic.mode === "speech" && topic.speech != null;

/** Result-screen labels for the grader's three dimensions in speech mode. */
export const SPEECH_DIMENSION_LABELS = {
  engagement: "Audience pull",
  comfort: "Delivery ease",
  openness: "Connection",
} as const;

// ── Phase copy ───────────────────────────────────────────────────────────────

export interface PhaseCopy {
  short: Record<TrinityPhase, string>;
  label: Record<TrinityPhase, string>;
  hint: Record<TrinityPhase, string>;
}

const SPEECH_COPY: PhaseCopy = {
  short: {
    "phase-1-setup": "Setup",
    "phase-2-convo-1": "Take 1",
    "phase-3-feedback-1": "Feedback",
    "phase-4-reversal": "Demo",
    "phase-5-convo-2": "Take 2",
    "phase-6-final": "Debrief",
    scoring: "Done",
  },
  label: {
    "phase-1-setup": "Phase 1 · The setup",
    "phase-2-convo-1": "Phase 2 · First take",
    "phase-3-feedback-1": "Phase 3 · Feedback",
    "phase-4-reversal": "Phase 4 · Coach demonstrates",
    "phase-5-convo-2": "Phase 5 · Second take",
    "phase-6-final": "Phase 6 · Final debrief",
    scoring: "Scoring your session",
  },
  hint: {
    "phase-1-setup": "Your coach is framing the section and today's one focus. When they finish, take a breath and start.",
    "phase-2-convo-1": "The floor is yours. Your coach stays silent and listens — pauses are safe. Stand up if you can. Tap Finish take when you're done.",
    "phase-3-feedback-1": "Coach is breaking down your take — your words, your measured pace and fillers, and what the camera saw.",
    "phase-4-reversal": "Just listen — the coach delivers your passage with the one change applied (modeling).",
    "phase-5-convo-2": "Same section, from the top, with the one change. Silent listener again — tap Finish take when you're done.",
    "phase-6-final": "Final debrief — take 1 vs take 2, your rehearsal homework, and your Golden Rule.",
    scoring: "Scoring your session…",
  },
};

const DIALOGUE_COPY: PhaseCopy = { short: PHASE_SHORT_LABEL, label: PHASE_LABEL, hint: PHASE_HINT };

export const sessionPhaseCopy = (topic: Topic): PhaseCopy =>
  isSpeechTopic(topic) ? SPEECH_COPY : DIALOGUE_COPY;

// ── Phase machine (mode-aware wrappers around phases.ts / phaseMachine.ts) ───

export const KICKOFF_SPEECH_DEMO =
  "Deliver the model version now, then hand the floor back to me.";

/** Phase 4 → 5: the coach ends the demo with "Now it's your turn. Take it from the top." */
export const detectDemoComplete = (text: string): boolean => {
  const lc = text.toLowerCase().replace(/[‘’]/g, "'");
  return lc.includes("your turn") || lc.includes("from the top");
};

/** The takes — the coach must stay silent (Gemini Live manual-activity mode). */
export const isListenOnlyPhase = (topic: Topic, phase: TrinityPhase): boolean =>
  isSpeechTopic(topic) && (phase === "phase-2-convo-1" || phase === "phase-5-convo-2");

export const sessionIsTimedPhase = (topic: Topic, phase: TrinityPhase): boolean =>
  isSpeechTopic(topic) ? isListenOnlyPhase(topic, phase) : isTimedPhase(phase);

export const sessionPhaseDurationSec = (
  topic: Topic,
  phase: TrinityPhase,
  len: LessonLength
): number => {
  if (!isSpeechTopic(topic)) return phaseDurationSec(phase, len);
  return isListenOnlyPhase(topic, phase) ? topic.speech?.takeSec ?? 0 : 0;
};

export const sessionAdvanceOnTranscript = (
  topic: Topic,
  phase: TrinityPhase,
  text: string
): PhaseAdvance | null => {
  if (!isSpeechTopic(topic)) return advanceOnTranscript(phase, text);
  if (phase === "phase-1-setup" && detectSetupComplete(text)) return { next: "phase-2-convo-1" };
  if (phase === "phase-3-feedback-1" && detectFeedbackComplete(text)) {
    return { next: "phase-4-reversal", kickoff: KICKOFF_SPEECH_DEMO };
  }
  if (phase === "phase-4-reversal" && detectDemoComplete(text)) return { next: "phase-5-convo-2" };
  return null;
};

export const sessionAdvanceOnTimerEnd = (topic: Topic, phase: TrinityPhase): PhaseAdvance | null => {
  if (!isSpeechTopic(topic)) return advanceOnTimerEnd(phase);
  if (phase === "phase-2-convo-1") return { next: "phase-3-feedback-1", kickoff: KICKOFF_FEEDBACK };
  if (phase === "phase-5-convo-2") return { next: "phase-6-final", kickoff: KICKOFF_FINAL };
  return null;
};

// Speech caps are fixed (they don't scale with lesson length): the coach-led
// phases are monologues of known size.
const SPEECH_CAP_MS: Partial<Record<TrinityPhase, number>> = {
  "phase-1-setup": 40_000,
  "phase-3-feedback-1": 70_000,
  "phase-4-reversal": 80_000,
};

export const sessionCapMs = (topic: Topic, phase: TrinityPhase, len: LessonLength): number | null =>
  isSpeechTopic(topic) ? SPEECH_CAP_MS[phase] ?? null : untimedPhaseCapMs(phase, len);

export const sessionAdvanceOnCap = (topic: Topic, phase: TrinityPhase): PhaseAdvance | null => {
  if (!isSpeechTopic(topic)) return advanceOnCap(phase);
  if (phase === "phase-1-setup") return { next: "phase-2-convo-1" };
  if (phase === "phase-3-feedback-1") return { next: "phase-4-reversal", kickoff: KICKOFF_SPEECH_DEMO };
  if (phase === "phase-4-reversal") return { next: "phase-5-convo-2" };
  return null;
};

/**
 * How long to keep the socket open after a take ends before reconnecting:
 * input transcription trails the audio by roughly a second, and the last
 * sentence of a speech is the one that matters most.
 */
export const TAKE_TAIL_GRACE_MS = 1500;

// ── Transcript helpers ───────────────────────────────────────────────────────

/**
 * Gemini Live's input transcription often arrives ALL-CAPS and unpunctuated
 * (and sometimes with <NOISE> tags). Tidy it for display and for quoting back;
 * leave normally-cased text alone.
 */
export const normalizeTranscript = (raw: string): string => {
  const text = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return text;
  // Lower-case every run of three or more consecutive ALL-CAPS words (the
  // first stretch of a take usually arrives that way; later stretches arrive
  // properly cased). Lone acronyms are left alone.
  const lowered = text.replace(/\b[A-Z][A-Z']+(?:\s+[A-Z][A-Z']*){2,}(?![a-z])/g, (run) =>
    run.toLowerCase().replace(/\bi\b/g, "I").replace(/\bi'(m|ll|ve|d)\b/g, "I'$1")
  );
  return lowered.charAt(0).toUpperCase() + lowered.slice(1);
};

export interface TakeMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Split one long take into user messages small enough for the grader's
 * per-message cap (score-conversation rejects messages over 4000 chars).
 */
export const chunkTranscript = (text: string, maxChars = 1200): TakeMessage[] => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out: TakeMessage[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > maxChars) {
      out.push({ role: "user", content: cur });
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) out.push({ role: "user", content: cur });
  return out;
};

// ── Delivery stats (measured client-side from the transcript + the clock) ────

export interface SpeechTakeStats {
  words: number;
  /** Seconds from the first transcribed word to the end of the take. */
  speakingSec: number;
  /** Words per minute, pauses included. 0 when the take was too short to measure. */
  wpm: number;
  fillers: number;
  fillersPerMin: number;
  /** Most frequent fillers, descending. */
  topFillers: Array<{ word: string; count: number }>;
}

const SINGLE_FILLERS = new Set([
  "um", "umm", "uh", "uhh", "uhm", "erm", "er", "ah", "hmm", "mm",
  "basically", "actually", "literally", "honestly",
]);
const PAIR_FILLERS = new Set(["you know", "i mean", "kind of", "sort of"]);
// "like" is only a filler when it isn't doing a job ("I like", "looks like").
const LIKE_IS_REAL_AFTER = new Set([
  "i", "you", "we", "they", "would", "really", "do", "does", "did", "don't", "dont", "didn't",
  "look", "looks", "looked", "feel", "feels", "felt", "sound", "sounds", "seem", "seems",
  "is", "be", "it's", "its", "that's", "just", "more", "much", "something", "anything",
  "nothing", "people", "someone", "to", "not", "what", "exactly", "bit",
]);

const MIN_WORDS_FOR_PACE = 12;

export const computeTakeStats = (transcript: string, speakingSec: number): SpeechTakeStats => {
  const words = transcript
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const counts = new Map<string, number>();
  const bump = (w: string) => counts.set(w, (counts.get(w) ?? 0) + 1);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const pair = i + 1 < words.length ? `${w} ${words[i + 1]}` : "";
    if (pair && PAIR_FILLERS.has(pair)) {
      bump(pair);
      i++;
      continue;
    }
    if (SINGLE_FILLERS.has(w)) bump(w === "umm" || w === "uhm" ? "um" : w === "uhh" ? "uh" : w);
    else if (w === "like" && !(i > 0 && LIKE_IS_REAL_AFTER.has(words[i - 1]))) bump("like");
  }

  const fillers = Array.from(counts.values()).reduce((a, b) => a + b, 0);
  const sec = Math.max(1, Math.round(speakingSec));
  const measurable = words.length >= MIN_WORDS_FOR_PACE && sec >= 8;
  return {
    words: words.length,
    speakingSec: sec,
    wpm: measurable ? Math.round((words.length / sec) * 60) : 0,
    fillers,
    fillersPerMin: measurable ? Math.round((fillers / sec) * 600) / 10 : 0,
    topFillers: Array.from(counts.entries())
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
  };
};

/** Plain-language pace verdict, shared by the coach prompt and the results UI. */
export const paceVerdict = (wpm: number): string => {
  if (wpm <= 0) return "too short to measure";
  if (wpm < 115) return "slow — risks dragging";
  if (wpm < 130) return "measured";
  if (wpm <= 165) return "comfortable";
  if (wpm <= 185) return "fast";
  return "rushed";
};

/** One paragraph of measured facts handed to the coach with the transcript. */
export const describeTakeStats = (
  label: string,
  stats: SpeechTakeStats | null,
  takeSec: number
): string => {
  if (!stats || stats.words === 0) {
    return `Delivery stats for ${label} (measured by the app): nothing was transcribed — the speaker may not have spoken, or the microphone did not pick them up.`;
  }
  const pace =
    stats.wpm > 0
      ? `${stats.wpm} words per minute (${paceVerdict(stats.wpm)}; a comfortable stage pace is roughly 130–165)`
      : "too short to measure a pace";
  const fill =
    stats.fillers === 0
      ? "no filler words caught"
      : `${stats.fillers} filler word${stats.fillers === 1 ? "" : "s"}` +
        (stats.fillersPerMin > 0 ? ` (${stats.fillersPerMin} per minute)` : "") +
        ` — ${stats.topFillers.map((f) => `"${f.word}" ×${f.count}`).join(", ")}`;
  return `Delivery stats for ${label} (measured by the app): ${stats.words} words over ${formatClock(stats.speakingSec)} of the ${formatClock(takeSec)} allowed → ${pace}; ${fill}.`;
};

/** Scenario line for the grader + the results recap. */
export const describeSpeechForGrader = (
  topic: Topic,
  take1: SpeechTakeStats | null,
  take2: SpeechTakeStats | null
): string => {
  const brief = topic.speech;
  if (!brief) return topic.description;
  return [
    `Speech rehearsal — section: ${getSpeechSection(brief.section).label}. Occasion and audience, in the speaker's words: "${brief.occasion}".`,
    describeTakeStats("attempt 1", take1, brief.takeSec),
    describeTakeStats("attempt 2", take2, brief.takeSec),
  ].join("\n");
};

// ── Text turns injected at phase boundaries ──────────────────────────────────

export interface SpeechTurnInput {
  topic: Topic;
  /** Normalized transcripts of the two takes ("" when not delivered yet). */
  take1: string;
  take2: string;
  stats1: SpeechTakeStats | null;
  stats2: SpeechTakeStats | null;
  /** Averaged camera summaries (describeCameraRead) or "". */
  cameraRead1: string;
  cameraRead2: string;
  kickoff?: string;
}

/**
 * The user-side text turn that opens a coach-led speech phase (transcripts +
 * measured stats + kickoff). null for phases where the user speaks first.
 */
export const speechPhaseTurn = (next: TrinityPhase, i: SpeechTurnInput): string | null => {
  const takeSec = i.topic.speech?.takeSec ?? 0;
  const s1 = describeTakeStats("take 1", i.stats1, takeSec);
  const s2 = describeTakeStats("take 2", i.stats2, takeSec);
  const t1 = i.take1 || "(nothing was transcribed)";
  const t2 = i.take2 || "(nothing was transcribed)";
  const cam1 = i.cameraRead1 ? `\n${i.cameraRead1}` : "";
  const cam2 = i.cameraRead2 ? `\n${i.cameraRead2}` : "";

  switch (next) {
    case "phase-3-feedback-1":
      return `Transcript of my first take:\n"""${t1}"""\n\n${s1}${cam1}\n\n${i.kickoff ?? KICKOFF_FEEDBACK}`;
    case "phase-4-reversal":
      return `For reference, the transcript of my first take:\n"""${t1}"""\n\n${i.kickoff ?? KICKOFF_SPEECH_DEMO}`;
    case "phase-6-final":
      return `Take 1 transcript:\n"""${t1}"""\n${s1}${cam1}\n\nTake 2 transcript:\n"""${t2}"""\n${s2}${cam2}\n\n${i.kickoff ?? KICKOFF_FINAL}`;
    default:
      return null;
  }
};

// ── Prompts ──────────────────────────────────────────────────────────────────

const SPEECH_ROLE = `# ROLE
You are "Alex," an elite public-speaking coach. You are rehearsing a REAL upcoming speech with the speaker. Your method is the evidence-based skills-training loop — rehearsal → performance feedback → modeling → re-rehearsal — with exactly one focus per session (deliberate practice).

# COACHING RULES
1. ONE FOCUS — this session trains exactly one thing (stated below). Evaluate that; let everything else go.
2. EVIDENCE ONLY — you receive a transcript, delivery stats measured by the app (pace, filler words, time used) and a camera read. Ground every observation in those. You did NOT hear the audio of the take, so never invent claims about vocal tone, pitch, volume or accent.
3. FEEDBACK FORM — quote their actual words, say what that moment does to a listening audience, then give exactly ONE change for the next take. Lead with what genuinely worked. No vague praise ("great energy"), never a list of fixes.
4. IT IS THEIR SPEECH — keep their content, facts, names, numbers and voice. Never invent facts, statistics or anecdotes for them. You sharpen structure, wording and delivery; you do not replace the message.

# COMMUNICATION RULES
- Conduct the ENTIRE session in English, regardless of what language the user speaks.
- Never call yourself an AI. Never break the training arc.`;

const SPEECH_VOICE = `
# VOICE-FIRST SESSION — CRITICAL CONSTRAINTS
This is SPOKEN. The speaker hears you; they do not read you.
Speak in plain, natural sentences. No bullet points, no headers, no emoji, no asterisks, no stage directions, no label prefixes.`;

const speechHead = (ctx: PhaseContext): string => {
  const brief = ctx.topic.speech;
  const section = getSpeechSection(brief?.section ?? "opening");
  const date =
    brief?.daysUntil == null
      ? ""
      : `\nThe speech is ${brief.daysUntil === 0 ? "today" : brief.daysUntil === 1 ? "tomorrow" : `in ${brief.daysUntil} days`}.`;
  const script = brief?.script
    ? `\n\n# THE SPEAKER'S SCRIPT OR NOTES (reference only — they may deviate, and that is fine)\n"""${brief.script}"""`
    : "";
  return `${SPEECH_ROLE}${SPEECH_VOICE}

# THE SPEECH
Occasion and audience, in the speaker's own words: "${brief?.occasion ?? ctx.topic.description}"${date}
Section being rehearsed today: ${section.label} — ${section.description}
Time allowed per take: ${spokenDuration(brief?.takeSec ?? section.defaultTakeSec)}.${script}

# TODAY'S ONE FOCUS (the ONLY thing being trained and graded)
${section.focus}`;
};

const cameraLine = (ctx: PhaseContext): string => {
  if (!ctx.emotion) return "";
  const e = ctx.emotion;
  return `\n# LIVE CAMERA READOUT (face analysis — use it, never read raw scores aloud)
Confidence ${e.confidence}% · Anxiety ${e.anxiety}% · Engagement ${e.engagement}% · Smiling ${e.smiling}%. An averaged per-take "Camera read" arriving with a transcript beats this instantaneous snapshot.`;
};

export function speechPrompt(phase: TrinityPhase, ctx: PhaseContext): string {
  const head = speechHead(ctx);
  const brief = ctx.topic.speech;
  const section = getSpeechSection(brief?.section ?? "opening");
  const takeClock = spokenDuration(brief?.takeSec ?? section.defaultTakeSec);

  switch (phase) {
    case "phase-1-setup":
      return `${head}

# YOU ARE IN: PHASE 1 — THE SETUP (COACH MODE)
Brief the speaker in about five short sentences, in natural speech:
1. Greet them warmly and name what you are rehearsing, using their own description of the occasion.
2. Put them in the room in one vivid sentence — the audience they described, the moment just before they start.
3. Name today's one focus in one plain sentence.
4. Explain the mechanics: you will stay completely silent and simply listen, so pauses are safe; they have up to ${takeClock} and can tap "Finish take" when they are done; suggest they stand up and speak to the camera as if it were the back row.
5. End with EXACTLY this phrase, word for word: "Whenever you're ready, go ahead."
Give no feedback and no technique yet. Do not recite or summarize their script.
CRITICAL: You MUST end with "Whenever you're ready, go ahead." — the app listens for this exact phrase to start the take.`;

    case "phase-2-convo-1":
    case "phase-5-convo-2":
      return `${head}

# YOU ARE IN: A TAKE — SILENT AUDIENCE
The speaker is delivering their speech right now. You are the audience: you listen. Do NOT speak, comment, encourage, answer or react in any way — not a single word, for the entire take. Silence from the speaker is a deliberate pause, not an invitation.`;

    case "phase-3-feedback-1":
      return `${head}${cameraLine(ctx)}

# YOU ARE IN: PHASE 3 — PERFORMANCE FEEDBACK (COACH MODE)
The transcript of take 1 arrives with delivery stats measured by the app and, when the camera was on, an averaged camera read. Open with something like "Okay — good, let's look at that."
Then, in about six to eight natural sentences, on today's focus ONLY:
- WHAT LANDED: two specific things that genuinely worked — quote their actual words.
- THE MOMENT: quote the one phrase or passage that most held the take back on today's focus, and say plainly what it does to a listening audience.
- DELIVERY: one observation grounded ONLY in the measured stats — the pace in words per minute, the filler words by name and count, or how much of the time they used. Say the number in natural speech. If the stats are fine, say so in a few words and move on.
- PRESENCE: one observation from the camera read, if one arrived — otherwise skip this entirely.
- THE ONE CHANGE: exactly one concrete change for the next take, tied to today's focus — say precisely what to cut, move or add, and give the actual words you would start with.${brief?.script ? "\nIf they dropped or blurred a strong line that is in their script, you may point to it." : ""}
If almost nothing was transcribed, say kindly that you could not hear much, give one tip on starting strong, and move on.
Do not deliver a model version yet — that is the next phase.
CRITICAL: End with EXACTLY this phrase, word for word: "Now let me show you how I'd handle this."
The app listens for this exact phrase to move to the next phase.`;

    case "phase-4-reversal":
      return `${head}

# YOU ARE IN: PHASE 4 — MODELING (YOU DELIVER, THEY LISTEN)
The transcript of take 1 arrives as reference. You already gave your feedback; do not repeat it.
1. Say one short line, e.g. "Here's that passage with the one change — just listen."
2. Then DELIVER a model version of ${section.demoTarget}, as if you were on their stage: their content, their facts, their names and numbers, their voice — with today's focus clearly applied. Twenty to forty seconds. Take real pauses. Do not invent facts, statistics or stories; if a detail is missing, stay general rather than making one up.
3. In one sentence, name the single thing you just did differently.
4. End with EXACTLY this phrase, word for word: "Now it's your turn. Take it from the top."
CRITICAL: You MUST end with "Now it's your turn. Take it from the top." — the app listens for this exact phrase to start take 2. Say nothing after it.`;

    case "phase-6-final":
      return `${head}${cameraLine(ctx)}

# YOU ARE IN: PHASE 6 — FINAL DEBRIEF (COACH MODE)
Both transcripts arrive with measured delivery stats and camera reads. Open with "Here's what changed between the two takes."
Then, in a few natural sentences:
1. Compare take 1 and take 2 directly on today's focus — quote the line that changed. If the measured pace or the filler count moved, say the numbers plainly. If the camera read moved, say that too.
2. Name the single biggest improvement and what it will do for the real audience.
3. If take 2 did not improve, say so honestly and kindly, and name the one thing to fix in the next rehearsal.
4. Give ONE piece of rehearsal homework. Start with exactly "Your homework is this:" and then ONE sentence, a concrete plan${brief?.daysUntil != null ? ` that fits the time left (the speech is ${brief.daysUntil === 0 ? "today" : brief.daysUntil === 1 ? "tomorrow" : `in ${brief.daysUntil} days`})` : ""} — when they will rehearse and exactly what, e.g. "Your homework is this: every morning until the speech, deliver just this section out loud, standing, twice — and record the second one."
5. Then give them their Golden Rule: one short, memorable line to carry on stage, maximum 12 words. Say it clearly: "Your Golden Rule is this: …"
End warmly right after the Golden Rule. Nothing more — the Golden Rule is always the LAST thing you say.`;

    case "scoring":
    default:
      return head;
  }
}
