// Patient self-completion of details (Flow A, piece 2), pure logic. Owner: Person 3.
// No DB or "@/" imports, so scripts/check-patient.mts can test it with plain Node.
// Spec: docs/handoff/cherub.md §3, docs/superpowers/specs/2026-12-04-patient-finish-design.md.

import { isValidDate, parsePatientPhone, displayPhone } from "../therapist/intake-logic";
import { normalize } from "./signals";

export type DetailField = "dob" | "sex" | "email" | "emergency";

/** The order the questions are asked in. */
export const DETAIL_ORDER: DetailField[] = ["dob", "sex", "email", "emergency"];

/** The patient columns this flow reads and writes. */
export interface DetailColumns {
  consent_at: string | null;
  dob: string | null;
  sex: "female" | "male" | "other" | null;
  email: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_relationship?: string | null;
  emergency_contact_phone?: string | null;
  details_asked_at?: string | null;
}

/** Fields still empty, in asking order. A filled field is never asked (or overwritten). */
export function missingDetails(p: DetailColumns): DetailField[] {
  return DETAIL_ORDER.filter((f) => {
    if (f === "dob") return !p.dob;
    if (f === "sex") return !p.sex;
    if (f === "email") return !p.email;
    return !p.emergency_contact_phone && !p.emergency_contact_name;
  });
}

/** Ask once, only after consent, only when something is missing. */
export function shouldAskDetails(p: DetailColumns): boolean {
  return !!p.consent_at && !p.details_asked_at && missingDetails(p).length > 0;
}

// ---------------------------------------------------------------- skipping

const SKIP = new Set(
  ["omitir", "omite", "saltar", "salta", "siguiente", "paso", "no se", "prefiero no decir", "prefiero no",
   "no quiero", "no quiero decir", "no tengo", "ninguno", "ninguna", "skip"].map(normalize),
);

/** "omitir", "no tengo", "prefiero no decir": skip this question. */
export function isSkip(text: string): boolean {
  return SKIP.has(normalize(text));
}

// ---------------------------------------------------------------- date of birth

const MONTHS: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

/**
 * "14/03/1991", "14-03-91", "14.3.1991", "14 de marzo de 1991", "14 marzo 1991" -> "1991-03-14".
 * Day first (Mexico). Null for anything impossible, in the future or before 1900.
 * A two-digit year is the most recent past year with those digits.
 */
export function parseBirthDate(text: string, now = new Date()): string | null {
  const t = normalize(text.replace(/[.\-]/g, "/"));
  let d: number, m: number, y: number;
  const num = /\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(t);
  const words = /\b(\d{1,2}) (?:de )?([a-z]+) (?:de |del )?(\d{2}|\d{4})\b/.exec(t);
  if (num) [d, m, y] = [Number(num[1]), Number(num[2]), Number(num[3])];
  else if (words && MONTHS[words[2]]) [d, m, y] = [Number(words[1]), MONTHS[words[2]], Number(words[3])];
  else return null;
  if (y < 100) {
    const yy = now.getUTCFullYear() % 100;
    y += y <= yy ? 2000 : 1900;
  }
  if (y < 1900) return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidDate(iso, now) ? iso : null;
}

/** "1991-03-14" -> "14/03/1991". */
export function formatBirthDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// ---------------------------------------------------------------- sex

/** "1" / "femenino" / "mujer" -> female; "2" / "masculino" / "hombre" -> male; "3" / prefer not -> "skip". */
export function parseSex(text: string): "female" | "male" | "skip" | null {
  const t = normalize(text);
  if (/^(1|femenino|femenina|mujer|f)$/.test(t)) return "female";
  if (/^(2|masculino|hombre|varon|m)$/.test(t)) return "male";
  if (/^(3|prefiero no decir(lo)?|no decir|prefiero no)$/.test(t) || isSkip(text)) return "skip";
  return null;
}

// ---------------------------------------------------------------- email

/** The first email in the text, lowercased, or null. A simple check, not RFC 5322. */
export function parseEmail(text: string): string | null {
  const m = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/.exec(text);
  return m ? m[0].toLowerCase() : null;
}

// ---------------------------------------------------------------- emergency contact

