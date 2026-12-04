import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { requireEnv } from "@/lib/env";

/**
 * Supabase as the logged-in staff member: public key + the session cookie, so RLS limits every
 * read to their clinic. CRM pages read only through this, never through `lib/db/server.ts`.
 * Create one per request (the library attaches no-cache headers to the first cookie write).
 */
export async function crmClient() {
  const cookieStore = await cookies();
  return createServerClient(requireEnv("NEXT_PUBLIC_SUPABASE_URL"), requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components can't write cookies; proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

/** The logged-in email from a verified token, or null (no session, expired, or invalid). */
export async function sessionEmail(): Promise<string | null> {
  const supabase = await crmClient();
  const { data, error } = await supabase.auth.getClaims();
  const email = data?.claims?.email;
  return !error && typeof email === "string" && email ? email.toLowerCase() : null;
}
