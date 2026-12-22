import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle } from 'react-native-svg';
import { Check, FileText, Mic, MicOff, PhoneOff, X } from 'lucide-react-native';
import type { CallState, StageCard } from '../../lib/callStage';
import type { TrinityPhase } from '../../lib/phases';
import { useAuth } from '../AuthProvider';
import { COLORS } from '../../constants/colors';
import { personaTheme } from '../../constants/themes';

/**
 * The session as a call (mirror of the web CallStage): one portrait, one line
 * that says whose turn it is, one caption, three controls. The transcript is a
 * tap away, because reading it while you talk is what made this feel like a chat.
 */

export interface TranscriptLine {
  role: 'user' | 'assistant';
  content: string;
  phase: TrinityPhase;
}

interface Props {
  /** "Alex as Dana" */
  name: string;
  inCharacter: boolean;
  state: CallState;
  /** Shown over the portrait for a moment after each phase change. */
  card: StageCard | null;
  /** Share of the round still left, 0–100. Null when the round isn't timed. */
  timeLeft: number | null;
  clock: string | null;
  lowTime: boolean;
  caption: string;
  /** Alex's words, revealed as he says them: lined up on the left, so nothing shifts. */
  captionSpoken: boolean;
  /** Live input level, 0–1, driven outside React. */
  level: Animated.Value;
  transcript: TranscriptLine[];
  phaseLabel: (p: TrinityPhase) => string;
  isMuted: boolean;
  onToggleMute: () => void;
  onEnd: () => void;
  canEnd: boolean;
  /** Speech takes only. */
  onFinishTake?: () => void;
  finishing?: boolean;
  /** Notices and nudges, between the caption and the controls. */
  children?: ReactNode;
  camera?: ReactNode;
  /** Child sessions: nothing pulses and nothing turns red. */
  calm?: boolean;
}

const SIZE = 176;
const STROKE = 6;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

const TONE: Record<CallState['tone'], string> = {
  alex: 'text-primary',
  you: 'text-engagement',
  wait: 'text-muted-foreground',
};

const Pulse = () => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View
      className="bg-primary"
      style={{
        position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.3] }),
      }}
    />
  );
};

const Control = ({
  label, spoken, onPress, disabled = false, tone = 'plain', expanded, children,
}: {
  label: string; spoken: string; onPress: () => void; disabled?: boolean;
  tone?: 'plain' | 'on' | 'danger'; expanded?: boolean; children: ReactNode;
}) => (
  <View className="w-24 items-center">
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled, expanded }}
      className={`h-14 w-14 items-center justify-center rounded-full border ${
        tone === 'danger' ? 'border-destructive bg-destructive'
        : tone === 'on' ? 'border-primary bg-primary/15'
        : 'border-border bg-surface'
      } ${disabled ? 'opacity-40' : ''}`}
    >
      {children}
    </TouchableOpacity>
    <Text className="mt-1.5 text-xs text-muted-foreground" importantForAccessibility="no">{label}</Text>
  </View>
);

