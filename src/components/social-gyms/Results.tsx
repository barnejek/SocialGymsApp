import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Share, TouchableOpacity, Animated } from 'react-native';
import { ChevronDown, ChevronUp, Minus, Share2, TrendingDown, TrendingUp } from 'lucide-react-native';
import type { ChatMessage, ScoreResult } from '../../lib/chat';
import type { PresenceRead } from '../../lib/emotion';
import type { Topic } from '../../lib/topics';
import { SPEECH_DIMENSION_LABELS, formatClock, paceVerdict, type SpeechTakeStats } from '../../lib/speech';
import { hasUserSpeech } from '../../lib/phaseMachine';
import { beforeAfter, nextStep } from '../../lib/recap';
import { buildShare, situationForTopic } from '../../lib/share';
import { WEB_URL } from '../../lib/webUrl';
import { COLORS } from '../../constants/colors';

export interface SessionResult {
  topicLabel: string;
  topic: Topic;
  /** The concrete scenario the coach invented in Phase 1. */
  scenario: string;
  attempt1: ChatMessage[];
  attempt2: ChatMessage[];
  /** Null when grading failed or was skipped — never a stand-in score. */
  scoring: ScoreResult | null;
  /** Both attempts averaged. Undefined without a camera. */
  presence?: PresenceRead;
  /** Camera presence averaged per attempt — null when the camera was off. */
  presenceByAttempt?: { attempt1: PresenceRead | null; attempt2: PresenceRead | null };
  /** The coach's take-home line. Null when the debrief never got there. */
  goldenRule: string | null;
  /** The homework Alex set in the debrief, or null if it never got there. */
  homework: string | null;
  /** Speech Lab only: measured delivery stats per take (pace, fillers, time). */
  speech?: { take1: SpeechTakeStats | null; take2: SpeechTakeStats | null } | null;
}

interface Props {
  result: SessionResult;
  /** Same situation again. */
  onRepeat: () => void;
  onTryAnother: () => void;
  onRetryScore?: () => void;
  retrying?: boolean;
}

const DIM_COLORS = {
  engagement: COLORS.engagement,
  comfort: COLORS.comfort,
  openness: COLORS.openness,
} as const;

const Delta = ({ from, to }: { from: number; to: number }) => {
  const d = to - from;
  const Icon = d > 2 ? TrendingUp : d < -2 ? TrendingDown : Minus;
  const color = d > 2 ? COLORS.engagement : d < -2 ? COLORS.destructive : COLORS.mutedForeground;
  const sign = d > 0 ? '+' : '';
  return (
    <View className="flex-row items-center">
      <Icon size={13} color={color} />
      <Text className="text-xs ml-0.5 tabular-nums" style={{ color }}>{sign}{d}</Text>
    </View>
  );
};

/** A bar that animates its width up on mount. */
const GrowBar = ({ value, color, faded = false }: { value: number; color: string; faded?: boolean }) => {
  const w = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(w, { toValue: value, duration: 900, useNativeDriver: false }).start();
  }, [value, w]);
  const width = w.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] });
  return (
    <View className="h-3 w-full bg-muted rounded-full overflow-hidden">
      <Animated.View style={{ height: '100%', width, backgroundColor: color, opacity: faded ? 0.4 : 1, borderRadius: 999 }} />
    </View>
  );
};

const DimensionCompare = ({
  label, color, before, after, attemptWord = 'Attempt',
}: {
  label: string; color: string; before: number | null; after: number | null; attemptWord?: string;
}) => {
  const rows = [
    { n: 1, value: before, faded: after != null },
    { n: 2, value: after, faded: false },
  ].filter((r): r is { n: number; value: number; faded: boolean } => r.value != null);
  return (
    <View className="mb-5">
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="text-sm font-semibold text-foreground">{label}</Text>
        {before != null && after != null && <Delta from={before} to={after} />}
      </View>
      {rows.map((r) => (
        <View key={r.n} className="mb-1.5 flex-row items-center">
          <Text className="w-16 text-xs text-muted-foreground">{attemptWord} {r.n}</Text>
          <View className="mx-2 flex-1"><GrowBar value={r.value} color={color} faded={r.faded} /></View>
          <Text className="w-8 text-right text-xs font-semibold tabular-nums text-foreground">{r.value}</Text>
        </View>
      ))}
    </View>
  );
};

const Insight = ({ title, body }: { title: string; body: string }) => (
  <View className="mb-5">
    <Text className="font-semibold text-foreground">{title}</Text>
    <Text className="mt-1.5 text-base leading-relaxed text-foreground/90">{body}</Text>
  </View>
);

