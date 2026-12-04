// Runs before CRM pages (never on /api: the WhatsApp webhook and cron must not be touched).
// Refreshes the Supabase session cookie and sends logged-out visitors to /login. This check is
// optimistic only: every page and action checks the login again with getStaff()
// (app/(crm)/_lib/staff.ts). Design: docs/superpowers/specs/2026-12-03-crm-login-patient-list-design.md.
import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { proxyRedirects } from "./app/(crm)/_lib/login-logic";

export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Misconfigured: let the page show its own error rather than break every route here.
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        for (const [h, v] of Object.entries(headers)) response.headers.set(h, v);
      },
    },
  });

  let loggedIn: boolean;
  try {
    const { data, error } = await supabase.auth.getClaims();
    // Supabase unreachable: don't log anyone out over a network blip; the page's own check decides.
    if (error && isAuthRetryableFetchError(error)) return response;
    loggedIn = Boolean(data?.claims);
  } catch {
    return response;
  }

  if (proxyRedirects({ method: request.method, path: request.nextUrl.pathname, loggedIn })) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = "";
    const redirect = NextResponse.redirect(to);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!api(?:/|$)|_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
