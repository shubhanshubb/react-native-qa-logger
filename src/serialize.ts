/**
 * JSON.stringify that never throws.
 *
 * Handles the values that routinely appear in logged `data` / request bodies
 * but break `JSON.stringify`: circular references, BigInt, and Error objects
 * (whose useful fields are non-enumerable). Falls back to `String(value)` if
 * serialization still fails for any reason.
 */
export function safeStringify(value: any, indent?: number): string {
  // Objects on the path from the root to the current value. Only a repeat on
  // this path is circular; the same object in two places is kept in both.
  const ancestors: any[] = [];

  function replacer(this: any, _key: string, val: any) {
    if (typeof val === 'bigint') {
      return `${val.toString()}n`;
    }
    if (val instanceof Error) {
      return { name: val.name, message: val.message, stack: val.stack };
    }
    if (typeof val === 'object' && val !== null) {
      while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
        ancestors.pop();
      }
      if (ancestors.includes(val)) {
        return '[Circular]';
      }
      ancestors.push(val);
    }
    return val;
  }

  try {
    return JSON.stringify(value, replacer, indent);
  } catch {
    try {
      return String(value);
    } catch {
      return '[Unserializable]';
    }
  }
}
