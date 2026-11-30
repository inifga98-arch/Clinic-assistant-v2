import "server-only";
import type { AgentResult, ConversationState, TherapistContext } from "@/lib/agents/types";
import { clinicToday } from "@/lib/agents/patient/time";
import { transcribeVoiceNote } from "@/lib/ai/transcribe";
import { db } from "@/lib/db/server";
import type { ActivityLog, Patient } from "@/lib/db/types";
import { deleteTwilioMedia } from "@/lib/whatsapp/media";
import { matchOption, sendOptions, sendText } from "@/lib/whatsapp/send";
import { REASONS, alreadyText, freeReason, bajaCard, confirmOptions, doneText, patientMessage, reasonLabel } from "./baja-format";
import { therapistById } from "./handoff-store";
import { offerNextStep } from "./next-step";
import { looksLikeName, matchPatients, namesInText, patientLabel, type PatientRef } from "./patient-match";
import { clinicPatients, recentPatients } from "./patient-picker";
import { getPatient } from "./patient-store";
import { alertComment, describeActivity } from "./prep-logic";

// "Dar de baja": discharge a patient. Owner: Person 1.
// Design: docs/superpowers/specs/2026-11-29-baja-design.md. From the menu (pick the patient) or
// from the conversation about a patient (straight to the reason); a confirmation card; one atomic
// write (discharge_patient, migration 0006); the patient is told only if the therapist chooses.

export const BAJA_FLOW = "baja";
const MAX_SHOWN = 8;
/** An alert this recent is shown on the card before discharging. */
const ALERT_DAYS = 14;

type Step = "pick_patient" | "disambiguate" | "reason" | "other_reason" | "confirm";
interface BajaState {
  candidates?: PatientRef[];
  patientId?: string;
  reason?: string; // the label stored
  left?: boolean; // "dejó de venir": neutral goodbye
}

const state = (step: Step, context: BajaState): AgentResult => ({
  nextState: { flow: BAJA_FLOW, step, context: context as Record<string, unknown> },
});

/** "Dar de baja" from the menu, or "Dar de baja a otro". */
export async function startBaja(ctx: TherapistContext): Promise<AgentResult> {
  const patients = await recentPatients(ctx.therapist.id, MAX_SHOWN);
  if (!patients.length) {
    await sendText(ctx.message.phone, "🏁 ¿A quién damos de baja? Escribe o di el nombre del paciente.");
  } else {
    await sendOptions(
      ctx.message.phone,
      "🏁 ¿A quién damos de baja? Elige un número o escribe o di el nombre.",
      patients.map((p) => ({ id: p.id, title: patientLabel(p, patients) })),
    );
  }
  return state("pick_patient", { candidates: patients });
}

/** From the conversation about a patient: the patient is known, ask the reason. */
export async function startBajaFor(ctx: TherapistContext, patientId: string): Promise<AgentResult> {
  const patient = await getPatient(patientId);
  if (!patient) return lost(ctx.message.phone);
  return askReason(ctx.message.phone, patient);
}

export async function handleBaja(ctx: TherapistContext): Promise<AgentResult> {
  const current = ctx.state as ConversationState;
  const c = (current.context ?? {}) as BajaState;
  const step = current.step as Step;
  if (step === "pick_patient" || step === "disambiguate") return handlePick(ctx, step, c.candidates ?? []);

  const patient = c.patientId ? await getPatient(c.patientId) : null;
  if (!patient) return lost(ctx.message.phone);
  if (step === "reason") return handleReason(ctx, patient);
  if (step === "other_reason") return handleOtherReason(ctx, patient);
  return handleConfirm(ctx, patient, c);
}

