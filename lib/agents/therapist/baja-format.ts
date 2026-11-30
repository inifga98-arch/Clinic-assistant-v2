// "Dar de baja" messages (pure). Design: docs/superpowers/specs/2026-11-29-baja-design.md.
// Wording avoids gender agreement ("dimos de baja a X"): the patient's sex is often unknown.
// No runtime "@/" imports so scripts/check-baja.mts can test it.

import type { Option } from "../../whatsapp/options";
import { shortDate } from "./prep-format";

export const BAJA_OPTION: Option = { id: "baja", title: "Dar de baja", icon: "🏁" };

export const REASONS: Option[] = [
  { id: "goals", title: "Cumplió objetivos", icon: "✅" },
  { id: "left", title: "Dejó de venir", icon: "🚪" },
  { id: "referred", title: "Referencia a otro especialista", icon: "↪️" },
  { id: "other", title: "Otro motivo", icon: "✏️" },
];

const REASON_MAX = 200;

/** One line, at most 200 characters (the database keeps the same limit). */
export function clipReason(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= REASON_MAX ? t : `${t.slice(0, REASON_MAX - 1).trimEnd()}…`;
}

/** What is stored and shown: the fixed label, or the therapist's own words for "otro". */
export function reasonLabel(id: string, other = ""): string {
  if (id === "other") return clipReason(other);
  return REASONS.find((r) => r.id === id)?.title ?? clipReason(other);
}

/**
 * The therapist asks to discharge in their own words or by voice ("dale de baja", "darla de baja"),
 * inside the patient conversation. Questions ("¿cuándo la dimos de baja?") are not a request.
 */
export function wantsBaja(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || /[?¿]/.test(t)) return false;
  return /^baja\.?$/.test(t) || /\b(dar|da|dale|darle|darla|darlo|dame|demos|damos)\s+de\s+baja\b/.test(t);
}

/** A reason typed instead of picking a number: counts as "Otro motivo". Null for a number or a word too short. */
export function freeReason(text: string): string | null {
  const t = clipReason(text);
  if (!t || /^\d+$/.test(t) || t.replace(/[^\p{L}]/gu, "").length < 4) return null;
  return t;
}

/** The goodbye the patient gets; neutral (no congratulation) when they stopped coming. */
export function patientMessage(firstName: string, clinicName: string, left: boolean): string {
  return left
    ? `Hola, ${firstName}. Cerramos tu plan por ahora en ${clinicName} y ya no te enviaré recordatorios. Si quieres retomar tu tratamiento, escríbenos aquí.`
    : `Hola, ${firstName}. Terminaste tu tratamiento en ${clinicName}. Ya no te enviaré recordatorios. Si vuelves a tener molestias, escríbenos aquí.`;
}

export function bajaCard(c: {
  name: string;
  firstName: string;
  reason: string;
  ownerName: string | null;
  lastNote: string | null; // clinic date of the newest confirmed note
  planStart: string | null; // active plan
  canNotify: boolean; // phone + privacy notice accepted
  clinicName: string;
  left: boolean; // "dejó de venir"
  /** The newest red-flag log of the last 14 days: discharging right after one needs a second look. */
  alert?: { date: string; text: string } | null;
}): string {
  const owner = c.ownerName ? `A cargo de: ${c.ownerName}` : "Sin terapeuta asignado";
  const note = c.lastNote ? `última nota: ${shortDate(c.lastNote)}` : "sin notas confirmadas";
  const closes = c.planStart
    ? `Se cierra su plan (desde ${shortDate(c.planStart)}) y deja de recibir recordatorios.`
    : "Deja de recibir recordatorios.";
  const message = c.canNotify
    ? `Mensaje para ${c.firstName}:\n«${patientMessage(c.firstName, c.clinicName, c.left)}»`
    : "No le enviaré mensaje: no tiene WhatsApp registrado o no aceptó el aviso de privacidad.";
  const alert = c.alert
    ? [`⚠️ Alerta reciente (${shortDate(c.alert.date)}): ${c.alert.text.replace(/[.;\s]+$/, "").slice(0, 160)}. Revísala antes de darle de baja.`]
    : [];
  return [`🏁 *Baja de ${c.name}*`, `Motivo: ${c.reason}`, `${owner} · ${note}`, ...alert, closes, "", message].join("\n");
}

export function confirmOptions(canNotify: boolean): Option[] {
  return [
    ...(canNotify ? [{ id: "notify", title: "Dar de baja y avisarle", icon: "✅" }] : []),
    { id: "silent", title: "Dar de baja sin avisarle", icon: "🔕" },
    { id: "cancel", title: "Cancelar", icon: "❌" },
  ];
}

/** `sent`: true / false when a message was attempted, null when none was. */
export function doneText(name: string, sent: boolean | null): string {
  const lead = `Listo, dimos de baja a *${name}*.`;
  if (sent === null) return lead;
  return `${lead} ${sent ? "Le envié el mensaje." : "No pude enviarle el mensaje."}`;
}

export function alreadyText(name: string, date: string | null): string {
  return `Ya habíamos dado de baja a *${name}*${date ? ` (${shortDate(date)})` : ""}.`;
}
