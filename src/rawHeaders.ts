import type { NetworkLogEntry } from './types';

// Unredacted request headers, kept beside the logs instead of on them, so
// they can never be exported, shared or persisted with a log.
const rawHeaders = new WeakMap<NetworkLogEntry, Record<string, string>>();

export function keepRawHeaders(log: NetworkLogEntry, headers: Record<string, string>): void {
  rawHeaders.set(log, headers);
}

/** Unredacted request headers. Only set with `allowRawCopy`. */
export function getRawHeaders(log: NetworkLogEntry): Record<string, string> | undefined {
  return rawHeaders.get(log);
}
