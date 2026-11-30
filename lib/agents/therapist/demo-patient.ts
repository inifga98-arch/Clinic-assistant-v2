import "server-only";
import { clinicToday } from "@/lib/agents/patient/time";
import { db } from "@/lib/db/server";
import { DEMO_REASON, demoName } from "./onboarding-format";

// A practice patient for a new therapist (onboarding piece 3). Synthetic and phone-less, so
// nothing is ever sent to it: a confirmed evaluation 6 days ago, a confirmed note with a home
// plan 5 days ago, exercise logs since (one skipped day with a comment, one day without answer),
// one activity and one red flag. Removed with a normal "Dar de baja".

const DAY = 24 * 3600 * 1000;
const at = (daysAgo: number, hourUtc: number) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
};

export async function createDemoPatient(therapist: { id: string; clinic_id: string; full_name: string }): Promise<string> {
  const name = demoName(therapist.full_name);
  const evalAt = at(6, 16);
  const noteAt = at(5, 17);

  const { data: patient, error } = await db()
    .from("patients")
    .insert({
      clinic_id: therapist.clinic_id,
      full_name: name,
      phone: null,
      dob: "1990-06-15",
      diagnosis: "Síndrome patelofemoral derecho",
      intake_reason: DEMO_REASON,
      referring_doctor: "Dr. Ejemplo (Ortopedia)",
      assigned_therapist_id: therapist.id,
      status: "active",
      first_visit_at: evalAt.toISOString(),
      last_visit_at: noteAt.toISOString(),
    })
    .select("id")
    .single();
  if (error || !patient) throw new Error(`demo patient: ${error?.message}`);
  try {
    await fillDemo(patient.id as string, therapist, evalAt, noteAt);
  } catch (err) {
    // Confirmed rows can't be deleted: a half-made practice patient is discharged, so it leaves
    // every picker, and the script can be run again with --demo-only.
    await db().rpc("discharge_patient", { p_patient: patient.id, p_reason: "Error al crear la práctica" });
    throw err;
  }
  return patient.id as string;
}

async function fillDemo(
  patientId: string,
  therapist: { id: string; clinic_id: string; full_name: string },
  evalAt: Date,
  noteAt: Date,
): Promise<void> {
  const patient = { id: patientId };

  const { error: eErr } = await db().from("initial_evaluations").insert({
    patient_id: patient.id,
    therapist_id: therapist.id,
    source: "voice",
    status: "confirmed",
    confirmed_at: evalAt.toISOString(),
    data: {
      form_region: "lower_limb",
      reason: { chief_complaint: "Dolor anterior de rodilla derecha al subir escaleras y al correr" },
      pain: { nprs: 6, location: "cara anterior de rodilla derecha", onset: "hace 2 meses" },
      exam: { goniometry: [{ joint: "rodilla", movement: "flexión", right: "105°", left: "135°" }], strength_mrc: [{ muscle_or_movement: "cuádriceps", right: 4, left: 5 }] },
      diagnosis: { medical: "Síndrome patelofemoral derecho", physio: "Déficit de fuerza de cuádriceps derecho" },
      treatment_plan: { goals: "Subir escaleras sin dolor; volver a correr 30 min", indications: "2 sesiones por semana; fortalecimiento; evitar impacto 3 semanas" },
    },
  });
  if (eErr) throw new Error(`demo evaluation: ${eErr.message}`);

  const { data: session, error: sErr } = await db()
    .from("sessions")
    .insert({
      patient_id: patient.id,
      therapist_id: therapist.id,
      session_at: noteAt.toISOString(),
      subjective: "Refiere menos dolor al subir escaleras; molestia al correr más de 20 minutos.",
      objective: {
        rom: [{ joint: "rodilla derecha", movement: "flexión", degrees: 115 }],
        strength: [{ muscle: "cuádriceps derecho", grade_0_5: 4 }],
        special_tests: ["Clarke positivo"],
        treatment_given: ["terapia manual", "fortalecimiento de cuádriceps"],
      },
      assessment: "Evolución favorable; persiste déficit de fuerza de cuádriceps.",
      plan_text: "2 visitas/semana. Próxima sesión: fuerza de cuádriceps.\nPlan en casa:\n1. Sentadilla en pared 3×10, diario\n2. Elevación de pierna recta 3×12, diario\n3. Correr, 3×/semana",
      pain_nprs: 3,
      missing_fields: [],
      status: "confirmed",
      confirmed_at: noteAt.toISOString(),
      source_transcript: "Paciente de práctica (onboarding).",
    })
    .select("id")
    .single();
  if (sErr || !session) throw new Error(`demo note: ${sErr?.message}`);

  const start = clinicToday(noteAt).date;
  const { data: plan, error: pErr } = await db()
    .from("plans")
    .insert({ patient_id: patient.id, session_id: session.id, start_date: start, status: "active" })
    .select("id")
    .single();
  if (pErr || !plan) throw new Error(`demo plan: ${pErr?.message}`);
  const item = (position: number, type: "exercise" | "activity", name: string, sets: number | null, reps: number | null, frequency: number) => ({
    plan_id: plan.id, type, name, sets, reps, hold_seconds: null, frequency_per_week: frequency, days_of_week: null, instructions: null, position,
  });
  const { data: items, error: iErr } = await db()
    .from("plan_items")
    .insert([
      item(1, "exercise", "Sentadilla en pared", 3, 10, 7),
      item(2, "exercise", "Elevación de pierna recta", 3, 12, 7),
      item(3, "activity", "Correr", null, null, 3),
    ])
    .select("id, type, position");
  if (iErr || !items) throw new Error(`demo plan items: ${iErr?.message}`);
  const exercises = items.filter((i) => i.type === "exercise").sort((a, b) => a.position - b.position);

  // Days 4..1 ago: done, first exercise skipped with a comment, no answer, done.
  const logs = [4, 3, 2, 1].flatMap((daysAgo, k) => {
    if (k === 2) return [];
    const day = clinicToday(at(daysAgo, 18)).date;
    return exercises.map((ex, j) => {
      const done = !(k === 1 && j === 0);
      return {
        patient_id: patient.id,
        plan_item_id: ex.id,
        log_date: day,
        done,
        pain_nprs: done ? (k === 1 ? 4 : 2) : null,
        comment: done && k === 1 ? "la sentadilla me costó mucho" : null,
      };
    });
  });
  const { error: lErr } = await db().from("exercise_logs").insert(logs);
  if (lErr) throw new Error(`demo exercise logs: ${lErr.message}`);

  const { error: aErr } = await db().from("activity_logs").insert([
    { patient_id: patient.id, activity: "correr", duration_min: 25, pain_nprs: 5, pain_location: "frente de la rodilla", onset_min: 20, red_flag: false, comment: null, logged_at: at(2, 1).toISOString() },
    { patient_id: patient.id, activity: "correr", duration_min: 10, pain_nprs: 8, pain_location: "rodilla", onset_min: null, red_flag: true, comment: "La rodilla se inflamó y no puede apoyar.", logged_at: at(1, 2).toISOString() },
  ]);
  if (aErr) throw new Error(`demo activities: ${aErr.message}`);
}
