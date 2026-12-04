import { NextResponse, type NextRequest } from "next/server";
import { confirmTarget } from "../../_lib/login-logic";
import { crmClient } from "../../_lib/supabase";

/**
 * Where the login link lands. Turns it into the session cookie and opens the patient list;
 * an expired, reused or malformed link goes back to /login with "El enlace ya no es válido".
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const target = confirmTarget({ code: sp.get("code"), token_hash: sp.get("token_hash"), type: sp.get("type") });

  let ok = false;
  if (target) {
    const supabase = await crmClient();
    const { error } =
      target.kind === "code"
        ? await supabase.auth.exchangeCodeForSession(target.code)
        : await supabase.auth.verifyOtp({ token_hash: target.tokenHash, type: target.type });
    if (error) console.error("CRM login: link refused", error.status, error.code);
    ok = !error;
  }
  return NextResponse.redirect(new URL(ok ? "/pacientes" : "/login?error=enlace", request.url));
}