async function handlePick(ctx: TherapistContext, step: Step, candidates: PatientRef[]): Promise<AgentResult> {
  const { message, therapist } = ctx;
  const phone = message.phone;

  const images = message.media.filter((m) => m.contentType.startsWith("image/"));
  for (const image of images) await deleteTwilioMedia(image.url).catch(() => undefined);
  const audio = message.media.find((m) => m.contentType.startsWith("audio/"));
  if (images.length) {
    const onlyPhotos = !message.body.trim() && !audio;
    await sendText(phone, onlyPhotos ? "No uso fotos para dar de baja; la borré. Escribe o di el nombre del paciente." : "No uso fotos para dar de baja; la borré.");
    if (onlyPhotos) return state(step, { candidates });
  }

  const byNumber = matchOption(message.buttonPayload ?? message.body, candidates.map((p) => ({ id: p.id, title: patientLabel(p, candidates) })));
  if (byNumber) return startBajaFor(ctx, byNumber.id);

  let query = message.body.trim();
  if (audio) {
    try {
      query = (await transcribeVoiceNote(audio.url, { timeoutMs: 20_000 })).trim();
    } catch (err) {
      console.error("[baja] transcription failed", message.sid, err);
      await sendText(phone, "No pude escuchar tu nota de voz. ¿Me escribes el nombre del paciente?");
      return state(step, { candidates });
    }
  } else if (!looksLikeName(query)) {
    await sendText(phone, candidates.length ? "Escribe el nombre del paciente o elige un número." : "Escribe el nombre del paciente.");
    return state(step, { candidates });
  }

  const spoken = query.replace(/[.,!?¿¡]/g, " ");
  const search = (pool: PatientRef[]) => {
    const found = matchPatients(spoken, pool);
    return found.length || !audio ? found : namesInText(spoken, pool); // "da de baja a Laura"
  };
  // While asking "which one?", look among those first; another name searches the whole clinic.
  let hits = step === "disambiguate" ? search(candidates) : [];
  if (!hits.length) hits = search(await clinicPatients(therapist.clinic_id, therapist.id));
  if (hits.length === 1) return startBajaFor(ctx, hits[0].id);
  if (!hits.length) {
    await sendText(phone, `No encontré a «${query.slice(0, 60)}» entre los pacientes activos. Escribe el nombre completo.`);
    return state(step, { candidates });
  }
  if (hits.length > MAX_SHOWN) {
    await sendText(phone, `Hay muchos pacientes con «${query.slice(0, 60)}». Escribe nombre y apellido.`);
    return state("pick_patient", { candidates });
  }
  await sendOptions(phone, "¿Cuál de ellos?", hits.map((p) => ({ id: p.id, title: patientLabel(p, hits) })));
  return state("disambiguate", { candidates: hits });
}

async function askReason(phone: string, patient: Patient): Promise<AgentResult> {
  if (patient.status !== "active") {
    return offerNextStep(phone, "after_baja", alreadyText(patient.full_name, dischargedDate(patient)), null);
  }
  await sendOptions(phone, `¿Por qué termina el tratamiento de *${patient.full_name}*?`, REASONS);
  return state("reason", { patientId: patient.id });
}

async function handleReason(ctx: TherapistContext, patient: Patient): Promise<AgentResult> {
  const phone = ctx.message.phone;
  const pick = matchOption(ctx.message.buttonPayload ?? ctx.message.body, REASONS);
  // A reason typed (or spoken) instead of a number counts as "Otro motivo".
  if (!pick && ctx.message.media.some((m) => m.contentType.startsWith("audio/"))) return handleOtherReason(ctx, patient);
  const typed = pick ? null : freeReason(ctx.message.body);
  if (typed) return showCard(ctx, patient, typed, false);
  if (!pick) {
    await sendOptions(phone, `Elige un número. ¿Por qué termina el tratamiento de *${patient.full_name}*?`, REASONS);
    return state("reason", { patientId: patient.id });
  }
  if (pick.id === "other") {
    await sendText(phone, "✏️ Escribe o di el motivo en una frase.");
    return state("other_reason", { patientId: patient.id });
  }
  return showCard(ctx, patient, reasonLabel(pick.id), pick.id === "left");
}

async function handleOtherReason(ctx: TherapistContext, patient: Patient): Promise<AgentResult> {
  const { message } = ctx;
  const audio = message.media.find((m) => m.contentType.startsWith("audio/"));
  let text = message.body;
  if (audio) {
    try {
      text = [text, await transcribeVoiceNote(audio.url, { timeoutMs: 20_000 })].filter(Boolean).join(" ");
    } catch (err) {
      console.error("[baja] transcription failed", message.sid, err);
      await sendText(message.phone, "No pude escuchar tu nota de voz. ¿Me escribes el motivo?");
      return state("other_reason", { patientId: patient.id });
    }
  }
  const reason = reasonLabel("other", text);
  if (!reason) {
    await sendText(message.phone, "Escribe o di el motivo en una frase.");
    return state("other_reason", { patientId: patient.id });
  }
  return showCard(ctx, patient, reason, false);
}

