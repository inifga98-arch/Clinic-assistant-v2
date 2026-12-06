"use server";

import { revalidatePath } from "next/cache";
import { hiddenFrom } from "@/lib/agents/therapist/onboarding-format";
import { db } from "@/lib/db/server";
import { addendumText, canAddAddendum, sameAddendum } from "../../../_lib/addendum-logic";
import { getStaff } from "../../../_lib/staff";
import { crmClient } from "../../../_lib/supabase";

// Addenda (C-8): the CRM's only write to the clinical record. The database lets staff only read
// (staff_read policies), so this action:
// 1. checks the login is an active therapist (getStaff + canAddAddendum), whatever the page showed;
// 2. reads the note and the patient as that login (RLS: same clinic) and requires a confirmed note
//    of this patient, not another therapist's practice patient;
// 3. validates the text again with the form's own function;
// 4. inserts with the service role under the id the form made at review, so a retry never saves twice.
// Confirmed notes are never touched; an addendum is never edited or deleted.
// Design: docs/superpowers/specs/2026-12-05-crm-addenda-design.md

export type AddendumState = { ok: true; attempt: number } | { ok: false; error: string; attempt: number } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_THERAPIST = "Solo un terapeuta puede agregar adendas.";
const NOT_FOUND = "No encontramos esta nota. Recarga la página.";
const FAILED = "No pudimos guardar la adenda. Intenta de nuevo.";

export async function addAddendum(prev: AddendumState, formData: FormData): Promise<AddendumState> {
  const attempt = (prev?.attempt ?? 0) + 1;
  const fail = (error: string): AddendumState => ({ ok: false, error, attempt });

  const { viewer } = await getStaff();
  if (!canAddAddendum(viewer)) return fail(NOT_THERAPIST);

  const sessionId = formData.get("session_id");
  const patientId = formData.get("patient_id");
  const addendumId = formData.get("addendum_id");
  if (typeof sessionId !== "string" || !UUID.test(sessionId) || typeof patientId !== "string" || !UUID.test(patientId)) return fail(NOT_FOUND);
  if (typeof addendumId !== "string" || !UUID.test(addendumId)) return fail(FAILED);
  const t = addendumText(formData.get("text"));
  if (!t.ok) return fail(t.error);

  const supabase = await crmClient();
  const [noteRes, patientRes] = await Promise.all([
    supabase.from("sessions").select("id, patient_id, status").eq("id", sessionId).maybeSingle(),
    supabase.from("patients").select("id, intake_reason, assigned_therapist_id").eq("id", patientId).maybeSingle(),
  ]);
  if (noteRes.error || patientRes.error) return fail(FAILED);
  const note = noteRes.data as { id: string; patient_id: string; status: string } | null;
  const patient = patientRes.data as { id: string; intake_reason: string | null; assigned_therapist_id: string | null } | null;
  if (!note || !patient || note.patient_id !== patient.id || note.status !== "confirmed" || hiddenFrom(patient, viewer.id)) return fail(NOT_FOUND);

  // The submission's own id makes a retry (double click, another tab, a dropped connection) land
  // on the same row: the primary key refuses a second insert, and the saved row must match.
  const row = { id: addendumId, session_id: note.id, therapist_id: viewer.id, text: t.text };
  const { error } = await db().from("session_addenda").insert(row);
  if (error) {
    if (error.code !== "23505") return fail(FAILED);
    const saved = await db().from("session_addenda").select("session_id, therapist_id, text").eq("id", addendumId).maybeSingle();
    if (saved.error || !sameAddendum(saved.data, row)) return fail(FAILED);
  }

  revalidatePath(`/pacientes/${patient.id}`);
  return { ok: true, attempt };
}
