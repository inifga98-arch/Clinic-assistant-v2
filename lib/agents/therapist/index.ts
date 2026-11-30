import "server-only";
import type { AgentResult, TherapistContext } from "@/lib/agents/types";
import { matchOption, normalizeText, sendOptions, sendText, type Option } from "@/lib/whatsapp/send";
import { ASK_FLOW, handleAsk, startAsk } from "./ask";
import { ASK_OPTIONS, isQuestion } from "./ask-format";
import { BAJA_FLOW, handleBaja, startBaja, startBajaFor } from "./baja";
import { wantsBaja } from "./baja-format";
import { FRONT_DOOR_FLOW, frontDoor, handleFrontDoor } from "./front-door";
import { HANDOFF_FLOW, handleHandoff, startHandoff } from "./handoff";
import { handleInitialEval, startInitialEval } from "./initial-eval";
import { welcomeIfFirstContact } from "./onboarding";
import { handleNewPatient, startNewPatient } from "./new-patient";
import { NEXT_FLOW } from "./next-step";
import { DONE_TEXT, NEXT_OPTIONS, type NextStepKind } from "./next-step-format";
import { getPatient } from "./patient-store";
import { handlePrep, startPrep } from "./prep";
import { handleSessionNote, startSessionNote, startSessionNoteFor } from "./session-note";

// Therapist agent. Owner: Person 1. Flows A (new patient), B (session note + plan),
// E (prep a session), F (handoff). See docs/prd.md "Happy flows" and "Therapist agent".
//
// Shows the menu (T-1) and hands each choice to its flow (one file per flow in this folder).
// Built: Flow A (new-patient.ts, initial-eval.ts), Flow B (session-note.ts), Flow E (prep.ts),
// Flow F (handoff.ts); after E and F, ask.ts answers questions about the patient's record;
// baja.ts discharges a patient ("Dar de baja"), from the menu or the patient conversation.

export const MENU: Option[] = [
  { id: "new_patient", title: "Nuevo paciente", icon: "🆕" },
  { id: "session_note", title: "Nota de sesión", icon: "📝" },
  { id: "prep", title: "Preparar sesión", icon: "📋" },
  { id: "handoff", title: "Traspaso de paciente", icon: "🔄" },
  { id: "initial_eval", title: "Valoración inicial", icon: "🩺" },
  { id: "baja", title: "Dar de baja", icon: "🏁" },
];

/** A greeting while the menu is open repeats the menu instead of "No entendí". */
const GREETINGS = new Set(
  ["hola", "buenas", "buenos dias", "buenas tardes", "buenas noches", "hi", "hello", "hey"].map(normalizeText),
);

export async function handleTherapistMessage(ctx: TherapistContext): Promise<AgentResult> {
  const { therapist, message, state } = ctx;

  const firstName = therapist.full_name.split(" ")[0];
  // The very first message a therapist sends: a short tour first (onboarding.ts).
  const welcomed = !state && (await welcomeIfFirstContact(ctx));

  if (state?.flow === "menu" && state.step === "awaiting_choice") {
    const choice = matchOption(message.buttonPayload ?? message.body, MENU);
    if (!choice) {
      // A voice note or a long text while the menu is open: what it's for, not "No entendí".
      const routed = await frontDoor(ctx);
      if (routed) return routed;
      const greeting = GREETINGS.has(normalizeText(message.body));
      const intro = greeting ? `Hola, ${firstName}. ¿Qué quieres hacer?` : "No entendí. ¿Qué quieres hacer?";
      await sendOptions(message.phone, intro, MENU);
      return { nextState: state };
    }
    if (choice.id === "session_note") return startSessionNote(ctx);
    if (choice.id === "new_patient") return startNewPatient(ctx);
    if (choice.id === "initial_eval") return startInitialEval(ctx);
    if (choice.id === "prep") return startPrep(ctx);
    if (choice.id === "baja") return startBaja(ctx);
    return startHandoff(ctx);
  }

  if (state?.flow === NEXT_FLOW) {
    // The follow-up offered after a save. Anything that isn't one of its options is handled as
    // if no flow were open (a greeting shows the menu).
    const kind = state.step as NextStepKind;
    const pick = matchOption(message.buttonPayload ?? message.body, NEXT_OPTIONS[kind] ?? []);
    if (pick?.id === "done") {
      await sendText(message.phone, DONE_TEXT);
      return { nextState: null };
    }
    if (pick?.id === "menu") return showMenu(ctx, `¿Qué quieres hacer, ${firstName}?`);
    if (pick?.id === "note_same") {
      const patient = await getPatient(String(state.context.patientId ?? ""));
      if (patient) return startSessionNoteFor(ctx, patient);
    }
    if (pick?.id === "prep_other") return startPrep(ctx);
    if (pick?.id === "handoff_other") return startHandoff(ctx);
    if (pick?.id === "baja_other") return startBaja(ctx);
    const patientId = String(state.context.patientId ?? "");
    if (pick?.id === "baja") return patientId ? startBajaFor(ctx, patientId) : startBaja(ctx);
    if (!pick && patientId && wantsBaja(message.body)) return startBajaFor(ctx, patientId); // "dale de baja"
    if (pick?.id === "ask" && patientId) return startAsk(ctx, patientId, false);
    // After a brief, a question typed or spoken straight away starts the conversation about that patient.
    const spoken = message.media.some((m) => m.contentType.startsWith("audio/"));
    if (!pick && (kind === "after_prep" || kind === "after_handoff") && patientId && (spoken || isQuestion(message.body))) return startAsk(ctx, patientId, true);
    if (pick) return startSessionNote(ctx);
    return handleTherapistMessage({ ...ctx, state: null });
  }

  if (state?.flow === "session_note") return handleSessionNote(ctx);
  if (state?.flow === "new_patient") return handleNewPatient(ctx);
  if (state?.flow === "initial_eval") return handleInitialEval(ctx);
  if (state?.flow === "prep") return handlePrep(ctx);
  if (state?.flow === HANDOFF_FLOW) return handleHandoff(ctx);
  if (state?.flow === BAJA_FLOW) return handleBaja(ctx);
  if (state?.flow === FRONT_DOOR_FLOW) return (await handleFrontDoor(ctx)) ?? handleTherapistMessage({ ...ctx, state: null });
  if (state?.flow === ASK_FLOW) {
    const pick = matchOption(message.buttonPayload ?? message.body, ASK_OPTIONS);
    if (pick?.id === "menu") return showMenu(ctx, `¿Qué quieres hacer, ${firstName}?`);
    if (pick?.id === "note_same") {
      const patient = await getPatient(String(state.context.patientId ?? ""));
      if (patient) return startSessionNoteFor(ctx, patient);
    }
    if (pick?.id === "baja") return startBajaFor(ctx, String(state.context.patientId ?? ""));
    return handleAsk(ctx);
  }

  if (state) {
    await sendText(message.phone, "Ese paso todavía está en construcción. Escribe *menu* para empezar de nuevo.");
    return { nextState: null };
  }

  // A voice note or a long text with no flow open goes straight to the right flow (front-door.ts).
  const routed = await frontDoor(ctx);
  if (routed) return routed;
  return showMenu(ctx, welcomed ? "¿Qué quieres hacer primero?" : `Hola, ${firstName}. ¿Qué quieres hacer?`);
}

async function showMenu(ctx: TherapistContext, intro: string): Promise<AgentResult> {
  await sendOptions(ctx.message.phone, intro, MENU);
  return { nextState: { flow: "menu", step: "awaiting_choice", context: {} } };
}
