// CRM login (pure): read the typed email and the login link's parameters.
// No runtime "@/" imports and no "server-only" so scripts/check-crm.mts can test it.

/** The typed email, trimmed and lower case, or null when it isn't a plausible address. */
export function loginEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254) return null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

/** For `ilike`: case-insensitive equality without "_" or "%" acting as wildcards. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export type LinkType = "email" | "magiclink";
export type ConfirmTarget = { kind: "code"; code: string } | { kind: "token"; tokenHash: string; type: LinkType };

/**
 * What a login link carries: Supabase's default email sends `?code=` (PKCE, same browser only);
 * the `token_hash` template and `npm run login-link` send `?token_hash=&type=` (any browser).
 * Anything else (an expired link comes back with `?error=`) is null.
 */
export function confirmTarget(params: Record<string, string | null | undefined>): ConfirmTarget | null {
  if (params.code) return { kind: "code", code: params.code };
  const type = params.type;
  if (params.token_hash && (type === "email" || type === "magiclink")) {
    return { kind: "token", tokenHash: params.token_hash, type };
  }
  return null;
}
