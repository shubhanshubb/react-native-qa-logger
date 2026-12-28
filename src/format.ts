import { NetworkLogEntry } from './types';
import { safeStringify } from './serialize';
import { buildCurlCommand } from './curl';

function bodyToString(body: any): string | undefined {
  if (body === undefined || body === null || body === '') return undefined;
  return typeof body === 'string' ? body : safeStringify(body);
}

/**
 * Build a `fetch()` snippet from a network log entry.
 *
 * Sensitive headers stay `[REDACTED]`, as in `buildCurlCommand`.
 */
export function buildFetchSnippet(log: NetworkLogEntry): string {
  const options: Record<string, any> = { method: log.method.toUpperCase() };
  if (log.requestHeaders && Object.keys(log.requestHeaders).length > 0) {
    options.headers = log.requestHeaders;
  }
  const body = bodyToString(log.requestBody);
  if (body !== undefined) {
    options.body = body;
  }
  return `await fetch(${JSON.stringify(log.url)}, ${JSON.stringify(options, null, 2)});`;
}

/**
 * Build one shell script with a `curl` command for every request.
 */
export function buildCurlScript(logs: NetworkLogEntry[]): string {
  return logs
    .map(log => {
      const result = log.statusCode || log.error || 'no response';
      const title = `# ${new Date(log.timestamp).toISOString()} (${result})`.replace(/[\r\n]+/g, ' ');
      return `${title}\n${buildCurlCommand(log)}`;
    })
    .join('\n\n');
}

function toNameValue(values?: Record<string, string>) {
  return Object.entries(values || {}).map(([name, value]) => ({ name, value: String(value) }));
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function parseQuery(url: string) {
  const query = url.split('#')[0].split('?').slice(1).join('?');
  return query
    .split('&')
    .filter(Boolean)
    .map(pair => {
      const [name, ...value] = pair.split('=');
      return { name: decode(name), value: decode(value.join('=')) };
    });
}

function findHeader(headers: Record<string, string> | undefined, name: string): string | undefined {
  const key = Object.keys(headers || {}).find(header => header.toLowerCase() === name);
  return key && headers ? headers[key] : undefined;
}

/**
 * Build a HAR 1.2 archive, which opens in Chrome DevTools, Charles and Proxyman.
 */
export function buildHar(logs: NetworkLogEntry[]): string {
  const entries = logs.map(log => {
    const duration = log.duration ?? 0;
    const requestBody = bodyToString(log.requestBody);
    const responseBody = bodyToString(log.responseBody);

    return {
      // Logs are recorded when a request ends
      startedDateTime: new Date(log.timestamp - duration).toISOString(),
      time: duration,
      request: {
        method: log.method.toUpperCase(),
        url: log.url,
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: toNameValue(log.requestHeaders),
        queryString: parseQuery(log.url),
        ...(requestBody !== undefined && {
          postData: {
            mimeType: findHeader(log.requestHeaders, 'content-type') || 'application/json',
            text: requestBody,
          },
        }),
        headersSize: -1,
        bodySize: log.requestSize ?? (requestBody === undefined ? 0 : -1),
      },
      response: {
        status: log.statusCode ?? 0,
        statusText: '',
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: toNameValue(log.responseHeaders),
        content: {
          size: log.responseSize ?? responseBody?.length ?? 0,
          mimeType: log.contentType || 'application/octet-stream',
          ...(responseBody !== undefined && { text: responseBody }),
        },
        redirectURL: '',
        headersSize: -1,
        bodySize: log.responseSize ?? -1,
      },
      cache: {},
      timings: { send: 0, wait: duration, receive: 0 },
      ...(log.error && { comment: log.error }),
    };
  });

  return JSON.stringify(
    { log: { version: '1.2', creator: { name: 'react-native-qa-logger', version: '1.3.0' }, entries } },
    null,
    2
  );
}
