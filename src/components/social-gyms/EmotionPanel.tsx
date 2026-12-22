import React, { useEffect, useRef, useState, type RefObject } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { CameraView } from 'expo-camera';
import { FaceTrackerBridge, type FaceTrackerBridgeHandle } from '../FaceTrackerBridge';
import { useAuth } from '../../components/AuthProvider';
import type { EmotionMetrics } from '../../lib/emotion';
import { COLORS } from '../../constants/colors';

interface EmotionPanelProps {
  active: boolean;
  /** Lifted from train.tsx so permission state is single-sourced. */
  cameraGranted: boolean;
  /** When a face was last read (0 = never). */
  lastFaceAtRef: RefObject<number>;
  cameraRef: RefObject<CameraView | null>;
  bridgeRef: RefObject<FaceTrackerBridgeHandle | null>;
  onMetrics: (metrics: EmotionMetrics) => void;
  onCameraReady: () => void;
}

/**
 * Pick the smallest supported picture size that's still big enough for
 * detection (face-api runs TinyFaceDetector at inputSize 224). Full-res
 * snapshots were the P1 cost: every ~3 s tick pushed a multi-MB base64 JPEG
 * over the RN→WebView bridge. iOS may return non-"WxH" preset names — those
 * are skipped, and if nothing parses we keep the platform default.
 */
const MIN_LONG_EDGE = 320;
function pickSnapshotSize(sizes: string[]): string | undefined {
  let best: { size: string; area: number } | undefined;
  for (const size of sizes) {
    const match = /^(\d+)x(\d+)$/.exec(size);
    if (!match) continue;
    const w = Number(match[1]);
    const h = Number(match[2]);
    if (Math.max(w, h) < MIN_LONG_EDGE) continue;
    const area = w * h;
    if (!best || area < best.area) best = { size, area };
  }
  return best?.size;
}

/** Frames arrive about every 3 s while a face is in view. */
const FACE_GONE_MS = 8_000;
/** The first read waits for the camera and the detector to load. */
const FIRST_LOOK_MS = 12_000;

type FaceState = 'looking' | 'seen' | 'none' | 'off';

const FACE_COPY: Record<FaceState, { title: string; body: string }> = {
  looking: { title: 'Finding your face', body: 'This takes a few seconds.' },
  seen: { title: 'Alex can see you', body: 'Video stays on this phone. Alex uses the read to pitch the scene.' },
  none: { title: 'No face in view', body: 'Move into the light, or carry on. Alex will go by your words.' },
  off: { title: 'Camera unavailable', body: 'Carry on. Alex will go by your words.' },
};

const LivePulse = ({ active }: { active: boolean }) => {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 750, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] });
  return (
    <View className="flex-row items-center">
      <Animated.View style={{ opacity }} className="h-1.5 w-1.5 rounded-full bg-engagement mr-1.5" />
      <Text className="text-[9px] uppercase tracking-widest text-engagement">Live</Text>
    </View>
  );
};

export const EmotionPanel = ({
  active,
  cameraGranted,
  lastFaceAtRef,
  cameraRef,
  bridgeRef,
  onMetrics,
  onCameraReady,
}: EmotionPanelProps) => {
  const { user } = useAuth();
  const [faceError, setFaceError] = useState(false);

  // Real snapshot downscaling (ToDo-stack P1): once the camera is ready, ask
  // the device for its supported sizes and switch to the smallest usable one.
  // Undefined until then — the first frame or two may be full-res, which the
  // pipeline already tolerates.
  const [pictureSize, setPictureSize] = useState<string | undefined>(undefined);
  const sizeQueriedRef = useRef(false);
  const handleCameraReady = () => {
    onCameraReady();
    if (sizeQueriedRef.current) return;
    sizeQueriedRef.current = true;
    void (async () => {
      try {
        const sizes = await cameraRef.current?.getAvailablePictureSizesAsync();
        if (sizes && sizes.length > 0) {
          const size = pickSnapshotSize(sizes);
          if (size) setPictureSize(size);
        }
      } catch {
        // Keep the platform default — worse payloads, but capture still works.
      }
    })();
  };

  const showCamera = active && cameraGranted;

  // Child (autism) persona NEVER sees numeric metrics — percentages and
  // "Anxiety: 62%" are clinically inappropriate for the child view; the
  // quantitative data belongs in the carer portal after the session.
  const isChild = user?.persona === 'b2b_autism_user';
  // Everyone else gets the one thing worth knowing mid-session: whether Alex
  // can see them. No live scores: watching your own numbers while you perform
  // makes people more self-conscious (Clark & Wells).
  const [face, setFace] = useState<FaceState>('looking');
  useEffect(() => {
    if (!active || isChild) return;
    const started = Date.now();
    const id = setInterval(() => {
      const at = lastFaceAtRef.current ?? 0;
      const now = Date.now();
      setFace(
        at > 0 && now - at < FACE_GONE_MS ? 'seen' : now - started < FIRST_LOOK_MS ? 'looking' : 'none',
      );
    }, 1000);
    return () => clearInterval(id);
  }, [active, isChild, lastFaceAtRef]);
  const faceCopy = FACE_COPY[faceError ? 'off' : face];

  return (
    <View className="flex-row gap-3">
      <View className={`${isChild ? 'w-36' : 'w-20'} aspect-square rounded-2xl overflow-hidden border border-border bg-black relative`}>
        {showCamera ? (
          <>
            <CameraView
              ref={cameraRef}
              style={[StyleSheet.absoluteFill, { transform: [{ scaleX: -1 }] }]}
              facing="front"
              animateShutter={false}
              mute
              pictureSize={pictureSize}
              onCameraReady={handleCameraReady}
            />
            <FaceTrackerBridge
              ref={bridgeRef}
              enabled={active}
              onMetrics={onMetrics}
              onError={() => setFaceError(true)}
            />
            {isChild && (
              <View className="absolute top-2 left-2">
                <LivePulse active={active} />
              </View>
            )}
          </>
        ) : (
          <View className="flex-1 items-center justify-center">
            <Text className="text-muted-foreground text-xs">Camera inactive</Text>
          </View>
        )}
      </View>

      {isChild ? (
        <View className="flex-1 bg-surface-2 rounded-2xl border border-border px-4 py-3">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="text-sm font-semibold text-foreground">Your coach is with you</Text>
            <LivePulse active={active} />
          </View>
          <Text className="text-xs leading-relaxed text-muted-foreground">
            Alex is listening and playing along with you. You’re doing great — just keep talking!
          </Text>
          <Text className="text-[9px] text-muted-foreground mt-2">Eye contact not tracked in this mode</Text>
        </View>
      ) : (
        <View className="flex-1 justify-center" accessibilityLiveRegion="polite">
          <Text className="text-sm font-semibold text-foreground">{faceCopy.title}</Text>
          <Text className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{faceCopy.body}</Text>
        </View>
      )}
    </View>
  );
};
