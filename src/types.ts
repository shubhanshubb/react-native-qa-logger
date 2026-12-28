/**
 * Log level enumeration
 */
export enum LogLevel {
  INFO = 'info',
  WARN = 'warn',
  ERROR = 'error',
  NETWORK = 'network',
  PERFORMANCE = 'performance',
}

/**
 * Log filter type for filtering logs in the UI
 */
export type LogFilter = 'all' | 'network' | 'errors' | 'performance';

/**
 * Base log entry structure
 */
export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  message: string;
  data?: any;
  stackTrace?: string;
  /** File URI of the image, on screenshot logs */
  screenshotUri?: string;
}

/**
 * Network-specific log entry with request/response details
 */
export interface NetworkLogEntry extends LogEntry {
  level: LogLevel.NETWORK;
  url: string;
  method: string;
  statusCode?: number;
  duration?: number;
  requestHeaders?: Record<string, string>;
  requestBody?: any;
  responseHeaders?: Record<string, string>;
  responseBody?: any;
  error?: string;
  /** Response Content-Type, when available */
  contentType?: string;
  /** Approximate request body size in bytes */
  requestSize?: number;
  /** Approximate response body size in bytes */
  responseSize?: number;
}

/**
 * Minimal async key/value storage contract.
 *
 * Compatible with `@react-native-async-storage/async-storage` and any
 * storage that exposes `getItem`/`setItem`/`removeItem`, so the library
 * stays dependency-free while supporting log persistence.
 */
export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Configuration options for QA Logger
 */
export interface QALoggerConfig {
  maxLogs?: number;
  enableNetworkLogging?: boolean;
  enableErrorLogging?: boolean;
  sensitiveHeaders?: string[];
  /**
   * Persist logs across app restarts. Requires a `storage` adapter.
   * Useful for long-running QA sessions and crash reproduction.
   */
  persist?: boolean;
  /** Storage adapter used when `persist` is enabled */
  storage?: StorageAdapter;
  /** Storage key used for persisted logs. Default: `@qa-logger/logs` */
  persistKey?: string;
}

/**
 * Serializable snapshot produced by `logger.exportLogs()`.
 */
export interface ExportedLogs {
  exportedAt: number;
  count: number;
  logs: LogEntry[];
}

/**
 * Quick aggregate stats for the current logger state.
 */
export interface LogSummary {
  total: number;
  info: number;
  warn: number;
  error: number;
  network: number;
  performance: number;
  newestTimestamp?: number;
  oldestTimestamp?: number;
}

/**
 * A timed operation, recorded by `startTimer`, `measure` or `useScreenTimer`.
 */
export interface PerformanceLogEntry extends LogEntry {
  level: LogLevel.PERFORMANCE;
  /** Milliseconds */
  duration: number;
}

/**
 * Timing of the recorded network requests, in milliseconds.
 */
export interface NetworkStats {
  count: number;
  /** No response, or a 4xx/5xx status */
  failed: number;
  average?: number;
  slowest?: { method: string; url: string; duration: number };
}

/**
 * Options for sending logs to a backend endpoint.
 */
export interface SendLogsOptions {
  url: string;
  method?: 'POST' | 'PUT' | 'PATCH';
  filter?: LogFilter;
  headers?: Record<string, string>;
  bodyKey?: string;
  timeoutMs?: number;
  authToken?: string;
}

/**
 * Result payload returned from a log upload request.
 */
export interface SendLogsResult {
  ok: boolean;
  status: number;
  url: string;
  filter: LogFilter;
  response?: any;
  responseText?: string;
  error?: any;
}

/**
 * Human-friendly QA report format.
 */
export type QAReportFormat = 'text' | 'markdown' | 'json';

/**
 * Options for generating a QA report payload.
 */
export interface QAReportOptions {
  filter?: LogFilter;
  format?: QAReportFormat;
  title?: string;
  includeSummary?: boolean;
}

/**
 * Type guard to check if a log entry is a network log
 */
export function isNetworkLog(log: LogEntry): log is NetworkLogEntry {
  return log.level === LogLevel.NETWORK;
}

/**
 * Type guard to check if a log entry is a performance log
 */
export function isPerformanceLog(log: LogEntry): log is PerformanceLogEntry {
  return log.level === LogLevel.PERFORMANCE;
}

/**
 * Type guard to check if a log entry is an error log
 */
export function isErrorLog(log: LogEntry): boolean {
  return log.level === LogLevel.ERROR;
}
