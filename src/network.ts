import type { AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';
import { logger } from './logger';
import { safeStringify } from './serialize';

/**
 * Default sensitive headers to filter
 */
const DEFAULT_SENSITIVE_HEADERS = [
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'access-token',
  'refresh-token',
];

/**
 * Configuration for network logger
 */
export interface NetworkLoggerConfig {
  sensitiveHeaders?: string[];
  maxBodyLength?: number;
  /**
   * Keep the real values of sensitive request headers in memory, so a request
   * can be copied as a working cURL command. They are never exported, shared
   * with a log or persisted. Default: false
   */
  allowRawCopy?: boolean;
}

/** Unredacted request headers for the logger, when the app opted in. */
function rawHeadersFor(
  headers: Record<string, any> | undefined,
  config: NetworkLoggerConfig
): Record<string, string> | undefined {
  return config.allowRawCopy ? filterSensitiveHeaders(headers, []) : undefined;
}

interface AxiosLikeInstance {
  interceptors: {
    request: {
      use: (
        onFulfilled?: (value: any) => any,
        onRejected?: (error: any) => any
      ) => any;
    };
    response: {
      use: (
        onFulfilled?: (value: any) => any,
        onRejected?: (error: any) => any
      ) => any;
    };
  };
}

/**
 * Store request start times
 */
const requestTimings = new Map<string, number>();

/**
 * Filter sensitive headers from headers object
 */
function filterSensitiveHeaders(
  headers: Record<string, any> | undefined,
  sensitiveHeaders: string[]
): Record<string, string> {
  if (!headers) return {};

  const filtered: Record<string, string> = {};
  const sensitiveSet = new Set(sensitiveHeaders.map(h => h.toLowerCase()));

  Object.keys(headers).forEach(key => {
    if (sensitiveSet.has(key.toLowerCase())) {
      filtered[key] = '[REDACTED]';
    } else {
      filtered[key] = String(headers[key]);
    }
  });

  return filtered;
}

function normalizeHeaders(
  headers?: RequestInit['headers'] | Record<string, any>
): Record<string, string> {
  if (!headers) {
    return {};
  }

  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const normalized: Record<string, string> = {};
    headers.forEach((value, key) => {
      normalized[key] = value;
    });
    return normalized;
  }

  if (Array.isArray(headers)) {
    return headers.reduce<Record<string, string>>((acc, [key, value]) => {
      acc[String(key)] = String(value);
      return acc;
    }, {});
  }

  return Object.keys(headers).reduce<Record<string, string>>((acc, key) => {
    acc[key] = String((headers as Record<string, any>)[key]);
    return acc;
  }, {});
}

/**
 * Estimate the byte size of a request/response body.
 * Returns undefined when the size can't be determined.
 */
function estimateBodySize(body: any): number | undefined {
  if (body === undefined || body === null) return undefined;

  try {
    const str = typeof body === 'string' ? body : safeStringify(body);
    if (str === undefined) return undefined;

    // Prefer Blob byte length when available (multi-byte safe)
    if (typeof Blob !== 'undefined') {
      return new Blob([str]).size;
    }

    return str.length;
  } catch {
    return undefined;
  }
}

/**
 * Truncate body if too large
 */
function truncateBody(body: any, maxLength: number = 10000): any {
  if (!body) return body;

  const bodyStr = typeof body === 'string' ? body : safeStringify(body);

  if (bodyStr && bodyStr.length > maxLength) {
    return `${bodyStr.substring(0, maxLength)}... [truncated]`;
  }

  return body;
}

/**
 * Generate unique request ID
 */
let requestCounter = 0;

function generateRequestId(config: AxiosRequestConfig): string {
  requestCounter += 1;
  return `${config.method}-${config.url}-${requestCounter}`;
}

/**
 * Setup network logging for Axios instance
 */
