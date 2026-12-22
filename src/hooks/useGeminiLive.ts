/**
 * useGeminiLive — Gemini Live (BidiGenerateContent) for React Native.
 *
 * Mirrors the web hook's session/reconnect/transcript behaviour.
 * Native I/O: react-native-live-audio-stream (mic) + react-native-audio-api (playback).
 * Requires a dev client (`npx expo run:android` / `run:ios`), not Expo Go.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioContext, type AudioBufferQueueSourceNode } from "react-native-audio-api";
import { Buffer } from "buffer";
import { createVoiceGate, meterLevel } from "../lib/micLevel";
import { revealWords } from "../lib/callStage";
import { closeMicStream, measureFrame, openMicStream } from "../lib/micStream";
import { normalizeTranscript } from "../lib/speech";
import { isUsable, requestVoiceAccess, type VoiceAccess, type VoiceKind, type VoiceRefusal } from "../lib/voiceAccess";

export type GeminiLiveStatus = "disconnected" | "connecting" | "connected";

export interface GeminiMessage {
  type: "user_message" | "assistant_message";
  message: { role: string; content: string };
  speaker?: "coach" | "partner" | "self" | "you";
  /** Already recorded by the caller via takePendingUserTranscript() — skip in message loops. */
  flushed?: boolean;
  name?: string;
}

/** Per-connection options (set on connect / every phase reconnect). */
export interface GeminiSessionOptions {
  /**
   * Silent-listener mode for Speech Lab takes. Automatic voice-activity
   * detection is switched OFF and the app drives manual activities itself
   * (rotated every 10–20 s to keep transcription healthy), so the model never
   * audibly takes a turn — a pause for effect is never
   * "answered" — while input transcription keeps streaming. Any model output
   * that does arrive is dropped.
   */
  listenOnly?: boolean;
}

const WS_BASE =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained";

const MODEL = "models/gemini-2.5-flash-native-audio-preview-12-2025";
const MAX_RECONNECTS = 4;

// Listen-only (Speech Lab takes): how often the manual activity is rotated.
const LISTEN_ROTATE_MIN_MS = 10_000;
const LISTEN_ROTATE_MAX_MS = 20_000;
/** No transcript fragment for this long ≈ the speaker is pausing. */
const LISTEN_ROTATE_QUIET_MS = 600;
/** finishListening(): the transcript has settled / nothing more is coming. */
const FINISH_SETTLE_MS = 900;
const FINISH_MAX_MS = 4_000;
const PLAYBACK_SAMPLE_RATE = 24000;
/** Extra window after the coach's audio ends before the mic reopens (room reverb). */
const HALF_DUPLEX_TAIL_MS = 250;
/** How often the on-screen transcript is re-synced to the audio clock. */
const REVEAL_TICK_MS = 80;

function decodePcm16ToFloat32(b64: string): Float32Array {
  const bin = Buffer.from(b64, "base64");
  // Byte-wise decode: Buffer.from() often returns a view at an ODD byteOffset
  // into a shared pool, and `new Int16Array(buffer, oddOffset, …)` throws a
  // RangeError — which the ws message try/catch would swallow, silently
  // dropping audio frames.
  const samples = (bin.length - (bin.length % 2)) / 2;
  const f32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    let v = bin[2 * i] | (bin[2 * i + 1] << 8);
    if (v >= 0x8000) v -= 0x10000;
    f32[i] = v / 32768;
  }
  return f32;
}

/** Connecting or open: a newer request already owns the connection. */
const socketAlive = (ws: WebSocket | null) => ws != null && ws.readyState <= WebSocket.OPEN;

