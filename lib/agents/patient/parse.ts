// Pure parsers for patient replies (es-MX). No DB or "@/" imports, so npm run check can test
// them without the app. Every parser returns null when it is not sure, and the flow asks
// again instead of guessing.

import { normalize } from "./signals";

// ---------------------------------------------------------------- yes / no

const YES = new Set(
  ["si", "sí", "acepto", "aceptar", "claro", "ok", "okay", "va", "sale", "dale", "de acuerdo",
   "por supuesto", "yes", "si acepto", "si claro", "si quiero", "quiero", "esta bien", "perfecto"].map(normalize),
);
const NO = new Set(
  ["no", "no acepto", "no gracias", "nel", "rechazo", "no quiero", "mejor no", "ahorita no"].map(normalize),
);

export function parseYesNo(text: string): "yes" | "no" | null {
  const t = normalize(text);
  if (NO.has(t) || /^no\b/.test(t)) return "no";
  if (YES.has(t) || /^si\b/.test(t)) return "yes";
  return null;
}

// ---------------------------------------------------------------- time of day

/**
 * "7 pm", "19:30", "a las 8 de la noche", "8:00", "mediodía" -> "HH:MM" (24 h).
 * A bare 1–6 with no am/pm is read as afternoon/evening: nobody wants a 3 a.m. reminder.
 * The flow repeats the time back, so the patient can correct a wrong guess.
 */
export function parseTime(text: string): string | null {
  const t = normalize(text);
  if (/\bmediodia\b/.test(t)) return "12:00";
  const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|a m|pm|p m|hrs|hr|h)?\b/.exec(t.replace(/(\d)\.(\d{2})/, "$1:$2"));
  if (!m) return null;
  let hour = Number(m[1]);
  let minute = m[2] ? Number(m[2]) : 0;
  if (!m[2] && /\by media\b/.test(t)) minute = 30;
  else if (!m[2] && /\by cuarto\b/.test(t)) minute = 15;
  if (hour > 23 || minute > 59) return null;
  const pm = /p ?m/.test(m[3] ?? "") || /\b(tarde|noche)\b/.test(t);
  const am = /a ?m/.test(m[3] ?? "") || /\b(manana|madrugada)\b/.test(t);
  if (pm && hour < 12) hour += 12;
  else if (am && hour === 12) hour = 0;
  else if (!am && !pm && hour >= 1 && hour <= 6) hour += 12;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** "19:00" or "19:00:00" -> "7:00 pm" for messages. */
export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

// ---------------------------------------------------------------- exercise check-in (P-3)

export type CheckinStatus = "all" | "some" | "none";

/** Button ids on the reminder template (Done / Some / Not today). */
export const CHECKIN_PAYLOADS: Record<string, CheckinStatus> = {
  checkin_all: "all",
  checkin_some: "some",
  checkin_none: "none",
};

/**
 * Words that clearly answer "how did your exercises go?". `strict` (no saved state) leaves
 * out bare "sí" / "no" / "ya", which could be answers to something else.
 */
export function parseCheckinStatus(text: string, strict = false): CheckinStatus | null {
  const payload = CHECKIN_PAYLOADS[text.trim()];
  if (payload) return payload;
  const t = normalize(text);
  if (/^(hecho|listo|todos|todas|los hice todos|ya los hice|hice todos|complete|termine|done)\b/.test(t)) return "all";
  if (/\bhice (todos )?mis ejercicios\b/.test(t)) return "all";
  if (/^(algunos|algunas|some|unos|unas|la mitad|solo uno|solo una|nomas uno|nada mas uno)\b/.test(t)) return "some";
  if (/^(hoy no|ninguno|ninguna|no pude|no los hice|no hice|not today)\b/.test(t)) return "none";
  if (!strict) {
    if (/^(si|ya|todo)\b/.test(t)) return "all";
    if (/^(no|nada)\b/.test(t)) return "none";
  }
  return null;
}

/** "1, 3 y 4" -> [1, 3, 4]; only numbers from 1 to `max`, no repeats. */
export function parseNumberList(text: string, max: number): number[] {
  const nums = [...normalize(text).matchAll(/\b(\d{1,2})\b/g)].map((m) => Number(m[1]));
  return [...new Set(nums)].filter((n) => n >= 1 && n <= max);
}

/**
 * Pain reply to "0 to 10?": "2", "2, las sentadillas costaron", "sin dolor".
 * Returns the score and whatever else they wrote as a comment.
 */
