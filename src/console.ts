import { logger } from './logger';
import { safeStringify } from './serialize';

export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error';

export interface ConsoleLoggerConfig {
  /** Console methods to capture. Default: all four */
  levels?: ConsoleLevel[];
}

const originals = new Map<ConsoleLevel, (...args: any[]) => void>();
let capturing = false;
let paused = false;

/** Run something that prints to the console without capturing its output. */
export function withoutConsoleCapture(run: () => void): void {
  const wasPaused = paused;
  paused = true;
  try {
    run();
  } finally {
    paused = wasPaused;
  }
}

function toText(value: any): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  return typeof value === 'object' && value !== null ? safeStringify(value) : String(value);
}

/** Join console arguments, filling in %s-style placeholders. */
function formatArgs(args: any[]): string {
  const rest = [...args];
  let text = '';
  if (typeof rest[0] === 'string') {
    text = (rest.shift() as string).replace(/%[sdifoOc%]/g, token => {
      if (token === '%%') return '%';
      if (rest.length === 0) return token;
      const value = rest.shift();
      return token === '%c' ? '' : toText(value);
    });
  }
  return [text, ...rest.map(toText)].filter(Boolean).join(' ');
}

/**
 * Show the app's console output in the debug console.
 * Messages still reach Metro and LogBox as usual.
 */
export function setupConsoleLogger(config: ConsoleLoggerConfig = {}): void {
  if (!logger.isEnabled() || originals.size > 0) {
    return;
  }

  const levels = config.levels || ['log', 'info', 'warn', 'error'];
  levels.forEach(level => {
    const original = console[level];
    originals.set(level, original);

    console[level] = (...args: any[]) => {
      original.apply(console, args);

      // `capturing` stops loops when logging itself prints something
      const internal = typeof args[0] === 'string' && args[0].startsWith('[qa-logger]');
      if (!originals.has(level) || capturing || paused || internal) return;

      capturing = true;
      try {
        const message = formatArgs(args);
        const objects = args.filter(arg => typeof arg === 'object' && arg !== null);
        const data = objects.length > 1 ? objects : objects[0];
        if (level === 'error') {
          const error = args.find(arg => arg instanceof Error);
          logger.error(message, data, error?.stack);
        } else if (level === 'warn') {
          logger.warn(message, data);
        } else {
          logger.info(message, data);
        }
      } catch {
        // Never let logging break the app's console
      } finally {
        capturing = false;
      }
    };
  });
}

/**
 * Restore the original console methods.
 */
export function restoreConsoleLogger(): void {
  originals.forEach((original, level) => {
    console[level] = original;
  });
  originals.clear();
}
