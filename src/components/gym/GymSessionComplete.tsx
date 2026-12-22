import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { RewardSequence } from './RewardSequence';
import { Results, type SessionResult } from '../social-gyms/Results';
import { useGamification } from '../GamificationProvider';
import { completeSession, type CompleteSessionResult } from '../../lib/gamification';
import { hasUserSpeech } from '../../lib/phaseMachine';
import { COLORS } from '../../constants/colors';

// ---------------------------------------------------------------------------
// End-of-session flow for gamified sessions: sends both attempts to the
// complete-session edge function (which grades AND applies all rewards
// server-side), plays the staged RewardSequence, then lands on the debrief.
// Mirror of the web GymSessionComplete.
// ---------------------------------------------------------------------------

interface Props {
  result: SessionResult;
  skillId: string;
  levelAttempted: number;
  onTrainAgain: () => void;
  onTryAnother: () => void;
}

type Phase = 'scoring' | 'sequence' | 'debrief' | 'error';

export const GymSessionComplete = ({ result, skillId, levelAttempted, onTrainAgain, onTryAnother }: Props) => {
  const { state, refresh } = useGamification();
  const spoke = hasUserSpeech(result.attempt1) || hasUserSpeech(result.attempt2);
  // Silence earns nothing: go straight to the "we didn't hear you" screen.
  const [phase, setPhase] = useState<Phase>(spoke ? 'scoring' : 'debrief');
  const [retrying, setRetrying] = useState(false);
  const [outcome, setOutcome] = useState<CompleteSessionResult | null>(null);
  const startedRef = useRef(false);

  const submit = useCallback(async () => {
    try {
      const r = await completeSession({
        skillId,
        levelAttempted,
        topicLabel: result.topic.label,
        northStar: result.topic.northStar,
        scenario: result.scenario,
        attempt1: result.attempt1,
        attempt2: result.attempt2,
        presence: result.presence,
      });
      setOutcome(r);
      setPhase('sequence');
      void refresh(); // HUD / quests / tree update behind the overlay
    } catch (e) {
      console.warn('complete-session failed', e);
      setPhase('error');
    }
  }, [skillId, levelAttempted, result, refresh]);

  useEffect(() => {
    if (startedRef.current || !spoke) return;
    startedRef.current = true;
    void submit();
  }, [submit, spoke]);

  const retry = async () => {
    setRetrying(true);
    await submit();
    setRetrying(false);
  };

  if (phase === 'scoring') {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <ActivityIndicator size="large" color={COLORS.primary} accessibilityLabel="Scoring your session" />
        <Text className="mt-6 text-sm text-muted-foreground">Alex is going over both tries…</Text>
      </View>
    );
  }

  const scored: SessionResult = outcome
    ? {
        ...result,
        scoring: {
          attempt1: outcome.rewards.scores.attempt1,
          attempt2: outcome.rewards.scores.attempt2,
          ...outcome.feedback,
        },
      }
    : result;

  return (
    <View className="flex-1">
      <Results
        result={scored}
        onRepeat={onTrainAgain}
        onTryAnother={onTryAnother}
        onRetryScore={phase === 'error' ? () => { void retry(); } : undefined}
        retrying={retrying}
      />
      {phase === 'sequence' && outcome && (
        <RewardSequence
          rewards={outcome.rewards}
          questDefs={state?.quests ?? []}
          achievementDefs={state?.achievements ?? []}
          onDone={() => setPhase('debrief')}
        />
      )}
    </View>
  );
};
