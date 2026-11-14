import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Animated } from 'react-native';
import { Image } from 'expo-image';
import { Mic, MicOff, PhoneOff, ArrowRight, Check, CheckCircle2 } from 'lucide-react-native';
import type { CameraView } from 'expo-camera';
import { EmotionPanel } from './EmotionPanel';
import type { SessionResult } from './Results';
import type { FaceTrackerBridgeHandle } from '../FaceTrackerBridge';
import { useFaceCapture } from '../../hooks/useFaceCapture';
import { useGeminiLive } from '../../hooks/useGeminiLive';
import { useSessionTimer } from '../../hooks/useSessionTimer';
import {
  NEUTRAL_METRICS,
  averageMetrics,
  describeCameraRead,
  metricsToPresence,
  type EmotionMetrics,
  type PresenceRead,
} from '../../lib/emotion';
import { scoreConversation, type ChatMessage, type ScoreResult } from '../../lib/chat';
import { trinityPrompt, type PhaseContext, type RetrievedContext } from '../../lib/trinity';
import { useAuth } from '../../components/AuthProvider';
import { injectAutismGuardrails } from '../../lib/autism-guardrails';
import {
  FINAL_DEBRIEF_CAP_MS,
  KICKOFF_FEEDBACK,
  KICKOFF_FINAL,
  KICKOFF_REVERSAL,
  KICKOFF_WRAP_EARLY,
  detectGoldenRule,
  extractGoldenRule,
} from '../../lib/phaseMachine';
import {
  PHASE_ORDER,
  TRINITY_PHASES,
  type TrinityPhase,
  type LessonLength,
} from '../../lib/phases';
import {
  TAKE_TAIL_GRACE_MS,
  chunkTranscript,
  computeTakeStats,
  describeSpeechForGrader,
  isListenOnlyPhase,
  isSpeechTopic,
  normalizeTranscript,
  sessionAdvanceOnCap,
  sessionAdvanceOnTimerEnd,
  sessionAdvanceOnTranscript,
  sessionCapMs,
  sessionIsTimedPhase,
  sessionPhaseCopy,
  sessionPhaseDurationSec,
  speechPhaseTurn,
  type SpeechTakeStats,
} from '../../lib/speech';
import { fetchGroundedTechnique } from '../../lib/rag';
import { applyDifficulty, type DifficultyLevel, type Topic } from '../../lib/topics';
import { COLORS } from '../../constants/colors';

// No dummy fallback: a missing key must be visible, not silently produce a
// dead WebSocket.
const GEMINI_API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY ?? '';

const FALLBACK_SCORE: ScoreResult = {
  attempt1: { engagement: 0, comfort: 0, openness: 0 },
  attempt2: { engagement: 0, comfort: 0, openness: 0 },
  coachRead: "We couldn't score this session automatically. Your practice still counts — try again when you're back online.",
  didWell: 'You showed up and ran the full circuit.',
  tryNext: 'Run another session when scoring is available so you can see the before/after lift.',
  improvement: 'Scoring was unavailable for this session.',
};

interface Props {
  topic: Topic;
  lessonLength: LessonLength;
  active: boolean;
  cameraGranted: boolean;
  onComplete: (r: SessionResult) => void;
  /** Gamification persona-hardening: appended to every phase system prompt. */
  difficulty?: DifficultyLevel;
  /**
   * Gym sessions skip the in-component score-conversation call — the parent
   * sends both attempts to complete-session, which grades once AND applies
   * rewards server-side (avoids double-grading the same transcripts).
   */
  skipScoring?: boolean;
}

const SPEAKER_META: Record<string, { name: string; color: string }> = {
  coach: { name: 'Coach', color: COLORS.mutedForeground },
  partner: { name: 'Jordan', color: COLORS.openness },
  self: { name: 'Coach · as Alex', color: COLORS.mutedForeground },
  you: { name: 'You', color: COLORS.primary },
};