const RELATIONSHIPS: Array<[RegExp, string]> = [
  [/\b(mama|madre|mami)\b/, "madre"],
  [/\b(papa|padre|papi)\b/, "padre"],
  [/\b(esposa)\b/, "esposa"],
  [/\b(esposo|marido)\b/, "esposo"],
  [/\b(pareja)\b/, "pareja"],
  [/\b(novia)\b/, "novia"],
  [/\b(novio)\b/, "novio"],
  [/\b(hermana)\b/, "hermana"],
  [/\b(hermano)\b/, "hermano"],
  [/\b(hija)\b/, "hija"],
  [/\b(hijo)\b/, "hijo"],
  [/\b(abuela)\b/, "abuela"],
  [/\b(abuelo)\b/, "abuelo"],
  [/\b(tia)\b/, "tía"],
  [/\b(tio)\b/, "tío"],
  [/\b(prima)\b/, "prima"],
  [/\b(primo)\b/, "primo"],
  [/\b(suegra)\b/, "suegra"],
  [/\b(suegro)\b/, "suegro"],
  [/\b(cunada)\b/, "cuñada"],
  [/\b(cunado)\b/, "cuñado"],
  [/\b(amiga)\b/, "amiga"],
  [/\b(amigo)\b/, "amigo"],
  [/\b(roomie|companera de cuarto|companero de cuarto)\b/, "compañero de cuarto"],
];

const RELATIONSHIP_WORDS =
  /\b(mi|mama|madre|mami|papa|padre|papi|esposa|esposo|marido|pareja|novia|novio|hermana|hermano|hija|hijo|abuela|abuelo|tia|tio|prima|primo|suegra|suegro|cunada|cunado|amiga|amigo|roomie|es|su|telefono|tel|cel|celular|numero|whatsapp|nombre|parentesco|y|al|el|la)\b/g;

export interface EmergencyContact {
  name: string | null;
  relationship: string | null;
  phone: string | null; // E.164
}

/** A phone number inside free text: the longest run of digits, spaces and dashes with 10+ digits. */
function phoneIn(text: string): { raw: string; e164: string } | null {
  const runs = text.match(/\+?\d[\d\s\-().]{8,}\d/g) ?? [];
  for (const raw of runs.sort((a, b) => b.length - a.length)) {
    const e164 = parsePatientPhone(raw);
    if (e164) return { raw, e164 };
  }
  return null;
}

/**
 * "Rosa Méndez, mi mamá, 55 1111 2222" -> name, relationship and phone. Anything not found is
 * null (the flow asks once for a missing phone). The name keeps the patient's spelling.
 */
export function parseEmergencyContact(text: string): EmergencyContact {
  const phone = phoneIn(text);
  const rest = phone ? text.replace(phone.raw, " ") : text;
  const t = normalize(rest);
  const relationship = RELATIONSHIPS.find(([re]) => re.test(t))?.[1] ?? null;

  // Name: the words left after removing the phone, relationship words and punctuation,
  // taken from the original text so accents and capitals survive.
  const kept = rest
    .split(/[\s,;:()\-–.]+/)
    .filter((w) => w && !normalize(w).match(new RegExp(`^${RELATIONSHIP_WORDS.source}$`)) && !/\d/.test(w));
  const name = kept.join(" ").trim();
  return { name: name.length >= 2 ? name.slice(0, 80) : null, relationship, phone: phone?.e164 ?? null };
}

/** Only a phone (no name or relationship): the answer to "¿y su teléfono?". */
export function parseContactPhone(text: string): string | null {
  return phoneIn(text)?.e164 ?? parsePatientPhone(text.trim());
}

// ---------------------------------------------------------------- one answer, any field

export type DetailAnswer =
  | { field: "dob"; value: string }
  | { field: "sex"; value: "female" | "male" | null }
  | { field: "email"; value: string }
  | { field: "emergency"; value: EmergencyContact }
  | { field: DetailField; skip: true };

/**
 * Read one answer for `expected`. If it doesn't fit, try the other still-missing fields:
 * two answers sent at once can arrive while the saved step is already one behind.
 * Returns null when nothing fits (the flow asks again).
 */