/** `kind` decides which allowance the session counts against (see lib/voiceAccess.ts). */
export function useGeminiLive(kind: VoiceKind) {
  const [status, setStatus] = useState<{ value: GeminiLiveStatus }>({ value: "disconnected" });
  const [messages, setMessages] = useState<GeminiMessage[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [lastUserMessage, setLastUserMessage] = useState<string | null>(null);
  // Coach's current turn, streamed word-by-word for DISPLAY ONLY. `messages`
  // still flushes once per turn — phase sentinels are matched against complete
  // turns there, and firing them on half-formed text would trip transitions
  // early. Cleared when the finished turn lands in `messages`.
  const [liveAssistantText, setLiveAssistantText] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const isMutedRef = useRef(false);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // Mic frames always target the current open socket (retargeted on phase reconnect).
  const wsTargetRef = useRef<WebSocket | null>(null);
  const micStartedRef = useRef(false);
  /** Live input level (0–1) and when a voice was last heard. Refs: read on a timer, never re-render per frame. */
  const micLevelRef = useRef(0);
  const lastVoiceAtRef = useRef(0);
  const voiceGateRef = useRef(createVoiceGate());

  const playCtxRef = useRef<AudioContext | null>(null);
  const queueRef = useRef<AudioBufferQueueSourceNode | null>(null);
  const scheduleEndRef = useRef(0); // AudioContext seconds
  const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Date.now() ms until which the speaker is audible — half-duplex mic gate. */
  const coachAudibleUntilRef = useRef(0);
  /** AudioContext time at which the current turn's audio began. */
  const audioTurnStartRef = useRef(0);
  /** Set when turnComplete arrives; the turn is flushed to `messages` only once its audio finishes playing. */
  const pendingTurnFlushRef = useRef(false);
  const revealTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const destroyedRef = useRef(false);
  const reconnectingRef = useRef(false);
  const currentTurnTranscriptRef = useRef("");
  const currentUserTranscriptRef = useRef("");

  const lastSystemPromptRef = useRef("");
  const lastOptionsRef = useRef<GeminiSessionOptions>({});
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectRef = useRef<() => void>(() => {});
  /** Schedules the next reconnect, or gives up and reports "disconnected". */
  const recoverRef = useRef<(code?: number) => void>(() => {});
  /** Our short-lived pass to Gemini, reused by every reconnect until it runs out. */
  const accessRef = useRef<VoiceAccess | null>(null);
  /** Turned away by the session limits. Retrying can't help, so nothing does. */
  const refusedRef = useRef(false);
  const [refusal, setRefusal] = useState<Exclude<VoiceRefusal, "unavailable"> | null>(null);
  /** Bumped by every openWs() and disconnect(): a pass that arrives late opens nothing. */
  const openSeqRef = useRef(0);
  /** A turn that had no open socket to go to; sent as soon as one opens. */
  const pendingTextRef = useRef<string | null>(null);

  // ── Playback (PCM-16 @ 24 kHz → AudioBufferQueueSourceNode) ────────────────

  const ensurePlayback = useCallback(() => {
    let ctx = playCtxRef.current;
    if (!ctx || ctx.state === "closed") {
      ctx = new AudioContext({ sampleRate: PLAYBACK_SAMPLE_RATE });
      scheduleEndRef.current = 0;
      const queue = ctx.createBufferQueueSource();
      queue.connect(ctx.destination);
      // react-native-audio-api 0.13.x declares
      // `start(when = 0, offset = -1)` and then throws RangeError when
      // `offset < 0` — so the zero-arg call ALWAYS throws. Pass (0, 0)
      // explicitly. Refs are assigned only after start() succeeds, otherwise a
      // live-but-unstarted context would be cached and every later frame would
      // hit `enqueueBuffer of null` forever.
      try {
        queue.start(0, 0);
      } catch (e) {
        void ctx.close(); // don't leak a context per audio frame if start fails
        throw e;
      }
      playCtxRef.current = ctx;
      queueRef.current = queue;
    }
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    const queue = queueRef.current;
    if (!queue) throw new Error("playback queue unavailable");
    return { ctx, queue };
  }, []);

  const stopReveal = useCallback(() => {
    if (revealTimerRef.current) clearInterval(revealTimerRef.current);
    revealTimerRef.current = null;
  }, []);

  /** Commit the finished turn to `messages` and clear the streaming buffer. */
  const finishTurn = useCallback(() => {
    pendingTurnFlushRef.current = false;
    const full = currentTurnTranscriptRef.current.trim();
    currentTurnTranscriptRef.current = "";
    setLiveAssistantText("");
    stopReveal();
    if (full) {
      setMessages((prev) => [
        ...prev,
        { type: "assistant_message", message: { role: "assistant", content: full } },
      ]);
    }
  }, [stopReveal]);

  /**
   * Reveal the transcript in step with the audio clock.
   *
   * Gemini streams outputTranscription far ahead of playback — the text for a
   * whole sentence lands while the speaker is still on its first word, so
   * printing it on arrival ran visibly ahead of the voice. Instead we reveal
   * `charsSoFar * (audioPlayed / audioReceived)`; both quantities are known
   * because every chunk's duration is known when we queue it. The finished turn
   * is committed to `messages` only when its audio actually finishes, so the
   * chat bubble never appears before the coach has said it.
   */
  const startReveal = useCallback(() => {
    if (revealTimerRef.current) return;
    revealTimerRef.current = setInterval(() => {
      const ctx = playCtxRef.current;
      const full = currentTurnTranscriptRef.current;
      const start = audioTurnStartRef.current;
      const end = scheduleEndRef.current;

      // No audio clock to pace against (text-only turn) — show it all.
      if (!ctx || end <= start) {
        if (full) setLiveAssistantText(full);
        if (pendingTurnFlushRef.current) finishTurn();
        return;
      }

      const frac = Math.min(1, Math.max(0, (ctx.currentTime - start) / (end - start)));
      if (full) setLiveAssistantText(revealWords(full, frac));
      if (frac >= 1 && pendingTurnFlushRef.current) finishTurn();
    }, REVEAL_TICK_MS);
  }, [finishTurn]);

  const scheduleAudio = useCallback(
    (f32: Float32Array) => {
      try {
        const { ctx, queue } = ensurePlayback();
        const buf = ctx.createBuffer(1, f32.length, PLAYBACK_SAMPLE_RATE);
        buf.getChannelData(0).set(f32);
        queue.enqueueBuffer(buf);

        const now = ctx.currentTime;
        const duration = f32.length / PLAYBACK_SAMPLE_RATE;
        const fresh = scheduleEndRef.current <= now;
        const startAt = fresh ? now + 0.09 : Math.max(now + 0.01, scheduleEndRef.current);
        if (fresh) audioTurnStartRef.current = startAt;
        scheduleEndRef.current = startAt + duration;

        setIsPlaying(true);
        if (playTimerRef.current) clearTimeout(playTimerRef.current);
        const msUntilEnd = (scheduleEndRef.current - now) * 1000;
        coachAudibleUntilRef.current = Date.now() + msUntilEnd + HALF_DUPLEX_TAIL_MS;
        playTimerRef.current = setTimeout(() => setIsPlaying(false), msUntilEnd + 150);
        startReveal();
      } catch (e) {
        console.warn("[useGeminiLive] playback failed", e);
      }
    },
    [ensurePlayback, startReveal]
  );

  /**
   * Drop every buffer the coach hasn't spoken yet. Gemini sends
   * `serverContent.interrupted` when it decides the user barged in; without
   * this the already-queued audio keeps playing over the new turn, which the
   * mic then re-feeds to the VAD — the interruption loop feeding itself.
   */
  const flushPlayback = useCallback(() => {
    try {
      queueRef.current?.clearBuffers();
    } catch {
      // queue may not exist yet — nothing to flush
    }
    scheduleEndRef.current = 0;
    audioTurnStartRef.current = 0;
    coachAudibleUntilRef.current = 0; // reopen the mic immediately on a barge-in
    if (playTimerRef.current) clearTimeout(playTimerRef.current);
    setIsPlaying(false);
  }, []);

  // ── Listen-only activity rotation ──────────────────────────────────────────
  // Gemini's input transcription degrades into gibberish once a single
  // activity runs past ~30 s (verified against the live API, Nov 2026). In
  // listen-only mode we therefore close and immediately reopen the manual
  // activity every 10–20 s, preferring a moment when no transcript fragment
  // has arrived for a beat (= the speaker is pausing). The model's would-be
  // reply to each closed activity is interrupted by the next activityStart and
  // dropped client-side, so the user never hears anything.
  const listenRotateTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastHeardAtRef = useRef(0);

  const stopListenRotation = useCallback(() => {
    if (listenRotateTimerRef.current) clearInterval(listenRotateTimerRef.current);
    listenRotateTimerRef.current = null;
  }, []);

  const startListenRotation = useCallback(
    (ws: WebSocket) => {
      stopListenRotation();
      let lastRotateAt = Date.now();
      let heardAtRotate = lastHeardAtRef.current;
      listenRotateTimerRef.current = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN || wsRef.current !== ws) {
          stopListenRotation();
          return;
        }
        const now = Date.now();
        const since = now - lastRotateAt;
        const heard = lastHeardAtRef.current !== heardAtRotate;
        const quietFor = now - lastHeardAtRef.current;
        if (
          (heard && since >= LISTEN_ROTATE_MIN_MS && quietFor >= LISTEN_ROTATE_QUIET_MS) ||
          since >= LISTEN_ROTATE_MAX_MS
        ) {
          ws.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
          ws.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
          lastRotateAt = now;
          heardAtRotate = lastHeardAtRef.current;
        }
      }, 250);
    },
    [stopListenRotation]
  );

  // ── WebSocket ──────────────────────────────────────────────────────────────

  const openWs = useCallback(
    async (systemPrompt: string, options: GeminiSessionOptions = {}): Promise<WebSocket | null> => {
      lastSystemPromptRef.current = systemPrompt;
      lastOptionsRef.current = options;
      const seq = ++openSeqRef.current;
      if (!isUsable(accessRef.current, kind)) {
        const got = await requestVoiceAccess(kind);
        if (seq !== openSeqRef.current) return null;
        if (typeof got === "string") {
          accessRef.current = null;
          if (got !== "unavailable") { refusedRef.current = true; setRefusal(got); }
          // reconnect() and updateSystemPrompt() handle a null themselves; connect() doesn't.
          if (!reconnectingRef.current) recoverRef.current();
          return null;
        }
        accessRef.current = got;
      }
      const access = accessRef.current;
      if (!access) return null;
      access.left -= 1;
      return new Promise((resolve) => {
        const listenOnly = options.listenOnly === true;
        stopListenRotation();
        currentTurnTranscriptRef.current = "";
        currentUserTranscriptRef.current = "";
        pendingTurnFlushRef.current = false;
        stopReveal();
        setLiveAssistantText("");

        const ws = new WebSocket(`${WS_BASE}?access_token=${encodeURIComponent(access.token)}`);
        // Gemini wraps its JSON in BINARY WebSocket frames. Without this, RN
        // delivers them as Blob objects; the old `String(evt.data)` coercion
        // produced "[object Blob]", JSON.parse threw, and EVERY server message
        // (setupComplete, audio, transcripts) was silently dropped — a session
        // with a running timer but a mute, textless coach.
        ws.binaryType = "arraybuffer";
        wsRef.current = ws;
        wsTargetRef.current = ws;

        // Resolve once: on the server's setupComplete ack when it sends one,
        // otherwise on a short fallback timer (some v1beta native-audio models
        // never ack). Waiting prevents mic frames racing the setup config.
        let settled = false;
        const settle = (value: WebSocket | null) => {
          if (settled) return;
          settled = true;
          // Listen-only: open the first manual activity BEFORE any mic frame
          // reaches this socket (the mic is retargeted after we resolve).
          if (value && listenOnly && value.readyState === WebSocket.OPEN) {
            value.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
            startListenRotation(value);
          }
          resolve(value);
        };

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              setup: {
                model: MODEL,
                generationConfig: {
                  responseModalities: ["AUDIO"],
                  speechConfig: {
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } },
                  },
                  thinkingConfig: { thinkingBudget: 0 },
                },
                realtimeInputConfig: {
                  automaticActivityDetection: listenOnly
                    ? { disabled: true }
                    : {
                      startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
                      endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
                      silenceDurationMs: 500,
                    },
                },
                outputAudioTranscription: {},
                inputAudioTranscription: {},
                systemInstruction: { parts: [{ text: systemPrompt }] },
              },
            })
          );
          setStatus({ value: "connected" });
          setTimeout(() => settle(ws), 800);
        };

        ws.onmessage = (evt) => {
          try {
            const text =
              typeof evt.data === "string"
                ? evt.data
                : Buffer.from(evt.data as ArrayBuffer).toString("utf8");
            const data = JSON.parse(text);
            reconnectAttemptsRef.current = 0;
            // Explicit setup ack → safe to start streaming mic audio now.
            if (data?.setupComplete) settle(ws);

            // ── Silent-listener take (Speech Lab) ──
            // Only the user's transcript matters; the model must not be heard.
            if (listenOnly) {
              const heard: string = data?.serverContent?.inputTranscription?.text ?? "";
              if (heard) {
                lastHeardAtRef.current = Date.now();
                lastVoiceAtRef.current = Date.now();
                currentUserTranscriptRef.current += heard;
                setLastUserMessage(currentUserTranscriptRef.current);
              }
              return;
            }

            if (data?.serverContent?.interrupted) {
              flushPlayback();
              stopReveal();
              pendingTurnFlushRef.current = false;
              currentTurnTranscriptRef.current = "";
              setLiveAssistantText("");
            }

            const parts: unknown[] = data?.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts as Record<string, unknown>[]) {
              const inlineData = part?.inlineData as Record<string, string> | undefined;
              if (inlineData?.mimeType?.startsWith("audio/pcm") && inlineData?.data) {
                scheduleAudio(decodePcm16ToFloat32(inlineData.data));
              }
              if (typeof part?.text === "string" && part.text) {
                setMessages((prev) => [
                  ...prev,
                  { type: "assistant_message", message: { role: "assistant", content: part.text as string } },
                ]);
              }
            }

            const flushUserTranscript = () => {
              const t = normalizeTranscript(currentUserTranscriptRef.current);
              currentUserTranscriptRef.current = "";
              if (t) {
                setMessages((prev) => [
                  ...prev,
                  { type: "user_message", message: { role: "user", content: t } },
                ]);
              }
            };

            const inText: string = data?.serverContent?.inputTranscription?.text ?? "";
            if (inText) {
              lastVoiceAtRef.current = Date.now();
              currentUserTranscriptRef.current += inText;
              setLastUserMessage(currentUserTranscriptRef.current);
            }

            const outText: string = data?.serverContent?.outputTranscription?.text ?? "";
            if (outText) {
              flushUserTranscript();
              currentTurnTranscriptRef.current += outText;
              // The reveal loop paces this onto the screen against the audio
              // clock; it also covers the text-only case where no audio arrives.
              startReveal();
            }

            if (data?.serverContent?.turnComplete) {
              flushUserTranscript();
              // Don't commit the turn yet — the server finishes SENDING well
              // before the speaker finishes SAYING it. finishTurn() fires from
              // the reveal loop once the queued audio has actually played out.
              pendingTurnFlushRef.current = true;
              startReveal();
            }
          } catch {
            // ignore malformed frames
          }
        };

        // React Native follows `error` with `close`; recovery lives there.
        ws.onerror = () => {};

        ws.onclose = (evt) => {
          // Teardown, or a socket we already replaced (phase change) — nothing to do.
          if (destroyedRef.current || wsRef.current !== ws) { settle(null); return; }
          // Closed before it was ready (refused, or rejected right after opening):
          // whoever is waiting on openWs() decides what happens next.
          const callerWaits = !settled && reconnectingRef.current;
          settle(null);
          if (callerWaits) return;
          if (evt.code === 1000) setStatus({ value: "disconnected" });
          else recoverRef.current(evt.code);
        };
      });
    },
    [kind, scheduleAudio, flushPlayback, startReveal, stopReveal, startListenRotation, stopListenRotation]
  );

  // ── Microphone ─────────────────────────────────────────────────────────────

  const setupMic = useCallback(async (_ws: WebSocket) => {
    if (micStartedRef.current) return;
    micStartedRef.current = openMicStream((data: string) => {
      if (isMutedRef.current) { micLevelRef.current = 0; return; }
      // HALF-DUPLEX GATE — drop mic frames while the coach is audibly speaking.
      // Without AEC the mic hears the speaker, Gemini's VAD reads that as the
      // user talking, and the coach interrupts and restarts itself forever.
      // Cost: no barge-in on mobile (you can't cut the coach off mid-sentence).
      // Set HALF_DUPLEX_TAIL_MS = 0 / remove this block to restore barge-in.
      if (Date.now() < coachAudibleUntilRef.current) { micLevelRef.current = 0; return; }
      const { rms, ms } = measureFrame(data);
      micLevelRef.current = meterLevel(rms);
      if (voiceGateRef.current.push(rms, ms)) lastVoiceAtRef.current = Date.now();

      const target = wsTargetRef.current;
      if (!target || target.readyState !== WebSocket.OPEN) return;
      target.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data,
              mimeType: "audio/pcm;rate=16000",
            },
          },
        })
      );
    });
  }, []);

  const retargetMic = useCallback((ws: WebSocket) => {
    wsTargetRef.current = ws;
  }, []);

  // ── Silent recovery after unexpected drop ──────────────────────────────────

  const reconnect = useCallback(async () => {
    if (destroyedRef.current) return;
    reconnectAttemptsRef.current += 1;
    reconnectingRef.current = true;
    // openWs clears the transcript buffer — bank what was heard before the drop.
    const heard = normalizeTranscript(currentUserTranscriptRef.current);
    if (heard) {
      setMessages((prev) => [
        ...prev,
        { type: "user_message", message: { role: "user", content: heard } },
      ]);
    }
    const ws = await openWs(lastSystemPromptRef.current, lastOptionsRef.current);
    reconnectingRef.current = false;
    if (destroyedRef.current) return;
    if (!ws) { if (!socketAlive(wsRef.current)) recoverRef.current(); return; }
    if (micStartedRef.current) retargetMic(ws);
    else await setupMic(ws);
    if (pendingTextRef.current) {
      ws.send(JSON.stringify({ realtimeInput: { text: pendingTextRef.current } }));
      pendingTextRef.current = null;
    }
  }, [openWs, retargetMic, setupMic]);

  const recover = useCallback((code?: number) => {
    if (refusedRef.current) { setStatus({ value: "disconnected" }); return; }
    // The pass itself may be the problem (expired, used up): try a fresh one.
    if (reconnectAttemptsRef.current >= 2) accessRef.current = null;
    if (reconnectAttemptsRef.current >= MAX_RECONNECTS) {
      console.warn(`[useGeminiLive] connection lost (code ${code ?? "none"}); out of retries`);
      setStatus({ value: "disconnected" });
      return;
    }
    const delay = Math.min(400 * 2 ** reconnectAttemptsRef.current, 4000);
    setStatus({ value: "connecting" });
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = setTimeout(() => reconnectRef.current(), delay);
  }, []);
  useEffect(() => { recoverRef.current = recover; }, [recover]);

  useEffect(() => {
    reconnectRef.current = reconnect;
  }, [reconnect]);

  // ── Public API ─────────────────────────────────────────────────────────────

  const connect = useCallback(
    async (systemPrompt: string, options: GeminiSessionOptions = {}) => {
      destroyedRef.current = false;
      reconnectAttemptsRef.current = 0;
      refusedRef.current = false;
      setRefusal(null);
      setStatus({ value: "connecting" });
      setMessages([]);
      scheduleEndRef.current = 0;

      const ws = await openWs(systemPrompt, options);
      // Retries are already running; if they all fail, the status turns
      // "disconnected" and the session shows its banner.
      if (!ws) return;
      await setupMic(ws);
    },
    [openWs, setupMic]
  );

  const disconnect = useCallback(() => {
    destroyedRef.current = true;
    openSeqRef.current += 1;
    stopListenRotation();
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectAttemptsRef.current = 0;

    if (micStartedRef.current) {
      closeMicStream();
      micStartedRef.current = false;
    }

    wsTargetRef.current = null;
    wsRef.current?.close();
    wsRef.current = null;

    if (playTimerRef.current) clearTimeout(playTimerRef.current);
    stopReveal();
    pendingTurnFlushRef.current = false;
    coachAudibleUntilRef.current = 0;
    audioTurnStartRef.current = 0;
    setLiveAssistantText("");
    try {
      queueRef.current?.clearBuffers();
      queueRef.current?.stop();
    } catch {
      // ignore
    }
    queueRef.current = null;
    try {
      void playCtxRef.current?.close();
    } catch {
      // ignore
    }
    playCtxRef.current = null;
    scheduleEndRef.current = 0;

    setStatus({ value: "disconnected" });
    setIsPlaying(false);
  }, [stopReveal, stopListenRotation]);

  /** Reconnect with a new system prompt (phase transitions). Mic stays open. */
  const updateSystemPrompt = useCallback(
    async (systemPrompt: string, options: GeminiSessionOptions = {}) => {
      if (destroyedRef.current) return;
      reconnectingRef.current = true;
      reconnectAttemptsRef.current = 0;
      pendingTextRef.current = null;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);

      wsRef.current?.close();
      wsRef.current = null;

      const ws = await openWs(systemPrompt, options);
      reconnectingRef.current = false;

      if (destroyedRef.current) return;
      if (!ws) { if (!socketAlive(wsRef.current)) recoverRef.current(); return; }
      retargetMic(ws);
    },
    [openWs, retargetMic]
  );

  /** One more round of reconnect attempts, after the automatic ones ran out. */
  const retryConnection = useCallback(() => {
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectAttemptsRef.current = 0;
    refusedRef.current = false;
    setRefusal(null);
    void reconnectRef.current();
  }, []);

  const sendText = useCallback((text: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) { pendingTextRef.current = text; return; }
    ws.send(JSON.stringify({ realtimeInput: { text } }));
  }, []);

  /**
   * Inject silent context (live camera reads). Uses clientContent with
   * turnComplete:false so the text lands in the model's context WITHOUT
   * triggering a spoken response — the coach adapts on its next natural turn.
   */
  const sendContext = useCallback((text: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: false,
        },
      })
    );
  }, []);

  /**
   * Hand over whatever the user has said that hasn't been flushed yet, and
   * clear the buffer. Phase transitions call this BEFORE reconnecting: openWs
   * resets the buffer, which used to drop the user's last words of a round —
   * and in a listen-only take (no model turns → no flushes) that is the whole
   * speech. The text is also appended to `messages` flagged `flushed`, so UIs
   * that render `messages` show it while the caller records it synchronously.
   */
  const takePendingUserTranscript = useCallback((): string => {
    const t = normalizeTranscript(currentUserTranscriptRef.current);
    currentUserTranscriptRef.current = "";
    setLastUserMessage(null);
    if (t) {
      setMessages((prev) => [
        ...prev,
        { type: "user_message", flushed: true, message: { role: "user", content: t } },
      ]);
    }
    return t;
  }, []);

  /**
   * End a listen-only try now and hand over the words. Closing the activity makes
   * Gemini send the tail of the transcript, which arrives a beat later, so we wait
   * until it stops growing (or gives up when nothing comes).
   */
  const finishListening = useCallback(async (): Promise<string> => {
    stopListenRotation();
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
    const began = Date.now();
    let size = currentUserTranscriptRef.current.length;
    let grewAt = began;
    while (Date.now() - began < FINISH_MAX_MS) {
      await new Promise((r) => setTimeout(r, 100));
      const n = currentUserTranscriptRef.current.length;
      if (n !== size) { size = n; grewAt = Date.now(); }
      if (size > 0 && Date.now() - grewAt >= FINISH_SETTLE_MS) break;
    }
    return takePendingUserTranscript();
  }, [stopListenRotation, takePendingUserTranscript]);

  const mute = useCallback(() => setIsMuted(true), []);
  const unmute = useCallback(() => setIsMuted(false), []);

  return {
    status,
    /** Set when the session limits turned us away; null for ordinary connection trouble. */
    refusal,
    messages,
    isMuted,
    isPlaying,
    lastUserMessage,
    liveAssistantText,
    micLevelRef,
    lastVoiceAtRef,
    connect,
    disconnect,
    updateSystemPrompt,
    retryConnection,
    sendText,
    sendContext,
    takePendingUserTranscript,
    finishListening,
    mute,
    unmute,
  };
}
