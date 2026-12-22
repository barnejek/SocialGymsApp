/**
 * Runs the 60-second rep on top of useGeminiLive: listen, one change, listen
 * again, an honest verdict. No camera, no scoring, no progress, nothing saved.
 * The screen only renders `stage` and the words.
 *
 * SHARED FILE — keep byte-identical with mobile/src/hooks/useQuickRep.ts
 * (enforced by `npm run check-drift`).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useGeminiLive } from "./useGeminiLive";
import {
  QUICK_COACH_TIMEOUT_MS,
  QUICK_KICKOFF,
  QUICK_LISTEN_PROMPT,
  quickFeedbackPrompt,
  quickVerdictPrompt,
  shouldEndTry,
  usableWords,
  type QuickStage,
} from "../lib/quickRep";
import type { Situation } from "../lib/share";

const CONNECT_TIMEOUT_MS = 12_000;

export function useQuickRep(situation: Situation) {
  const live = useGeminiLive("quick");
  const [stage, setStage] = useState<QuickStage>("ready");
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  /** Alex's one change, kept on screen during the second try. */
  const [advice, setAdvice] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<string | null>(null);

  // Everything async reads the current values through refs.
  const liveRef = useRef(live);
  useEffect(() => { liveRef.current = live; });
  const firstRef = useRef<string | null>(null);
  /** Bumped on every start and stop, so a late answer from an old run is ignored. */
  const runRef = useRef(0);
  /** Alex was asked to speak; messages after this index are the answer. */
  const askedRef = useRef<{ from: number; since: number; what: "advice" | "verdict" } | null>(null);
  const finishingRef = useRef(false);

  const hangUp = useCallback((next?: QuickStage) => {
    runRef.current += 1;
    askedRef.current = null;
    finishingRef.current = false;
    liveRef.current.disconnect();
    if (next) setStage(next);
  }, []);
  useEffect(() => () => hangUp(), [hangUp]);

  /** Opens the microphone and starts a try. Call from a tap, after permission. */
  const listen = useCallback(async (which: "try1" | "try2") => {
    const run = ++runRef.current;
    finishingRef.current = false;
    askedRef.current = null;
    setStage("connecting");
    liveRef.current.unmute();
    await liveRef.current.connect(QUICK_LISTEN_PROMPT, { listenOnly: true });
    // connect() may come back while retries are still running.
    const since = Date.now();
    while (run === runRef.current && liveRef.current.status.value !== "connected") {
      if (Date.now() - since > CONNECT_TIMEOUT_MS || liveRef.current.status.value === "disconnected") {
        hangUp("failed");
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (run === runRef.current) setStage(which);
  }, [hangUp]);

  const begin = useCallback(() => {
    firstRef.current = null;
    setFirst(null);
    setSecond(null);
    setAdvice(null);
    setVerdict(null);
    return listen("try1");
  }, [listen]);

  /** After silence or a lost connection: back to the try that was interrupted. */
  const retry = useCallback(
    () => (firstRef.current && advice ? listen("try2") : begin()),
    [advice, begin, listen],
  );

  const ask = useCallback(async (prompt: string, what: "advice" | "verdict") => {
    const run = runRef.current;
    await liveRef.current.updateSystemPrompt(prompt);
    if (run !== runRef.current) return;
    askedRef.current = { from: liveRef.current.messages.length, since: Date.now(), what };
    liveRef.current.sendText(QUICK_KICKOFF);
  }, []);

  /** Close the current try: they paused, ran out of time, or tapped Done. */
  const finish = useCallback(async () => {
    if (finishingRef.current || (stage !== "try1" && stage !== "try2")) return;
    finishingRef.current = true;
    const run = runRef.current;
    const isFirst = stage === "try1";
    liveRef.current.mute();
    setStage(isFirst ? "feedback" : "result");
    const words = usableWords(await liveRef.current.finishListening());
    if (run !== runRef.current) return;
    finishingRef.current = false;
    if (!words) { hangUp("unheard"); return; }
    if (isFirst) {
      firstRef.current = words;
      setFirst(words);
      await ask(quickFeedbackPrompt(situation, words), "advice");
    } else {
      setSecond(words);
      await ask(quickVerdictPrompt(situation, firstRef.current ?? "", words), "verdict");
    }
  }, [stage, situation, ask, hangUp]);

  // ── The clock of a try ─────────────────────────────────────────────────────
  useEffect(() => {
    if (stage !== "try1" && stage !== "try2") return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      if (shouldEndTry({ now: Date.now(), startedAt, lastVoiceAt: liveRef.current.lastVoiceAtRef.current })) void finish();
    }, 100);
    return () => clearInterval(id);
  }, [stage, finish]);

  // ── Alex has finished a turn ───────────────────────────────────────────────
  useEffect(() => {
    const asked = askedRef.current;
    if (!asked) return;
    const said = live.messages.slice(asked.from).find((m) => m.type === "assistant_message")?.message.content;
    if (!said) return;
    askedRef.current = null;
    if (asked.what === "verdict") {
      setVerdict(said);
      liveRef.current.disconnect();
      return;
    }
    setAdvice(said);
    const run = runRef.current;
    void (async () => {
      await liveRef.current.updateSystemPrompt(QUICK_LISTEN_PROMPT, { listenOnly: true });
      if (run !== runRef.current) return;
      liveRef.current.unmute();
      setStage("try2");
    })();
  }, [live.messages]);

  // ── Alex never started talking, or the line is gone ────────────────────────
  const speaking = live.isPlaying || live.liveAssistantText !== "";
  useEffect(() => {
    if (stage !== "feedback" && stage !== "result") return;
    const id = setInterval(() => {
      const asked = askedRef.current;
      if (!asked || speaking || Date.now() - asked.since < QUICK_COACH_TIMEOUT_MS) return;
      // The two tries still stand without a verdict, so the result stays up.
      hangUp(asked.what === "advice" ? "failed" : undefined);
    }, 500);
    return () => clearInterval(id);
  }, [stage, speaking, hangUp]);
  useEffect(() => {
    if (live.status.value === "disconnected" && (stage === "try1" || stage === "try2" || stage === "feedback")) {
      hangUp("failed");
    }
  }, [live.status.value, stage, hangUp]);

  return {
    stage, first, second, advice, verdict,
    /** Why we were turned away, when it was the session limits. */
    refusal: live.refusal,
    /** What Alex is saying right now, in step with the voice. */
    caption: live.liveAssistantText,
    micLevelRef: live.micLevelRef,
    begin, retry, finish,
    stop: hangUp,
  };
}
