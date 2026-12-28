import {
  isNetworkLog,
  isPerformanceLog,
  NetworkStats,
  PerformanceLogEntry,
  LogEntry,
  LogLevel,
  NetworkLogEntry,
  QALoggerConfig,
  LogFilter,
  StorageAdapter,
  ExportedLogs,
  LogSummary,
  SendLogsOptions,
  SendLogsResult,
  QAReportOptions,
} from './types';
import { safeStringify } from './serialize';
import { shareText } from './share';
import { keepRawHeaders } from './rawHeaders';
import { buildCurlScript, buildHar } from './format';

const DEFAULT_PERSIST_KEY = '@qa-logger/logs';
const PERSIST_DEBOUNCE_MS = 500;

/**
 * Core logger class with in-memory storage
 */
class QALogger {
  private logs: LogEntry[] = [];
  private maxLogs: number = 1000;
  private enabled: boolean = false;
  private listeners: Set<() => void> = new Set();
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;

  // Persistence
  private storage: StorageAdapter | null = null;
  private persistKey: string = DEFAULT_PERSIST_KEY;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private hydrated: boolean = false;
  // Serializes storage writes/removes so they can't reorder against each other
  private persistChain: Promise<void> = Promise.resolve();

  constructor() {
    // Enable only in DEV mode
    this.enabled = __DEV__;
  }

  /**
   * Configure the logger
   */
  configure(config: QALoggerConfig): void {
    if (config.maxLogs !== undefined) {
      this.maxLogs = config.maxLogs;
      if (this.logs.length > this.maxLogs) {
        this.logs = this.logs.slice(this.logs.length - this.maxLogs);
        this.schedulePersist();
        this.notifyListeners();
      }
    }

    if (config.persistKey) {
      this.persistKey = config.persistKey;
    }

    // Enable persistence when both `persist` and a storage adapter are provided
    if (config.persist && config.storage) {
      this.storage = config.storage;
      // Hydrate previously persisted logs (fire-and-forget)
      void this.hydrate();
    } else if (config.persist && !config.storage && this.enabled) {
      console.warn(
        '[qa-logger] `persist` is enabled but no `storage` adapter was provided. Logs will not survive restarts.'
      );
    }
  }

  /**
   * Load persisted logs from storage into memory.
   */
  private async hydrate(): Promise<void> {
    if (!this.storage || this.hydrated) return;

    try {
      const raw = await this.storage.getItem(this.persistKey);
      if (raw) {
        const parsed = JSON.parse(raw) as LogEntry[];
        if (Array.isArray(parsed)) {
          // Merge: restored (older) logs first, then any logs recorded during
          // the async gap, so nothing logged at startup is clobbered.
          const liveIds = new Set(this.logs.map(log => log.id));
          const restored = parsed.filter(log => log && !liveIds.has(log.id));
          this.logs = [...restored, ...this.logs].slice(-this.maxLogs);
          this.notifyListeners();
        }
      }
    } catch (err) {
      if (this.enabled) {
        console.warn('[qa-logger] Failed to hydrate persisted logs:', err);
      }
    } finally {
      this.hydrated = true;
    }
  }

  /**
   * Queue a storage operation so writes and removes execute in order.
   */
  private enqueuePersist(op: () => Promise<void>): void {
    this.persistChain = this.persistChain.then(op).catch(err => {
      if (this.enabled) {
        console.warn('[qa-logger] Storage operation failed:', err);
      }
    });
  }

