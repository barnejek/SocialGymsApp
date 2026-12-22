// Microphone level: is anything coming in, and what to say when it isn't.
// Pure and shared by both apps; each platform feeds it frames from its own mic.

/** Quieter than this is never treated as a voice, whatever the room sounds like. */
const MIN_VOICE_RMS = 0.01;
/** A voice has to stand this far above the room's own noise. */
const OVER_NOISE = 3;
/** Continuous-ish sound needed before we say we heard someone (skips clicks and bumps). */
const VOICE_HOLD_MS = 150;

/** How long the pre-session check listens before offering help. */
export const MIC_CHECK_HELP_MS = 6_000;
/** How long someone can stay quiet on their turn before the session says something. */
export const QUIET_NUDGE_MS = 10_000;

export const rmsOf = (samples: Float32Array): number => {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
};

/** RMS → 0–1 for a meter, on a decibel scale so normal speech fills most of it. */
export const meterLevel = (rms: number): number => {
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db + 55) / 40));
};

export interface VoiceGate {
  /** Feed one frame. True while a voice is being heard. */
  push: (rms: number, frameMs: number) => boolean;
}

/** Tells a voice from the room: tracks the noise floor and ignores short bumps. */
export const createVoiceGate = (): VoiceGate => {
  let floor: number | null = null;
  let held = 0;
  return {
    push(rms, frameMs) {
      // The floor drops at once and climbs slowly, so speech doesn't raise it.
      floor = floor == null || rms < floor ? rms : floor + (rms - floor) * Math.min(1, frameMs / 8000);
      const loud = rms >= Math.max(MIN_VOICE_RMS, floor * OVER_NOISE);
      held = loud ? held + frameMs : Math.max(0, held - frameMs);
      held = Math.min(held, VOICE_HOLD_MS * 2);
      return loud && held >= VOICE_HOLD_MS;
    },
  };
};

export type MicNudge = "muted" | "unheard" | "your-turn";

export const MIC_NUDGE_TEXT: Record<MicNudge, string> = {
  muted: "You're muted, so Alex can't hear you.",
  unheard: "We're not hearing you. Check that the right microphone is on.",
  "your-turn": "Your turn. Say whatever comes first, it's only practice.",
};

/** What to show, if anything, while it's the user's turn to talk. */
export const micNudge = (s: {
  userTurn: boolean;
  muted: boolean;
  /** Since they last made a sound, or since their turn began. */
  quietMs: number;
  everHeard: boolean;
  /** Speech takes: a long pause is a choice, not a problem. */
  inTake: boolean;
}): MicNudge | null => {
  if (!s.userTurn) return null;
  if (s.muted) return "muted";
  if (s.quietMs < QUIET_NUDGE_MS) return null;
  if (!s.everHeard) return "unheard";
  return s.inTake ? null : "your-turn";
};
