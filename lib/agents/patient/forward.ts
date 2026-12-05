import "server-only";
import { db } from "@/lib/db/server";
import type { Patient } from "@/lib/db/types";
import type { AgentResult, PatientContext } from "@/lib/agents/types";
import { matchOption, sendOptions, sendText } from "@/lib/whatsapp/send";
import { notifyTherapist, therapistOf } from "./notify";
import { parseYesNo } from "./parse";
import {
  DISCHARGED_OPTIONS, RESUME_NO_TEXT, dischargedText, firstNameOf, questionAckText, questionNoticeText,
  resumeAckText, resumeNoticeText,
} from "./patient-format";

// Messages the patient agent passes to a human instead of handling. Owner: Person 3.
// - P-7: a question about the treatment goes to the therapist, never answered (X-4).
// - Rehearsal finding 10: a discharged patient who writes is asked whether to resume, and the
//   clinic is told. Nothing is logged against the closed plan.
// Both leave a row in activity_logs so the CRM timeline and the next prep brief show it.

const DISCHARGED_FLOW = "discharged";

/**
 * P-7: forward a treatment question to the assigned therapist and tell the patient.
 * Before consent nothing is saved to the timeline (record: false); the therapist still hears.
 */
export async function forwardQuestion(ctx: PatientContext, opts: { record?: boolean } = {}): Promise<AgentResult> {
  const { patient, message } = ctx;
  const question = message.body.trim();
  if (opts.record !== false) await logForHumans(patient, "Pregunta del paciente", question);
  const therapist = await therapistOf(patient.assigned_therapist_id);
  const sent = therapist ? (await notifyTherapist(therapist, questionNoticeText(patient.full_name, question))) !== "failed" : false;
  await sendText(message.phone, questionAckText(sent && therapist ? firstNameOf(therapist.full_name) : null));
  return { nextState: null };
}

/** A discharged patient wrote. Offer to tell the clinic they want to resume. */
export async function handleDischarged(ctx: PatientContext): Promise<AgentResult> {
  const { patient, message, state } = ctx;
  const reply = message.buttonPayload ?? message.body;

  if (state?.flow === DISCHARGED_FLOW) {
    const pick = matchOption(reply, DISCHARGED_OPTIONS)?.id ?? (parseYesNo(reply) === "yes" ? "resume_yes" : parseYesNo(reply) === "no" ? "resume_no" : null);
    if (pick === "resume_yes") {
      const first = (state.context.firstMessage as string | undefined) ?? reply;
      await logForHumans(patient, "Quiere retomar su tratamiento", first);
      const therapist = await therapistOf(patient.assigned_therapist_id);
      const sent = therapist ? (await notifyTherapist(therapist, resumeNoticeText(patient.full_name, first))) !== "failed" : false;
      await sendText(message.phone, resumeAckText(sent && therapist ? firstNameOf(therapist.full_name) : null));
      return { nextState: null };
    }
    if (pick === "resume_no") {
      await sendText(message.phone, RESUME_NO_TEXT);
      return { nextState: null };
    }
  }

  await sendOptions(message.phone, dischargedText(firstNameOf(patient.full_name)), DISCHARGED_OPTIONS);
  return { nextState: { flow: DISCHARGED_FLOW, step: "awaiting_choice", context: { firstMessage: message.body.slice(0, 500) } } };
}

/** A note in the patient's timeline for the therapist and the CRM (not a clinical record). */
async function logForHumans(patient: Patient, activity: string, text: string): Promise<void> {
  const { error } = await db().from("activity_logs").insert({
    patient_id: patient.id,
    activity,
    comment: `Paciente: «${text.slice(0, 800)}»`,
    red_flag: false,
  });
  if (error) console.error("[forward] could not log", activity, patient.id, error.message);
}
