// Onboarding a therapist (pure): the first-contact welcome, the practice patient's name and the
// add-therapist input checks. Design: docs/superpowers/specs/2026-11-30-therapist-onboarding-design.md.
// No runtime "@/" imports so scripts/check-onboarding.mts can test it.

import { parsePatientPhone } from "./intake-logic";

/** Marks a practice patient (patients.intake_reason). */
export const DEMO_REASON = "Paciente de práctica";

/**
 * "Demo Práctica AT": the practice patient of therapist Ana Torres. No word a clinical note uses
 * ("la paciente refiere…") and no real first name, so the name matching never lands on it by mistake.
 */
export function demoName(therapistName: string): string {
  const initials = therapistName.trim().split(/\s+/).map((w) => w[0]?.toUpperCase() ?? "").join("");
  return `Demo Práctica ${initials}`;
}

/** Another therapist's practice patient: kept out of everyone else's pickers and name matching. */
export function hiddenFrom(p: { intake_reason?: string | null; assigned_therapist_id: string | null }, viewerId: string): boolean {
  return p.intake_reason === DEMO_REASON && p.assigned_therapist_id !== viewerId;
}

/** The tour a therapist gets the first time they write. */
export function welcomeText(firstName: string, clinicName: string, demo: string | null): string {
  const practice = demo
    ? `\n\n🧪 Para practicar sin tocar a nadie real tienes a *${demo}*, con una nota, ejercicios y una alerta: haz ahí tus pruebas. Cuando termines, dale de baja.`
    : "";
  const who = demo ?? "tu paciente"; // the examples use the practice patient, never a real one
  return [
    `Hola, ${firstName}. Soy el asistente de ${clinicName}. Llevo el expediente de tus pacientes por WhatsApp: notas de sesión, valoraciones, resúmenes antes de cada cita, traspasos y bajas.`,
    "",
    "Lo más fácil: *mándame una nota de voz* como se la contarías a un colega. Por ejemplo:",
    `🎙️ «Acabo de ver a ${who}: dolor 3 de 10, flexión 120, le di terapia manual. Plan: 2 visitas por semana y sentadilla en pared 3 por 10 diario.»`,
    `🎙️ «Prepárame la sesión de ${who}.»`,
    `🎙️ «¿Cómo le ha ido a ${who} con los ejercicios?»`,
    "",
    "Antes de guardar algo siempre te lo muestro para que lo confirmes. Si te pierdes, escribe *menu*.",
  ].join("\n") + practice;
}

export type TherapistInput = { name: string; phone: string; email?: string | null };
export type Validation = { ok: true; phone: string; email: string | null } | { ok: false; error: string };

/** add-therapist: a full name, a valid Mexican WhatsApp number (stored +521…), an optional email. */
export function validateTherapist(input: TherapistInput): Validation {
  if (input.name.trim().split(/\s+/).length < 2) return { ok: false, error: "nombre completo (nombre y apellido)" };
  const phone = parsePatientPhone(input.phone);
  if (!phone) return { ok: false, error: `teléfono no válido: ${input.phone}` };
  const email = input.email?.trim().toLowerCase() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: `correo no válido: ${input.email}` };
  return { ok: true, phone, email };
}