export function setupAxiosLogger(
  axiosInstance: AxiosInstance,
  config: NetworkLoggerConfig = {}
): void {
  if (!logger.isEnabled()) {
    return;
  }

  const sensitiveHeaders = [
    ...DEFAULT_SENSITIVE_HEADERS,
    ...(config.sensitiveHeaders || []),
  ];

  // Request interceptor
  axiosInstance.interceptors.request.use(
    (requestConfig) => {
      const requestId = generateRequestId(requestConfig);

      // Store start time
      requestTimings.set(requestId, Date.now());

      // Store request ID in config for later retrieval
      (requestConfig as any).__requestId = requestId;

      return requestConfig;
    },
    (error) => {
      return Promise.reject(error);
    }
  );

  // Response interceptor
  axiosInstance.interceptors.response.use(
    (response: AxiosResponse) => {
      const requestConfig = response.config;
      const requestId = (requestConfig as any).__requestId;

      // Calculate duration
      const startTime = requestTimings.get(requestId);
      const duration = startTime ? Date.now() - startTime : undefined;

      // Clean up timing
      if (requestId) {
        requestTimings.delete(requestId);
      }

      const responseHeaders = response.headers as Record<string, any> | undefined;

      // Log the network request
      logger.network({
        message: `${requestConfig.method?.toUpperCase()} ${response.status} ${requestConfig.url}`,
        url: requestConfig.url || '',
        method: requestConfig.method?.toUpperCase() || 'GET',
        statusCode: response.status,
        duration,
        requestHeaders: filterSensitiveHeaders(requestConfig.headers as any, sensitiveHeaders),
        requestBody: truncateBody(requestConfig.data, config.maxBodyLength),
        responseHeaders: filterSensitiveHeaders(responseHeaders as any, sensitiveHeaders),
        responseBody: truncateBody(response.data, config.maxBodyLength),
        contentType: responseHeaders?.['content-type'] || responseHeaders?.['Content-Type'],
        requestSize: estimateBodySize(requestConfig.data),
        responseSize: estimateBodySize(response.data),
      }, rawHeadersFor(requestConfig.headers as any, config));

      return response;
    },
    (error: AxiosError) => {
      const requestConfig = error.config;

      if (requestConfig) {
        const requestId = (requestConfig as any).__requestId;

        // Calculate duration
        const startTime = requestTimings.get(requestId);
        const duration = startTime ? Date.now() - startTime : undefined;

        // Clean up timing
        if (requestId) {
          requestTimings.delete(requestId);
        }

        // Log the failed network request
        logger.network({
          message: `${requestConfig.method?.toUpperCase()} ${error.response?.status || 'ERROR'} ${requestConfig.url}`,
          url: requestConfig.url || '',
          method: requestConfig.method?.toUpperCase() || 'GET',
          statusCode: error.response?.status,
          duration,
          requestHeaders: filterSensitiveHeaders(requestConfig.headers as any, sensitiveHeaders),
          requestBody: truncateBody(requestConfig.data, config.maxBodyLength),
          responseHeaders: error.response
            ? filterSensitiveHeaders(error.response.headers as any, sensitiveHeaders)
            : undefined,
          responseBody: error.response
            ? truncateBody(error.response.data, config.maxBodyLength)
            : undefined,
          contentType: (error.response?.headers as Record<string, any> | undefined)?.[
            'content-type'
          ],
          requestSize: estimateBodySize(requestConfig.data),
          responseSize: error.response ? estimateBodySize(error.response.data) : undefined,
          error: error.message,
        }, rawHeadersFor(requestConfig.headers as any, config));
      }

      return Promise.reject(error);
    }
  );
}

function isAxiosLikeInstance(value: unknown): value is AxiosLikeInstance {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as AxiosLikeInstance;
  return Boolean(
    typeof candidate.interceptors?.request?.use === 'function' &&
    typeof candidate.interceptors?.response?.use === 'function'
  );
}

/**
 * Setup network logging across the app.
 * - `setupNetworkLogger()` or `setupNetworkLogger(config)` enables fetch + XHR logging.
 * - `setupNetworkLogger(axiosInstance, config)` preserves the older Axios-specific setup.
 */
export function setupNetworkLogger(): void;
export function setupNetworkLogger(config: NetworkLoggerConfig): void;
export function setupNetworkLogger(
  axiosInstance: AxiosInstance,
  config?: NetworkLoggerConfig
): void;
export function setupNetworkLogger(
  arg1?: AxiosInstance | NetworkLoggerConfig,
  arg2: NetworkLoggerConfig = {}
): void {
  if (isAxiosLikeInstance(arg1)) {
    setupAxiosLogger(arg1 as AxiosInstance, arg2);
    return;
  }

  const config = (arg1 as NetworkLoggerConfig | undefined) || {};
  setupAllNetworkLoggers(config);
}

