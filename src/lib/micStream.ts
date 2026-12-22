import { Platform } from "react-native";
import { AudioManager } from "react-native-audio-api";
import { Buffer } from "buffer";

/**
 * The one way this app opens the microphone (16 kHz mono PCM-16, base64 frames).
 * The pre-session check and the live session share it, so passing the check
 * proves the path the session will use.
 */

// Native module — unavailable in Expo Go / web. Soft-require so Metro can still bundle.
let LiveAudioStream: {
  init: (opts: Record<string, unknown>) => void;
  on: (event: "data", cb: (data: string) => void) => void;
  start: () => void;
  stop: () => void;
} | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  LiveAudioStream = require("react-native-live-audio-stream").default;
} catch {
  LiveAudioStream = null;
}

const SAMPLE_RATE = 16000;

/** Starts the mic. Returns false when the native module is missing (not a dev client). */
export function openMicStream(onData: (base64: string) => void): boolean {
  if (!LiveAudioStream) {
    console.warn(
      "[micStream] react-native-live-audio-stream unavailable — use a dev client (expo run:android / run:ios)."
    );
    return false;
  }

  // ECHO CANCELLATION — without it the mic hears the coach through the
  // speaker, Gemini's VAD scores that as the user talking, and the coach
  // barges in on itself and restarts its turn, forever. The web hook gets
  // this free via getUserMedia({ echoCancellation: true }); native has to ask
  // for it explicitly, per platform.
  if (Platform.OS === "ios") {
    // `voiceChat` mode puts AVAudioSession on the VPIO (voice-processing)
    // path, which is what actually enables AEC + noise suppression on iOS.
    AudioManager.setAudioSessionOptions({
      iosCategory: "playAndRecord",
      iosMode: "voiceChat",
      iosOptions: ["defaultToSpeaker", "allowBluetoothHFP"],
    });
  }

  LiveAudioStream.init({
    sampleRate: SAMPLE_RATE,
    channels: 1,
    bitsPerSample: 16,
    // 6 = VOICE_RECOGNITION. Briefly tried 7 (VOICE_COMMUNICATION) to get
    // Android's hardware AEC — it swallowed the user's speech entirely.
    // Android only wires the echo canceller's reference signal correctly when
    // the whole AudioManager is in MODE_IN_COMMUNICATION; we play through a
    // normal media AudioContext, so the canceller had no valid reference and
    // suppressed the near-end voice as if it were echo. Echo is handled by
    // half-duplex gating in useGeminiLive instead, which needs no platform cooperation.
    audioSource: 6,
    bufferSize: 2048,
  });
  // Replaces any earlier listener (the library keeps one).
  LiveAudioStream.on("data", onData);
  LiveAudioStream.start();
  return true;
}

export function closeMicStream(): void {
  try {
    LiveAudioStream?.stop();
  } catch {
    // ignore
  }
}

/** Loudness and length of one base64 PCM-16 frame. */
export function measureFrame(base64: string): { rms: number; ms: number } {
  const bin = Buffer.from(base64, "base64");
  const n = (bin.length - (bin.length % 2)) / 2;
  if (n === 0) return { rms: 0, ms: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) {
    let v = bin[2 * i] | (bin[2 * i + 1] << 8);
    if (v >= 0x8000) v -= 0x10000;
    const f = v / 32768;
    sum += f * f;
  }
  return { rms: Math.sqrt(sum / n), ms: (n / SAMPLE_RATE) * 1000 };
}
