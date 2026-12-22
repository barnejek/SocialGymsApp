import React, { useEffect, useRef, useState, type RefObject } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { CameraView } from 'expo-camera';
import { FaceTrackerBridge, type FaceTrackerBridgeHandle } from '../FaceTrackerBridge';
import { useAuth } from '../../components/AuthProvider';
import type { EmotionMetrics } from '../../lib/emotion';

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

const FACE_COPY: Record<FaceState, string> = {
  looking: 'Finding your face',
  seen: 'Alex can see you',
  none: 'No face in view',
  off: 'Camera unavailable',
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
  const shown: FaceState = faceError || !cameraGranted ? 'off' : face;

  return (
    <View className="w-20 items-center">
      <View className={`h-24 w-20 overflow-hidden rounded-2xl border-2 bg-muted ${!isChild && shown === 'seen' ? 'border-engagement' : 'border-border'}`}>
        {active && cameraGranted && (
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
          </>
        )}
      </View>
      <Text className="mt-1.5 text-center text-xs text-muted-foreground" accessibilityLiveRegion={isChild ? 'none' : 'polite'}>
        {isChild ? 'The camera is on' : FACE_COPY[shown]}
      </Text>
    </View>
  );
};