// ============================================
// FETCH INTERCEPTOR - Works with global fetch
// ============================================

let originalFetch: typeof fetch | null = null;

// React Native's fetch is built on XMLHttpRequest and opens it synchronously.
// Set while the original fetch is being called, so the XHR logger can skip
// that request instead of logging it a second time.
let insideFetch = false;

// Requests React Native makes to Metro in development, not app traffic
const METRO_REQUEST = /^https?:\/\/[^/]+\/(symbolicate|open-stack-frame|open-url)$/;

const BINARY_CONTENT = /^(image|audio|video|font)\/|octet-stream|pdf|zip/i;

async function readResponseBody(response: Response, contentType: string): Promise<any> {
  if (BINARY_CONTENT.test(contentType)) {
    return `[${contentType} response]`;
  }
  const text = await response.text();
  if (contentType.includes('json')) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

/**
 * Setup network logging for global fetch
 * Call this once at app startup to intercept all fetch calls
 */
export function setupFetchLogger(config: NetworkLoggerConfig = {}): void {
  if (!logger.isEnabled()) {
    return;
  }

  // Avoid double-wrapping
  if (originalFetch) {
    return;
  }

  const sensitiveHeaders = [
    ...DEFAULT_SENSITIVE_HEADERS,
    ...(config.sensitiveHeaders || []),
  ];

  // Store original fetch
  originalFetch = global.fetch;

  // Replace global fetch
  global.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const startTime = Date.now();
    const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : request?.url || String(input);
    if (METRO_REQUEST.test(url)) {
      insideFetch = true;
      try {
        return originalFetch!(input, init);
      } finally {
        insideFetch = false;
      }
    }
    const method = init?.method || request?.method || 'GET';
    const mergedHeaders = init?.headers || request?.headers;

    let requestBody: any = null;
    const requestInitBody = init?.body;
    if (requestInitBody) {
      try {
        requestBody = typeof requestInitBody === 'string'
          ? JSON.parse(requestInitBody)
          : requestInitBody;
      } catch {
        requestBody = requestInitBody;
      }
    }

    try {
      let pending: Promise<Response>;
      insideFetch = true;
      try {
        pending = originalFetch!(input, init);
      } finally {
        insideFetch = false;
      }

      const response = await pending;
      const duration = Date.now() - startTime;

      // Read a clone in the background, so logging never delays the app.
      let clone: Response | null = null;
      try {
        clone = response.clone();
      } catch {
        // Some responses can't be cloned; log without a body.
      }

      const logResponse = async () => {
        const contentType = response.headers.get('content-type') || '';
        let responseBody: any = '[Unable to read response body]';
        if (clone) {
          try {
            responseBody = await readResponseBody(clone, contentType);
          } catch {
            // Keep the placeholder
          }
        }

        const responseHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          responseHeaders[key] = value;
        });
        const contentLength = response.headers.get('content-length');

        logger.network({
          message: `${method.toUpperCase()} ${response.status} ${url}`,
          url,
          method: method.toUpperCase(),
          statusCode: response.status,
          duration,
          requestHeaders: filterSensitiveHeaders(normalizeHeaders(mergedHeaders), sensitiveHeaders),
          requestBody: truncateBody(requestBody, config.maxBodyLength),
          responseHeaders: filterSensitiveHeaders(responseHeaders, sensitiveHeaders),
          responseBody: truncateBody(responseBody, config.maxBodyLength),
          contentType: contentType || undefined,
          requestSize: estimateBodySize(requestInitBody),
          responseSize: contentLength ? Number(contentLength) : estimateBodySize(responseBody),
        }, rawHeadersFor(normalizeHeaders(mergedHeaders), config));
      };
      logResponse().catch(() => {});

      return response;
    } catch (error: any) {
      const duration = Date.now() - startTime;

      // Log the failed request
      logger.network({
        message: `${method.toUpperCase()} ERROR ${url}`,
        url,
        method: method.toUpperCase(),
        duration,
        requestHeaders: filterSensitiveHeaders(normalizeHeaders(mergedHeaders), sensitiveHeaders),
        requestBody: truncateBody(requestBody, config.maxBodyLength),
        error: error.message || 'Network request failed',
      }, rawHeadersFor(normalizeHeaders(mergedHeaders), config));

      throw error;
    }
  };
}

