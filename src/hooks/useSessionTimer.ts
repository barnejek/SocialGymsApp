import { useEffect, useRef, useState } from "react";

/**
 * Countdown for a timed round. `paused` (connection lost, exit prompt open)
 * stops the clock and picks it up where it was.
 */
export function useSessionTimer(durationSec: number, running: boolean, paused: boolean, onEnd: () => void) {
  const [remaining, setRemaining] = useState(durationSec);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const elapsedMs = useRef(0);
  const ended = useRef(false);

  // A new round starts from the top.
  useEffect(() => {
    elapsedMs.current = 0;
    ended.current = false;
    setRemaining(durationSec);
  }, [running, durationSec]);

  useEffect(() => {
    if (!running || paused) return;
    let last = Date.now();
    const interval = setInterval(() => {
      const now = Date.now();
      elapsedMs.current += now - last;
      last = now;
      const left = Math.max(0, durationSec - Math.floor(elapsedMs.current / 1000));
      setRemaining(left);
      if (left <= 0 && !ended.current) {
        ended.current = true;
        clearInterval(interval);
        onEndRef.current();
      }
    }, 250);
    return () => clearInterval(interval);
  }, [running, durationSec, paused]);

  const mm = Math.floor(remaining / 60);
  const ss = remaining % 60;
  return {
    remaining,
    formatted: `${mm}:${ss.toString().padStart(2, "0")}`,
  };
}
