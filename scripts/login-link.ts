// A CRM login link for local testing, without sending an email (Supabase's free plan sends only
// a few auth emails per hour, and its built-in sender may only reach the project's own members).
//
//   npm run login-link -- ana@clinica.mx
//
// Only for an active staff email. Prints a http://localhost:3000 link that works in any browser
// once `npm run dev` is running. Uses the service role: laptop only, never in the app.

import { escapeLike, loginEmail } from "@/app/(crm)/_lib/login-logic";
import { db } from "@/lib/db/server";

const BASE = "http://localhost:3000";

async function main() {
  const email = loginEmail(process.argv[2]);
  if (!email) throw new Error("Uso: npm run login-link -- tu@clinica.com");

  const { data: staff, error } = await db()
    .from("therapists")
    .select("full_name")
    .eq("active", true)
    .ilike("email", escapeLike(email))
    .limit(1);
  if (error) throw new Error(`no se pudo revisar el equipo (${error.code})`);
  if (!staff?.length) throw new Error(`${email} no es un correo activo del equipo de ninguna clínica`);

  const { data, error: linkError } = await db().auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !data.properties?.hashed_token) throw new Error(`Supabase no generó el enlace (${linkError?.code ?? "sin token"})`);

  const link = `${BASE}/auth/confirm?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=email`; // "email" accepts both a sign-up token (first login) and a magic-link token
  console.log(`Enlace de acceso para ${staff[0].full_name} (sirve una vez, caduca en 1 hora):\n\n${link}\n`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1; // not process.exit(): it trips a libuv assertion on Windows
});