  /**
   * Schedule a debounced persist to storage.
   */
  private schedulePersist(): void {
    if (!this.storage) return;

    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }

    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flush();
    }, PERSIST_DEBOUNCE_MS);
  }

  /**
   * Write current logs to storage (queued to preserve write ordering).
   */
  private flush(): void {
    if (!this.storage) return;

    // Snapshot at enqueue time so the write reflects this moment's state
    const snapshot = safeStringify(this.logs);
    this.enqueuePersist(async () => {
      if (this.storage) {
        await this.storage.setItem(this.persistKey, snapshot);
      }
    });
  }

  /**
   * Check if logger is enabled
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Add a log entry to the store
   */
  private addLog(log: LogEntry): void {
    if (!this.enabled) return;

    this.logs.push(log);

    // Implement FIFO - remove oldest if exceeding max
    if (this.logs.length > this.maxLogs) {
      this.logs.shift();
    }

    // Persist (debounced) if storage is configured
    this.schedulePersist();

    this.scheduleNotify();
  }

  /**
   * Generate unique ID for log entries
   */
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Log an info message
   */
  info(message: string, data?: any): void {
    if (!this.enabled) return;

    const log: LogEntry = {
      id: this.generateId(),
      timestamp: Date.now(),
      level: LogLevel.INFO,
      message,
      data,
    };

    this.addLog(log);
  }

  /**
   * Log a warning message
   */
  warn(message: string, data?: any): void {
    if (!this.enabled) return;

    const log: LogEntry = {
      id: this.generateId(),
      timestamp: Date.now(),
      level: LogLevel.WARN,
      message,
      data,
    };

    this.addLog(log);
  }

  /**
   * Log an error message
   */
  error(message: string, error?: Error | any, stackTrace?: string): void {
    if (!this.enabled) return;

    const log: LogEntry = {
      id: this.generateId(),
      timestamp: Date.now(),
      level: LogLevel.ERROR,
      message,
      data: error,
      stackTrace: stackTrace || (error instanceof Error ? error.stack : undefined),
    };

    this.addLog(log);
  }

  /**
   * Log a network request
   */
  network(
    networkLog: Omit<NetworkLogEntry, 'id' | 'timestamp' | 'level'>,
    rawRequestHeaders?: Record<string, string>
  ): void {
    if (!this.enabled) return;

    const log: NetworkLogEntry = {
      id: this.generateId(),
      timestamp: Date.now(),
      level: LogLevel.NETWORK,
      ...networkLog,
    };

    if (rawRequestHeaders) {
      keepRawHeaders(log, rawRequestHeaders);
    }
    this.addLog(log);
  }

  /**
   * Log how long something took, in milliseconds
   */
  performance(name: string, duration: number, data?: any): void {
    if (!this.enabled) return;

    const log: PerformanceLogEntry = {
      id: this.generateId(),
      timestamp: Date.now(),
      level: LogLevel.PERFORMANCE,
      message: name,
      duration,
      data,
    };

    this.addLog(log);
  }

  /**
   * Log a captured screenshot
   */
  screenshot(uri: string): void {
    this.addLog({
      id: this.generateId(),
      timestamp: Date.now(),
      level: LogLevel.INFO,
      message: 'Screenshot',
      screenshotUri: uri,
    });
  }

  /**
   * Timing and failures of the recorded network requests
   */
  getNetworkStats(): NetworkStats {
    const requests = this.logs.filter(isNetworkLog);
    const stats: NetworkStats = {
      count: requests.length,
      failed: requests.filter(log => !log.statusCode || log.statusCode >= 400).length,
    };

    let total = 0;
    let timed = 0;
    requests.forEach(({ method, url, duration }) => {
      if (duration === undefined) return;
      total += duration;
      timed += 1;
      if (!stats.slowest || duration > stats.slowest.duration) {
        stats.slowest = { method, url, duration };
      }
    });
    if (timed > 0) {
      stats.average = total / timed;
    }
    return stats;
  }

  /**
   * Get all logs
   */
  getAllLogs(): LogEntry[] {
    return [...this.logs];
  }

  /**
   * Get filtered logs based on filter type
   */
  getFilteredLogs(filter: LogFilter): LogEntry[] {
    if (filter === 'all') {
      return this.getAllLogs();
    }

    if (filter === 'network') {
      return this.logs.filter(log => log.level === LogLevel.NETWORK);
    }

    if (filter === 'performance') {
      return this.logs.filter(log => log.level === LogLevel.PERFORMANCE);
    }

    if (filter === 'errors') {
      return this.logs.filter(log => log.level === LogLevel.ERROR);
    }

    return [];
  }

  /**
   * Clear all logs
   */
  clearLogs(): void {
    this.logs = [];

    // Clear persisted copy as well
    if (this.storage) {
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      // Queued so it runs after any in-flight write, preventing cleared logs
      // from reappearing on the next restart.
      const storage = this.storage;
      this.enqueuePersist(() => storage.removeItem(this.persistKey));
    }

    this.notifyListeners();
  }

  /**
   * Build a serializable snapshot of the logs, optionally filtered.
   */
  getExport(filter: LogFilter = 'all'): ExportedLogs {
    const logs = this.getFilteredLogs(filter);
    return {
      exportedAt: Date.now(),
      count: logs.length,
      logs,
    };
  }

  /**
   * Export logs as a pretty-printed JSON string for bug reports / QA handoff.
   */
  exportLogs(filter: LogFilter = 'all'): string {
    return safeStringify(this.getExport(filter), 2);
  }

  /**
   * Export every network request as a HAR 1.2 archive.
   */
  exportHar(): string {
    return buildHar(this.logs.filter(isNetworkLog));
  }

  /**
   * Export every network request as a script of `curl` commands.
   */
  exportCurl(): string {
    return buildCurlScript(this.logs.filter(isNetworkLog));
  }

  /**
   * Get total log count
   */
  getLogCount(): number {
    return this.logs.length;
  }

  /**
   * Returns a quick summary of the current logs, optionally focused on a filter.
   */
  getSummary(filter: LogFilter = 'all'): LogSummary {
    const logs = filter === 'all' ? this.logs : this.getFilteredLogs(filter);

    const summary: LogSummary = {
      total: logs.length,
      info: 0,
      warn: 0,
      error: 0,
      network: 0,
      performance: 0,
    };

    if (logs.length === 0) {
      return summary;
    }

    for (const log of logs) {
      if (log.level === LogLevel.INFO) summary.info += 1;
      if (log.level === LogLevel.WARN) summary.warn += 1;
      if (log.level === LogLevel.ERROR) summary.error += 1;
      if (log.level === LogLevel.NETWORK) summary.network += 1;
      if (log.level === LogLevel.PERFORMANCE) summary.performance += 1;
    }

    const timestamps = logs
      .map(log => log.timestamp)
      .filter(timestamp => typeof timestamp === 'number');

    summary.oldestTimestamp = timestamps.length ? Math.min(...timestamps) : undefined;
    summary.newestTimestamp = timestamps.length ? Math.max(...timestamps) : undefined;

    return summary;
  }

  /**
   * Send the current logs to a QA or telemetry API endpoint.
   */
  async sendLogs(options: SendLogsOptions): Promise<SendLogsResult> {
    const {
      url,
      method = 'POST',
      filter = 'all',
      headers = {},
      bodyKey = 'logs',
      timeoutMs = 15000,
      authToken,
    } = options;

    const payload = {
      [bodyKey]: this.getExport(filter),
      sentAt: Date.now(),
      filter,
    };

    const requestHeaders: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...headers,
    };

    if (authToken) {
      requestHeaders.Authorization = `Bearer ${authToken}`;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = timeoutMs
      ? setTimeout(() => {
          controller?.abort();
        }, timeoutMs)
      : null;

    try {
      const response = await fetch(url, {
        method,
        headers: requestHeaders,
        body: safeStringify(payload),
        signal: controller?.signal,
      });

      const responseText = await response.text();
      let parsedResponse: any = undefined;

      try {
        parsedResponse = responseText ? JSON.parse(responseText) : undefined;
      } catch {
        parsedResponse = responseText;
      }

      return {
        ok: response.ok,
        status: response.status,
        url,
        filter,
        response: parsedResponse,
        responseText,
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        url,
        filter,
        error,
      };
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }

  /**
   * Build a developer-friendly QA report for sharing, email, or backend triage.
   */
  buildReport(options: QAReportOptions = {}): string {
    const {
      filter = 'all',
      format = 'text',
      title = 'QA Report',
      includeSummary = true,
    } = options;

    const logs = this.getFilteredLogs(filter);
    const summary = this.getSummary(filter);

    if (format === 'json') {
      return safeStringify(
        {
          title,
          generatedAt: Date.now(),
          filter,
          summary,
          logs,
        },
        2
      );
    }

    const lines: string[] = [];

    if (format === 'markdown') {
      lines.push(`# ${title}`);
      lines.push('');
      lines.push(`- Generated at: ${new Date().toISOString()}`);
      lines.push(`- Filter: ${filter}`);
    } else {
      lines.push(title);
      lines.push('='.repeat(Math.max(title.length, 24)));
      lines.push(`Generated at: ${new Date().toISOString()}`);
      lines.push(`Filter: ${filter}`);
    }

    if (includeSummary) {
      if (format === 'markdown') {
        lines.push('');
        lines.push('## Summary');
        lines.push(`- Total: ${summary.total}`);
        lines.push(`- Info: ${summary.info}`);
        lines.push(`- Warn: ${summary.warn}`);
        lines.push(`- Error: ${summary.error}`);
        lines.push(`- Network: ${summary.network}`);
        lines.push(`- Performance: ${summary.performance}`);
      } else {
        lines.push('');
        lines.push('Summary:');
        lines.push(`  Total: ${summary.total}`);
        lines.push(`  Info: ${summary.info}`);
        lines.push(`  Warn: ${summary.warn}`);
        lines.push(`  Error: ${summary.error}`);
        lines.push(`  Network: ${summary.network}`);
        lines.push(`  Performance: ${summary.performance}`);
      }
    }

    lines.push('');

    if (logs.length === 0) {
      lines.push(format === 'markdown' ? 'No logs found.' : 'No logs found for this filter.');
      return lines.join('\n');
    }

    for (const log of logs) {
      const timestamp = new Date(log.timestamp).toISOString();
      if (format === 'markdown') {
        lines.push(`## ${log.level.toUpperCase()} · ${timestamp}`);
        lines.push(`**Message:** ${log.message}`);
        this.extraDetails(log).forEach(([label, value]) => lines.push(`**${label}:** ${value}`));
        if (log.stackTrace) lines.push(`**Stack:** \n${log.stackTrace}`);
        if (log.data !== undefined) lines.push(`**Data:** ${safeStringify(log.data, 2)}`);
        lines.push('');
      } else {
        lines.push(`[${timestamp}] ${log.level.toUpperCase()} ${log.message}`);
        this.extraDetails(log).forEach(([label, value]) => lines.push(`  ${label}: ${value}`));
        if (log.stackTrace) lines.push(`  Stack: ${log.stackTrace}`);
        if (log.data !== undefined) lines.push(`  Data: ${safeStringify(log.data, 2)}`);
        lines.push('');
      }
    }

    return lines.join('\n');
  }

  /**
   * Report lines for the network and performance fields of a log entry.
   */
  private extraDetails(log: LogEntry): Array<[string, string]> {
    if (isPerformanceLog(log)) return [['Duration', `${Math.round(log.duration)}ms`]];
    if (!isNetworkLog(log)) return [];

    const details: Array<[string, string]> = [];
    const add = (label: string, value: any) => {
      if (value === undefined || value === null || value === '') return;
      details.push([label, typeof value === 'object' ? safeStringify(value, 2) : String(value)]);
    };
    add('Status', log.statusCode);
    add('Duration', log.duration === undefined ? undefined : `${log.duration}ms`);
    add('Error', log.error);
    add('Request headers', log.requestHeaders);
    add('Request body', log.requestBody);
    add('Response headers', log.responseHeaders);
    add('Response body', log.responseBody);
    return details;
  }

  /**
   * Share the current QA report with a developer or teammate.
   */
  async shareReport(options: QAReportOptions = {}): Promise<string> {
    const { title = 'QA Report', ...rest } = options;
    const content = this.buildReport({ ...rest, title });
    await shareText(content, title);
    return content;
  }

  /**
   * Subscribe to log changes
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    // Return unsubscribe function
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Notify listeners once after a burst of logs. Deferred because a log can be
   * recorded while React is rendering, when listeners must not set state.
   */
  private scheduleNotify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.notifyListeners();
    }, 0);
  }

  /**
   * Notify all listeners of log changes
   */
  private notifyListeners(): void {
    this.listeners.forEach(listener => listener());
  }
}

// Export singleton instance
export const logger = new QALogger();
