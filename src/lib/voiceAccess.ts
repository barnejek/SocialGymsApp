// Permission to talk: one short-lived Gemini token per session, handed out by
// the voice-token function. The app never holds the real key.
//
// The grant that comes with it opens scoring and the coaching notes for that
// same session, so those calls send it along (see sessionGrant).
//
// SHARED FILE — keep byte-identical with mobile/src/lib/voiceAccess.ts
// (enforced by `npm run check-drift`).

import { envSupabaseAnonKey, envSupabaseUrl } from "./supabaseStorage";

export type VoiceKind = "session" | "quick";
/** limit: this network had its share for now. busy: everyone together did. */
export type VoiceRefusal = "limit" | "busy" | "unavailable";

export interface VoiceAccess {
  kind: VoiceKind;
  token: string;
  grant: string;
  expiresAt: number;
  /** Connections left on the token. The server enforces it; we count to renew in time. */
  left: number;
}

export const REFUSAL_TEXT: Record<VoiceRefusal, { title: string; body: string }> = {
  limit: {
    title: "That's enough practice for now",
    body: "There's a limit on sessions from one network, so there's room for everyone. Try again in an hour, or tomorrow.",
  },
  busy: {
    title: "Alex is fully booked today",
    body: "We cap the number of sessions per day while we're small. Come back tomorrow.",
  },
  unavailable: {
    title: "Alex can't pick up right now",
    body: "Check your connection and try again in a minute.",
  },
};

const TIMEOUT_MS = 10_000;

/** Never throws: the caller gets access or a reason it can show. */
export async function requestVoiceAccess(kind: VoiceKind): Promise<VoiceAccess | VoiceRefusal> {
  if (!envSupabaseUrl || !envSupabaseAnonKey) {
    console.error("[voiceAccess] Supabase URL or publishable key is not set");
    return "unavailable";
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(`${envSupabaseUrl}/functions/v1/voice-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${envSupabaseAnonKey}` },
      body: JSON.stringify({ kind }),
      signal: abort.signal,
    });
    const data = (await resp.json().catch(() => null)) as
      | { token?: string; grant?: string; expiresAt?: string; connections?: number; error?: string }
      | null;
    if (resp.ok && data?.token && data.grant) {
      if (kind === "session") lastSessionGrant = data.grant;
      return {
        kind,
        token: data.token,
        grant: data.grant,
        expiresAt: Date.parse(data.expiresAt ?? "") || Date.now() + 5 * 60_000,
        left: data.connections ?? 1,
      };
    }
    return data?.error === "limit" || data?.error === "busy" ? data.error : "unavailable";
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
  }
}

/** Whether a new connection can still be opened with it. */
export const isUsable = (a: VoiceAccess | null, kind: VoiceKind, now = Date.now()): a is VoiceAccess =>
  a !== null && a.kind === kind && a.left > 0 && a.expiresAt - now > 15_000;

let lastSessionGrant: string | null = null;
/** The latest full session's grant: what scoring and the coaching notes need. */
export const sessionGrant = (): string | null => lastSessionGrant;
