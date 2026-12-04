import "server-only";
import type { AgentResult, ConversationState, TherapistContext } from "@/lib/agents/types";
import { confirmStatements } from "@/lib/ai/fact-check";
import { writeHandoff } from "@/lib/ai/handoff-brief";
import { transcribeVoiceNote } from "@/lib/ai/transcribe";
import type { Patient } from "@/lib/db/types";
import { deleteTwilioMedia } from "@/lib/whatsapp/media";
import { matchOption, sendOptions, sendText } from "@/lib/whatsapp/send";
import { startAsk } from "./ask";
import { isQuestion } from "./ask-format";
import { REASSIGN_OPTIONS, groundHandoff, reassignAnswer, handoffMessages, notifyText, reassignText, reassignedText, type HandoffAiGrounded } from "./handoff-format";
import { loadHandoff, reassign, therapistById } from "./handoff-store";
import { offerNextStep } from "./next-step";
import { looksLikeName, matchPatients, namesInText, patientLabel, type PatientRef } from "./patient-match";
import { clinicPatients } from "./patient-picker";
import { checkTimeout, evidenceFor, keepConfirmedSections } from "./fact-check-logic";
import { getPatient } from "./patient-store";
import { shortDate } from "./prep-format";
import { buildRecord, recordText } from "./record-format";

// Flow F: patient handoff (T-11). Owner: Person 1.
// Design: docs/superpowers/specs/2026-11-29-flow-f-design.md. Pick any clinic patient, send the
// three-message onboarding brief, offer to take the patient (confirmed, compare-and-set, the
// previous therapist notified), then the next step. A question at any point after the brief goes
// to the ask conversation (ask.ts).

export const HANDOFF_FLOW = "handoff";
const MAX_SHOWN = 8;

type Step = "pick_patient" | "disambiguate" | "confirm_reassign";
interface HandoffState {
  candidates?: PatientRef[];
  patientId?: string;
  ownerId?: string | null; // the therapist the reassign question showed
}

const state = (step: Step, context: HandoffState): AgentResult => ({
  nextState: { flow: HANDOFF_FLOW, step, context: context as Record<string, unknown> },
});

/** "Traspaso de paciente" from the menu, or "Otro traspaso". */
export async function startHandoff(ctx: TherapistContext): Promise<AgentResult> {
  await sendText(ctx.message.phone, "🔄 ¿Qué paciente recibes? Escribe o di el nombre.");
  return state("pick_patient", {});
}

export async function handleHandoff(ctx: TherapistContext): Promise<AgentResult> {
  const current = ctx.state as ConversationState;
  if (current.step === "confirm_reassign") return handleReassign(ctx, current.context as HandoffState);
  return handlePick(ctx, current.step as Step, ((current.context as HandoffState).candidates ?? []) as PatientRef[]);
}

async function handlePick(ctx: TherapistContext, step: Step, candidates: PatientRef[]): Promise<AgentResult> {
  const { message, therapist } = ctx;
  const phone = message.phone;

  const images = message.media.filter((m) => m.contentType.startsWith("image/"));
  for (const image of images) await deleteTwilioMedia(image.url).catch(() => undefined);
  const audio = message.media.find((m) => m.contentType.startsWith("audio/"));
  if (images.length) {
    const onlyPhotos = !message.body.trim() && !audio;
    await sendText(phone, onlyPhotos ? "No uso fotos para el traspaso; la borré. Escribe o di el nombre del paciente." : "No uso fotos para el traspaso; la borré.");
    if (onlyPhotos) return state(step, { candidates });
  }

  const byNumber = matchOption(message.buttonPayload ?? message.body, candidates.map((p) => ({ id: p.id, title: patientLabel(p, candidates) })));
  if (byNumber) return sendHandoff(ctx, byNumber.id);

  let query = message.body.trim();
  if (audio) {
    try {
      query = (await transcribeVoiceNote(audio.url, { timeoutMs: 20_000 })).trim();
    } catch (err) {
      console.error("[handoff] transcription failed", message.sid, err);
      await sendText(phone, "No pude escuchar tu nota de voz. ¿Me escribes el nombre del paciente?");
      return state(step, { candidates });
    }
  } else if (!looksLikeName(query)) {
    await sendText(phone, step === "disambiguate" ? "Escribe el nombre del paciente o elige un número." : "Escribe el nombre del paciente.");
    return state(step, { candidates });
  }

  const spoken = query.replace(/[.,!?¿¡]/g, " ");
  const search = (pool: PatientRef[]) => {
    const found = matchPatients(spoken, pool);
    return found.length || !audio ? found : namesInText(spoken, pool); // "recibo a Laura Méndez"
  };
  // While asking "which one?", look among those first; another name searches the whole clinic.
  let hits = step === "disambiguate" ? search(candidates) : [];
  if (!hits.length) hits = search(await clinicPatients(therapist.clinic_id, therapist.id));
  if (hits.length === 1) return sendHandoff(ctx, hits[0].id);
  if (!hits.length) {
    await sendText(phone, `No encontré a «${query.slice(0, 60)}». Escribe el nombre completo.`);
    return state(step, { candidates });
  }
  if (hits.length > MAX_SHOWN) {
    await sendText(phone, `Hay muchos pacientes con «${query.slice(0, 60)}». Escribe nombre y apellido.`);
    return state("pick_patient", {});
  }
  await sendOptions(phone, "¿Cuál de ellos?", hits.map((p) => ({ id: p.id, title: patientLabel(p, hits) })));
  return state("disambiguate", { candidates: hits });
}

