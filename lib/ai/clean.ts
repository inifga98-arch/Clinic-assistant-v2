// Garbled AI output (pure). Rarely the model returns control characters where accented letters
// or "°" should be ("flexi\u0003n", "140\u000b"); found in the pilot rehearsal. Newlines and tabs
// are fine. No runtime imports so the checks can test it.

// C0 control characters except tab (\t, 9), newline (\n, 10) and carriage return (\r, 13).
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const CONTROL_ALL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Any string anywhere in the value has a control character. */
export function hasControlChars(value: unknown): boolean {
  if (typeof value === "string") return CONTROL.test(value);
  if (Array.isArray(value)) return value.some(hasControlChars);
  if (value && typeof value === "object") return Object.values(value).some(hasControlChars);
  return false;
}

/** The same value with control characters removed from every string. */
export function stripControlChars<T>(value: T): T {
  if (typeof value === "string") return value.replace(CONTROL_ALL, "") as T;
  if (Array.isArray(value)) return value.map(stripControlChars) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripControlChars(v)])) as T;
  }
  return value;
}