export const CallStage = ({
  name, inCharacter, state, card, timeLeft, clock, lowTime, caption, captionSpoken, level, transcript, phaseLabel,
  isMuted, onToggleMute, onEnd, canEnd, onFinishTake, finishing = false, children, camera, calm = false,
}: Props) => {
  // Icons and SVG can't read the theme's CSS variables, and the child theme is light.
  const { user } = useAuth();
  const theme = personaTheme(user?.persona).colors;
  const [showTranscript, setShowTranscript] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  return (
    <View className="flex-1">
      {/* Hidden, never unmounted: the camera and face tracking live inside. */}
      {camera ? (
        <View style={{ position: 'absolute', right: 0, top: 0, zIndex: 10, opacity: showTranscript ? 0 : 1 }}>{camera}</View>
      ) : null}

      {!showTranscript && (
        <View className="flex-1 items-center justify-center">
          <View style={{ width: SIZE, height: SIZE }} className="items-center justify-center">
            <Animated.View
              pointerEvents="none"
              className="bg-engagement"
              style={{
                position: 'absolute', width: SIZE - 16, height: SIZE - 16, borderRadius: SIZE / 2,
                opacity: level.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] }),
                transform: [{ scale: level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] }) }],
              }}
            />
            {state.tone === 'alex' && !calm && <Pulse />}
            <Svg width={SIZE} height={SIZE} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
              <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} strokeWidth={STROKE} fill="none" stroke={theme.border} />
              {timeLeft != null && (
                <Circle
                  cx={SIZE / 2} cy={SIZE / 2} r={R} strokeWidth={STROKE} fill="none" strokeLinecap="round"
                  stroke={lowTime ? COLORS.destructive : theme.primary}
                  strokeDasharray={`${C}`} strokeDashoffset={C - (timeLeft / 100) * C}
                />
              )}
            </Svg>
            <Image
              source={require('../../../assets/images/alex-avatar.jpg')}
              style={{ width: SIZE - 28, height: SIZE - 28, borderRadius: SIZE / 2 }}
              contentFit="cover"
              accessible={false}
            />
            {clock ? (
              <View
                accessible
                accessibilityLabel={`Time remaining in this round: ${clock}`}
                className={`absolute -bottom-2 min-w-[72px] items-center rounded-full border-4 border-background px-3 py-0.5 ${lowTime ? 'bg-destructive' : 'bg-surface-2'}`}
              >
                <Text className={`text-base font-semibold ${lowTime ? 'text-destructive-foreground' : 'text-foreground'}`}>{clock}</Text>
              </View>
            ) : null}
          </View>

          <Text className={`mt-6 text-sm font-medium ${inCharacter ? 'text-foreground' : 'text-muted-foreground'}`}>{name}</Text>
          <Text className={`mt-1 text-center text-3xl font-bold ${TONE[state.tone]}`}>{state.label}</Text>
          {/* Fixed height: the screen must not jump while someone is talking. */}
          <View style={{ height: 84 }} className="mt-4 w-full max-w-md px-2">
            <Text numberOfLines={3} className={`text-lg leading-7 text-foreground ${captionSpoken ? 'text-left' : 'text-center'}`}>{caption}</Text>
          </View>

          {/* A new phase, full size, for a moment */}
          {card && (
            <View
              pointerEvents="none"
              accessibilityLiveRegion="polite"
              className="items-center justify-center bg-background px-4"
              style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 20 }}
            >
              <Text className="text-center text-5xl font-bold text-primary">{card.title}</Text>
              <Text className="mt-4 text-center text-lg text-foreground">{card.body}</Text>
            </View>
          )}
        </View>
      )}

      {/* Transcript, on request */}
      {showTranscript && (
        <View className="flex-1 overflow-hidden rounded-3xl border border-border bg-surface">
          <View className="flex-row items-center justify-between border-b border-border py-1 pl-5 pr-2">
            <Text className="text-sm font-semibold text-foreground">
              Transcript  <Text className={`font-medium ${TONE[state.tone]}`}>{state.label}</Text>
            </Text>
            <TouchableOpacity
              onPress={() => setShowTranscript(false)}
              accessibilityRole="button"
              accessibilityLabel="Close transcript"
              className="h-11 w-11 items-center justify-center"
            >
              <X size={20} color={theme.mutedForeground} />
            </TouchableOpacity>
          </View>
          <ScrollView
            ref={scrollRef}
            className="flex-1 px-5 py-4"
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          >
            {transcript.length === 0 && <Text className="text-sm text-muted-foreground">Nothing said yet.</Text>}
            {transcript.map((m, i) => (
              <View key={i} className="mb-3">
                {(i === 0 || transcript[i - 1].phase !== m.phase) && (
                  <Text className="mb-2 mt-3 text-xs font-medium text-muted-foreground">{phaseLabel(m.phase)}</Text>
                )}
                <Text className="text-base leading-relaxed text-foreground">
                  <Text className={`font-semibold ${m.role === 'user' ? 'text-primary' : ''}`}>{m.role === 'user' ? 'You' : 'Alex'}</Text>
                  {`  ${m.content}`}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {children ? <View className="mt-3">{children}</View> : null}

      <View className="pb-4 pt-4">
        {onFinishTake && (
          <TouchableOpacity
            onPress={onFinishTake}
            disabled={finishing}
            accessibilityRole="button"
            className={`mb-5 h-12 flex-row items-center justify-center rounded-full bg-primary ${finishing ? 'opacity-50' : ''}`}
          >
            <Check size={18} color={COLORS.primaryForeground} />
            <Text className="ml-1.5 text-base font-bold text-primary-foreground">Finish take</Text>
          </TouchableOpacity>
        )}
        <View className="flex-row justify-center">
          <Control label={isMuted ? 'Unmute' : 'Mute'} spoken={isMuted ? 'Unmute microphone' : 'Mute microphone'} onPress={onToggleMute}>
            {isMuted ? <MicOff size={24} color={COLORS.destructive} /> : <Mic size={24} color={theme.foreground} />}
          </Control>
          <Control
            label="Transcript" spoken="Transcript" expanded={showTranscript}
            tone={showTranscript ? 'on' : 'plain'} onPress={() => setShowTranscript((v) => !v)}
          >
            <FileText size={24} color={theme.foreground} />
          </Control>
          <Control label="End" spoken="End session" tone="danger" disabled={!canEnd} onPress={onEnd}>
            <PhoneOff size={24} color={COLORS.white} />
          </Control>
        </View>
      </View>
    </View>
  );
};
