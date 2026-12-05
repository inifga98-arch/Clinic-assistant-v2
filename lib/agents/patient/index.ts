import "server-only";
import { transcribeVoiceNote } from "@/lib/ai/transcribe";
import type { AgentResult, IncomingMessage, PatientContext } from "@/lib/agents/types";
import { deleteTwilioMedia } from "@/lib/whatsapp/media";
import { matchOption, sendOptions, sendText } from "@/lib/whatsapp/send";
import { handleActivity, promptActivity, startActivity } from "./activity";
import { handleCheckin, startsCheckin } from "./checkin";
import { handleDetails } from "./details";
import { forwardQuestion, handleDischarged } from "./forward";
import { looksLikeActivity } from "./parse";
import {
  DONE_TEXT, MENU, NEXT_AFTER_ACTIVITY, NEXT_AFTER_CHECKIN, PHOTO_ONLY_TEXT, firstNameOf, looksLikeTreatmentQuestion,
  menuText, reportsPastActivity, voiceMenuText,
} from "./patient-format";
import { onboardingQuestion } from "./onboarding-logic";
import { handleOptOut, handleRedFlag } from "./safety";
import { detectRedFlags, isOptOut } from "./signals";
import { handleWelcome, needsWelcome } from "./welcome";

// Patient agent. Owner: Person 3. Flows C (reminder check-in) and D (activity log), plus
// consent (P-1), own details (Flow A piece 2), opt-out "parar" (P-8), red flags (P-6),
// questions for the therapist (P-7) and discharged patients. See docs/prd.md and
// docs/superpowers/specs/2026-12-04-patient-finish-design.md.
// Rule X-4: never diagnose, change the plan or give clinical advice. Log, remind, escalate.
//
// Order on every message: photos -> voice -> red flags -> opt-out -> discharged -> question
// during onboarding -> consent -> flow in progress -> new intent (question, activity,
// check-in) -> menu. A red flag or question during onboarding re-asks the pending question.