export function parsePainReply(text: string): { pain: number | null; comment: string | null } {
  const raw = text.trim();
  const t = normalize(raw);
  if (/^(sin dolor|nada|ninguno|cero|no me dolio|no dolio|no me duele)\b/.test(t)) {
    const rest = raw.replace(/^(sin dolor|nada|ninguno|cero|no me doli[oó]|no doli[oó]|no me duele)[\s,.;:-]*/i, "");
    return { pain: 0, comment: rest || null };
  }
  const m = /^\s*(10|[0-9])(?:\s*(?:\/|de)\s*10)?(?![0-9])[\s,.;:-]*([\s\S]*)$/.exec(raw);
  if (m) return { pain: Number(m[1]), comment: m[2].trim() || null };
  return { pain: null, comment: null };
}

/** Plan item as shown to the patient: "Elevación de pierna recta 3×12", "Sentadilla en pared 3×30 s". */
export function describeExercise(item: { name: string; sets: number | null; reps: number | null; hold_seconds: number | null }): string {
  const dose = item.sets && item.reps ? `${item.sets}×${item.reps}`
    : item.sets && item.hold_seconds ? `${item.sets}×${item.hold_seconds} s`
    : item.reps ? `${item.reps} rep.`
    : item.hold_seconds ? `${item.hold_seconds} s`
    : "";
  return dose ? `${item.name} ${dose}` : item.name;
}

// ---------------------------------------------------------------- activity log (P-5)

/** Does a free-text message describe a physical activity ("corrí 20 min", "fui al gym")? */
export function looksLikeActivity(text: string): boolean {
  const t = normalize(text);
  return /\b(corr\w*|trot\w*|camin\w*|nad[eoa]\w*|natacion|bici\w*|pedal\w*|spinning|escaleras|gimnasio|gym|pesas|levant\w*|yoga|pilates|bail\w*|futbol|tenis|padel|basquet|carrera|senderismo|escal\w*|\d+ ?km)\b/.test(t);
}

const ACTIVITY_NAMES: Array<[RegExp, string]> = [
  [/\b(corr\w*|trot\w*|carrera)\b/, "Correr"],
  [/\b(camin\w*|senderismo)\b/, "Caminar"],
  [/\b(nad[eoa]\w*|natacion)\b/, "Nadar"],
  [/\b(bici\w*|pedal\w*|spinning)\b/, "Bicicleta"],
  [/\bescaleras\b/, "Subir escaleras"],
  [/\b(gimnasio|gym|pesas|levant\w*)\b/, "Gimnasio"],
  [/\byoga\b/, "Yoga"],
  [/\bpilates\b/, "Pilates"],
  [/\b(bail\w*)\b/, "Bailar"],
  [/\bfutbol\b/, "Fútbol"],
  [/\b(tenis|padel)\b/, "Tenis"],
];

/** Rules-only activity name, for when the model is unavailable: "corrí 20 min" -> "Correr". */
export function activityNameIn(text: string): string | null {
  const t = normalize(text);
  return ACTIVITY_NAMES.find(([re]) => re.test(t))?.[1] ?? null;
}

/**
 * The answer to "¿Qué actividad hiciste?": a name only when it names an activity we know.
 * "1", "sí" or anything else is not saved as the name (the log falls back to "Actividad" and
 * the patient's words stay in the note).
 */
export function activityAnswer(text: string): string | null {
  return activityNameIn(text);
}

const WORD_MINUTES: Array<[RegExp, number]> = [
  [/\bhora y media\b/, 90],
  [/\bhora y cuarto\b/, 75],
  [/\bmedia hora\b/, 30],
  [/\bcuarto de hora\b/, 15],
  [/\buna hora\b/, 60],
  [/\bdos horas\b/, 120],
];

/**
 * Duration in minutes: "25 min", "1 hora", "1h 20", "hora y media", or a bare "45" when it
 * answers "how long?". Distances ("5 km") are not durations.
 */
export function parseDuration(text: string): number | null {
  const t = normalize(text);
  const hm = /\b(\d{1,2}) ?(?:h|hr|hrs|hora|horas)\b(?: y)? ?(\d{1,2})? ?(?:min|mins|minutos)?\b/.exec(t);
  if (hm) return Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0) + (/\by media\b/.test(t) && !hm[2] ? 30 : 0);
  const min = /\b(\d{1,3}) ?(?:min|mins|minutos|minuto)\b/.exec(t);
  if (min) return Number(min[1]);
  for (const [pattern, minutes] of WORD_MINUTES) if (pattern.test(t)) return minutes;
  const bare = /^(?:como |unos |unas |mas o menos )?(\d{1,3})$/.exec(t);
  if (bare && !/\bkm\b/.test(t)) return Number(bare[1]);
  return null;
}