export const TrinityCoachSession = ({
  topic,
  lessonLength,
  active,
  cameraGranted,
  onComplete,
  difficulty = 'base',
  skipScoring = false,
}: Props) => {
  const { user } = useAuth();
  const gemini = useGeminiLive(GEMINI_API_KEY);

  const [phase, setPhase] = useState<TrinityPhase>('phase-1-setup');
  const phaseRef = useRef(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  const [faceMetrics, setFaceMetrics] = useState<EmotionMetrics | null>(null);
  const fused = faceMetrics ?? NEUTRAL_METRICS;
  const fusedRef = useRef(fused);
  useEffect(() => { fusedRef.current = fused; }, [fused]);

  // Every face frame is banked under the phase it was captured in, so the
  // coach's feedback, the grader, and the results screen work from what
  // actually happened during each attempt — not a single last-frame snapshot.
  const samplesByPhaseRef = useRef<Partial<Record<TrinityPhase, EmotionMetrics[]>>>({});

  const [cameraReady, setCameraReady] = useState(false);
  const [sessionComplete, setSessionComplete] = useState(false);
  const [pendingResult, setPendingResult] = useState<SessionResult | null>(null);
  // Engine misconfiguration / connection failure — surfaced in the UI instead
  // of dying silently in the console (the web app uses a toast for this).
  const [engineError, setEngineError] = useState<string | null>(null);

  const cameraRef = useRef<CameraView | null>(null);
  const bridgeRef = useRef<FaceTrackerBridgeHandle | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  const scenarioRef = useRef('');
  const attempt1Ref = useRef<ChatMessage[]>([]);
  const attempt2Ref = useRef<ChatMessage[]>([]);
  // Corpus A retrieval — populated on Phase 2→3, reused for Phase 4 modeling + Phase 6 homework.
  const retrievedRef = useRef<RetrievedContext | undefined>(undefined);
  const pendingAdvanceRef = useRef<{ next: TrinityPhase; kickoff?: string } | null>(null);
  const advanceGuardRef = useRef<Partial<Record<TrinityPhase, boolean>>>({});

  const topicRef = useRef(topic);
  useEffect(() => { topicRef.current = topic; }, [topic]);
  const difficultyRef = useRef(difficulty);
  useEffect(() => { difficultyRef.current = difficulty; }, [difficulty]);
  const faceMetricsRef = useRef(faceMetrics);
  useEffect(() => { faceMetricsRef.current = faceMetrics; }, [faceMetrics]);

  const handleFaceMetrics = useCallback((m: EmotionMetrics) => {
    setFaceMetrics(m);
    (samplesByPhaseRef.current[phaseRef.current] ??= []).push(m);
  }, []);

  useFaceCapture({
    cameraRef,
    bridgeRef,
    gated: true,
    enabled: active,
    cameraReady,
    intervalMs: 3000,
    onMetrics: handleFaceMetrics,
  });

  // ── Presence aggregation helpers (refs only — safe with empty deps) ────────
  const attemptSamples = useCallback(
    (p: TrinityPhase) => samplesByPhaseRef.current[p] ?? [],
    [],
  );
  /** Per-attempt camera presence; null when no frames were captured. */
  const presenceFor = useCallback(
    (p: TrinityPhase): PresenceRead | null => {
      const avg = averageMetrics(attemptSamples(p));
      return avg ? metricsToPresence(avg) : null;
    },
    [attemptSamples],
  );
  /** Whole-session presence for the grader: both attempts averaged. */
  const sessionPresence = useCallback((): PresenceRead => {
    const all = [
      ...attemptSamples('phase-2-convo-1'),
      ...attemptSamples('phase-5-convo-2'),
    ];
    return metricsToPresence(averageMetrics(all) ?? fusedRef.current);
  }, [attemptSamples]);

  const buildCtx = useCallback((): PhaseContext => {
    const f = fusedRef.current;
    return {
      topic: topicRef.current,
      scenarioFromCoach: scenarioRef.current,
      emotion: {
        confidence: f.confidence,
        anxiety: f.anxiety,
        engagement: f.engagement,
        smiling: f.smiling,
        faceTop: faceMetricsRef.current?.primaryEmotion,
        voiceTop: undefined,
      },
      retrieved: retrievedRef.current,
    };
  }, []);

  const withGuardrails = useCallback(
    (prompt: string) => (user ? injectAutismGuardrails(prompt, user) : prompt),
    [user],
  );

  const geminiRef = useRef(gemini);
  useEffect(() => { geminiRef.current = gemini; }, [gemini]);

  // ── Speech Lab takes (monologue; the coach is a silent listener) ───────────
  const speechMode = isSpeechTopic(topic);
  const copy = sessionPhaseCopy(topic);
  const takeStartRef = useRef<Partial<Record<TrinityPhase, number>>>({});
  const takeFirstWordRef = useRef<Partial<Record<TrinityPhase, number>>>({});
  const takeEndRef = useRef<Partial<Record<TrinityPhase, number>>>({});
  const takeEndingRef = useRef<Partial<Record<TrinityPhase, boolean>>>({});
  const takeTextRef = useRef<{ take1: string; take2: string }>({ take1: '', take2: '' });
  const takeStatsRef = useRef<{ take1: SpeechTakeStats | null; take2: SpeechTakeStats | null }>({
    take1: null,
    take2: null,
  });
  /** True once the listen-only socket is open — the floor is really the user's. */
  const [listenReady, setListenReady] = useState(false);
  const [takeEnding, setTakeEnding] = useState(false);

  // ── Transcript bookkeeping ─────────────────────────────────────────────────
  const recordUser = useCallback((cur: TrinityPhase, text: string) => {
    if (cur === 'phase-2-convo-1') attempt1Ref.current.push({ role: 'user', content: text });
    else if (cur === 'phase-5-convo-2') attempt2Ref.current.push({ role: 'user', content: text });
  }, []);

  /**
   * Leave a round cleanly. Banks whatever the user said that Gemini hasn't
   * flushed yet (the reconnect would drop it), and for a Speech Lab take turns
   * the raw transcript into grader-sized chunks + measured delivery stats.
   */
  const closeRound = useCallback(
    (leaving: TrinityPhase) => {
      const tail = geminiRef.current.takePendingUserTranscript();
      if (tail) recordUser(leaving, tail);
      if (!isListenOnlyPhase(topicRef.current, leaving)) return;

      const first = leaving === 'phase-2-convo-1';
      const ref = first ? attempt1Ref : attempt2Ref;
      const text = normalizeTranscript(
        ref.current.filter((m) => m.role === 'user').map((m) => m.content).join(' '),
      );
      const end = takeEndRef.current[leaving] ?? Date.now();
      const start = takeFirstWordRef.current[leaving] ?? takeStartRef.current[leaving] ?? end;
      const stats = text ? computeTakeStats(text, (end - start) / 1000) : null;
      ref.current = chunkTranscript(text);
      if (first) {
        takeTextRef.current.take1 = text;
        takeStatsRef.current.take1 = stats;
      } else {
        takeTextRef.current.take2 = text;
        takeStatsRef.current.take2 = stats;
      }
    },
    [recordUser],
  );

  /** What the grader is told the scenario was. */
  const graderScenario = useCallback(
    () =>
      isSpeechTopic(topicRef.current)
        ? describeSpeechForGrader(topicRef.current, takeStatsRef.current.take1, takeStatsRef.current.take2)
        : scenarioRef.current,
    [],
  );

  const advanceTo = useCallback(
    async (next: TrinityPhase, kickoffText?: string) => {
      closeRound(phaseRef.current);
      setListenReady(false);
      setPhase(next);
      if (next === 'scoring') return;
      const speech = isSpeechTopic(topicRef.current);
      const listenOnly = isListenOnlyPhase(topicRef.current, next);

      // RAG checkpoint: piggybacks on the ~1–2s reconnect already spent here.
      // (Technique cards are conversational — Speech Lab skips retrieval.)
      if (next === 'phase-3-feedback-1' && !speech) {
        const t = topicRef.current;
        try {
          retrievedRef.current = await fetchGroundedTechnique({
            topicId: t.id,
            subSkill: t.subSkill,
            attempt1: attempt1Ref.current,
            ageVariant: t.persona === 'b2b_autism_user' ? 'child' : 'adult',
            phase: next,
          });
        } catch (e) {
          console.warn('RAG retrieve failed — continuing without grounded technique', e);
          retrievedRef.current = undefined;
        }
      }

      const systemPrompt = applyDifficulty(
        withGuardrails(trinityPrompt(next, buildCtx())),
        difficultyRef.current,
      );
      await geminiRef.current.updateSystemPrompt(systemPrompt, { listenOnly });
      if (listenOnly) {
        takeStartRef.current[next] = Date.now();
        setListenReady(true);
      }

      const t1 = () =>
        attempt1Ref.current.map((m) => `${m.role === 'user' ? 'Me' : 'Coach'}: ${m.content}`).join('\n');
      const t2 = () =>
        attempt2Ref.current.map((m) => `${m.role === 'user' ? 'Me' : 'Coach'}: ${m.content}`).join('\n');

      // Averaged camera summaries ride along with the transcripts so the
      // coach's feedback is grounded in the whole attempt, not one frame.
      const read1 = describeCameraRead('the first attempt', attemptSamples('phase-2-convo-1'));
      const read2 = describeCameraRead('the second attempt', attemptSamples('phase-5-convo-2'));

      if (speech) {
        // Speech Lab: transcripts ride with the app-measured delivery stats.
        const turn = speechPhaseTurn(next, {
          topic: topicRef.current,
          take1: takeTextRef.current.take1,
          take2: takeTextRef.current.take2,
          stats1: takeStatsRef.current.take1,
          stats2: takeStatsRef.current.take2,
          cameraRead1: read1 ?? '',
          cameraRead2: read2 ?? '',
          kickoff: kickoffText,
        });
        if (turn) geminiRef.current.sendText(turn);
      } else if (next === 'phase-3-feedback-1') {
        geminiRef.current.sendText(
          `My first attempt transcript:\n${t1() || '(no transcript)'}${read1 ? `\n\n${read1}` : ''}\n\n${kickoffText ?? KICKOFF_FEEDBACK}`,
        );
      } else if (next === 'phase-4-reversal') {
        geminiRef.current.sendText(
          `For reference, here's how my first attempt went:\n${t1() || '(no transcript)'}\n\n${kickoffText ?? KICKOFF_REVERSAL}`,
        );
      } else if (next === 'phase-6-final') {
        geminiRef.current.sendText(
          `First attempt:\n${t1() || '(no transcript)'}\n\nSecond attempt:\n${t2() || '(no transcript)'}${read1 ? `\n\n${read1}` : ''}${read2 ? `\n${read2}` : ''}\n\n${kickoffText ?? KICKOFF_FINAL}`,
        );
      } else if (kickoffText) {
        setTimeout(() => geminiRef.current.sendText(kickoffText), 300);
      }
    },
    [buildCtx, withGuardrails, attemptSamples, closeRound],
  );

  const advanceToRef = useRef(advanceTo);
  useEffect(() => { advanceToRef.current = advanceTo; }, [advanceTo]);

  const queueOrAdvance = useCallback(
    (next: TrinityPhase, kickoff?: string) => {
      if (geminiRef.current.isPlaying) pendingAdvanceRef.current = { next, kickoff };
      else void advanceTo(next, kickoff);
    },
    [advanceTo],
  );

  useEffect(() => {
    if (gemini.isPlaying || !pendingAdvanceRef.current) return;
    const { next, kickoff } = pendingAdvanceRef.current;
    pendingAdvanceRef.current = null;
    void advanceTo(next, kickoff);
  }, [gemini.isPlaying, advanceTo]);

  // ── Live graded-exposure weave ─────────────────────────────────────────────
  // During the two user-performed rounds, feed the coach a fresh camera read
  // every ~20 s as SILENT context (no spoken reply is triggered), so the
  // counterpart can crank the stakes up or ease off mid-round — not just at
  // phase boundaries. Skipped when nothing meaningful moved (saves context).
  const lastWeaveRef = useRef<{ anxiety: number; engagement: number } | null>(null);
  useEffect(() => {
    // Speech Lab takes are listen-only — there is no counterpart to steer.
    if ((phase !== 'phase-2-convo-1' && phase !== 'phase-5-convo-2') || isSpeechTopic(topicRef.current)) {
      lastWeaveRef.current = null;
      return;
    }
    const id = setInterval(() => {
      // ≈ the last 18 s of frames (3 s cadence) — recent, but noise-averaged.
      const recent = averageMetrics(attemptSamples(phaseRef.current).slice(-6));
      if (!recent) return;
      const last = lastWeaveRef.current;
      if (
        last &&
        Math.abs(recent.anxiety - last.anxiety) < 10 &&
        Math.abs(recent.engagement - last.engagement) < 10
      ) {
        return;
      }
      lastWeaveRef.current = { anxiety: recent.anxiety, engagement: recent.engagement };
      const steer =
        recent.anxiety >= 60
          ? 'They read strained — ease the stakes a notch: warmer, more receptive, simpler.'
          : recent.anxiety <= 30
          ? 'They read comfortable — stretch them a notch: a mild objection, a follow-up question, slightly more challenge.'
          : 'Hold the current level of challenge.';
      geminiRef.current.sendContext(
        `[CAMERA READ — silent coaching signal, not spoken by the user; never acknowledge or mention it] Anxiety ${recent.anxiety}%, engagement ${recent.engagement}%, confidence ${recent.confidence}%. ${steer}`,
      );
    }, 20000);
    return () => clearInterval(id);
  }, [phase, attemptSamples]);

  const timed = sessionIsTimedPhase(topic, phase);
  const timerDuration = sessionPhaseDurationSec(topic, phase, lessonLength);

  /**
   * End a Speech Lab take (clock ran out, or the user tapped "Finish take").
   * Holds the socket open for a short grace so the trailing transcription of
   * the last sentence arrives before the reconnect.
   */
  const endTake = useCallback(() => {
    const p = phaseRef.current;
    if (!isListenOnlyPhase(topicRef.current, p) || takeEndingRef.current[p]) return;
    takeEndingRef.current[p] = true;
    takeEndRef.current[p] = Date.now();
    setTakeEnding(true);
    setTimeout(() => {
      setTakeEnding(false);
      if (phaseRef.current !== p) return; // session ended meanwhile
      const a = sessionAdvanceOnTimerEnd(topicRef.current, p);
      if (a) void advanceToRef.current(a.next, a.kickoff);
    }, TAKE_TAIL_GRACE_MS);
  }, []);

  const handleTimerEnd = useCallback(() => {
    if (isListenOnlyPhase(topicRef.current, phaseRef.current)) {
      endTake();
      return;
    }
    const a = sessionAdvanceOnTimerEnd(topicRef.current, phaseRef.current);
    if (a) queueOrAdvance(a.next, a.kickoff);
  }, [queueOrAdvance, endTake]);

  // Clock for the take's pace: stamp the first transcribed word (transcription
  // trails the voice by about a second).
  useEffect(() => {
    const p = phaseRef.current;
    if (!gemini.lastUserMessage || !isListenOnlyPhase(topicRef.current, p)) return;
    if (takeFirstWordRef.current[p] == null) takeFirstWordRef.current[p] = Date.now() - 1000;
  }, [gemini.lastUserMessage]);

  const timer = useSessionTimer(timerDuration, timed, handleTimerEnd);

  const startedRef = useRef(false);
  // Latest builders behind refs: `withGuardrails` changes identity whenever the
  // auth provider re-resolves `user`. With those functions in the deps array,
  // that re-run's CLEANUP called gemini.disconnect() while `startedRef` blocked
  // a reconnect — the coach died seconds after connecting. The effect must run
  // on `active` transitions only.
  const buildCtxRef = useRef(buildCtx);
  useEffect(() => { buildCtxRef.current = buildCtx; }, [buildCtx]);
  const withGuardrailsRef = useRef(withGuardrails);
  useEffect(() => { withGuardrailsRef.current = withGuardrails; }, [withGuardrails]);

  useEffect(() => {
    if (!active || startedRef.current) return;
    startedRef.current = true;

    if (!GEMINI_API_KEY) {
      setEngineError(
        'No Gemini API key configured — the live coach can’t connect. Set EXPO_PUBLIC_GEMINI_API_KEY in .env and restart.',
      );
      return;
    }

    (async () => {
      try {
        await geminiRef.current.connect(
          applyDifficulty(
            withGuardrailsRef.current(trinityPrompt('phase-1-setup', buildCtxRef.current())),
            difficultyRef.current,
          ),
        );
        setTimeout(() => geminiRef.current.sendText('Begin the setup now.'), 400);
      } catch (e) {
        console.error('Gemini Live connect failed', e);
        setEngineError('Couldn’t connect to your coach — check your network and API key, then try again.');
      }
    })();

    return () => {
      geminiRef.current.disconnect();
    };
  }, [active]);

  const finalizeRanRef = useRef(false);

  // Surface connection loss mid-session. openWs "succeeds" on an 800 ms
  // fallback even when the server later rejects the setup (bad key/model close
  // codes 1007/1008), so the connect() catch alone can't see those failures —
  // watch the status instead. Cleared automatically on silent recovery.
  useEffect(() => {
    const s = gemini.status.value;
    if (s === 'connected') {
      setEngineError(null);
    } else if (
      s === 'disconnected' &&
      startedRef.current &&
      !sessionComplete &&
      !finalizeRanRef.current &&
      phaseRef.current !== 'scoring'
    ) {
      setEngineError(
        'Lost the connection to your coach — check your network and API key. The session clock keeps running, but voice is down.',
      );
    }
  }, [gemini.status, sessionComplete]);
  const goldenRuleRef = useRef<string | null>(null);
  const earlyScoreRef = useRef<ScoreResult | null>(null);
  const earlyScoreStartedRef = useRef(false);

  useEffect(() => {
    if (phase !== 'phase-6-final') return;
    if (skipScoring) return; // the parent grades via complete-session instead
    if (earlyScoreStartedRef.current) return;
    earlyScoreStartedRef.current = true;

    void scoreConversation({
      topicLabel: topicRef.current.label,
      northStar: topicRef.current.northStar,
      scenario: graderScenario(),
      attempt1: attempt1Ref.current,
      attempt2: attempt2Ref.current,
      presence: sessionPresence(),
    }).then((result) => {
      earlyScoreRef.current = result;
    }).catch(() => {});
  }, [phase, skipScoring, sessionPresence, graderScenario]);

  const finalize = useCallback(async () => {
    if (finalizeRanRef.current) return;
    finalizeRanRef.current = true;
    closeRound(phaseRef.current); // bank the last words / close an unfinished take
    setPhase('scoring');

    // Use cached result if scoring already finished, otherwise await it now.
    // Gym sessions (skipScoring) leave scoring at the fallback; complete-session grades.
    let scoring: ScoreResult | null = earlyScoreRef.current;
    if (!scoring && !skipScoring) {
      try {
        scoring = await scoreConversation({
          topicLabel: topicRef.current.label,
          northStar: topicRef.current.northStar,
          scenario: graderScenario(),
          attempt1: attempt1Ref.current,
          attempt2: attempt2Ref.current,
          presence: sessionPresence(),
        });
      } catch {
        // toast handled inside helper
      }
    }

    geminiRef.current.disconnect();

    const result: SessionResult = {
      topicLabel: topicRef.current.label,
      topic: topicRef.current,
      scenario: isSpeechTopic(topicRef.current)
        ? topicRef.current.speech?.occasion ?? ''
        : scenarioRef.current,
      speech: isSpeechTopic(topicRef.current) ? { ...takeStatsRef.current } : null,
      attempt1: attempt1Ref.current,
      attempt2: attempt2Ref.current,
      scoring: scoring ?? FALLBACK_SCORE,
      presence: sessionPresence(),
      presenceByAttempt: {
        attempt1: presenceFor('phase-2-convo-1'),
        attempt2: presenceFor('phase-5-convo-2'),
      },
      goldenRule:
        goldenRuleRef.current ??
        'Practice one deliberate social rep this week — same scene, one clearer move.',
    };
    setPendingResult(result);
    setSessionComplete(true);
  }, [skipScoring, sessionPresence, presenceFor, closeRound, graderScenario]);

  const lastSeenRef = useRef(0);
  useEffect(() => {
    const msgs = gemini.messages;
    for (let i = lastSeenRef.current; i < msgs.length; i++) {
      const m = msgs[i];

      if (m.type === 'user_message') {
        const text = m.message.content;
        // `flushed` turns were already recorded synchronously by closeRound().
        if (!text || m.flushed) continue;
        recordUser(phaseRef.current, text);
      } else if (m.type === 'assistant_message') {
        const text = m.message.content;
        if (!text) continue;
        const cur = phaseRef.current;
        if (cur === 'phase-2-convo-1') attempt1Ref.current.push({ role: 'assistant', content: text });
        else if (cur === 'phase-5-convo-2') attempt2Ref.current.push({ role: 'assistant', content: text });

        if (cur === 'phase-1-setup') {
          scenarioRef.current = text;
        }

        const adv = sessionAdvanceOnTranscript(topicRef.current, cur, text);
        if (adv && !advanceGuardRef.current[cur]) {
          advanceGuardRef.current[cur] = true;
          if (geminiRef.current.isPlaying) {
            pendingAdvanceRef.current = { next: adv.next, kickoff: adv.kickoff };
          } else {
            void advanceToRef.current(adv.next, adv.kickoff);
          }
        }

        if (cur === 'phase-6-final' && detectGoldenRule(text)) {
          const rule = extractGoldenRule(text);
          if (rule) goldenRuleRef.current = rule;
          setTimeout(() => { void finalize(); }, 2000);
        }
      }
    }
    lastSeenRef.current = msgs.length;
  }, [gemini.messages, finalize, recordUser]);

  useEffect(() => {
    const capMs = sessionCapMs(topicRef.current, phase, lessonLength);
    if (capMs == null) return;
    const capped = phase;
    const id = setTimeout(() => {
      if (advanceGuardRef.current[capped]) return;
      const a = sessionAdvanceOnCap(topicRef.current, capped);
      if (!a) return;
      advanceGuardRef.current[capped] = true;
      if (geminiRef.current.isPlaying) {
        pendingAdvanceRef.current = { next: a.next, kickoff: a.kickoff };
      } else {
        void advanceToRef.current(a.next, a.kickoff);
      }
    }, capMs);
    return () => clearTimeout(id);
  }, [phase, lessonLength]);

  useEffect(() => {
    if (phase !== 'phase-6-final') return;
    const id = setTimeout(() => { void finalize(); }, FINAL_DEBRIEF_CAP_MS);
    return () => clearTimeout(id);
  }, [phase, finalize]);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
  }, []);

  const onEndEarly = () => {
    if (phase === 'phase-1-setup' || phase === 'phase-2-convo-1') {
      void finalize();
    } else if (phase === 'phase-6-final' || phase === 'scoring') {
      void finalize();
    } else {
      queueOrAdvance('phase-6-final', KICKOFF_WRAP_EARLY);
    }
  };

  if (!active) return null;

  const curOrder = PHASE_ORDER[phase];
  const coachSpeaking = gemini.isPlaying;
  // Speech Lab take in progress: the coach is silent, the transcript streams live.
  const inTake = speechMode && isListenOnlyPhase(topic, phase);
  const liveTakeText = inTake && gemini.lastUserMessage ? normalizeTranscript(gemini.lastUserMessage) : '';

  return (
    <View className="flex-1 bg-background pt-3 px-4">
      <View className="flex-row items-start mb-3">
        {TRINITY_PHASES.map((p) => {
          const isPast = PHASE_ORDER[p] < curOrder;
          const isActive = PHASE_ORDER[p] === curOrder;
          return (
            <View key={p} className="flex-1 mx-0.5">
              <View className={`h-1.5 w-full rounded-full mb-1 ${
                isPast ? 'bg-primary' : isActive ? 'bg-primary/60' : 'bg-muted'
              }`} />
              <Text
                numberOfLines={1}
                className={`text-[9px] font-medium text-center ${
                  isActive ? 'text-primary' : isPast ? 'text-muted-foreground' : 'text-muted-foreground/30'
                }`}
              >
                {copy.short[p]}
              </Text>
            </View>
          );
        })}
      </View>

      <View className="flex-row items-center justify-between rounded-2xl border border-border bg-surface px-4 py-3 mb-3">
        <View className="flex-row items-center flex-1">
          <View className="mr-3">
            <SpeakingRing active={coachSpeaking}>
              <Image
                source={require('../../../assets/images/alex-avatar.jpg')}
                style={{ width: 40, height: 40, borderRadius: 20 }}
                contentFit="cover"
              />
            </SpeakingRing>
          </View>
          <View className="flex-1">
            <Text className="text-sm font-semibold text-foreground">Trinity Coach</Text>
            <Text className="text-[11px] text-muted-foreground" numberOfLines={1}>{copy.label[phase]}</Text>
          </View>
        </View>
        <View className="flex-row items-center gap-2">
          {timed && (
            <View className="rounded-full border border-border bg-muted px-3 py-1">
              <Text className="text-sm font-semibold text-foreground">{timer.formatted}</Text>
            </View>
          )}
          {inTake && !sessionComplete && (
            <TouchableOpacity
              accessibilityLabel="Finish this take"
              onPress={endTake}
              disabled={takeEnding}
              className={`flex-row items-center rounded-full border border-primary/60 bg-primary/10 px-3 py-1.5 ${takeEnding ? 'opacity-50' : ''}`}
            >
              <Check size={13} color={COLORS.primary} />
              <Text className="text-xs font-semibold text-primary ml-1">Finish</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            accessibilityLabel={gemini.isMuted ? 'Unmute' : 'Mute'}
            onPress={() => (gemini.isMuted ? gemini.unmute() : gemini.mute())}
            className={`h-9 w-9 items-center justify-center rounded-full border ${
              gemini.isMuted ? 'border-destructive/60 bg-destructive/10' : 'border-engagement/60 bg-engagement/10'
            }`}
          >
            {gemini.isMuted ? <MicOff size={16} color={COLORS.destructive} /> : <Mic size={16} color={COLORS.engagement} />}
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityLabel="End session"
            onPress={onEndEarly}
            className="flex-row items-center rounded-full border border-border px-3 py-1.5"
          >
            <PhoneOff size={12} color={COLORS.mutedForeground} />
            <Text className="text-xs text-muted-foreground ml-1">End</Text>
          </TouchableOpacity>
        </View>
      </View>

      {sessionComplete && pendingResult ? (
        <View className="flex-1 items-center justify-center px-6 pb-6">
          <View className="h-20 w-20 rounded-full items-center justify-center bg-engagement/15 mb-6">
            <CheckCircle2 size={44} color={COLORS.engagement} />
          </View>
          <Text className="text-2xl font-bold text-foreground text-center">Session complete</Text>
          <Text className="text-sm text-muted-foreground text-center mt-2 mb-8 max-w-[300px] leading-relaxed">
            Nice work — you ran the full six-phase circuit. Here's how you did.
          </Text>
          <TouchableOpacity
            accessibilityLabel="See results"
            onPress={() => onComplete(pendingResult)}
            className="flex-row items-center justify-center bg-primary rounded-full py-4 w-full"
          >
            <Text className="text-primary-foreground font-bold text-base mr-2">See your results</Text>
            <ArrowRight size={18} color={COLORS.primaryForeground} />
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {engineError && (
            <View className="rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 mb-3">
              <Text className="text-sm leading-relaxed" style={{ color: COLORS.destructive }}>
                {engineError}
              </Text>
            </View>
          )}
          <View
            className="rounded-2xl border border-border bg-surface overflow-hidden mb-3"
            style={{ flex: 1, flexShrink: 1, minHeight: 0 }}
          >
            <ScrollView ref={scrollRef} className="flex-1 px-4 py-4" onContentSizeChange={scrollToEnd}>
              {gemini.messages.map((m, i) => {
                const speaker = m.speaker ?? (m.type === 'user_message' ? 'you' : 'coach');
                const isMine = speaker === 'you';
                const meta = SPEAKER_META[speaker] ?? SPEAKER_META.coach;
                const label = m.name ?? meta.name;
                return (
                  <View key={i} className={`mb-3 ${isMine ? 'items-end' : 'items-start'}`}>
                    <Text className="text-[10px] font-semibold mb-1 px-1" style={{ color: meta.color }}>{label}</Text>
                    <View className={`rounded-2xl px-4 py-2.5 max-w-[85%] ${
                      isMine ? 'bg-primary rounded-br-sm' : 'bg-surface-2 rounded-bl-sm'
                    }`}>
                      <Text className={`text-sm ${isMine ? 'text-primary-foreground' : 'text-foreground'}`}>
                        {m.message.content || '...'}
                      </Text>
                    </View>
                  </View>
                );
              })}
              {/* Coach's in-flight turn, streamed as it's spoken. Re-renders as
                  a normal bubble above once the turn completes. */}
              {gemini.liveAssistantText ? (
                <View className="mb-3 items-start">
                  <Text className="text-[10px] font-semibold mb-1 px-1" style={{ color: SPEAKER_META.coach.color }}>
                    {SPEAKER_META.coach.name}
                  </Text>
                  <View className="rounded-2xl rounded-bl-sm px-4 py-2.5 max-w-[85%] bg-surface-2 opacity-80">
                    <Text className="text-sm text-foreground">{gemini.liveAssistantText}</Text>
                  </View>
                </View>
              ) : null}
              {/* Speech Lab take: the user's words stream in as they speak. */}
              {liveTakeText ? (
                <View className="mb-3 items-end">
                  <Text className="text-[10px] font-semibold mb-1 px-1" style={{ color: SPEAKER_META.you.color }}>
                    {SPEAKER_META.you.name}
                  </Text>
                  <View className="rounded-2xl rounded-br-sm px-4 py-2.5 max-w-[85%] bg-primary opacity-90">
                    <Text className="text-sm text-primary-foreground">{liveTakeText}</Text>
                  </View>
                </View>
              ) : null}
              {inTake ? (
                <Text className="text-[11px] mb-4 px-1" style={{ color: COLORS.engagement }}>
                  {takeEnding
                    ? 'Wrapping up your take…'
                    : listenReady
                    ? 'Your coach is listening in silence — the floor is yours.'
                    : 'Opening the floor…'}
                </Text>
              ) : null}
            </ScrollView>
            <View className="border-t border-border bg-surface-2 px-4 py-2.5">
              <Text className="text-[11px] text-muted-foreground" numberOfLines={3}>{copy.hint[phase]}</Text>
            </View>
          </View>

          <View className="mb-2" style={{ zIndex: 10, elevation: 10 }}>
            <EmotionPanel
              active={active}
              cameraGranted={cameraGranted}
              metrics={fused}
              evi={gemini.status.value}
              phase={phase}
              cameraRef={cameraRef}
              bridgeRef={bridgeRef}
              onMetrics={setFaceMetrics}
              onCameraReady={() => setCameraReady(true)}
            />
          </View>
        </>
      )}
    </View>
  );
};

const SpeakingRing = ({ active, children }: { active: boolean; children: React.ReactNode }) => {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });

  return (
    <View className="items-center justify-center">
      {active && (
        <Animated.View
          style={{
            position: 'absolute',
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: COLORS.primary,
            transform: [{ scale }],
            opacity,
          }}
        />
      )}
      {children}
    </View>
  );
};
