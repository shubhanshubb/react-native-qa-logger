import { useEffect, useRef } from 'react';
import { logger } from './logger';

const now: () => number = () => (global as any).performance?.now?.() ?? Date.now();

/**
 * Start timing something. Call the returned function to log and get the
 * duration in milliseconds. Only the first call is logged.
 */
export function startTimer(name: string, data?: any): () => number {
  const startedAt = now();
  let duration: number | undefined;
  return () => {
    if (duration === undefined) {
      duration = now() - startedAt;
      logger.performance(name, duration, data);
    }
    return duration;
  };
}

/** Time a sync or async function, and return its result. */
export function measure<T>(name: string, run: () => T): T {
  const stop = startTimer(name);
  let result: T;
  try {
    result = run();
  } catch (error) {
    stop();
    throw error;
  }
  if (result && typeof (result as any).then === 'function') {
    (result as any).then(stop, stop);
  } else {
    stop();
  }
  return result;
}

/**
 * Log how long a screen takes from its first render until it is ready.
 * Pass `ready: false` while it is still loading data.
 */
export function useScreenTimer(name: string, ready: boolean = true): void {
  const stop = useRef<(() => number) | null>(null);
  if (!stop.current) {
    stop.current = startTimer(`Screen: ${name}`);
  }
  useEffect(() => {
    if (!ready) return;
    // The next frame is when the content is actually on screen
    const frame = requestAnimationFrame(() => stop.current?.());
    return () => cancelAnimationFrame(frame);
  }, [ready]);
}
