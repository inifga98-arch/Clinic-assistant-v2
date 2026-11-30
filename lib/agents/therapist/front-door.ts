import "server-only";
import type { AgentResult, ConversationState, IncomingMessage, TherapistContext } from "@/lib/agents/types";
import { classifyMessage } from "@/lib/ai/front-door";
import type { FrontDoor, Intent } from "@/lib/ai/front-door-schema";
import { transcribeVoiceNote } from "@/lib/ai/transcribe";
import { matchOption, sendOptions, sendText } from "@/lib/whatsapp/send";
import { startAsk } from "./ask";
import { startBajaFor } from "./baja";
import { routeOf, usesFrontDoor } from "./front-door-logic";
import { sendHandoff } from "./handoff";
import { startEvaluationWith } from "./initial-eval";
import { handleNewPatient } from "./new-patient";
import type { TranscriptEntry } from "./note-draft";
import { looksLikeName, matchPatients, namesInText, patientLabel, type PatientRef } from "./patient-match";
import { clinicPatients, recentPatients } from "./patient-picker";
import { sendPrep } from "./prep";
import { askWhichForNote, pickerForNote, startSessionNoteFor, startSessionNoteWith } from "./session-note";

// Voice front door. Owner: Person 1.
// Design: docs/superpowers/specs/2026-11-30-voice-front-door-design.md. A voice note or a long text
// with no flow open: transcribe once, ask the AI what it's for and which patient it names, then
// start that flow at the right step with the therapist's words. Nothing is saved here; each flow
// keeps its own confirmation. Returns null when the menu should be shown instead.

export const FRONT_DOOR_FLOW = "front_door";
const UNCLEAR_OPTIONS = [
  { id: "note", title: "Sí, nota de sesión", icon: "📝" },
  { id: "menu", title: "Menú principal", icon: "🏠" },
];
interface UnclearState {
  note: TranscriptEntry;
}
const MAX_SHOWN = 8;

interface WhichState {
  intent: Intent;
  text: string;
  candidates: PatientRef[];
}

export async function frontDoor(ctx: TherapistContext): Promise<AgentResult | null> {
  const { message, therapist } = ctx;
  const startedAt = message.receivedAt.getTime(); // when the webhook got it: the 60 s budget counts from there
  const audio = message.media.find((m) => m.contentType.startsWith("audio/"));
  const hasImage = message.media.some((m) => m.contentType.startsWith("image/"));
  if (!usesFrontDoor({ body: message.body, hasAudio: !!audio, hasImage })) return null;

  let text = message.body.trim();
  if (audio) {
    try {
      text = [text, (await transcribeVoiceNote(audio.url, { timeoutMs: 20_000 })).trim()].filter(Boolean).join("\n");
    } catch (err) {
      console.error("[front-door] transcription failed", message.sid, err);
      await sendText(message.phone, "No pude escuchar tu nota de voz. ¿La mandas otra vez o la escribes?");
      return { nextState: null };
    }
    if (!text) return null;
  }

  const pool = await clinicPatients(therapist.clinic_id, therapist.id);
  let found: FrontDoor;
  try {
    found = await classifyMessage(text);
  } catch (err) {
    // Without the AI we don't guess what it's for: ask, keeping the message.
    console.error("[front-door] classification failed", message.sid, err);
    found = { intent: "unclear", patient_name: null, has_clinical_content: false };
  }

  // The name the AI heard; only when it heard none, a patient's name written in the message.
  // (A misheard name must not fall back to another patient mentioned in passing.)
  const hits = found.patient_name ? matchPatients(found.patient_name, pool) : namesInText(text, pool);
  const note: TranscriptEntry = { text, audio_url: audio?.url ?? null, received_at: message.receivedAt.toISOString() };
  console.log("[front-door]", message.sid, found.intent, found.patient_name, hits.length);

  const route = routeOf(found.intent, hits.length, found.has_clinical_content);
  if (route === "unclear") {
    await sendOptions(message.phone, "No estoy seguro de qué hacer con tu mensaje. ¿Es una nota de sesión?", UNCLEAR_OPTIONS);
    const kept: UnclearState = { note };
    return { nextState: { flow: FRONT_DOOR_FLOW, step: "unclear", context: kept as unknown as Record<string, unknown> } };
  }
  if (route === "new_patient") {
    return handleNewPatient({ ...asText(ctx, text), state: { flow: "new_patient", step: "details", context: {} } });
  }
  if (found.intent === "session_note") {
    if (route === "picker") return pickerForNote(message.phone, therapist, note);
    if (route === "which") return askWhichForNote(message.phone, hits, note);
    if (route === "start_note") return startSessionNoteFor(ctx, hits[0]);
    return startSessionNoteWith(ctx, hits[0], note, startedAt);
  }
  if (route === "which" || route === "ask_patient") {
    // No patient named: their recent patients, or a name typed or spoken.
    const candidates = route === "which" ? hits : await recentPatients(therapist.id, MAX_SHOWN);
    const intro = route === "which" ? "¿Cuál de ellos?" : "¿Sobre qué paciente? Elige un número o escribe el nombre.";
    if (candidates.length) await sendOptions(message.phone, intro, candidates.map((p) => ({ id: p.id, title: patientLabel(p, candidates) })));
    else await sendText(message.phone, "¿Sobre qué paciente? Escribe su nombre.");
    const which: WhichState = { intent: found.intent, text, candidates };
    return { nextState: { flow: FRONT_DOOR_FLOW, step: "which", context: which as unknown as Record<string, unknown> } };
  }
  return go(ctx, found.intent, hits[0], text);
}

