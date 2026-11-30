import "server-only";
import { clinicToday } from "@/lib/agents/patient/time";
import { db } from "@/lib/db/server";
import type { ActivityLog, Patient } from "@/lib/db/types";
import { ageOn, type HandoffFacts } from "./handoff-format";
import { alertComment, describeActivity } from "./prep-logic";
import { shortDate } from "./prep-format";
import { weeklyAdherence, type RecordData } from "./record-format";
import { loadRecord } from "./record-store";

// Flow F storage: the patient's whole record (loadRecord) plus what the handoff header needs
// beyond its caps, and the one write, the reassignment.

const clinicDate = (ts: string) => clinicToday(new Date(ts)).date;
const WEEKS = 4;

export async function therapistById(id: string): Promise<{ id: string; full_name: string; phone: string | null } | null> {
  const { data, error } = await db().from("therapists").select("id, full_name, phone").eq("id", id).maybeSingle();
  if (error) throw new Error(`handoff: could not load therapist: ${error.message}`);
  return data as { id: string; full_name: string; phone: string | null } | null;
}

export async function loadHandoff(patient: Patient, now = new Date()): Promise<{ record: RecordData; facts: HandoffFacts }> {
  const [record, countRes, firstRes, flagsRes, owner] = await Promise.all([
    loadRecord(patient, now),
    // Counts and dates over every confirmed note, not just the 25 the record keeps.
    db().from("sessions").select("session_at", { count: "exact" }).eq("patient_id", patient.id).eq("status", "confirmed").order("session_at", { ascending: false }).limit(1),
    db().from("sessions").select("session_at").eq("patient_id", patient.id).eq("status", "confirmed").order("session_at", { ascending: true }).limit(1),
    // Alerts of any age, not just those among the newest 60 logs.
    db()
      .from("activity_logs")
      .select("activity, duration_min, pain_nprs, pain_location, onset_min, red_flag, comment, logged_at")
      .eq("patient_id", patient.id)
      .eq("red_flag", true)
      .order("logged_at", { ascending: false })
      .limit(3),
    patient.assigned_therapist_id ? therapistById(patient.assigned_therapist_id) : Promise.resolve(null),
  ]);
  for (const [name, res] of [["note count", countRes], ["first note", firstRes], ["alerts", flagsRes]] as const) {
    if (res.error) throw new Error(`handoff: could not load ${name}: ${res.error.message}`);
  }

  const active = record.plans.find((p) => !p.end) ?? null;
  const starts = record.plans.map((p) => p.start).sort();
  const lastEnd = record.plans.reduce<string | null>((m, p) => (p.end && (!m || p.end > m) ? p.end : m), null);
  const until = active || !lastEnd || lastEnd > record.today ? record.today : lastEnd;
  const weeks = weeklyAdherence(record.exerciseLogs, record.items, starts[0] ?? null, until).slice(-WEEKS);

  const skipped = new Map<string, number>();
  const comments: string[] = [];
  for (const w of weeks) {
    for (const s of w.summary.skipped) skipped.set(s.name, (skipped.get(s.name) ?? 0) + s.times);
    comments.push(...w.summary.comments);
  }

  const plain = [...record.activities].filter((a) => !a.red_flag).sort((a, b) => b.logged_at.localeCompare(a.logged_at));
  const flags = (flagsRes.data ?? []) as ActivityLog[];

  return {
    record,
    facts: {
      name: patient.full_name,
      diagnosis: patient.diagnosis ?? patient.intake_reason,
      doctor: patient.referring_doctor,
      age: patient.dob ? ageOn(patient.dob, record.today) : null,
      therapistName: owner?.full_name ?? null,
      notes: {
        count: countRes.count ?? 0,
        first: firstRes.data?.[0] ? clinicDate(firstRes.data[0].session_at as string) : null,
        last: countRes.data?.[0] ? clinicDate(countRes.data[0].session_at as string) : null,
      },
      plan: active ? { start: active.start, lines: active.lines } : null,
      weeks: weeks.map((w) => ({ weekStart: w.weekStart, days: w.days, did: w.summary.complete + w.summary.partial })),
      skipped: [...skipped].map(([name, times]) => ({ name, times })).sort((a, b) => b.times - a.times).slice(0, 3),
      comments: comments.slice(-3),
      activities: plain.slice(0, 3).map((a) => `${describeActivity(a)} (${shortDate(clinicDate(a.logged_at))})`),
      flags: flags.map((a) => ({
        date: clinicDate(a.logged_at),
        text: a.comment?.trim() ? `${describeActivity(a)}: ${alertComment(a.comment)}` : describeActivity(a),
      })),
    },
  };
}

/**
 * Make `to` the patient's therapist, only if it is still `from` (what the question showed).
 * "changed": someone else reassigned it meanwhile; nothing was written.
 */
export async function reassign(patientId: string, from: string | null, to: string): Promise<"done" | "changed"> {
  const base = db().from("patients").update({ assigned_therapist_id: to }).eq("id", patientId);
  const { data, error } = await (from ? base.eq("assigned_therapist_id", from) : base.is("assigned_therapist_id", null)).select("id");
  if (error) throw new Error(`handoff: could not reassign: ${error.message}`);
  return data?.length ? "done" : "changed";
}
