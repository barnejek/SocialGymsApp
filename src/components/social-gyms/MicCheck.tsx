import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import { Check, Mic } from 'lucide-react-native';
import { MIC_CHECK_HELP_MS, createVoiceGate, meterLevel } from '../../lib/micLevel';
import { closeMicStream, measureFrame, openMicStream } from '../../lib/micStream';
import { COLORS } from '../../constants/colors';

interface Props {
  onHeard: () => void;
  onCancel: () => void;
}

/**
 * "Say hello" (mirror of the web MicCheck): proves the microphone works before
 * anyone spends five minutes talking to it. Moves on by itself once a voice
 * comes through; only silence turns it into a screen with choices.
 */
export const MicCheck = ({ onHeard, onCancel }: Props) => {
  const [heard, setHeard] = useState(false);
  const [help, setHelp] = useState(false);
  const level = useRef(new Animated.Value(0)).current;
  const onHeardRef = useRef(onHeard);
  useEffect(() => { onHeardRef.current = onHeard; }, [onHeard]);

  useEffect(() => {
    const gate = createVoiceGate();
    let finished = false;
    let done: ReturnType<typeof setTimeout> | undefined;
    const helpTimer = setTimeout(() => setHelp(true), MIC_CHECK_HELP_MS);
    const opened = openMicStream((data) => {
      if (finished) return;
      const { rms, ms } = measureFrame(data);
      level.setValue(meterLevel(rms));
      if (!gate.push(rms, ms)) return;
      finished = true;
      clearTimeout(helpTimer);
      closeMicStream(); // the session opens it again; stopping now gives the recorder time to finish
      setHeard(true);
      done = setTimeout(() => onHeardRef.current(), 700);
    });
    if (!opened) setHelp(true);
    return () => {
      finished = true;
      clearTimeout(helpTimer);
      if (done) clearTimeout(done);
      closeMicStream();
    };
  }, [level]);

  const scale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] });

  return (
    <View className="mt-8 items-center rounded-3xl border border-border bg-surface px-6 py-10">
      <View className="h-24 w-24 items-center justify-center">
        <Animated.View
          style={{
            position: 'absolute', width: 96, height: 96, borderRadius: 48, opacity: 0.25,
            backgroundColor: heard ? COLORS.engagement : COLORS.primary,
            transform: [{ scale }],
          }}
        />
        <View className={`h-20 w-20 items-center justify-center rounded-full ${heard ? 'bg-engagement' : 'bg-primary'}`}>
          {heard ? <Check size={32} color={COLORS.primaryForeground} /> : <Mic size={32} color={COLORS.primaryForeground} />}
        </View>
      </View>

      <View accessibilityLiveRegion="polite" className="items-center">
        <Text className="mt-8 text-2xl font-bold text-foreground">
          {heard ? 'Loud and clear' : help ? "We can't hear you yet" : 'Say hello'}
        </Text>
        <Text className="mt-2 text-center text-base leading-relaxed text-muted-foreground">
          {heard
            ? 'Alex is coming in.'
            : help
            ? "Speak a little louder, and check that your headset isn't muted and no other app is using the microphone."
            : 'A quick check that your microphone works.'}
        </Text>
      </View>

      {help && !heard && (
        <TouchableOpacity
          onPress={onHeard}
          accessibilityRole="button"
          className="mt-6 h-12 w-full items-center justify-center rounded-full border border-border"
        >
          <Text className="text-base font-semibold text-foreground">Start anyway</Text>
        </TouchableOpacity>
      )}
      {!heard && (
        <TouchableOpacity onPress={onCancel} accessibilityRole="button" className="mt-3 h-11 justify-center px-6">
          <Text className="text-sm text-muted-foreground">Cancel</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};
