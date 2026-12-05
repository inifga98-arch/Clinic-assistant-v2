import "server-only";
import { db } from "@/lib/db/server";
import type { Patient, PlanItem } from "@/lib/db/types";
import { sendTemplate, sendText } from "@/lib/whatsapp/send";
import { lastInboundAt } from "./notify";
import { chooseChannel, withinWindow } from "./notify-logic";
import { describeExercise, formatTime } from "./parse";
import { firstNameOf, planBlock, planOneLine, type PlanLine } from "./patient-format";

// W8 / rehearsal finding 2: tell the patient their new home plan when the therapist confirms
// a note (Flow B). Owner: Person 3. Iñigo calls sendPlanToPatient after a confirm that
// created a new plan.

export type PlanMessageResult =
  | "sent_text"
  | "sent_template"
  | "outside_window" // no TWILIO_TEMPLATE_PLAN and the patient hasn't written in 24 h
  | "no_plan"
  | "not_eligible" // no phone, no consent, or discharged
  | "failed";

/** Never throws: the therapist's confirm must not fail because this message did. */
export async function sendPlanToPatient(patientId: string): Promise<PlanMessageResult> {
  try {
    const { data: patient } = await db().from("patients").select("*").eq("id", patientId).maybeSingle<Patient>();
    if (!patient?.phone || !patient.consent_at || patient.status === "discharged") return "not_eligible";

    const { data: plan } = await db().from("plans").select("id").eq("patient_id", patient.id).eq("status", "active").maybeSingle<{ id: string }>();
    if (!plan) return "no_plan";
    const { data: items, error } = await db().from("plan_items").select("*").eq("plan_id", plan.id).order("position");
    if (error) throw new Error(error.message);
    const lines: PlanLine[] = (items as PlanItem[]).map((i) => ({
      type: i.type,
      label: i.type === "exercise" ? describeExercise(i) : i.name,
      frequency_per_week: i.frequency_per_week,
    }));
    const firstName = firstNameOf(patient.full_name);
    const reminder = patient.reminders_opt_in && patient.reminder_time
      ? `Te recordaré tus ejercicios a las ${formatTime(patient.reminder_time)}. Escribe *parar* si ya no los quieres.`
      : null;
    const text = planBlock(firstName, lines, reminder);
    if (!text) return "no_plan";

    const template = process.env.TWILIO_TEMPLATE_PLAN;
    const channel = chooseChannel(withinWindow(await lastInboundAt(patient.phone)), template);
    if (channel === "template") {
      await sendTemplate(patient.phone, template!, { "1": firstName, "2": planOneLine(lines) });
      return "sent_template";
    }
    if (channel === "text_risky") return "outside_window";
    await sendText(patient.phone, text);
    return "sent_text";
  } catch (err) {
    console.error("[plan] could not send the plan", patientId, err);
    return "failed";
  }
}
