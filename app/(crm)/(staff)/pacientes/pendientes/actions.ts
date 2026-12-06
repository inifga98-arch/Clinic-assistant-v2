"use server";

import { revalidatePath } from "next/cache";
import { sendWelcomeTemplate } from "@/lib/agents/patient/welcome";
import { DEMO_REASON } from "@/lib/agents/therapist/onboarding-format";
import { db } from "@/lib/db/server";
import {
  parseSelection,
  PENDING_PATH,
  reassignPlan,
  reassignText,
  recentlyWelcomed,
  WELCOME_MAX,
  WELCOME_RESEND_DAYS,
  welcomeSummary,
  type WelcomeOutcome,
} from "../../../_lib/pending-logic";
import { requireAdmin } from "../../../_lib/staff";
import { crmClient } from "../../../_lib/supabase";
import { NOT_PRACTICE } from "../../equipo/data";

// Pendientes bulk actions (onboarding screen 3). Staff may only read (staff_read policies), so each
// action checks requireAdmin() first, whatever the page showed, and limits every write to the
// admin's clinic. Writes `patients.assigned_therapist_id` only; never clinical tables.
// Design: docs/superpowers/specs/2026-12-05-crm-pendientes-design.md

export type BulkState = { ok: boolean; title: string; note: string | null; attempt: number } | null;

const NOT_ADMIN = "Solo quien administra el equipo puede hacer esto.";
const RELOAD = "Recarga la página y vuelve a elegir a los pacientes.";
/** Keeps each update's address short (an `in` filter of ids goes in the URL). */
const CHUNK = 100;
/** Twilio calls at a time while sending welcomes. */
const PARALLEL = 5;

function refresh() {
  revalidatePath(PENDING_PATH);
  revalidatePath("/pacientes");
  revalidatePath("/equipo");
}

/**
 * "Reasignar a…": each selected patient moves only if it is still with the therapist the page
 * showed (compare-and-set, as Flow F and Equipo), still active and not a practice patient.
 */
export async function reassignPatients(prev: BulkState, formData: FormData): Promise<BulkState> {
  const attempt = (prev?.attempt ?? 0) + 1;
  const fail = (title: string): BulkState => ({ ok: false, title, note: null, attempt });
  const admin = await requireAdmin();
  if (!admin) return fail(NOT_ADMIN);

  const selection = parseSelection(formData.getAll("patient"));
  if (!selection) return fail(RELOAD);
  const receiverId = formData.get("receiver");
  const therapists = admin.staff.filter((s) => s.active && s.role === "therapist");
  const receiver = therapists.find((t) => t.id === receiverId);
  const plan = reassignPlan(selection, typeof receiverId === "string" ? receiverId : "", therapists.map((t) => t.id));
  if (!plan.ok || !receiver) return fail(plan.ok ? "Elige a un terapeuta activo." : plan.error);

  let moved = 0;
  try {
    for (const group of plan.groups) {
      for (let i = 0; i < group.ids.length; i += CHUNK) {
        let query = db()
          .from("patients")
          .update({ assigned_therapist_id: receiver.id })
          .eq("clinic_id", admin.clinicId)
          .eq("status", "active")
          .or(NOT_PRACTICE)
          .in("id", group.ids.slice(i, i + CHUNK));
        query = group.expected ? query.eq("assigned_therapist_id", group.expected) : query.is("assigned_therapist_id", null);
        const { data, error } = await query.select("id");
        if (error) throw new Error(`reassign: ${error.code}`);
        moved += data?.length ?? 0;
      }
    }
  } catch (e) {
    console.error("CRM pendientes:", e instanceof Error ? e.message : e);
    refresh();
    return fail("No pudimos terminar. Intenta de nuevo: solo se pasarán los que faltan.");
  }

  refresh();
  const text = reassignText({ receiver: receiver.full_name, selected: selection.length, moved, already: plan.already });
  return { ...text, attempt };
}

/**
 * "Enviar bienvenida": the approved template only (Cherub's sendWelcomeTemplate), to selected
 * patients of this clinic who are active, not practice patients and haven't accepted the notice.
 */
export async function sendWelcomes(prev: BulkState, formData: FormData): Promise<BulkState> {
  const attempt = (prev?.attempt ?? 0) + 1;
  const fail = (title: string): BulkState => ({ ok: false, title, note: null, attempt });
  const admin = await requireAdmin();
  if (!admin) return fail(NOT_ADMIN);

  const selection = parseSelection(formData.getAll("patient"));
  if (!selection) return fail(RELOAD);
  if (selection.length > WELCOME_MAX) return fail(`Elige hasta ${WELCOME_MAX} pacientes a la vez.`);
  if (!process.env.TWILIO_TEMPLATE_WELCOME) return fail(welcomeSummary(["no_template"]));

  // Re-check as the logged-in user (RLS: same clinic): a patient of another clinic isn't returned.
  const ids = selection.map((s) => s.id);
  const { data, error } = await (await crmClient())
    .from("patients")
    .select("id, status, intake_reason, consent_at, phone")
    .eq("clinic_id", admin.clinicId)
    .in("id", ids);
  if (error) return fail("No pudimos revisar a los pacientes. Intenta de nuevo.");
  type Row = { id: string; status: string; intake_reason: string | null; consent_at: string | null; phone: string | null };
  const byId = new Map(((data ?? []) as Row[]).map((r) => [r.id, r]));

  // Never twice in a row: someone welcomed recently may have said no, and a retry after a lost
  // answer must not send again. Outbound messages log the template id (lib/whatsapp/send.ts).
  const template = process.env.TWILIO_TEMPLATE_WELCOME ?? ""; // set: checked above
  const phones = [...byId.values()].map((p) => p.phone).filter((p): p is string => !!p);
  const since = new Date(Date.now() - WELCOME_RESEND_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const sentRes = phones.length
    ? await db().from("messages").select("phone, body").eq("direction", "out").in("phone", phones).gte("created_at", since).like("body", `[template ${template}]%`)
    : { data: [], error: null };
  if (sentRes.error) return fail("No pudimos revisar a los pacientes. Intenta de nuevo.");
  const welcomed = recentlyWelcomed((sentRes.data ?? []) as { phone: string; body: string | null }[], template);

  const outcomes: WelcomeOutcome[] = ids.map((id) => {
    const p = byId.get(id);
    if (!p || p.intake_reason === DEMO_REASON) return "not_found";
    if (p.status !== "active") return "discharged";
    if (p.consent_at) return "already_consented";
    if (!p.phone) return "no_phone";
    if (welcomed.has(p.phone)) return "already_sent";
    return "sent"; // to send below
  });
  const toSend = ids.filter((_, i) => outcomes[i] === "sent");
  for (let i = 0; i < toSend.length; i += PARALLEL) {
    await Promise.all(
      toSend.slice(i, i + PARALLEL).map(async (id) => {
        let result: WelcomeOutcome;
        try {
          result = await sendWelcomeTemplate(id);
        } catch (e) {
          console.error("CRM pendientes: welcome failed:", e instanceof Error ? e.message : e);
          result = "error";
        }
        outcomes[ids.indexOf(id)] = result;
      }),
    );
  }

  refresh();
  const sent = outcomes.filter((o) => o === "sent").length;
  return { ok: sent > 0, title: welcomeSummary(outcomes), note: null, attempt };
}
