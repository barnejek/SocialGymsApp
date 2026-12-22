import React, { useState, useEffect, useMemo, useRef } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { Camera } from 'expo-camera';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useAuth } from '../../components/AuthProvider';
import { useGamification } from '../../components/GamificationProvider';
import { completeSession, skillForTopic } from '../../lib/gamification';
import { hasUserSpeech } from '../../lib/phaseMachine';
import { childCameraAllowed } from '../../lib/childCamera';
import { scoreConversation } from '../../lib/chat';
import { situationBySlug, situationForTopic, type Situation } from '../../lib/share';
import { topicTag, track } from '../../lib/track';
import { Preflight } from '../../components/social-gyms/Preflight';
import { CUSTOM_SCENARIO_MIN_CHARS, ScenarioPicker } from '../../components/social-gyms/ScenarioPicker';
import { AutismScenarioPicker } from '../../components/social-gyms/AutismScenarioPicker';
import { EnterpriseScenarioPicker } from '../../components/social-gyms/EnterpriseScenarioPicker';
import { QuickRep } from '../../components/social-gyms/QuickRep';
import { Results, type SessionResult } from '../../components/social-gyms/Results';
import { GymSessionComplete } from '../../components/gym/GymSessionComplete';
import { ChildCelebration } from '../../components/gym/ChildCelebration';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  topics,
  difficultyForMastery,
  makeCustomTopic,
  type DifficultyLevel,
  type SpeechBrief,
  type TopicId,
} from '../../lib/topics';
import { DEFAULT_SPEECH_BRIEF, describeSpeechForGrader, isSpeechBriefReady, isSpeechTopic, makeSpeechTopic } from '../../lib/speech';
import { DEFAULT_LESSON_LENGTH, type LessonLength } from '../../lib/phases';
import { personaTheme } from '../../constants/themes';
import { TrinityCoachSession } from '../../components/social-gyms/TrinityCoachSession';

type Stage = "setup" | "quick" | "ready" | "session" | "results";

/** Gamification context for the session being played (which skill, at what difficulty). */
interface GymContext {
  skillId: string;
  difficulty: DifficultyLevel;
  levelAttempted: number;
}

const DIFFICULTY_NOTE: Record<DifficultyLevel, string | null> = {
  base: null,
  silver: 'Silver attempt: Alex gives you a little less to work with.',
  gold: 'Gold attempt: Alex starts out cold. Win him over.',
};