/** The answer to "¿Cuál de ellos?" for a request that isn't a note. */
export async function handleFrontDoor(ctx: TherapistContext): Promise<AgentResult | null> {
  const current = ctx.state as ConversationState;
  if (current.step === "unclear") {
    // "¿Es una nota de sesión?" Yes: the picker with the message kept. Anything else: as if no flow were open.
    const { note } = current.context as unknown as UnclearState;
    const pick = matchOption(ctx.message.buttonPayload ?? ctx.message.body, UNCLEAR_OPTIONS);
    if (pick?.id === "note" || ["si", "sí"].includes(ctx.message.body.trim().toLowerCase().replace(/[.!,]+$/, ""))) return pickerForNote(ctx.message.phone, ctx.therapist, note);
    return null;
  }
  const c = current.context as unknown as WhichState;
  const pick = matchOption(ctx.message.buttonPayload ?? ctx.message.body, c.candidates.map((p) => ({ id: p.id, title: patientLabel(p, c.candidates) })));
  let patient = pick ? c.candidates.find((p) => p.id === pick.id) ?? null : null;
  if (!patient && looksLikeName(ctx.message.body)) {
    const local = matchPatients(ctx.message.body, c.candidates);
    const hits = local.length ? local : matchPatients(ctx.message.body, await clinicPatients(ctx.therapist.clinic_id, ctx.therapist.id));
    if (hits.length === 1) patient = hits[0];
  }
  if (!patient) return null; // anything else: as if no flow were open
  return go(ctx, c.intent, patient, c.text);
}

async function go(ctx: TherapistContext, intent: Intent, patient: PatientRef, text: string): Promise<AgentResult> {
  const phone = ctx.message.phone;
  switch (intent) {
    case "prep":
      return sendPrep(phone, patient.id);
    case "question":
      return startAsk(asText(ctx, text), patient.id, true);
    case "handoff":
      return sendHandoff(ctx, patient.id);
    case "baja":
      return startBajaFor(ctx, patient.id);
    case "evaluation":
      return startEvaluationWith(phone, ctx.therapist, patient, { text, audio_url: null, received_at: ctx.message.receivedAt.toISOString() });
    default:
      await sendText(phone, "No entendí qué hacer. Escribe *menu* para ver las opciones.");
      return { nextState: null };
  }
}

/** The same message as text, so the flow doesn't transcribe the voice note again. */
function asText(ctx: TherapistContext, text: string): TherapistContext {
  const message: IncomingMessage = { ...ctx.message, body: text, media: [], buttonPayload: null };
  return { ...ctx, message };
}
