import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { ArrowLeft, Check, Mic } from 'lucide-react-native';
import { COLORS } from '../../constants/colors';
import { useQuickRep } from '../../hooks/useQuickRep';
import { clipQuote, quickContent } from '../../lib/quickRep';
import type { Situation } from '../../lib/share';
import { track } from '../../lib/track';
import { REFUSAL_TEXT } from '../../lib/voiceAccess';
import { MicBlocked } from './MicBlocked';
import { Quote } from './Quote';

interface Props {
  situation: Situation;
  /** The full session on the same situation. */
  onFull: () => void;
  onOther: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ALEX = require('../../../assets/images/alex-avatar.jpg');

const TextButton = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" className="h-11 items-center justify-center px-3">
    <Text className="text-sm text-muted-foreground">{label}</Text>
  </TouchableOpacity>
);

const Alex = ({ size }: { size: number }) => (
  <Image source={ALEX} style={{ width: size, height: size, borderRadius: size / 2 }} accessible={false} />
);

/** Follows the live microphone level, so people can see they are being heard. */
const ListeningRing = ({ levelRef }: { levelRef: React.RefObject<number> }) => {
  const level = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const id = setInterval(() => {
      Animated.timing(level, { toValue: levelRef.current ?? 0, duration: 80, useNativeDriver: true }).start();
    }, 80);
    return () => clearInterval(id);
  }, [level, levelRef]);
  return (
    <View className="h-24 w-24 items-center justify-center" importantForAccessibility="no-hide-descendants">
      <Animated.View
        style={{
          position: 'absolute', width: 96, height: 96, borderRadius: 48, opacity: 0.25, backgroundColor: COLORS.engagement,
          transform: [{ scale: level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
        }}
      />
      <View className="h-20 w-20 items-center justify-center rounded-full bg-engagement">
        <Mic size={32} color={COLORS.primaryForeground} />
      </View>
    </View>
  );
};

/** One line, one change, the same line again (mirror of the web QuickRep). */
export const QuickRep = ({ situation, onFull, onOther }: Props) => {
  const rep = useQuickRep(situation);
  const content = quickContent(situation);
  const [asking, setAsking] = useState(false);
  const [micBlocked, setMicBlocked] = useState(false);
  const { stage } = rep;
  const refused = stage === 'failed' && rep.refusal ? REFUSAL_TEXT[rep.refusal] : null;

  const slug = situation.slug;
  useEffect(() => { track('quick_open', slug); }, [slug]);
  useEffect(() => {
    if (stage === 'try1') track('quick_started', slug);
    if (stage === 'try2') track('quick_first_line', slug);
  }, [stage, slug]);
  const done = stage === 'result' && rep.second !== null;
  useEffect(() => { if (done) track('quick_done', slug); }, [done, slug]);

  const withMic = async (go: () => Promise<void>) => {
    setAsking(true);
    const mic = await requestRecordingPermissionsAsync().catch(() => null);
    setAsking(false);
    setMicBlocked(!mic?.granted);
    if (!mic?.granted) { track('mic_blocked', slug); return; }
    await go();
  };

  const full = () => { rep.stop(); track('quick_to_full', slug); onFull(); };
  const other = () => { rep.stop(); onOther(); };

  const card = (
    <View className="rounded-3xl border border-border bg-surface p-6">
      <Text className="text-base leading-relaxed text-muted-foreground">{content.scene}</Text>
      {content.line ? <Text className="mt-4 text-2xl font-bold leading-snug text-foreground">“{content.line}”</Text> : null}
      <Text className="mt-4 text-base font-medium text-primary">{content.task}</Text>
    </View>
  );

  const button = (label: string, onPress: () => void) => (
    <TouchableOpacity
      onPress={onPress}
      disabled={asking}
      accessibilityRole="button"
      className={`h-14 flex-row items-center justify-center rounded-full bg-primary ${asking ? 'opacity-60' : ''}`}
    >
      {asking ? <ActivityIndicator color={COLORS.primaryForeground} /> : <Mic size={20} color={COLORS.primaryForeground} />}
      <Text className="ml-2 text-base font-bold text-primary-foreground">{asking ? 'Waiting for permission' : label}</Text>
    </TouchableOpacity>
  );

  return (
    <ScrollView className="flex-1 px-6" contentContainerStyle={{ paddingTop: 12, paddingBottom: 48 }}>
      <TouchableOpacity
        onPress={other}
        accessibilityRole="button"
        accessibilityLabel="Back"
        className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface"
      >
        <ArrowLeft size={20} color={COLORS.foreground} />
      </TouchableOpacity>
      <Text accessibilityRole="header" className="mb-5 mt-6 text-lg font-semibold text-foreground">{situation.title}</Text>

      {stage === 'ready' && (
        <>
          {card}
          {micBlocked && <MicBlocked />}
          <View className="mt-6">{button(micBlocked ? 'Try again' : 'Say it out loud', () => { void withMic(rep.begin); })}</View>
          <Text className="mt-4 text-center text-sm leading-relaxed text-muted-foreground">
            Say one line, in English. Alex tells you one thing to change, and you say it again.
          </Text>
          <Text className="mb-3 mt-2 text-center text-xs leading-relaxed text-muted-foreground">
            Your voice is streamed to Google's Gemini for this. We don't save recordings.
          </Text>
          <TextButton label="Go to the full session" onPress={full} />
        </>
      )}

      {stage === 'connecting' && (
        <>
          {card}
          <View className="mt-10 flex-row items-center justify-center" accessibilityLiveRegion="polite">
            <ActivityIndicator color={COLORS.primary} />
            <Text className="ml-3 text-base text-muted-foreground">Getting ready to listen</Text>
          </View>
        </>
      )}

      {(stage === 'try1' || stage === 'try2') && (
        <>
          {stage === 'try2' && rep.advice ? (
            <View className="mb-4 flex-row">
              <Alex size={40} />
              <View className="ml-3 flex-1 rounded-2xl bg-surface-2 px-4 py-3">
                <Text className="text-base leading-relaxed text-foreground">{rep.advice}</Text>
              </View>
            </View>
          ) : null}
          {card}
          <View className="mt-10 items-center">
            <ListeningRing levelRef={rep.micLevelRef} />
            <Text accessibilityLiveRegion="polite" className="mt-6 text-lg font-semibold text-foreground">
              {stage === 'try1' ? 'Your turn. Say it out loud.' : 'Same line, one change.'}
            </Text>
            <TouchableOpacity
              onPress={() => { void rep.finish(); }}
              accessibilityRole="button"
              className="mt-5 h-12 flex-row items-center rounded-full border border-border px-8"
            >
              <Check size={16} color={COLORS.foreground} />
              <Text className="ml-2 font-semibold text-foreground">Done</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {stage === 'feedback' && (
        <View className="items-center py-6">
          <Alex size={120} />
          {rep.first ? (
            <Text className="mt-6 text-center text-base text-muted-foreground">You said: “{clipQuote(rep.first)}”</Text>
          ) : null}
          <Text
            accessibilityLiveRegion="polite"
            className={`mt-5 w-full text-xl leading-snug ${rep.caption || rep.advice ? 'font-medium text-foreground' : 'text-center text-muted-foreground'}`}
          >
            {rep.caption || rep.advice || 'Alex is thinking about what you said…'}
          </Text>
        </View>
      )}

      {stage === 'result' && (
        <>
          {rep.first ? <Quote label="First try" text={clipQuote(rep.first)} /> : null}
          {rep.second ? (
            <Quote label="Second try" text={clipQuote(rep.second)} strong />
          ) : (
            <Text className="py-6 text-center text-muted-foreground">Writing down what you said…</Text>
          )}
          {done && (
            <>
              {rep.verdict || rep.caption ? (
                <View className="mt-3 flex-row">
                  <Alex size={40} />
                  <Text accessibilityLiveRegion="polite" className="ml-3 flex-1 pt-1.5 text-lg leading-relaxed text-foreground">
                    {rep.verdict ?? rep.caption}
                  </Text>
                </View>
              ) : null}
              <View className="mt-7 rounded-3xl border border-border bg-surface p-6">
                <Text className="text-xl font-bold text-foreground">That was one line</Text>
                <Text className="mt-2 text-base leading-relaxed text-muted-foreground">
                  In the full session Alex answers back and you have the whole conversation, twice. About 6 minutes.
                </Text>
                <TouchableOpacity
                  onPress={full}
                  accessibilityRole="button"
                  className="mt-5 h-14 items-center justify-center rounded-full bg-primary"
                >
                  <Text className="text-base font-bold text-primary-foreground">Have the whole conversation</Text>
                </TouchableOpacity>
              </View>
              <View className="mt-3 flex-row justify-center">
                <TextButton label="Say it once more" onPress={() => { void withMic(rep.begin); }} />
                <TextButton label="Different situation" onPress={other} />
              </View>
              {micBlocked && <MicBlocked />}
            </>
          )}
        </>
      )}

      {(stage === 'unheard' || stage === 'failed') && (
        <>
          <Text className="text-3xl font-bold text-foreground">
            {refused ? refused.title : stage === 'unheard' ? "We didn't hear you" : 'The connection dropped'}
          </Text>
          <Text className="mb-7 mt-3 text-base leading-relaxed text-muted-foreground">
            {refused
              ? refused.body
              : stage === 'unheard'
              ? "Check that your headset isn't muted and no other app is using the microphone, then say it a little louder."
              : 'Nothing you did. It usually works on the second go.'}
          </Text>
          {micBlocked && <View className="mb-6"><MicBlocked /></View>}
          {!refused && button('Try again', () => { void withMic(rep.retry); })}
          <View className="mt-3"><TextButton label="Different situation" onPress={other} /></View>
        </>
      )}
    </ScrollView>
  );
};