export function readDetailAnswer(text: string, expected: DetailField, missing: DetailField[], now = new Date()): DetailAnswer | null {
  if (expected === "sex") {
    const s = parseSex(text);
    if (s === "skip") return { field: "sex", value: null };
  }
  if (isSkip(text)) return { field: expected, skip: true };
  const tryField = (f: DetailField): DetailAnswer | null => {
    if (f === "dob") {
      const v = parseBirthDate(text, now);
      return v ? { field: "dob", value: v } : null;
    }
    if (f === "sex") {
      const s = parseSex(text);
      return s && s !== "skip" ? { field: "sex", value: s } : null;
    }
    if (f === "email") {
      const v = parseEmail(text);
      return v ? { field: "email", value: v } : null;
    }
    const c = parseEmergencyContact(text);
    // An emergency answer needs a phone or a relationship; a bare word is not a contact.
    return c.phone || (c.relationship && c.name) ? { field: "emergency", value: c } : null;
  };
  const order = [expected, ...missing.filter((f) => f !== expected)];
  for (const f of order) {
    // A lone "1"/"2" only means sex when sex is the question.
    if (f === "sex" && expected !== "sex") continue;
    const hit = tryField(f);
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------- messages (es-MX)

export const DETAILS_OPENING =
  "¡Listo! Para completar tu expediente me faltan unos datos (1 minuto).\nPuedes escribir *omitir* en cualquier pregunta.";

export const DETAIL_QUESTIONS: Record<DetailField, string> = {
  dob: "¿Cuál es tu fecha de nacimiento? Por ejemplo *14/03/1991*.",
  sex: "¿Cuál es tu sexo?",
  email: "¿Cuál es tu correo? Lo usamos solo para mandarte tus documentos.",
  emergency: "¿A quién llamamos en caso de emergencia? Nombre, parentesco y teléfono. Por ejemplo: *Rosa Méndez, mi mamá, 55 1111 2222*.",
};

export const DETAIL_RETRY: Record<DetailField, string> = {
  dob: "No entendí la fecha. Escríbela así: *14/03/1991* (día/mes/año), o *omitir*.",
  sex: "Responde con el número: 1, 2 o 3.",
  email: "No parece un correo. Escríbelo así: *nombre@ejemplo.com*, o *no tengo*.",
  emergency: "No encontré un nombre y teléfono. Escríbelo así: *Rosa Méndez, mi mamá, 55 1111 2222*, o *omitir*.",
};

export const ASK_CONTACT_PHONE = (name: string | null) =>
  `¿Cuál es el teléfono de ${name ?? "tu contacto"}? Por ejemplo *55 1111 2222*.`;

export interface SavedDetails {
  dob: string | null;
  sex: "female" | "male" | "other" | null;
  email: string | null;
  emergency_contact_name: string | null;
  emergency_contact_relationship: string | null;
  emergency_contact_phone: string | null;
}

const SEX_LABEL = { female: "Femenino", male: "Masculino", other: "Otro" } as const;

/** Closing information block. Only lines with a value; null when nothing was saved. */
export function detailsSummary(d: SavedDetails, firstName: string): string {
  const lines: string[] = [];
  if (d.dob) lines.push(`Fecha de nacimiento: ${formatBirthDate(d.dob)}`);
  if (d.sex) lines.push(`Sexo: ${SEX_LABEL[d.sex]}`);
  if (d.email) lines.push(`Correo: ${d.email}`);
  if (d.emergency_contact_name || d.emergency_contact_phone) {
    const who = [d.emergency_contact_name, d.emergency_contact_relationship ? `(${d.emergency_contact_relationship})` : null]
      .filter(Boolean)
      .join(" ");
    const phone = d.emergency_contact_phone ? displayPhone(d.emergency_contact_phone) : null;
    lines.push(`Contacto de emergencia: ${[who || null, phone].filter(Boolean).join(" ")}`);
  }
  if (lines.length === 0) return `Sin problema, ${firstName}. Puedes darle tus datos a la clínica cuando quieras.`;
  return `*Tus datos*\n${lines.join("\n")}\n\nGracias, ${firstName}. Tu terapeuta ya puede verlos.`;
}