export default function Index() {
  const [stage, setStage] = useState<Stage>("setup");
  const [topicId, setTopicId] = useState<TopicId | null>(null);
  const [quick, setQuick] = useState<Situation | null>(null);
  const [customText, setCustomText] = useState('');
  const [wantCamera, setWantCamera] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  // Bumped to fully remount the session for every run.
  const [sessionKey, setSessionKey] = useState(0);
  /** Bumped when Back is pressed mid-session: the session asks before anything is lost. */
  const [exitRequest, setExitRequest] = useState(0);
  const [rescoring, setRescoring] = useState(false);
  // Speech Lab brief survives across sessions so the next section is one tap away.
  const [speechBrief, setSpeechBrief] = useState<SpeechBrief>(DEFAULT_SPEECH_BRIEF);
  const [lessonLength, setLessonLength] = useState<LessonLength>(DEFAULT_LESSON_LENGTH);
  const [result, setResult] = useState<SessionResult | null>(null);
  const { user } = useAuth();
  const { state, refresh } = useGamification();
  const navigation = useNavigation();
  const router = useRouter();

  // ── Gym launch (skill tree node → train with topic + difficulty preselected) ─
  const params = useLocalSearchParams<{
    skill?: string;
    topic?: string;
    difficulty?: string;
    level?: string;
    quick?: string;
  }>();

  const gymLaunch = useMemo<(GymContext & { topicId: TopicId }) | null>(() => {
    const skillId = typeof params.skill === 'string' ? params.skill : null;
    const topic = typeof params.topic === 'string' ? (params.topic as TopicId) : null;
    if (!skillId || !topic || !topics.some((t) => t.id === topic)) return null;
    const d = params.difficulty;
    const difficulty: DifficultyLevel = d === 'silver' || d === 'gold' ? d : 'base';
    const levelAttempted = Math.max(1, Math.min(3, Number(params.level) || 1));
    return { skillId, topicId: topic, difficulty, levelAttempted };
  }, [params.skill, params.topic, params.difficulty, params.level]);

  // Arriving from the dashboard or the skill tree: the choice is already made,
  // so go straight to the pre-session screen.
  useEffect(() => {
    if (!gymLaunch) return;
    setTopicId(gymLaunch.topicId);
    setStage('ready');
  }, [gymLaunch]);

  const startQuick = (s: Situation) => { setQuick(s); setStage('quick'); };
  // "Say one line" from the dashboard.
  const quickParam = typeof params.quick === 'string' ? params.quick : undefined;
  useEffect(() => {
    const s = situationBySlug(quickParam);
    if (!s) return;
    router.setParams({ quick: undefined } as never); // used once; Back goes to the picker
    startQuick(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickParam]);

  useEffect(() => {
    if (stage === 'ready') track('preflight', topicTag(topicId));
    if (stage === 'session') track('session_started', topicTag(topicId));
    if (stage === 'results') track('session_done', topicTag(topicId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  const clearGymParamsRef = useRef<() => void>(() => {});
  const clearGymParams = () => {
    if (gymLaunch) {
      router.setParams({
        skill: undefined,
        topic: undefined,
        difficulty: undefined,
        level: undefined,
      } as never);
    }
  };
  useEffect(() => { clearGymParamsRef.current = clearGymParams; });

  // Resolve the gamification context for the CURRENT selection: an explicit gym
  // launch wins; otherwise b2c picker topics map to their gym skill so ordinary
  // sessions still earn XP/streak/quests.
  const gymCtx = useMemo<GymContext | null>(() => {
    if (!topicId) return null;
    if (gymLaunch && gymLaunch.topicId === topicId) return gymLaunch;
    const mapped = skillForTopic(state, topicId);
    if (!mapped) return null;
    const { skill, mastery } = mapped;
    return {
      skillId: skill.id,
      difficulty: difficultyForMastery(mastery),
      levelAttempted: Math.min(3, mastery + 1),
    };
  }, [topicId, gymLaunch, state]);

  const isChild = user?.persona === 'b2b_autism_user';
  // b2c sessions with a mapped skill are graded once server-side via
  // complete-session; the child persona never sees numeric scores at all.
  const gamified = user?.persona === 'b2c_user' && gymCtx !== null;
  const skipScoring = gamified || isChild;

  // Hide the tab bar during session/results so the footer CTA isn't blocked.
  const theme = personaTheme(user?.persona);
  useEffect(() => {
    const tabNav = navigation.getParent();
    if (!tabNav) return;
    const tabBarStyle = {
      backgroundColor: theme.colors.surface,
      borderTopColor: theme.colors.border,
    };
    tabNav.setOptions({
      tabBarStyle: stage === 'setup' ? tabBarStyle : { display: 'none' },
    });
    return () => {
      tabNav.setOptions({ tabBarStyle });
    };
  }, [stage, navigation, theme]);

  const handleContinue = () => {
    if (!topicId) return;
    if (topicId === 'speech' && !isSpeechBriefReady(speechBrief)) return;
    if (topicId === 'custom' && customText.trim().length < CUSTOM_SCENARIO_MIN_CHARS) return;
    setStage('ready');
  };

  const pick = (id: TopicId) => {
    setTopicId(id);
    setStage('ready');
  };

  const startSession = ({ camera }: { camera: boolean }) => {
    setCameraOn(camera);
    setResult(null);
    setExitRequest(0);
    setSessionKey((k) => k + 1);
    setStage('session');
  };

  // The child flow has no extra screen to read: the microphone is asked for on
  // "Start Game!", with the carer holding the phone. The camera is only used if
  // a carer turned it on in the carer portal, and is never asked for here.
  const startChildSession = async () => {
    const mic = await requestRecordingPermissionsAsync().catch(() => null);
    if (!mic?.granted) { setStage('ready'); return; } // explains how to turn it on
    const cam = (await childCameraAllowed()) ? await Camera.getCameraPermissionsAsync().catch(() => null) : null;
    startSession({ camera: cam?.granted === true });
  };

  // Speech Lab topics are built from the picker brief; everything else is a
  // catalog topic. Memoized so the session doesn't see a new object per render.
  const sessionTopic = useMemo(
    () =>
      topicId === 'speech'
        ? makeSpeechTopic(speechBrief)
        : topicId === 'custom'
        ? makeCustomTopic(customText)
        : topics.find((t) => t.id === topicId) ?? null,
    [topicId, speechBrief, customText],
  );

  const retryScore = async () => {
    if (!result) return;
    setRescoring(true);
    const scoring = await scoreConversation({
      topicLabel: result.topic.label,
      northStar: result.topic.northStar,
      scenario: isSpeechTopic(result.topic)
        ? describeSpeechForGrader(result.topic, result.speech?.take1 ?? null, result.speech?.take2 ?? null)
        : result.scenario,
      attempt1: result.attempt1,
      attempt2: result.attempt2,
      presence: result.presence,
    });
    if (scoring) setResult({ ...result, scoring });
    setRescoring(false);
  };

  const backToSetup = () => {
    setResult(null);
    // A speech keeps its brief so the next section is one tap away.
    if (topicId !== 'speech') { setTopicId(null); setCustomText(''); }
    clearGymParams();
    setStage('setup');
  };

  // Kill the session when the user navigates away (tab switch, deep link,
  // hardware back to another screen). Tab screens stay MOUNTED in expo-router,
  // so without this the old conversation was still sitting in `stage:
  // 'session'` when you came back to start a different one. Resetting to
  // 'setup' unmounts TrinityCoachSession, whose cleanup disconnects Gemini and
  // stops the mic/camera loops.
  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      setStage('setup');
      setResult(null);
      // Via ref — the listener registers once, and a directly captured
      // clearGymParams would be a stale first-render closure (gymLaunch null).
      clearGymParamsRef.current();
    });
    return unsubscribe;
  }, [navigation]);

  useEffect(() => {
    const backAction = () => {
      if (stage === 'setup') return false; // Let router handle going back to Home
      if (stage === 'ready' || stage === 'quick') backToSetup();
      else if (stage === 'session' && !isChild) setExitRequest((n) => n + 1);
      else { setResult(null); setStage('ready'); }
      return true;
    };
    const backHandler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => backHandler.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, topicId, gymLaunch, isChild]);

  const handleComplete = (r: SessionResult) => {
    setResult(r);
    setStage('results');

    // Autism persona: the reward machinery records silently for the carer
    // portal — the child only ever sees the star screen.
    if (isChild && gymCtx && (hasUserSpeech(r.attempt1) || hasUserSpeech(r.attempt2))) {
      completeSession({
        skillId: gymCtx.skillId,
        levelAttempted: gymCtx.levelAttempted,
        topicLabel: r.topic.label,
        northStar: r.topic.northStar,
        scenario: r.scenario,
        attempt1: r.attempt1,
        attempt2: r.attempt2,
        presence: r.presence,
      })
        .then(() => void refresh())
        .catch(() => {});
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      {/* ── Setup: scrollable picker ──────────────────────────────────────── */}
      {stage === "setup" && (
        <ScrollView className="flex-1" keyboardShouldPersistTaps="handled">
          <View className="flex-1 pt-2">
            {user?.persona === 'b2c_user' && (
              <ScenarioPicker
                selected={topicId}
                onSelect={setTopicId}
                customText={customText}
                onCustomTextChange={setCustomText}
                speechBrief={speechBrief}
                onSpeechBriefChange={setSpeechBrief}
                onContinue={handleContinue}
                onPick={pick}
                onQuick={startQuick}
                onOpenDating={() => router.push('/(tabs)/skills')}
              />
            )}
            {user?.persona === 'b2b_autism_user' && (
              <AutismScenarioPicker
                selected={topicId}
                onSelect={setTopicId}
                onContinue={() => { void startChildSession(); }}
              />
            )}
            {user?.persona === 'b2b_educator' && (
              <EnterpriseScenarioPicker
                selected={topicId}
                onSelect={setTopicId}
                onContinue={handleContinue}
              />
            )}
          </View>
        </ScrollView>
      )}

      {stage === 'quick' && quick && (
        <QuickRep key={quick.slug} situation={quick} onFull={() => pick(quick.topicId)} onOther={backToSetup} />
      )}

      {stage === 'ready' && sessionTopic && (
        <Preflight
          title={situationForTopic(sessionTopic.id)?.title ?? sessionTopic.label}
          focus={topicId === 'custom' || isChild ? undefined : sessionTopic.subSkill}
          note={gamified && gymCtx ? DIFFICULTY_NOTE[gymCtx.difficulty] : null}
          showLength={!isSpeechTopic(sessionTopic) && !isChild}
          length={lessonLength}
          onLengthChange={setLessonLength}
          showCamera={!isChild}
          camera={!isChild && wantCamera}
          onCameraChange={setWantCamera}
          onReady={isChild ? () => { void startChildSession(); } : startSession}
          onBack={backToSetup}
        />
      )}

      {/* ── Session: fixed full-height, NOT inside a ScrollView so the progress
           bar + avatar header stay pinned and the transcript scrolls internally. */}
      {stage === "session" && sessionTopic && (
        <View className="flex-1">
          <TrinityCoachSession
            key={sessionKey}
            topic={sessionTopic}
            lessonLength={lessonLength}
            active={stage === "session"}
            cameraGranted={cameraOn}
            difficulty={gamified ? gymCtx!.difficulty : 'base'}
            skipScoring={skipScoring}
            onComplete={handleComplete}
            onRestart={() => { setExitRequest(0); setSessionKey((k) => k + 1); }}
            onLeave={() => { track('session_left', topicTag(topicId)); setStage('ready'); }}
            exitRequest={exitRequest}
          />
        </View>
      )}

      {/* ── Results (persona-aware) ───────────────────────────────────────── */}
      {stage === "results" && result && isChild && (
        <ChildCelebration
          onDone={() => {
            backToSetup();
            router.push('/(tabs)/autism-home');
          }}
        />
      )}

      {stage === "results" && result && !isChild && gamified && (
        <GymSessionComplete
          result={result}
          skillId={gymCtx!.skillId}
          levelAttempted={gymCtx!.levelAttempted}
          onTrainAgain={() => {
            setResult(null);
            setStage('ready');
          }}
          onTryAnother={backToSetup}
        />
      )}

      {stage === "results" && result && !isChild && !gamified && (
        <Results
          result={result}
          onRepeat={() => { setResult(null); setStage('ready'); }}
          onTryAnother={backToSetup}
          onRetryScore={result.scoring ? undefined : () => { void retryScore(); }}
          retrying={rescoring}
        />
      )}
    </SafeAreaView>
  );
}