export async function handlePatientMessage(input: PatientContext): Promise<AgentResult> {
  // Photos are not used by any patient flow: delete them from Twilio (no form photos kept).
  const images = input.message.media.filter((m) => m.contentType.startsWith("image/"));
  if (images.length > 0) {
    await Promise.all(images.map((m) => deleteTwilioMedia(m.url)));
    const hasAudio = input.message.media.some((m) => m.contentType.startsWith("audio/"));
    if (!input.message.body.trim() && !hasAudio) {
      await sendText(input.message.phone, PHOTO_ONLY_TEXT);
      return { nextState: input.state };
    }
  }

  // Voice notes become text first, so every check below works the same for them.
  const voice = isVoiceOnly(input.message);
  const message = await withTranscript(input.message);
  if (message === null) {
    await sendText(input.message.phone, "No pude escuchar tu nota de voz. ¿Me lo puedes escribir?");
    return { nextState: input.state };
  }
  const ctx: PatientContext = { ...input, message };
  const { patient, state } = ctx;

  // Flows that save a log handle red flags themselves, so the log is saved before escalating.
  const flowHandlesFlags =
    (state?.flow === "checkin" && state.step === "awaiting_pain") || state?.flow === "activity";

  // P-6 before anything else: a red flag mid-flow still gets escalated.
  const flags = flowHandlesFlags ? [] : detectRedFlags(message.body);
  if (flags.length > 0 && patient.consent_at && looksLikeActivity(message.body)) {
    // "Me caí corriendo": save it as a flagged activity log; startActivity escalates at once.
    const result = await startActivity(ctx, message.body, { voice });
    return (await resumeOnboarding(ctx)) ?? result;
  }
  if (flags.length > 0) {
    await handleRedFlag(patient, message.phone, message.body, flags);
    return (await resumeOnboarding(ctx)) ?? { nextState: null };
  }

  if (isOptOut(message.body)) {
    await handleOptOut(patient, message.phone);
    return { nextState: null };
  }

  // Rehearsal finding 10: a discharged patient is offered to resume instead of the logging
  // menu. An activity they report is still logged (the baja design keeps that), and red
  // flags above still alert their last therapist.
  if (patient.status === "discharged") {
    if (patient.consent_at && state?.flow === "activity") return handleActivity(ctx, { voice });
    if (patient.consent_at && state?.flow !== "discharged" && looksLikeActivity(message.body) && reportsPastActivity(message.body)) {
      return startActivity(ctx, message.body, { voice });
    }
    return handleDischarged(ctx);
  }

  // P-7 mid-onboarding: "¿puedo correr mañana?" is not an answer to the pending question.
  // Forward it, then ask that question again. Nothing is saved before consent.
  if (onboardingQuestion(state) && looksLikeTreatmentQuestion(message.body)) {
    await forwardQuestion(ctx, { record: !!patient.consent_at });
    return (await resumeOnboarding(ctx))!;
  }

  // P-1: nothing is logged until the patient accepts the privacy notice.
  if (needsWelcome(ctx)) return handleWelcome(ctx);

  if (state?.flow === "details") return handleDetails(ctx);
  if (state?.flow === "checkin") return handleCheckin(ctx);
  if (state?.flow === "activity") return handleActivity(ctx, { voice });
  if (state?.flow === "menu") {
    const choice = matchOption(message.buttonPayload ?? message.body, MENU);
    if (choice?.id === "menu_checkin") return handleCheckin({ ...ctx, state: null, message: blank(message) });
    if (choice?.id === "menu_activity") return promptActivity(message.phone);
  }
  if (state?.flow === "next") {
    // The options after a saved log. Anything else is a new message, handled below.
    const text = message.buttonPayload ?? message.body;
    const pick = /^\s*\d\s*$/.test(text)
      ? matchNextByNumber(text, state.context) // "1" means different things in the two lists
      : matchOption(text, [...NEXT_AFTER_ACTIVITY, ...NEXT_AFTER_CHECKIN])?.id ?? null;
    if (pick === "next_checkin") return handleCheckin({ ...ctx, state: null, message: blank(message) });
    if (pick === "next_activity") return promptActivity(message.phone);
    if (pick === "next_done") {
      await sendText(message.phone, DONE_TEXT);
      return { nextState: null };
    }
  }

  // P-7: a question about the treatment goes to the therapist, before activity detection
  // ("¿puedo correr mañana?" mentions running but is not a log).
  if (looksLikeTreatmentQuestion(message.body)) return forwardQuestion(ctx);

  // P-4 / P-5: the patient logs on their own, any time.
  if (looksLikeActivity(message.body)) return startActivity(ctx, message.body, { voice });
  if (startsCheckin(ctx)) return handleCheckin(ctx);

  // Nothing recognised: show what they can log. A voice note is echoed first, so the
  // patient knows it was heard.
  const firstName = firstNameOf(patient.full_name);
  await sendOptions(message.phone, voice ? voiceMenuText(firstName, message.body) : menuText(firstName), MENU);
  return { nextState: { flow: "menu", step: "awaiting_choice", context: {} } };
}

/**
 * Mid-onboarding (welcome or details), ask the pending question again and keep the state.
 * Returns null when the patient was not onboarding.
 */
async function resumeOnboarding(ctx: PatientContext): Promise<AgentResult | null> {
  const pending = onboardingQuestion(ctx.state);
  if (!pending) return null;
  if (pending.options) await sendOptions(ctx.message.phone, pending.body, pending.options);
  else await sendText(ctx.message.phone, pending.body);
  return { nextState: ctx.state };
}

/** Start fresh: the "1" that picked a menu item must not count as "1. Todos". */
function blank(message: IncomingMessage): IncomingMessage {
  return { ...message, body: "", buttonPayload: null };
}

/** A numbered reply to the next-step list: which list was sent is in the state's context. */
function matchNextByNumber(body: string, context: Record<string, unknown>): string | null {
  const list = context.after === "checkin" ? NEXT_AFTER_CHECKIN : NEXT_AFTER_ACTIVITY;
  return list[Number(body.trim()) - 1]?.id ?? null;
}

function isVoiceOnly(message: IncomingMessage): boolean {
  return !message.body && message.media.some((m) => m.contentType.startsWith("audio/"));
}

/**
 * A voice note with no caption gets its transcript as the body. Returns null when the
 * audio could not be transcribed.
 */
async function withTranscript(message: IncomingMessage): Promise<IncomingMessage | null> {
  const audio = message.media.find((m) => m.contentType.startsWith("audio/"));
  if (!audio || message.body) return message;
  try {
    const transcript = await transcribeVoiceNote(audio.url);
    return transcript ? { ...message, body: transcript } : null;
  } catch (err) {
    console.error("[patient] transcription failed", message.sid, err);
    return null;
  }
}
