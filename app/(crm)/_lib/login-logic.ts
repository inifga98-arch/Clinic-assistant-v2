// CRM login (pure): read the typed email and the login link's parameters.
// No runtime "@/" imports and no "server-only" so scripts/check-crm.mts can test it.

/**
 * The typed email, trimmed and lower case, or null when it isn't a plausible address. A strict
 * character set on purpose: the staff check uses `ilike`, where PostgREST reads `*` (and SQL
 * reads `%`, `_`) as wildcards, so "*@clinica.mx" must never get this far.
 */
export function loginEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254) return null;
  return /^[a-z0-9._+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email) ? email : null;
}

/**
 * A Supabase refusal to send that the page shows as "sent": rate limits only ever happen for
 * staff emails (strangers never reach Supabase), so showing them would reveal who is staff.
 * Typical case: the same person pressing the button twice within a minute.
 */
export function quietLinkError(error: { status?: number; code?: string }): boolean {
  return error.status === 429 || /rate_limit/.test(error.code ?? "");
}

const PUBLIC_PATHS = ["/login", "/auth", "/sin-acceso"];

/**
 * proxy.ts: send a logged-out visitor to /login. Only for page loads (GET/HEAD): a server action
 * is a POST that checks the login itself, and redirecting it would replay the POST on /login.
 */
export function proxyRedirects(req: { method: string; path: string; loggedIn: boolean }): boolean {
  if (req.loggedIn || (req.method !== "GET" && req.method !== "HEAD")) return false;
  return !PUBLIC_PATHS.some((p) => req.path === p || req.path.startsWith(`${p}/`));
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