/** Can the patient be told? A phone and the privacy notice accepted. */
const canNotify = (p: Patient) => !!p.phone && !!p.consent_at;

async function showCard(ctx: TherapistContext, patient: Patient, reason: string, left: boolean): Promise<AgentResult> {
  const since = new Date(Date.now() - ALERT_DAYS * 24 * 3600 * 1000).toISOString();
  const [owner, lastNote, plan, clinicName, alert] = await Promise.all([
    patient.assigned_therapist_id ? therapistById(patient.assigned_therapist_id) : Promise.resolve(null),
    db().from("sessions").select("session_at").eq("patient_id", patient.id).eq("status", "confirmed").order("session_at", { ascending: false }).limit(1),
    db().from("plans").select("start_date").eq("patient_id", patient.id).eq("status", "active").maybeSingle(),
    clinicNameOf(patient.clinic_id),
    db()
      .from("activity_logs")
      .select("activity, duration_min, pain_nprs, pain_location, onset_min, red_flag, comment, logged_at")
      .eq("patient_id", patient.id)
      .eq("red_flag", true)
      .gte("logged_at", since)
      .order("logged_at", { ascending: false })
      .limit(1),
  ]);
  for (const res of [lastNote, plan, alert]) {
    if (res.error) throw new Error(`baja: could not load the card: ${res.error.message}`);
  }
  const flag = (alert.data?.[0] ?? null) as ActivityLog | null;
  const card = bajaCard({
    name: patient.full_name,
    firstName: patient.full_name.split(" ")[0],
    reason,
    ownerName: owner?.full_name ?? null,
    lastNote: lastNote.data?.[0] ? clinicToday(new Date(lastNote.data[0].session_at as string)).date : null,
    planStart: (plan.data?.start_date as string | undefined) ?? null,
    canNotify: canNotify(patient),
    clinicName,
    left,
    alert: flag
      ? {
          date: clinicToday(new Date(flag.logged_at)).date,
          text: flag.comment?.trim() ? `${describeActivity(flag)}: ${alertComment(flag.comment)}` : describeActivity(flag),
        }
      : null,
  });
  await sendOptions(ctx.message.phone, card, confirmOptions(canNotify(patient)));
  return state("confirm", { patientId: patient.id, reason, left });
}

async function handleConfirm(ctx: TherapistContext, patient: Patient, c: BajaState): Promise<AgentResult> {
  const phone = ctx.message.phone;
  const options = confirmOptions(canNotify(patient));
  const pick = matchOption(ctx.message.buttonPayload ?? ctx.message.body, options);
  if (!pick) {
    await sendOptions(phone, `Responde con un número. ¿Damos de baja a *${patient.full_name}*?`, options);
    return state("confirm", c);
  }
  if (pick.id === "cancel") {
    return offerNextStep(phone, "after_baja", `No di de baja a *${patient.full_name}*.`, null);
  }

  const { data: at, error } = await db().rpc("discharge_patient", { p_patient: patient.id, p_reason: c.reason ?? "" });
  if (error) throw new Error(`baja: discharge failed: ${error.message}`);
  if (!at) {
    const fresh = await getPatient(patient.id);
    return offerNextStep(phone, "after_baja", alreadyText(patient.full_name, fresh ? dischargedDate(fresh) : null), null);
  }

  let sent: boolean | null = null;
  if (pick.id === "notify" && patient.phone) {
    try {
      await sendText(patient.phone, patientMessage(patient.full_name.split(" ")[0], await clinicNameOf(patient.clinic_id), !!c.left));
      sent = true;
    } catch (err) {
      console.error("[baja] could not message the patient", patient.id, err);
      sent = false;
    }
  }
  return offerNextStep(phone, "after_baja", doneText(patient.full_name, sent), null);
}

function dischargedDate(p: Patient): string | null {
  return p.discharged_at ? clinicToday(new Date(p.discharged_at)).date : null;
}

async function clinicNameOf(clinicId: string): Promise<string> {
  const { data } = await db().from("clinics").select("name").eq("id", clinicId).maybeSingle();
  return (data?.name as string | undefined) ?? "la clínica";
}

async function lost(phone: string): Promise<AgentResult> {
  await sendText(phone, "No encontré a ese paciente. Escribe *menu* para empezar de nuevo.");
  return { nextState: null };
}