/** The user's own words, first try over second. The second one is what they keep. */
const Quote = ({ label, text, strong = false }: { label: string; text: string; strong?: boolean }) => (
  <View className={`mb-3 rounded-2xl border p-5 ${strong ? 'border-engagement/50 bg-engagement/10' : 'border-border bg-surface'}`}>
    <Text className={`text-sm font-medium ${strong ? 'text-engagement' : 'text-muted-foreground'}`}>{label}</Text>
    <Text className={`mt-2 leading-snug ${strong ? 'text-xl font-semibold text-foreground' : 'text-lg text-muted-foreground'}`}>“{text}”</Text>
  </View>
);

const Cta = ({
  label, onPress, primary = false, disabled = false,
}: {
  label: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) => (
  <TouchableOpacity
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    className={`mb-2.5 h-12 items-center justify-center rounded-full ${primary ? 'bg-primary' : 'border border-border'} ${disabled ? 'opacity-50' : ''}`}
  >
    <Text className={`font-bold ${primary ? 'text-primary-foreground' : 'text-foreground'}`}>{label}</Text>
  </TouchableOpacity>
);

const TextAction = ({ label, onPress, hint, icon = false }: { label: string; onPress: () => void; hint?: string; icon?: boolean }) => (
  <TouchableOpacity
    onPress={onPress}
    accessibilityRole="button"
    accessibilityHint={hint}
    className="h-12 flex-row items-center justify-center"
  >
    {icon && <View className="mr-2"><Share2 size={16} color={COLORS.mutedForeground} /></View>}
    <Text className="font-medium text-muted-foreground">{label}</Text>
  </TouchableOpacity>
);

/** One try, line by line. */
const Said = ({ title, messages }: { title: string; messages: ChatMessage[] }) => (
  <View className="mb-5">
    <Text className="mb-2 text-sm font-medium text-muted-foreground">{title}</Text>
    {messages.map((m, i) => (
      <Text key={i} className="mb-2 text-base leading-relaxed text-foreground">
        <Text className={`font-semibold ${m.role === 'user' ? 'text-primary' : ''}`}>{m.role === 'user' ? 'You' : 'Alex'}</Text>
        {`  ${m.content}`}
      </Text>
    ))}
  </View>
);

const CameraRow = ({
  label, color, a1, a2,
}: {
  label: string; color: string; a1: number | null; a2: number | null;
}) => (
  <View className="mb-4">
    <View className="flex-row items-center justify-between mb-1.5">
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      {a1 != null && a2 != null && <Delta from={a1} to={a2} />}
    </View>
    {([['First', a1, true], ['Second', a2, false]] as const).map(([t, v, faded]) => (
      <View key={t} className="flex-row items-center mb-1">
        <Text className="w-16 text-xs text-muted-foreground">{t}</Text>
        <View className="flex-1 mx-2">
          <GrowBar value={v ?? 0} color={color} faded={faded} />
        </View>
        <Text className="text-xs tabular-nums text-muted-foreground w-8 text-right">{v != null ? v : '—'}</Text>
      </View>
    ))}
  </View>
);

/** Speech Lab: one measured delivery stat, take 1 vs take 2. */
const SpeechStat = ({ label, t1, t2, note }: { label: string; t1: string; t2: string; note?: string }) => (
  <View className="rounded-2xl border border-border bg-surface-2 p-4 mb-3">
    <Text className="text-sm font-medium text-muted-foreground">{label}</Text>
    <View className="flex-row items-baseline mt-2">
      <Text className="text-base tabular-nums text-muted-foreground">{t1}</Text>
      <Text className="text-muted-foreground mx-2">→</Text>
      <Text className="text-2xl font-bold tabular-nums text-foreground">{t2}</Text>
    </View>
    {note ? <Text className="text-xs text-muted-foreground leading-relaxed mt-1.5">{note}</Text> : null}
  </View>
);

const fillerNote = (st: SpeechTakeStats | null) =>
  !st || st.fillers === 0
    ? 'No filler words caught in take 2.'
    : `Take 2: ${st.topFillers.map((f) => `“${f.word}” ×${f.count}`).join(', ')}`;

export const Results = ({ result, onRepeat, onTryAnother, onRetryScore, retrying = false }: Props) => {
  const s = result.scoring;
  const speech = result.speech ?? null;
  const isSpeech = result.topic.mode === 'speech';
  const attemptWord = isSpeech ? 'Take' : 'Try';
  const heard1 = hasUserSpeech(result.attempt1);
  const heard2 = hasUserSpeech(result.attempt2);
  // A comparison needs two real attempts; otherwise only the one that happened is shown.
  const both = heard1 && heard2;
  const mean = (a: PresenceRead) => Math.round((a.engagement + a.comfort + a.openness) / 3);
  const overall1 = s ? mean(s.attempt1) : 0;
  const overall2 = s ? mean(s.attempt2) : 0;
  const overall = heard2 ? overall2 : overall1;
  const [details, setDetails] = useState(false);
  const cam1 = heard1 ? result.presenceByAttempt?.attempt1 ?? null : null;
  const cam2 = heard2 ? result.presenceByAttempt?.attempt2 ?? null : null;

  // Nothing was heard: say so, never grade silence.
  if (!heard1 && !heard2) {
    return (
      <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 24, paddingTop: 48 }}>
        <Text className="text-3xl font-bold text-foreground">We didn't hear you this time</Text>
        <Text className="mb-8 mt-3 text-base leading-relaxed text-muted-foreground">
          There's nothing to score, so this one doesn't count. If you did talk, check that you weren't muted, that no
          other app was using the microphone, and that you waited for Alex to finish the setup.
        </Text>
        <Cta label="Try again" onPress={onRepeat} primary />
        <Cta label="Choose something else" onPress={onTryAnother} />
      </ScrollView>
    );
  }

  const share = () => {
    const p = buildShare({
      topic: result.topic,
      goldenRule: result.goldenRule,
      siteUrl: WEB_URL,
    });
    // Android ignores `url`, so the link rides in the message on both platforms.
    Share.share({ message: p.url ? `${p.text}\n${p.url}` : p.text }).catch(() => {});
  };

  const dims = [
    ['engagement', 'Engagement'],
    ['comfort', 'Comfort'],
    ['openness', 'Openness'],
  ] as const;

  const pair = both ? beforeAfter(result.attempt1, result.attempt2, s) : null;
  const next = nextStep(s ? overall : null);
  // The homework Alex said out loud; failing that, the grader's one suggestion.
  const task = result.homework ?? s?.tryNext ?? null;
  const took = speech?.take1 && speech?.take2 ? { a: speech.take1, b: speech.take2 } : null;

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
      <Text className="text-sm font-medium text-muted-foreground">
        {situationForTopic(result.topic.id)?.title ?? result.topicLabel}
      </Text>
      {result.goldenRule ? <Text className="mt-5 text-sm font-medium text-primary">Your Golden Rule</Text> : null}
      <Text accessibilityRole="header" className="mt-1.5 text-4xl font-bold leading-tight text-foreground">
        {result.goldenRule ?? (both ? 'Two tries done' : 'One try done')}
      </Text>

      {pair && (
        <View className="mt-8">
          <Quote label={pair.kind === 'moment' ? `${attemptWord} 1` : `How you opened ${attemptWord.toLowerCase()} 1`} text={pair.before} />
          <Quote label={pair.kind === 'moment' ? `${attemptWord} 2` : `How you opened ${attemptWord.toLowerCase()} 2`} text={pair.after} strong />
        </View>
      )}
      {took && (
        <Text className="mt-2 text-sm text-muted-foreground">
          Filler words <Text className="font-semibold text-foreground">{took.a.fillers} → {took.b.fillers}</Text>
          {took.a.wpm > 0 && took.b.wpm > 0 ? (
            <Text> · Words a minute <Text className="font-semibold text-foreground">{took.a.wpm} → {took.b.wpm}</Text></Text>
          ) : null}
        </Text>
      )}
      {s ? <Text className="mt-3 text-lg leading-relaxed text-foreground">{both ? s.improvement : s.didWell}</Text> : null}

      {!s && (
        <View className="mt-6 rounded-2xl border border-border bg-surface p-5">
          <Text className="font-semibold text-foreground">Alex's notes didn't come through</Text>
          <Text className="mb-4 mt-1 text-sm leading-relaxed text-muted-foreground">
            The practice still counts as practice. This is usually a brief connection problem.
          </Text>
          {onRetryScore && <Cta label={retrying ? 'Getting them…' : 'Try again'} onPress={onRetryScore} disabled={retrying} />}
        </View>
      )}

      {task ? (
        <View className="mt-8">
          <Text className="text-sm font-medium text-primary">{result.homework ? 'Your homework' : 'Try this next time'}</Text>
          <Text className="mt-2 text-xl font-medium leading-snug text-foreground">{task}</Text>
        </View>
      ) : null}

      <View className="mt-8">
        <Cta
          primary
          label={next === 'repeat' ? 'Go again with the one change' : isSpeech ? 'Rehearse another section' : 'Pick the next situation'}
          onPress={next === 'repeat' ? onRepeat : onTryAnother}
        />
        <TextAction label={next === 'repeat' ? 'Choose something else' : 'Do this one again'} onPress={next === 'repeat' ? onTryAnother : onRepeat} />
        <TextAction label="Share" hint="Shares the rule and a link, never your scores or transcript" icon onPress={share} />
      </View>

      {/* Everything measured, for whoever wants it. */}
      <TouchableOpacity
        onPress={() => setDetails((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        className="mt-6 h-14 flex-row items-center justify-between rounded-2xl border border-border bg-surface px-5"
      >
        <Text className="font-medium text-foreground">{s ? 'Scores and transcript' : 'Transcript'}</Text>
        {details ? <ChevronUp size={20} color={COLORS.mutedForeground} /> : <ChevronDown size={20} color={COLORS.mutedForeground} />}
      </TouchableOpacity>
      {details && (
        <View className="mt-3 rounded-2xl border border-border bg-surface p-5">
          {s && (
            <>
              <View className="mb-5 flex-row items-center">
                <Text className="mr-3 font-semibold text-foreground">
                  {isSpeech ? 'Speech score' : 'Session score'} {overall}
                  <Text className="font-normal text-muted-foreground"> of 100</Text>
                </Text>
                {both && <Delta from={overall1} to={overall2} />}
              </View>
              {dims.map(([key, name]) => (
                <DimensionCompare
                  key={key}
                  label={isSpeech ? SPEECH_DIMENSION_LABELS[key] : name}
                  attemptWord={attemptWord}
                  color={DIM_COLORS[key]}
                  before={heard1 ? s.attempt1[key] : null}
                  after={heard2 ? s.attempt2[key] : null}
                />
              ))}
              <View className="mt-2 border-t border-border pt-6">
                {both && <Insight title="What you did well" body={s.didWell} />}
                {result.homework && <Insight title="Try this next time" body={s.tryNext} />}
                <Insight title="Coach's read" body={s.coachRead} />
              </View>
            </>
          )}

          {/* Speech Lab — measured delivery, take 1 vs take 2 */}
          {isSpeech && speech && (speech.take1 || speech.take2) && (
            <View className="mt-2 border-t border-border pt-6">
              <Text className="font-semibold text-foreground">Your delivery, measured</Text>
              <Text className="mb-4 mt-1 text-sm leading-relaxed text-muted-foreground">
                Counted from the live transcript and the clock, take 1 to take 2. Filler counts are approximate.
              </Text>
              <SpeechStat
                label="Pace (words / min)"
                t1={speech.take1?.wpm ? String(speech.take1.wpm) : '—'}
                t2={speech.take2?.wpm ? String(speech.take2.wpm) : '—'}
                note={
                  speech.take2?.wpm
                    ? `Take 2 was ${paceVerdict(speech.take2.wpm)}. A comfortable stage pace is roughly 130–165.`
                    : 'Too short to measure a pace.'
                }
              />
              <SpeechStat
                label="Filler words"
                t1={speech.take1 ? String(speech.take1.fillers) : '—'}
                t2={speech.take2 ? String(speech.take2.fillers) : '—'}
                note={speech.take2 ? fillerNote(speech.take2) : undefined}
              />
              <SpeechStat
                label="Time on your feet"
                t1={speech.take1 ? formatClock(speech.take1.speakingSec) : '—'}
                t2={speech.take2 ? formatClock(speech.take2.speakingSec) : '—'}
                note={
                  result.topic.speech
                    ? `Of ${formatClock(result.topic.speech.takeSec)} allowed per take · ${speech.take2?.words ?? 0} words in take 2.`
                    : undefined
                }
              />
            </View>
          )}

          {(cam1 != null || cam2 != null) && (
            <View className="mt-2 border-t border-border pt-6">
              <Text className="font-semibold text-foreground">What the camera saw</Text>
              <Text className="mb-4 mt-1 text-sm leading-relaxed text-muted-foreground">
                An estimate from your facial expressions, averaged per {attemptWord.toLowerCase()}. It counts for little in
                your score.
              </Text>
              <CameraRow label="Engagement" color={DIM_COLORS.engagement} a1={cam1?.engagement ?? null} a2={cam2?.engagement ?? null} />
              <CameraRow label="Comfort" color={DIM_COLORS.comfort} a1={cam1?.comfort ?? null} a2={cam2?.comfort ?? null} />
              <CameraRow label="Smiling" color={DIM_COLORS.openness} a1={cam1?.openness ?? null} a2={cam2?.openness ?? null} />
            </View>
          )}

          <View className={s ? 'mt-2 border-t border-border pt-6' : ''}>
            {result.scenario ? <Text className="mb-5 text-sm leading-relaxed text-foreground/90">{result.scenario}</Text> : null}
            {heard1 && <Said title={`${attemptWord} 1`} messages={result.attempt1} />}
            {heard2 && <Said title={`${attemptWord} 2`} messages={result.attempt2} />}
          </View>
        </View>
      )}
    </ScrollView>
  );
};
