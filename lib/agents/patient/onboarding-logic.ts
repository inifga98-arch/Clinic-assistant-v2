// The patient's onboarding questions (welcome + details), pure. Owner: Person 3.
// No DB or "@/" imports, so scripts/check-patient.mts can test it.
// A red flag or a treatment question can arrive in the middle of onboarding. It is handled
// (escalated or forwarded) and then the pending question is asked again, so the patient
// never loses their place (simulator run, 6 Dec 2026).

import type { Option } from "../../whatsapp/options";
import { ASK_CONTACT_PHONE, DETAIL_QUESTIONS, type DetailField } from "./details-logic";
import { SEX_OPTIONS } from "./patient-format";

export const CONSENT: Option[] = [
  { id: "consent_yes", title: "Acepto", icon: "✅" },
  { id: "consent_no", title: "No acepto", icon: "❌" },
];
export const OPT_IN: Option[] = [
  { id: "optin_yes", title: "Sí, recuérdame", icon: "✅" },
  { id: "optin_no", title: "No, gracias", icon: "❌" },
];
export const TIMES: Option[] = [
  { id: "08:00", title: "Mañana (8:00 am)", icon: "⏰" },
  { id: "14:00", title: "Tarde (2:00 pm)", icon: "⏰" },
  { id: "19:00", title: "Noche (7:00 pm)", icon: "⏰" },
];

export const RESUME_LEAD = "Sigamos donde íbamos.";

interface StateLike {
  flow: string;
  step: string;
  context: Record<string, unknown>;
}

export interface PendingQuestion {
  body: string;
  options?: Option[];
}

const DETAIL_FIELDS: DetailField[] = ["dob", "sex", "email", "emergency"];

/** The question the patient still owes in the welcome or details flow, or null if none. */
export function onboardingQuestion(state: StateLike | null): PendingQuestion | null {
  if (!state) return null;
  const ask = (body: string, options?: Option[]): PendingQuestion => ({ body: `${RESUME_LEAD} ${body}`, ...(options ? { options } : {}) });

  if (state.flow === "welcome") {
    if (state.step === "awaiting_consent") return ask("¿Aceptas que guarde tus respuestas en tu expediente?", CONSENT);
    if (state.step === "awaiting_opt_in") return ask("¿Quieres que te mande un recordatorio diario de tus ejercicios?", OPT_IN);
    if (state.step === "awaiting_time") return ask("¿A qué hora te escribo? También puedes poner otra hora, como *6:30 pm*.", TIMES);
    return null;
  }

  if (state.flow === "details") {
    if (state.step === "awaiting_emergency_phone") {
      return ask(ASK_CONTACT_PHONE((state.context.contactName as string | null | undefined) ?? null));
    }
    const field = state.step.replace(/^awaiting_/, "") as DetailField;
    if (!DETAIL_FIELDS.includes(field)) return null;
    return field === "sex" ? ask(DETAIL_QUESTIONS.sex, SEX_OPTIONS) : ask(DETAIL_QUESTIONS[field]);
  }

  return null;
}