/** When the pain started, in minutes: "a los 20 minutos", "minuto 20", "20", "desde el inicio" = 0. */
export function parseOnset(text: string): number | null {
  const t = normalize(text);
  if (/\b(desde el (inicio|principio|comienzo)|al empezar|desde que empece|de inmediato)\b/.test(t)) return 0;
  const m = /\bminuto (\d{1,3})\b/.exec(t);
  if (m) return Number(m[1]);
  // "a los 10", "a los veinte": the number right after "a los".
  const los = /\ba los (.+)$/.exec(t);
  const first = los ? numbersIn(los[1].split(" "))[0] : undefined;
  if (first && first.last === 0) return first.value;
  return parseDuration(text);
}

const UNIT_WORDS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28,
  veintinueve: 29,
};
const TENS_WORDS: Record<string, number> = {
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
};

/** Every number in normalized text, as digits or Spanish words ("treinta y cinco" -> 35), with the index of its last word. */
function numbersIn(words: string[]): Array<{ value: number; last: number }> {
  const found: Array<{ value: number; last: number }> = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^\d{1,4}$/.test(w)) {
      found.push({ value: Number(w), last: i });
    } else if (w in TENS_WORDS) {
      const tens = TENS_WORDS[w];
      const unitAfterY = UNIT_WORDS[words[i + 2]];
      const unitAfter = UNIT_WORDS[words[i + 1]];
      if (tens < 100 && words[i + 1] === "y" && unitAfterY >= 1 && unitAfterY <= 9) {
        found.push({ value: tens + unitAfterY, last: i + 2 });
        i += 2;
      } else if (tens === 100 && unitAfter !== undefined) {
        found.push({ value: tens + unitAfter, last: i + 1 });
        i += 1;
      } else {
        found.push({ value: tens, last: i });
      }
    } else if (w in UNIT_WORDS) {
      found.push({ value: UNIT_WORDS[w], last: i });
    }
  }
  return found;
}

/**
 * Minutes the patient actually said: numbers ("25 min", "veinticinco minutos"), hours
 * ("una hora", "dos horas y media", "hora y media", "media hora", "cuarto de hora") and
 * "desde el inicio" (0). A minute the model returns that is not in this set was guessed.
 * Pain scores ("como un 4") also land in the set; the guard catches minutes with no number
 * behind them at all, which is how the model invents them.
 */
export function minutesSaid(text: string): Set<number> {
  const t = normalize(text);
  const words = t.split(" ");
  const out = new Set<number>();
  for (const { value, last } of numbersIn(words)) {
    const after = words.slice(last + 1, last + 4).join(" ");
    const hours = /^(h|hr|hrs|hora|horas)\b/.exec(after);
    if (hours) {
      const extra = /^\S+ y media\b/.test(after) ? 30 : /^\S+ y cuarto\b/.test(after) ? 15 : 0;
      out.add(value * 60 + extra);
    } else if (!/^cuartos? de hora\b/.test(after)) {
      out.add(value);
    }
  }
  // Amounts without a number word in front ("una hora", "dos horas" are counted above).
  if (/\bhora y media\b/.test(t)) out.add(90);
  if (/\bhora y cuarto\b/.test(t)) out.add(75);
  if (/\bmedia hora\b/.test(t)) out.add(30);
  if (/\btres cuartos de hora\b/.test(t)) out.add(45);
  else if (/\bcuarto de hora\b/.test(t)) out.add(15);
  if (parseOnset(text) === 0) out.add(0);
  return out;
}

/** The patient said when the pain started, maybe without a minute ("casi al final", "a la mitad"). */
export function mentionsOnset(text: string): boolean {
  const t = normalize(text);
  return (
    /\b(empez\w*|comenz\w*) a (doler|molestar)\b|\bel dolor (empez|comenz)\w*/.test(t) ||
    /\b(al final|a la mitad|al (inicio|principio)|desde el (inicio|principio|comienzo)|a los \d+|minuto \d+)\b/.test(t)
  );
}