/**
 * Restore original fetch
 */
export function restoreFetchLogger(): void {
  if (originalFetch) {
    global.fetch = originalFetch;
    originalFetch = null;
  }
}

// ============================================
// XMLHttpRequest INTERCEPTOR - Works with any XHR-based library
// ============================================

let originalXHROpen: typeof XMLHttpRequest.prototype.open | null = null;
let originalXHRSend: typeof XMLHttpRequest.prototype.send | null = null;
let originalXHRSetRequestHeader: typeof XMLHttpRequest.prototype.setRequestHeader | null = null;

/**
 * Setup network logging for XMLHttpRequest
 * This will intercept any library using XHR (jQuery.ajax, superagent, etc.)
 */
export function setupXHRLogger(config: NetworkLoggerConfig = {}): void {
  if (!logger.isEnabled()) {
    return;
  }

  // Avoid double-wrapping
  if (originalXHROpen) {
    return;
  }

  const sensitiveHeaders = [
    ...DEFAULT_SENSITIVE_HEADERS,
    ...(config.sensitiveHeaders || []),
  ];

  // Store original methods
  originalXHROpen = XMLHttpRequest.prototype.open;
  originalXHRSend = XMLHttpRequest.prototype.send;
  originalXHRSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  // Override open
  XMLHttpRequest.prototype.open = function(
    method: string,
    url: string | URL,
    async: boolean = true,
    username?: string | null,
    password?: string | null
  ): void {
    (this as any).__qaLogger = insideFetch || METRO_REQUEST.test(url.toString())
      ? undefined
      : {
          method,
          url: url.toString(),
          startTime: 0,
          requestHeaders: {},
        };

    return originalXHROpen!.call(this, method, url.toString(), async, username, password);
  };

  // Override setRequestHeader to capture headers
  XMLHttpRequest.prototype.setRequestHeader = function(name: string, value: string): void {
    if ((this as any).__qaLogger) {
      (this as any).__qaLogger.requestHeaders[name] = value;
    }
    return originalXHRSetRequestHeader!.call(this, name, value);
  };

  // Override send
  XMLHttpRequest.prototype.send = function(body?: any): void {
    const qaLogger = (this as any).__qaLogger;

    if (qaLogger) {
      qaLogger.startTime = Date.now();
      qaLogger.requestBody = body;

      // Add load listener
      this.addEventListener('load', function() {
        // Ignore listeners left over from an earlier use of this XHR
        if ((this as any).__qaLogger !== qaLogger) return;

        const duration = Date.now() - qaLogger.startTime;

        let responseBody: any = null;
        // `responseText` is only readable when responseType is '' or 'text';
        // accessing it for 'blob'/'arraybuffer' throws, so branch on the type.
        const responseType = this.responseType;
        try {
          if (responseType === '' || responseType === 'text') {
            const text = this.responseText;
            const contentType = this.getResponseHeader('content-type') || '';
            if (contentType.includes('application/json') && text) {
              try {
                responseBody = JSON.parse(text);
              } catch {
                responseBody = text;
              }
            } else {
              responseBody = text;
            }
          } else if (responseType === 'json') {
            responseBody = this.response;
          } else {
            // blob / arraybuffer / document — not text-serializable
            responseBody = `[${responseType} response]`;
          }
        } catch {
          responseBody = '[Unable to read response body]';
        }

        // Parse response headers
        const responseHeaders: Record<string, string> = {};
        const headerStr = this.getAllResponseHeaders() || '';
        headerStr.split('\r\n').forEach(line => {
          const separator = line.indexOf(':');
          if (separator > 0) {
            responseHeaders[line.slice(0, separator)] = line.slice(separator + 1).trim();
          }
        });

        const contentType = this.getResponseHeader('content-type') || undefined;
        const contentLength = this.getResponseHeader('content-length');

        logger.network({
          message: `${qaLogger.method.toUpperCase()} ${this.status} ${qaLogger.url}`,
          url: qaLogger.url,
          method: qaLogger.method.toUpperCase(),
          statusCode: this.status,
          duration,
          requestHeaders: filterSensitiveHeaders(qaLogger.requestHeaders, sensitiveHeaders),
          requestBody: truncateBody(qaLogger.requestBody, config.maxBodyLength),
          responseHeaders: filterSensitiveHeaders(responseHeaders, sensitiveHeaders),
          responseBody: truncateBody(responseBody, config.maxBodyLength),
          contentType,
          requestSize: estimateBodySize(qaLogger.requestBody),
          responseSize: contentLength ? Number(contentLength) : estimateBodySize(responseBody),
        }, rawHeadersFor(qaLogger.requestHeaders, config));
      });

      // Requests that never got a response
      const failures: Array<['error' | 'timeout' | 'abort', string]> = [
        ['error', 'Network request failed'],
        ['timeout', 'Network request timed out'],
        ['abort', 'Network request aborted'],
      ];
      failures.forEach(([event, error]) => {
        this.addEventListener(event, () => {
          if ((this as any).__qaLogger !== qaLogger) return;

          logger.network({
            message: `${qaLogger.method.toUpperCase()} ERROR ${qaLogger.url}`,
            url: qaLogger.url,
            method: qaLogger.method.toUpperCase(),
            duration: Date.now() - qaLogger.startTime,
            requestHeaders: filterSensitiveHeaders(qaLogger.requestHeaders, sensitiveHeaders),
            requestBody: truncateBody(qaLogger.requestBody, config.maxBodyLength),
            error,
          }, rawHeadersFor(qaLogger.requestHeaders, config));
        });
      });
    }

    return originalXHRSend!.call(this, body);
  };
}

