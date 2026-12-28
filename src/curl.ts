import { NetworkLogEntry } from './types';
import { safeStringify } from './serialize';
import { getRawHeaders } from './rawHeaders';

/**
 * Escape a value for safe use inside single-quoted shell strings.
 * Turns `'` into `'\''` so the command stays a single argument.
 */
function shellEscape(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Build a runnable `curl` command from a network log entry.
 *
 * Note: request headers are stored redacted (sensitive values appear as
 * `[REDACTED]`), so the generated command may need real credentials filled
 * in before it will authenticate — this keeps secrets out of shared logs.
 *
 * With `raw`, the real header values are used when `allowRawCopy` kept them.
 */
export function buildCurlCommand(log: NetworkLogEntry, options: { raw?: boolean } = {}): string {
  const headers = (options.raw && getRawHeaders(log)) || log.requestHeaders;
  const parts: string[] = [`curl -X ${log.method.toUpperCase()}`];

  parts.push(shellEscape(log.url));

  if (headers) {
    Object.entries(headers).forEach(([key, value]) => {
      parts.push(`-H ${shellEscape(`${key}: ${value}`)}`);
    });
  }

  if (log.requestBody !== undefined && log.requestBody !== null && log.requestBody !== '') {
    const body =
      typeof log.requestBody === 'string'
        ? log.requestBody
        : safeStringify(log.requestBody);
    parts.push(`--data ${shellEscape(body)}`);
  }

  // Join with line continuations for readability
  return parts.join(' \\\n  ');
}
