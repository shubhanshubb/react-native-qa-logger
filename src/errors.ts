import { logger } from './logger';
import { withoutConsoleCapture } from './console';

/**
 * Original error handler reference
 */
let originalErrorHandler: ((error: any, isFatal?: boolean) => void) | null = null;
let isSetup = false;

/**
 * Patterns to ignore (React Native internal errors that shouldn't be logged)
 */
const IGNORE_PATTERNS = [
  'RCTEventEmitter',
  'registerCallableModule',
  'Module has not been registered',
  '[QALogger]',
  'RCTDeviceEventEmitter',
  'Callable JavaScript modules',
  'receiveEvent',
];

/**
 * Check if error should be ignored
 */
function shouldIgnoreError(message: string): boolean {
  if (!message) return true;
  return IGNORE_PATTERNS.some(pattern => message.includes(pattern));
}

/**
 * Format stack trace for better readability
 */
function formatStackTrace(error: Error): string {
  if (!error.stack) {
    return 'No stack trace available';
  }
  return error.stack;
}

/**
 * Extract error message from various error types
 */
function extractErrorMessage(error: any): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error === 'object') {
    return error.message || error.toString();
  }
  return String(error);
}

/**
 * Get ErrorUtils safely (may not exist in all RN versions/architectures)
 */
function getErrorUtils(): any {
  try {
    if (typeof (global as any).ErrorUtils !== 'undefined') {
      return (global as any).ErrorUtils;
    }
    return null;
  } catch {
    return null;
  }
}

let rejectionTrackerInstalled = false;

/**
 * An error carrying the rejection's own stack, so LogBox points at the app
 * code that failed instead of at this file.
 */
function toConsoleError(message: string, rejection: any): Error | string {
  if (!(rejection instanceof Error) || !rejection.stack) return message;
  const error = new Error(message);
  error.stack = rejection.stack;
  return error;
}

/**
 * Log unhandled promise rejections (Hermes only).
 *
 * Hermes keeps a single tracker, so this replaces React Native's own. The
 * rejection is still sent to console.error, which keeps the LogBox warning.
 */
function trackPromiseRejections(): void {
  const hermes = (global as any).HermesInternal;
  if (rejectionTrackerInstalled || typeof hermes?.enablePromiseRejectionTracker !== 'function') {
    return;
  }

  try {
    hermes.enablePromiseRejectionTracker({
      allRejections: true,
      onUnhandled: (id: number, rejection: any) => {
        const message = extractErrorMessage(rejection);
        if (isSetup) {
          logger.error(`Unhandled promise rejection: ${message}`, rejection);
        }
        // Already logged above, so keep console capture from adding it again
        withoutConsoleCapture(() =>
          console.error(toConsoleError(`Uncaught (in promise, id: ${id}): ${message}`, rejection))
        );
      },
      onHandled: () => {},
    });
    rejectionTrackerInstalled = true;
  } catch {
    // Not supported by this Hermes version
  }
}

/**
 * Setup global error handlers: uncaught JS errors and, on Hermes, unhandled
 * promise rejections. console.error is not patched here.
 */
export function setupErrorHandlers(): void {
  if (!logger.isEnabled() || isSetup) {
    return;
  }

  isSetup = true;

  // Delay setup to avoid initialization race conditions
  setTimeout(() => {
    // Restored again before this ran
    if (!isSetup) return;

    trackPromiseRejections();

    const ErrorUtils = getErrorUtils();

    if (ErrorUtils && typeof ErrorUtils.getGlobalHandler === 'function') {
      try {
        originalErrorHandler = ErrorUtils.getGlobalHandler();

        ErrorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
          // Always call original handler first
          if (originalErrorHandler) {
            try {
              originalErrorHandler(error, isFatal);
            } catch {
              // Ignore errors in original handler
            }
          }

          // Then try to log to QA Logger
          try {
            const message = extractErrorMessage(error);

            // Skip React Native internal errors
            if (!shouldIgnoreError(message)) {
              const stackTrace = error instanceof Error ? formatStackTrace(error) : undefined;
              logger.error(
                isFatal ? `[FATAL] ${message}` : message,
                error,
                stackTrace
              );
            }
          } catch {
            // Silently fail
          }
        });
      } catch {
        // ErrorUtils setup failed
      }
    }
  }, 100);
}

/**
 * Restore original error handlers
 */
export function restoreErrorHandlers(): void {
  const ErrorUtils = getErrorUtils();

  if (originalErrorHandler && ErrorUtils && typeof ErrorUtils.setGlobalHandler === 'function') {
    try {
      ErrorUtils.setGlobalHandler(originalErrorHandler);
      originalErrorHandler = null;
    } catch {
      // Ignore
    }
  }

  isSetup = false;
}