/**
 * Restore original XMLHttpRequest
 */
export function restoreXHRLogger(): void {
  if (originalXHROpen) {
    XMLHttpRequest.prototype.open = originalXHROpen;
    originalXHROpen = null;
  }
  if (originalXHRSend) {
    XMLHttpRequest.prototype.send = originalXHRSend;
    originalXHRSend = null;
  }
  if (originalXHRSetRequestHeader) {
    XMLHttpRequest.prototype.setRequestHeader = originalXHRSetRequestHeader;
    originalXHRSetRequestHeader = null;
  }
}

// ============================================
// UNIVERSAL SETUP - Setup all network loggers
// ============================================

/**
 * Setup all network loggers (Fetch + XHR)
 * This will capture requests from fetch, axios (when not using interceptor),
 * superagent, jQuery.ajax, and any other HTTP client
 */
export function setupAllNetworkLoggers(config: NetworkLoggerConfig = {}): void {
  setupFetchLogger(config);
  setupXHRLogger(config);
}

/**
 * Restore all network loggers
 */
export function restoreAllNetworkLoggers(): void {
  restoreFetchLogger();
  restoreXHRLogger();
}

// ============================================
// MANUAL LOGGING - For custom HTTP clients
// ============================================

interface ManualNetworkLogParams {
  url: string;
  method: string;
  statusCode?: number;
  duration?: number;
  requestHeaders?: Record<string, string>;
  requestBody?: any;
  responseHeaders?: Record<string, string>;
  responseBody?: any;
  contentType?: string;
  requestSize?: number;
  responseSize?: number;
  error?: string;
}

/**
 * Manually log a network request
 * Use this for custom HTTP clients or when automatic interception isn't possible
 */
export function logNetworkRequest(params: ManualNetworkLogParams): void {
  if (!logger.isEnabled()) {
    return;
  }

  logger.network({
    message: `${params.method.toUpperCase()} ${params.statusCode || 'PENDING'} ${params.url}`,
    ...params,
    requestSize: params.requestSize ?? estimateBodySize(params.requestBody),
    responseSize: params.responseSize ?? estimateBodySize(params.responseBody),
  });
}

/**
 * Create a wrapper for timing network requests manually
 */
export function createNetworkTimer(): {
  start: () => void;
  end: () => number;
} {
  let startTime = 0;

  return {
    start: () => {
      startTime = Date.now();
    },
    end: () => {
      return Date.now() - startTime;
    },
  };
}
