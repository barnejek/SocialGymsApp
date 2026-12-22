// What the call screen says at any moment: who Alex is being, whose turn it is,
// and one line of captions. Pure and shared by both apps.
//
// SHARED FILE — keep byte-identical with mobile/src/lib/callStage.ts
// (enforced by `npm run check-drift`).

import type { TrinityPhase } from "./phases";
import { isListenOnlyPhase, isSpeechTopic } from "./speech";
import type { Topic } from "./topics";

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Who Alex plays, from his own setup line ("I'll play Dana, your manager").
 * Null when he never said it that way: the screen then stays generic.
 */
export const extractRole = (setup: string): string | null => {
  const m = setup.replace(/[‘’]/g, "'").match(/\bI(?:'ll| will|'m going to| am going to) (?:play|be) ([^.,;:!?—–]+)/i);
  if (!m) return null;
  const role = m[1]
    .replace(/\s+(?:and|while|who|for|in|as|this|so|but|here)\b.*$/i, "")
    .replace(/^the (?:role|part) of /i, "")
    .trim();
  // A long match is a sentence, not a name; "your side" is the demo, not a role.
  if (!role || role.length > 32 || /^your (?:side|part)$|^you$/i.test(role)) return null;
  return role;
};

/** Phases where Alex is the other person rather than the coach. */
export const isInCharacter = (topic: Topic, phase: TrinityPhase): boolean =>
  !isSpeechTopic(topic) && (phase === "phase-2-convo-1" || phase === "phase-5-convo-2");

/** Name under the portrait. */
export const stageName = (topic: Topic, phase: TrinityPhase, role: string | null): string => {
  if (isInCharacter(topic, phase)) return role ? `Alex as ${role}` : "Alex in character";
  if (phase === "phase-4-reversal" && !isSpeechTopic(topic)) return "Alex as you";
  return "Alex, your coach";
};

export interface StageCard {
  title: string;
  body: string;
}

/** Shown full-size for a moment when the session moves on. */
export const stageCard = (topic: Topic, phase: TrinityPhase, role: string | null): StageCard | null => {
  if (isSpeechTopic(topic)) {
    switch (phase) {
      case "phase-2-convo-1": return { title: "Take 1", body: "The floor is yours. Alex only listens." };
      case "phase-3-feedback-1": return { title: "Feedback", body: "Alex goes over your take." };
      case "phase-4-reversal": return { title: "Demo", body: "Hear your passage with the one change." };
      case "phase-5-convo-2": return { title: "Take 2", body: "Same section, with the one change." };
      case "phase-6-final": return { title: "Debrief", body: "Take 1 next to take 2." };
      default: return null;
    }
  }
  const who = role ?? "the other person";
  switch (phase) {
    case "phase-2-convo-1": return { title: "First try", body: `Alex is ${who} now. You start.` };
    case "phase-3-feedback-1": return { title: "Feedback", body: "Alex is your coach again." };
    case "phase-4-reversal": return { title: "Demo", body: `Alex plays you. You play ${who === "you" ? "the other person" : who}.` };
    case "phase-5-convo-2": return { title: "Second try", body: `Alex is ${who} again. Use the one change.` };
    case "phase-6-final": return { title: "Debrief", body: "Alex is your coach again." };
    default: return null;
  }
};

/** How long a stage card stays up. */
export const STAGE_CARD_MS = 2_200;

export type CallTone = "alex" | "you" | "wait";

export interface CallState {
  label: string;
  /** Drives the color: Alex talks, you talk, or nobody does yet. */
  tone: CallTone;
}

/** The one line that answers "what's happening now?". */
export const callState = (s: {
  topic: Topic;
  phase: TrinityPhase;
  role: string | null;
  /** Nothing has been said yet in this session. */
  fresh: boolean;
  online: boolean;
  /** Every reconnect attempt is used up. */
  lost: boolean;
  /** The clock is stopped by the exit question. */
  asking: boolean;
  alexSpeaking: boolean;
  userSpeaking: boolean;
  /** Has Alex said anything since this phase began? */
  alexSpokeThisPhase: boolean;
  /** Seconds since this phase began. */
  phaseAgeSec: number;
  listenReady: boolean;
  takeEnding: boolean;
}): CallState => {
  if (s.phase === "scoring") return { label: "Going over your session", tone: "wait" };
  if (s.lost) return { label: "No connection", tone: "wait" };
  if (!s.online) return { label: s.fresh ? "Calling Alex" : "Reconnecting", tone: "wait" };
  if (s.asking) return { label: "Paused", tone: "wait" };
  if (s.alexSpeaking) {
    const name = isInCharacter(s.topic, s.phase) && s.role ? capitalize(s.role) : "Alex";
    return { label: `${name} is speaking`, tone: "alex" };
  }
  if (isListenOnlyPhase(s.topic, s.phase)) {
    if (s.takeEnding) return { label: "Wrapping up your take", tone: "wait" };
    if (!s.listenReady) return { label: "One moment", tone: "wait" };
    return { label: s.userSpeaking ? "Listening" : "The floor is yours", tone: "you" };
  }
  const userRound =
    !isSpeechTopic(s.topic) &&
    (s.phase === "phase-2-convo-1" || s.phase === "phase-4-reversal" || s.phase === "phase-5-convo-2");
  if (userRound) {
    if (s.userSpeaking) return { label: "Listening", tone: "you" };
    // Alex opens the demo and the second try, so don't call it the user's turn yet.
    const alexOpens = s.phase !== "phase-2-convo-1";
    if (alexOpens && !s.alexSpokeThisPhase && s.phaseAgeSec < 6) return { label: "One moment", tone: "wait" };
    return { label: "Your turn", tone: "you" };
  }
  if (s.fresh) return { label: "Alex is joining", tone: "wait" };
  return { label: "One moment", tone: "wait" };
};

/**
 * The part of a turn to show as a caption, a few lines at a time. Works like
 * subtitles: a page fills up word by word, then a new one starts. A page never
 * loses words from its beginning, so what someone is reading doesn't move.
 */
export const captionPage = (text: string, max = 130): string => {
  let page = "";
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    const full = page.length + 1 + word.length > max;
    // A sentence that ended well into the page is a good place to turn it.
    const sentenceDone = page.length >= max * 0.5 && /[.!?]["”’']?$/.test(page);
    page = !page || full || sentenceDone ? word : `${page} ${word}`;
  }
  return page;
};

/** How much of a turn to show at this point of its audio: whole words only, never a growing one. */
export const revealWords = (full: string, frac: number): string => {
  if (frac >= 1) return full;
  const at = Math.ceil(full.length * Math.max(0, frac));
  if (at === 0) return "";
  // The word being said, if it has arrived in full; otherwise up to the one before.
  const next = full.indexOf(" ", at);
  return full.slice(0, next >= 0 ? next : Math.max(0, full.lastIndexOf(" ", at)));
};