/** Send the three messages (best effort, in order), then the reassign question or the next step. */
export async function sendHandoff(ctx: TherapistContext, patientId: string): Promise<AgentResult> {
  const phone = ctx.message.phone;
  const patient = await getPatient(patientId);
  if (!patient) {
    await sendText(phone, "No encontré a ese paciente. Escribe *menu* para empezar de nuevo.");
    return { nextState: null };
  }
  const { record, facts } = await loadHandoff(patient);
  const entries = buildRecord(record);
  const text = recordText(entries);
  let ai: HandoffAiGrounded | null = null;
  try {
    const guarded = groundHandoff(await writeHandoff(text, shortDate(record.today)), entries, text);
    // Fact check every record statement (not the open questions, which are labelled opinions).
    const sections = [guarded.timeline, guarded.worked, guarded.precautions];
    const timeout = checkTimeout(ctx.message.receivedAt, 10_000); // inside the 60 s webhook
    const verdicts = timeout ? await confirmStatements(sections.flat().map((s) => ({ statement: s.text, evidence: evidenceFor(s.sources, entries) })), timeout) : null;
    const [timeline, worked, precautions] = keepConfirmedSections(sections, verdicts);
    ai = { ...guarded, timeline, worked, precautions };
  } catch (err) {
    console.error("[handoff] brief AI failed; sending the facts only", patient.id, err);
  }
  const [m1, m2, m3] = handoffMessages(facts, ai);
  const mine = patient.assigned_therapist_id === ctx.therapist.id;
  for (const m of [m1, m2, m3]) {
    await sendText(phone, m).catch((err) => console.error("[handoff] a brief message failed", patient.id, err));
  }
  if (mine) return offerNextStep(phone, "after_handoff", `*${patient.full_name}* ya está a tu cargo.`, patient);
  return askReassign(phone, patient, facts.therapistName);
}

async function askReassign(phone: string, patient: Patient, ownerName: string | null, again = false): Promise<AgentResult> {
  await sendOptions(phone, `${again ? "Responde 1 o 2. " : ""}${reassignText(patient.full_name, ownerName)}`, REASSIGN_OPTIONS);
  return state("confirm_reassign", { patientId: patient.id, ownerId: patient.assigned_therapist_id });
}

async function handleReassign(ctx: TherapistContext, c: HandoffState): Promise<AgentResult> {
  const { message, therapist } = ctx;
  const phone = message.phone;
  const patient = c.patientId ? await getPatient(c.patientId) : null;
  if (!patient) {
    await sendText(phone, "No encontré a ese paciente. Escribe *menu* para empezar de nuevo.");
    return { nextState: null };
  }

  const typed = reassignAnswer(message.body);
  const pick = typed ? { id: typed } : matchOption(message.buttonPayload ?? message.body, REASSIGN_OPTIONS);
  if (!pick) {
    // A follow-up question right after the brief: answer it; the patient stays where they are.
    const spoken = message.media.some((m) => m.contentType.startsWith("audio/"));
    if (spoken || isQuestion(message.body)) return startAsk(ctx, patient.id, true);
    const owner = patient.assigned_therapist_id ? await therapistById(patient.assigned_therapist_id) : null;
    return askReassign(phone, patient, owner?.full_name ?? null, true);
  }
  if (pick.id === "no") {
    return offerNextStep(phone, "after_handoff", `Listo, *${patient.full_name}* sigue con su terapeuta actual.`, patient);
  }

  const ownerId = c.ownerId ?? null;
  if (ownerId === therapist.id) return offerNextStep(phone, "after_handoff", `*${patient.full_name}* ya está a tu cargo.`, patient);
  if ((await reassign(patient.id, ownerId, therapist.id)) === "changed") {
    const fresh = await getPatient(patient.id);
    if (fresh?.assigned_therapist_id === therapist.id) {
      return offerNextStep(phone, "after_handoff", `*${patient.full_name}* ya está a tu cargo.`, patient);
    }
    const owner = fresh?.assigned_therapist_id ? await therapistById(fresh.assigned_therapist_id) : null;
    await sendText(phone, "Mientras tanto cambió su terapeuta asignado.");
    return askReassign(phone, fresh ?? patient, owner?.full_name ?? null);
  }

  const previous = ownerId ? await therapistById(ownerId).catch(() => null) : null;
  let notified = false;
  if (previous?.phone) {
    try {
      await sendText(previous.phone, notifyText(patient.full_name, therapist.full_name));
      notified = true;
    } catch (err) {
      console.error("[handoff] could not notify the previous therapist", previous.id, err);
    }
  }
  return offerNextStep(phone, "after_handoff", reassignedText(patient.full_name, previous?.full_name ?? null, notified), patient);
}
