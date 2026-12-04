import "server-only";
import { db } from "@/lib/db/server";
import type { Patient, Reminder } from "@/lib/db/types";
import { loadState, saveState } from "@/lib/router/state";
import { sendOptions, sendTemplate } from "@/lib/whatsapp/send";
import { STATUS_OPTIONS, freshContext } from "./checkin";
import { lastInboundAt, notifyTherapist, therapistOf } from "./notify";
import { PAUSE_MARKER, reminderPauseDecision, type ReminderRow } from "./notify-logic";
import { clinicTimeToUtc, clinicToday } from "./time";

// P-2 reminder scheduler. Owner: Person 3.
// Called every 15 minutes (app/api/cron/reminders). Two steps:
//   1. schedule: one "exercise_reminder" row per opted-in patient who has exercises today,
//      due at their reminder_time (clinic time). Idempotent.
//   2. send: claim each due row (scheduled -> sent) and send it, so overlapping runs never
//      double-send. Rows more than STALE_MS late are cancelled instead of sent.
// Patient replies are handled by the check-in flow (Todos / Algunos / Hoy no).
// P-9: after two unanswered reminders (and no message since) the patient is paused and the
// therapist told once; their next message ends the pause (notify-logic.ts).
// `only` limits a run to one patient (npm run reminders -- --phone ..., rehearsal finding 11).

const TEMPLATE_NAME = "exercise_reminder";
const STALE_MS = 2 * 60 * 60 * 1000;

export interface ReminderRun {
  scheduled: number;
  paused: number;
  sent: number;
  failed: number;
  stale: number;
}

export interface RunOptions {
  /** Only this patient (id). Scheduling and sending skip everyone else. */
  only?: string;
}

export async function runReminders(now = new Date(), opts: RunOptions = {}): Promise<ReminderRun> {
  const { scheduled, paused } = await scheduleToday(now, opts);
  return { scheduled, paused, ...(await sendDue(now, opts)) };
}

/** Patients who should get a reminder: consented, opted in, with a time and a phone. */
async function remindablePatients(opts: RunOptions): Promise<Patient[]> {
  let query = db()
    .from("patients")
    .select("*")
    .eq("status", "active")
    .eq("reminders_opt_in", true)
    .not("consent_at", "is", null)
    .not("reminder_time", "is", null)
    .not("phone", "is", null);
  if (opts.only) query = query.eq("id", opts.only);
  const { data, error } = await query;
  if (error) throw new Error(`reminders: could not load patients: ${error.message}`);
  return data as Patient[];
}

async function scheduleToday(now: Date, opts: RunOptions): Promise<{ scheduled: number; paused: number }> {
  const { date } = clinicToday(now);
  let created = 0;
  let paused = 0;
  for (const patient of await remindablePatients(opts)) {
    const dueAt = clinicTimeToUtc(date, patient.reminder_time!).toISOString();
    const { data: existing, error: exErr } = await db()
      .from("reminders")
      .select("id")
      .eq("patient_id", patient.id)
      .eq("template_name", TEMPLATE_NAME)
      .eq("due_at", dueAt)
      .limit(1);
    if (exErr) throw new Error(`reminders: lookup failed: ${exErr.message}`);
    if (existing && existing.length > 0) continue;
    if (await pausedToday(patient, now)) {
      paused++;
      continue;
    }
    const context = await freshContext(patient);
    if (context.items.length === 0) continue; // nothing to remind about today
    const { error } = await db().from("reminders").insert({ patient_id: patient.id, due_at: dueAt, template_name: TEMPLATE_NAME });
    if (error) throw new Error(`reminders: insert failed: ${error.message}`);
    created++;
  }
  return { scheduled: created, paused };
}

/**
 * P-9: should today's reminder be skipped? On the first skip, record a pause marker row and
 * tell the therapist once.
 */
