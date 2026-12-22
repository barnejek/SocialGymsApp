import React, { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { ArrowLeft, Camera } from 'lucide-react-native';
import { LESSON_LENGTHS, type LessonLength } from '../../lib/phases';
import { COLORS } from '../../constants/colors';
import { MicCheck } from './MicCheck';

/**
 * The one screen between choosing a situation and talking (mirror of the web
 * PreflightCheck). Permissions are asked for here, on the tap that needs them,
 * after saying what they're for — not when the tab opens. A quick "say hello"
 * then proves the microphone works and the session starts by itself.
 */

interface Props {
  title: string;
  focus?: string;
  /** Challenge or Silver/Gold note from the gym. */
  note?: string | null;
  showLength: boolean;
  length: LessonLength;
  onLengthChange: (len: LessonLength) => void;
  /** Child sessions: the camera is the carer's decision, made in the portal. */
  showCamera?: boolean;
  camera: boolean;
  onCameraChange: (on: boolean) => void;
  onReady: (opts: { camera: boolean }) => void;
  onBack: () => void;
}

export const Preflight = ({
  title, focus, note, showLength, length, onLengthChange, showCamera = true, camera, onCameraChange, onReady, onBack,
}: Props) => {
  const [, requestCamera] = useCameraPermissions();
  const [asking, setAsking] = useState(false);
  const [micBlocked, setMicBlocked] = useState(false);
  /** Set while the "say hello" check runs. */
  const [check, setCheck] = useState<{ camera: boolean } | null>(null);

  const start = async () => {
    setAsking(true);
    try {
      const mic = await requestRecordingPermissionsAsync();
      if (!mic.granted) { setMicBlocked(true); return; }
      setMicBlocked(false);
      // Camera is optional: a refusal never stops the session.
      const cam = camera ? await requestCamera().catch(() => null) : null;
      setCheck({ camera: cam?.granted === true });
    } catch {
      setMicBlocked(true);
    } finally {
      setAsking(false);
    }
  };

  if (check) {
    return (
      <ScrollView className="flex-1 px-6" contentContainerStyle={{ paddingTop: 24, paddingBottom: 48 }}>
        <Text className="text-3xl font-bold text-foreground">{title}</Text>
        <MicCheck onHeard={() => onReady(check)} onCancel={() => setCheck(null)} />
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 px-6" contentContainerStyle={{ paddingTop: 12, paddingBottom: 48 }}>
      <TouchableOpacity
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Back"
        className="h-11 w-11 items-center justify-center rounded-full border border-border bg-surface"
      >
        <ArrowLeft size={20} color={COLORS.foreground} />
      </TouchableOpacity>

      <Text className="mt-6 text-3xl font-bold text-foreground">{title}</Text>
      {note ? <Text className="mt-2 text-sm font-medium text-primary">{note}</Text> : null}
      {focus ? (
        <Text className="mt-3 text-base leading-relaxed text-muted-foreground">Today you train {focus}</Text>
      ) : null}
      <Text className="mt-3 text-base leading-relaxed text-muted-foreground">
        Alex speaks first. Answer out loud, in English. Headphones help.
      </Text>

      {showLength && (
        <View className="mt-7">
          <Text className="text-sm font-medium text-foreground">How much talking time?</Text>
          <View className="mt-3 flex-row gap-2">
            {LESSON_LENGTHS.map((len) => {
              const active = length === len;
              return (
                <Pressable
                  key={len}
                  onPress={() => onLengthChange(len)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  className={`flex-1 items-center rounded-xl border py-3 ${
                    active ? 'border-primary bg-primary/10' : 'border-border bg-surface'
                  }`}
                >
                  <Text className={`text-sm font-semibold ${active ? 'text-foreground' : 'text-muted-foreground'}`}>
                    {len} min
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {showCamera && <View className="mt-5 flex-row items-start rounded-2xl border border-border bg-surface p-5">
        <Camera size={20} color={COLORS.primary} />
        <View className="mx-4 flex-1">
          <Text className="text-sm font-semibold text-foreground">Let Alex see how you come across</Text>
          <Text className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Off unless you turn it on. Video stays on this phone; only the read-out numbers reach your coach.
          </Text>
        </View>
        <Switch
          value={camera}
          onValueChange={onCameraChange}
          accessibilityLabel="Use the camera"
          trackColor={{ false: COLORS.muted, true: COLORS.primary }}
          thumbColor={COLORS.white}
        />
      </View>}

      {micBlocked && (
        <View className="mt-5 rounded-2xl border border-destructive/50 bg-destructive/10 p-5" accessibilityLiveRegion="assertive">
          <Text className="text-sm font-semibold text-foreground">Your microphone is off for this app</Text>
          <Text className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Turn it on in Settings, then come back and start.
          </Text>
          <TouchableOpacity
            onPress={() => { void Linking.openSettings(); }}
            accessibilityRole="button"
            className="mt-3 self-start rounded-full border border-border bg-surface px-5 py-2.5"
          >
            <Text className="text-sm font-semibold text-foreground">Open Settings</Text>
          </TouchableOpacity>
        </View>
      )}

      <TouchableOpacity
        onPress={start}
        disabled={asking}
        accessibilityRole="button"
        className={`mt-7 h-14 flex-row items-center justify-center rounded-full bg-primary ${asking ? 'opacity-60' : ''}`}
      >
        {asking && <ActivityIndicator color={COLORS.primaryForeground} style={{ marginRight: 8 }} />}
        <Text className="text-base font-bold text-primary-foreground">
          {asking ? 'Waiting for permission' : micBlocked ? 'Try again' : 'Start talking'}
        </Text>
      </TouchableOpacity>
      <Text className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
        Your voice is streamed to Google's Gemini to run the conversation. We don't save recordings.
      </Text>
    </ScrollView>
  );
};
