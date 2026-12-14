/**
 * Recursively removes keys starting with '$' or containing '.' from user objects
 * to guard against MongoDB operator injection.
 */
export function sanitizeMongoPayload(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMongoPayload(item, depth + 1));
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    const result = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      result[key] = sanitizeMongoPayload(val, depth + 1);
    }
    return result;
  }
  if (typeof value === 'string') {
    return value.replace(/\0/g, '').trim();
  }
  return value;
}

/**
 * Escapes CSV cell values and mitigates formula injection (=, +, -, @, \t, \r).
 */
export function escapeCsvCell(raw) {
  if (raw === null || raw === undefined) return '""';
  let str = String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}