async function pausedToday(patient: Patient, now: Date): Promise<boolean> {
  const { data, error } = await db()
    .from("reminders")
    .select("template_name, status, due_at")
    .eq("patient_id", patient.id)
    .lte("due_at", now.toISOString()) // includes a pause marker written earlier today
    .order("due_at", { ascending: false })
    .limit(6);
  if (error) {
    console.error("[reminders] pause check failed", patient.id, error.message);
    return false;
  }
  const decision = reminderPauseDecision((data ?? []) as ReminderRow[], await lastInboundAt(patient.phone!));
  if (decision === "send") return false;
  if (decision === "pause_and_notify") {
    const { error: mErr } = await db()
      .from("reminders")
      .insert({ patient_id: patient.id, due_at: now.toISOString(), template_name: PAUSE_MARKER, status: "cancelled" });
    if (mErr) console.error("[reminders] could not record pause", patient.id, mErr.message);
    const therapist = await therapistOf(patient.assigned_therapist_id);
    if (therapist) {
      await notifyTherapist(
        therapist,
        `⏰ ${patient.full_name} no ha respondido sus últimos 2 recordatorios, así que los pausé.\n` +
          "Se reanudan solos en cuanto el paciente me escriba.",
      );
    }
  }
  return true;
}

async function sendDue(now: Date, opts: RunOptions): Promise<Omit<ReminderRun, "scheduled" | "paused">> {
  const result = { sent: 0, failed: 0, stale: 0 };
  let query = db()
    .from("reminders")
    .select("*")
    .eq("status", "scheduled")
    .eq("template_name", TEMPLATE_NAME)
    .lte("due_at", now.toISOString());
  if (opts.only) query = query.eq("patient_id", opts.only);
  const { data, error } = await query.order("due_at");
  if (error) throw new Error(`reminders: could not load due reminders: ${error.message}`);

  for (const reminder of data as Reminder[]) {
    if (now.getTime() - new Date(reminder.due_at).getTime() > STALE_MS) {
      await setStatus(reminder.id, "cancelled");
      result.stale++;
      continue;
    }
    // Claim it first: only one run can move it from scheduled to sent.
    const { data: claimed } = await db()
      .from("reminders")
      .update({ status: "sent", sent_at: now.toISOString() })
      .eq("id", reminder.id)
      .eq("status", "scheduled")
      .select("id");
    if (!claimed || claimed.length === 0) continue;

    try {
      const delivered = await deliver(reminder.patient_id);
      if (delivered) result.sent++;
      else {
        await setStatus(reminder.id, "cancelled");
        result.stale++;
      }
    } catch (err) {
      console.error("[reminders] send failed", reminder.id, err);
      await setStatus(reminder.id, "failed");
      result.failed++;
    }
  }
  return result;
}

/** Send today's reminder to one patient. False if they no longer qualify. */
async function deliver(patientId: string): Promise<boolean> {
  const { data: patient } = await db().from("patients").select("*").eq("id", patientId).maybeSingle<Patient>();
  if (!patient?.phone || !patient.reminders_opt_in || !patient.consent_at) return false;
  const context = await freshContext(patient);
  if (context.items.length === 0) return false;

  const firstName = patient.full_name.split(" ")[0];
  const template = process.env.TWILIO_TEMPLATE_REMINDER;
  if (template) {
    // Template variables can't hold line breaks, so the list is one line.
    await sendTemplate(patient.phone, template, { "1": firstName, "2": context.items.map((i) => i.label).join("; ") });
  } else {
    // Plain text only arrives inside the patient's 24 h window (dev and the simulator).
    const list = context.items.map((i) => `• ${i.label}`).join("\n");
    await sendOptions(patient.phone, `Hola, ${firstName}. Es hora de tus ejercicios de hoy:\n\n${list}\n\n¿Cómo te fue?`, STATUS_OPTIONS);
  }

  // Let a numbered reply ("2") count as "Algunos" for the next 30 minutes, unless the
  // patient is already in the middle of something.
  if (!(await loadState(patient.phone))) {
    await saveState(patient.phone, "patient", { flow: "checkin", step: "awaiting_status", context });
  }
  return true;
}

async function setStatus(id: string, status: Reminder["status"]): Promise<void> {
  const { error } = await db().from("reminders").update({ status }).eq("id", id);
  if (error) console.error("[reminders] could not update status", id, status, error.message);
}
