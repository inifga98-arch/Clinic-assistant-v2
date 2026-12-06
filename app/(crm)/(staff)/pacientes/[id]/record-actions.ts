"use server";

import { hiddenFrom } from "@/lib/agents/therapist/onboarding-format";
import { formatAnswer, groundedStatements, groundedSuggestion } from "@/lib/agents/therapist/ask-format";
import { checkTimeout, evidenceFor, keepConfirmed, keepConfirmedSections } from "@/lib/agents/therapist/fact-check-logic";
import { groundHandoff, handoffMessages, type HandoffAiGrounded } from "@/lib/agents/therapist/handoff-format";
import { loadHandoff } from "@/lib/agents/therapist/handoff-store";
import { shortDate } from "@/lib/agents/therapist/prep-format";
import { buildRecord, recordText } from "@/lib/agents/therapist/record-format";
import { loadRecord } from "@/lib/agents/therapist/record-store";
import { answerFromRecord } from "@/lib/ai/ask-record";
import { confirmStatements } from "@/lib/ai/fact-check";
import { writeHandoff } from "@/lib/ai/handoff-brief";
import type { Patient } from "@/lib/db/types";
import { askHistory, askQuestion, canAsk, crmText, handoffFor, isUuid } from "../../../_lib/brief-logic";
import { getStaff } from "../../../_lib/staff";
import { crmClient } from "../../../_lib/supabase";

// The handoff page (C-9) and "Pregunta sobre este paciente" (C-10). Both build exactly what the
// WhatsApp flows build (Person 1's loaders, AI calls, grounding and fact check), and write nothing.
// Access first: a staff login (therapist for asking), the patient read as that login (RLS: same
// clinic), not another therapist's practice patient. Only then do Person 1's loaders read the
// confirmed record with the service role, by that patient's id.
// Design: docs/superpowers/specs/2026-12-05-crm-traspaso-preguntas-design.md

const NOT_FOUND = "No encontramos a este paciente. Recarga la página.";
/** The fact check's budget (the pages allow 60 s; the AI call comes first). */
const CHECK_MS = 15_000;

async function patientFor(patientId: unknown, viewerId: string): Promise<Patient | null> {
  if (!isUuid(patientId)) return null;
  const { data, error } = await (await crmClient()).from("patients").select("*").eq("id", patientId).maybeSingle<Patient>();
  if (error) throw new Error(`CRM: could not read the patient (${error.code})`);
  return data && !hiddenFrom(data, viewerId) ? data : null;
}

export type HandoffResult = { ok: true; parts: [string, string, string] } | { ok: false; error: string };

export async function prepareHandoff(patientId: string): Promise<HandoffResult> {
  const started = new Date();
  const { viewer } = await getStaff();
  const patient = await patientFor(patientId, viewer.id);
  if (!patient) return { ok: false, error: NOT_FOUND };

  try {
    const { record, facts } = await loadHandoff(patient);
    const entries = buildRecord(record);
    const text = recordText(entries);
    let ai: HandoffAiGrounded | null = null;
    try {
      const guarded = groundHandoff(await writeHandoff(text, shortDate(record.today)), entries, text);
      const sections = [guarded.timeline, guarded.worked, guarded.precautions];
      const timeout = checkTimeout(started, CHECK_MS);
      const verdicts = timeout
        ? await confirmStatements(sections.flat().map((s) => ({ statement: s.text, evidence: evidenceFor(s.sources, entries) })), timeout)
        : null;
      const [timeline, worked, precautions] = keepConfirmedSections(sections, verdicts);
      ai = { ...guarded, timeline, worked, precautions };
    } catch (err) {
      // As on WhatsApp: the facts still show, with "No pude redactar la evolución…".
      console.error("CRM traspaso: brief AI failed; facts only", patient.id, err instanceof Error ? err.message : err);
    }
    // The AI's open questions are an opinion: therapists only (as the ask box).
    const parts = handoffMessages(facts, handoffFor(ai, viewer)).map(crmText) as [string, string, string];
    return { ok: true, parts };
  } catch (err) {
    console.error("CRM traspaso: failed", patient.id, err instanceof Error ? err.message : err);
    return { ok: false, error: "No pudimos preparar el resumen. Intenta de nuevo." };
  }
}

export type AskState =
  | { ok: true; question: string; answer: string; attempt: number }
  | { ok: false; error: string; attempt: number }
  | null;

export async function askAboutPatient(prev: AskState, formData: FormData): Promise<AskState> {
  const started = new Date();
  const attempt = (prev?.attempt ?? 0) + 1;
  const fail = (error: string): AskState => ({ ok: false, error, attempt });
  const { viewer } = await getStaff();
  if (!canAsk(viewer)) return fail("Solo un terapeuta puede preguntar sobre un paciente.");
  const q = askQuestion(formData.get("question"));
  if (!q.ok) return fail(q.error);
  const patient = await patientFor(formData.get("patient_id"), viewer.id);
  if (!patient) return fail(NOT_FOUND);

  try {
    const data = await loadRecord(patient);
    const entries = buildRecord(data);
    const record = recordText(entries);
    const raw = await answerFromRecord(record, askHistory(formData.get("history")), q.text, shortDate(data.today));
    const guarded = groundedStatements(raw.statements, entries);
    const timeout = checkTimeout(started, CHECK_MS);
    const verdicts = timeout
      ? await confirmStatements(guarded.map((s) => ({ statement: s.text, evidence: evidenceFor(s.sources, entries) })), timeout)
      : null;
    const statements = keepConfirmed(guarded, verdicts);
    const suggestion = groundedSuggestion(raw.suggestion, record);
    if (statements.length < raw.statements.length || (raw.suggestion && !suggestion)) {
      console.warn("CRM pregunta: dropped ungrounded lines", patient.id, {
        statements: raw.statements.length - statements.length,
        suggestion: raw.suggestion && !suggestion,
      });
    }
    const answer = formatAnswer(statements, suggestion, raw.statements.length > 0 && statements.length === 0);
    return { ok: true, question: q.text, answer, attempt };
  } catch (err) {
    console.error("CRM pregunta: failed", patient.id, err instanceof Error ? err.message : err);
    return fail("No pude responder ahora. Intenta de nuevo en un momento.");
  }
}
