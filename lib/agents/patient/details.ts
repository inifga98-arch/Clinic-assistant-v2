import "server-only";
import { db } from "@/lib/db/server";
import type { Patient } from "@/lib/db/types";
import type { AgentResult, ConversationState, PatientContext } from "@/lib/agents/types";
import { matchOption, sendOptions, sendText } from "@/lib/whatsapp/send";
import {
  ASK_CONTACT_PHONE, DETAIL_QUESTIONS, DETAIL_RETRY, DETAILS_OPENING, detailsSummary, missingDetails,
  parseContactPhone, readDetailAnswer, shouldAskDetails, type DetailField,
} from "./details-logic";
import { SEX_OPTIONS, firstNameOf } from "./patient-format";

// Flow A, piece 2: the patient completes their own details after consent. Owner: Person 3.
// Spec: docs/handoff/cherub.md §3. Asked once (details_asked_at), only for empty fields, one
// question per message, each skippable with "omitir". Each valid answer is saved at once
// (it is the patient's own data; no therapist confirmation). A filled field is never
// overwritten: every save is "where <column> is null".
//
//   awaiting_dob -> awaiting_sex -> awaiting_email -> awaiting_emergency
//     (-> awaiting_emergency_phone) -> summary

const FLOW = "details";

interface DetailsContext {
  [key: string]: unknown;
  asked: DetailField[]; // questions already sent (each is asked at most once, plus one retry)
  retried: DetailField[]; // fields that got their one "I didn't understand"
  contactName?: string | null; // emergency contact waiting for its phone
}

const state = (step: string, context: DetailsContext): ConversationState => ({ flow: FLOW, step, context });

/**
 * Called at the end of the welcome. Starts the questions if this patient should get them;
 * otherwise does nothing and returns null (the welcome's own last message stands).
 */
export async function maybeStartDetails(patientId: string, phone: string): Promise<AgentResult | null> {
  const patient = await loadPatient(patientId);
  if (!patient || !shouldAskDetails(patient)) return null;
  // Mark first: a patient who leaves halfway is never asked again automatically.
  const { data: claimed, error } = await db()
    .from("patients")
    .update({ details_asked_at: new Date().toISOString() })
    .eq("id", patient.id)
    .is("details_asked_at", null)
    .select("id");
  if (error) {
    // The columns may not exist yet (migration 0004 not run): skip, never break the welcome.
    console.error("[details] could not start", patient.id, error.message);
    return null;
  }
  if (!claimed || claimed.length === 0) return null; // another message already started it
  await sendText(phone, DETAILS_OPENING);
  return ask(phone, missingDetails(patient)[0], { asked: [], retried: [] });
}

export async function handleDetails(ctx: PatientContext): Promise<AgentResult> {
  const { message } = ctx;
  const context = (ctx.state!.context as DetailsContext) ?? { asked: [], retried: [] };
  const patient = (await loadPatient(ctx.patient.id)) ?? ctx.patient; // fresh: another message may have saved a field
  const text = (message.buttonPayload ?? message.body).trim();
  const step = ctx.state!.step;

  if (step === "awaiting_emergency_phone") {
    const phoneNumber = parseContactPhone(text);
    if (phoneNumber) await save(patient, { emergency_contact_phone: phoneNumber });
    return next(message.phone, patient.id, context);
  }

  const missing = missingDetails(patient);
  if (missing.length === 0) return next(message.phone, patient.id, context);
  // Two answers sent at once both arrive at the same step. When the asked field was already
  // saved by the other message, read this one as the next empty field instead.
  const asked = step.replace(/^awaiting_/, "") as DetailField;
  const expected = missing.includes(asked) ? asked : missing[0];

  // Sex is a numbered list; map the option first so "3. Prefiero no decir" works.
  const option = expected === "sex" ? matchOption(text, SEX_OPTIONS) : null;
  const answer = option
    ? ({ field: "sex" as const, value: option.id === "skip" ? null : (option.id as "female" | "male") })
    : readDetailAnswer(text, expected, missing);

  if (!answer) {
    if (!context.retried.includes(expected)) {
      await sendText(message.phone, DETAIL_RETRY[expected]);
      return { nextState: state(`awaiting_${expected}`, { ...context, retried: [...context.retried, expected] }) };
    }
    return next(message.phone, patient.id, { ...context, asked: [...new Set([...context.asked, expected])] }); // asked twice: move on
  }

  if ("skip" in answer) return next(message.phone, patient.id, { ...context, asked: [...new Set([...context.asked, expected])] });
  if (answer.field === "dob") await save(patient, { dob: answer.value });
  if (answer.field === "sex" && answer.value) await save(patient, { sex: answer.value });
  if (answer.field === "email") await save(patient, { email: answer.value });
  if (answer.field === "emergency") {
    const c = answer.value;
    await save(patient, {
      emergency_contact_name: c.name,
      emergency_contact_relationship: c.relationship,
      emergency_contact_phone: c.phone,
    });
    if (!c.phone) {
      await sendText(message.phone, ASK_CONTACT_PHONE(c.name));
      return { nextState: state("awaiting_emergency_phone", { ...context, contactName: c.name }) };
    }
  }
  // Answered a different field than asked (it fitted another empty one): ask this one again.
  if (answer.field !== expected) {
    const ctxAfter = { ...context, asked: [...new Set([...context.asked, answer.field])] };
    if (expected === "sex") await sendOptions(message.phone, `Anotado. ${DETAIL_QUESTIONS.sex}`, SEX_OPTIONS);
    else await sendText(message.phone, `Anotado. ${DETAIL_QUESTIONS[expected]}`);
    return { nextState: state(`awaiting_${expected}`, ctxAfter) };
  }
  return next(message.phone, patient.id, { ...context, asked: [...new Set([...context.asked, expected])] });
}

/** Ask the next field that is still empty and not yet asked, or finish with the summary. */
async function next(phone: string, patientId: string, context: DetailsContext): Promise<AgentResult> {
  const patient = await loadPatient(patientId);
  if (!patient) return { nextState: null };
  const field = missingDetails(patient).find((f) => !context.asked.includes(f));
  if (field) return ask(phone, field, context);
  await sendText(phone, detailsSummary(patient, firstNameOf(patient.full_name)));
  return { nextState: null };
}

async function ask(phone: string, field: DetailField, context: DetailsContext): Promise<AgentResult> {
  const ctx = { ...context, asked: [...context.asked, field] };
  if (field === "sex") await sendOptions(phone, DETAIL_QUESTIONS.sex, SEX_OPTIONS);
  else await sendText(phone, DETAIL_QUESTIONS[field]);
  return { nextState: state(`awaiting_${field}`, ctx) };
}

type DetailUpdate = Partial<
  Pick<Patient, "dob" | "sex" | "email" | "emergency_contact_name" | "emergency_contact_relationship" | "emergency_contact_phone">
>;

/** Save each field only where it is still empty, so nothing filled is ever overwritten. */
async function save(patient: Patient, fields: DetailUpdate): Promise<void> {
  for (const [column, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue;
    const { error } = await db().from("patients").update({ [column]: value }).eq("id", patient.id).is(column, null);
    if (error) throw new Error(`details: could not save ${column} for ${patient.id}: ${error.message}`);
  }
}

async function loadPatient(id: string): Promise<Patient | null> {
  const { data, error } = await db().from("patients").select("*").eq("id", id).maybeSingle<Patient>();
  if (error) throw new Error(`details: could not load patient ${id}: ${error.message}`);
  return data;
}
