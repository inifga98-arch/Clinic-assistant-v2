"use server";

import { headers } from "next/headers";
import { db } from "@/lib/db/server";
import { escapeLike, loginEmail } from "../_lib/login-logic";
import { crmClient } from "../_lib/supabase";

export type LoginState =
  | { status: "idle" }
  | { status: "error"; message: string; email: string }
  | { status: "sent"; email: string };

const SEND_FAILED = "No pudimos enviar el enlace. Intenta de nuevo en unos minutos.";

/**
 * Is this an active staff email in any clinic? The one service-role read in the CRM: it runs
 * before anyone is logged in, answers yes or no, and nothing it reads reaches the browser.
 */
async function isActiveStaff(email: string): Promise<boolean> {
  const { data, error } = await db()
    .from("therapists")
    .select("id")
    .eq("active", true)
    .ilike("email", escapeLike(email))
    .limit(1);
  if (error) throw new Error(`staff lookup failed (${error.code})`);
  return (data ?? []).length > 0;
}

/** The address the link should come back to: the site the form was sent from. */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin && /^https?:\/\/[^/\s]+$/.test(origin)) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * "Enviar enlace de acceso". Only an active staff email gets an email, but every valid email
 * sees the same "sent" message, so the page never reveals who works at a clinic.
 */
export async function sendLoginLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const typed = String(formData.get("email") ?? "");
  const email = loginEmail(typed);
  if (!email) {
    return { status: "error", message: "Escribe tu correo completo, por ejemplo nombre@clinica.com.", email: typed.trim() };
  }

  try {
    if (await isActiveStaff(email)) {
      const supabase = await crmClient();
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${await requestOrigin()}/auth/confirm`, shouldCreateUser: true },
      });
      if (error) {
        console.error("CRM login: could not send the link", error.status, error.code);
        return { status: "error", message: SEND_FAILED, email };
      }
    }
  } catch (err) {
    console.error("CRM login:", err instanceof Error ? err.message : err);
    return { status: "error", message: SEND_FAILED, email };
  }
  return { status: "sent", email };
}
