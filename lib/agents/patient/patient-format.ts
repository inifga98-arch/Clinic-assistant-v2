// What the patient agent says, and the pure rules behind it. Owner: Person 3.
// Follows docs/conversation-design.md: numbered options with an icon, information blocks
// (bold title, plain "Label: value" lines), echo what was understood, never a dead end.
// No DB or "@/" imports, so scripts/check-patient.mts can test it.

import type { Option } from "../../whatsapp/options";
import type { ActivityFields } from "./activity-schema";
import { minutesSaid, parseDuration, parseOnset, parsePainReply } from "./parse";
import { normalize } from "./signals";

// ---------------------------------------------------------------- options

export const MENU: Option[] = [
  { id: "menu_checkin", title: "Mis ejercicios de hoy", icon: "💪" },
  { id: "menu_activity", title: "Una actividad", icon: "🏃" },
];

/** After saving an activity: log exercises, another activity, or stop. */
export const NEXT_AFTER_ACTIVITY: Option[] = [
  { id: "next_checkin", title: "Registrar ejercicios", icon: "💪" },
  { id: "next_activity", title: "Otra actividad", icon: "🏃" },
  { id: "next_done", title: "Es todo", icon: "✅" },
];

/** After an exercise check-in: an activity, or stop. */
export const NEXT_AFTER_CHECKIN: Option[] = [
  { id: "next_activity", title: "Una actividad", icon: "🏃" },
  { id: "next_done", title: "Es todo", icon: "✅" },
];

export const CONFIRM_ACTIVITY: Option[] = [
  { id: "activity_save", title: "Guardar", icon: "✅" },
  { id: "activity_fix", title: "Corregir", icon: "✏️" },
];

export const DISCHARGED_OPTIONS: Option[] = [
  { id: "resume_yes", title: "Sí, avisar a la clínica", icon: "✅" },
  { id: "resume_no", title: "No, gracias", icon: "❌" },
];

export const SEX_OPTIONS: Option[] = [
  { id: "female", title: "Femenino" },
  { id: "male", title: "Masculino" },
  { id: "skip", title: "Prefiero no decir" },
];

// ---------------------------------------------------------------- texts

export const ACTIVITY_PROMPT_TEXT =
  "Cuéntame qué hiciste, cuánto tiempo y si te dolió (0 a 10). " +
  "Por ejemplo: *corrí 20 minutos y a los 15 me dolió la rodilla, como un 4*.";

export const PHOTO_ONLY_TEXT = "No uso fotos; la borré. Cuéntame por escrito o con una nota de voz.";

export const DONE_TEXT = "¡Gracias! Aquí estoy cuando me necesites.";

export const FIX_PROMPT =
  "¿Qué cambio? Escríbelo con tus palabras, por ejemplo *fueron 30 minutos*, *el dolor fue 4* " +
  "o *me dolió en el tobillo*.";

export function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** "Hola, Laura. ¿Qué quieres registrar?" */
export function menuText(firstName: string): string {
  return `Hola, ${firstName}. ¿Qué quieres registrar?`;
}

// ---------------------------------------------------------------- activity card

/** Pain for display: an explicit "no pain" counts as 0. */
export function effectivePain(f: Pick<ActivityFields, "pain_nprs" | "no_pain">): number | null {
  return f.no_pain && f.pain_nprs === null ? 0 : f.pain_nprs;
}

/** Information block for an activity log: what we understood, or what we saved. */
export function activityBlock(title: string, f: ActivityFields): string {
  const pain = effectivePain(f);
  const lines = [`Actividad: ${f.activity ?? "sin nombre"}`];
  if (f.duration_min !== null) lines.push(`Duración: ${f.duration_min} min`);
  if (pain === 0) lines.push("Dolor: sin dolor");
  else if (pain !== null) lines.push(`Dolor: ${pain}/10`);
  if (pain !== 0 && f.pain_location) lines.push(`Dónde: ${f.pain_location}`);
  if (pain !== 0 && f.onset_min !== null) lines.push(`Empezó: ${f.onset_min === 0 ? "desde el inicio" : `minuto ${f.onset_min}`}`);
  if (pain !== 0 && f.pain_duration) lines.push(`Duró: ${f.pain_duration}`);
  if (f.comment) lines.push(`Nota: ${f.comment}`);
  return `*${title}*\n${lines.join("\n")}`;
}

/** "🎙️ Esto entendí: «…»": every voice note is echoed, so the patient knows we heard it. */
function heardLine(transcript: string): string {
  const quote = transcript.length > 400 ? `${transcript.slice(0, 400)}…` : transcript;
  return `🎙️ Esto entendí: «${quote}»`;
}

/** Shown before saving a voice-note log: the transcript, then the fields. */
export function voiceEchoText(transcript: string, f: ActivityFields): string {
  return `${heardLine(transcript)}\n\n${activityBlock("Tu registro", f)}\n\n¿Lo guardo?`;
}

/** A voice note that is not a log: echo it, then ask what to log (instead of a bare menu). */
export function voiceMenuText(firstName: string, transcript: string): string {
  return `${heardLine(transcript)}\n\n${firstName}, ¿qué quieres registrar?`;
}

const EMPTY_WORDS = new Set(["", "null", "none", "n/a", "na", "ninguno", "ninguna", "no especificado", "no mencionado"]);

/** A model string that means "nothing" ("null", "None", "N/A", blank) is null. */
function realText(s: string | null): string | null {
  return s === null || EMPTY_WORDS.has(s.trim().toLowerCase()) ? null : s;
}

/** Everything the model returned, made safe: no "null" strings, no guessed minutes. */
export function cleanExtraction(f: ActivityFields, text: string): ActivityFields {
  return groundMinutes(
    {
      ...f,
      activity: realText(f.activity),
      pain_location: realText(f.pain_location),
      pain_duration: realText(f.pain_duration),
      comment: realText(f.comment),
    },
    text,
  );
}

/**
 * Never guess numbers (CLAUDE.md): drop any minute the model returned that the patient did
 * not say ("ya casi al final" is not "minuto 20"). The flow then asks for it instead.
 */
export function groundMinutes(f: ActivityFields, text: string): ActivityFields {
  const said = minutesSaid(text);
  const keep = (n: number | null) => (n !== null && said.has(n) ? n : null);
  return { ...f, duration_min: keep(f.duration_min), onset_min: keep(f.onset_min) };
}

export function savedActivityText(f: ActivityFields, cheer: boolean): string {
  const lead = cheer ? "¡Bien hecho! 💪 " : "";
  return `${activityBlock("Registrado", f)}\n\n${lead}Tu terapeuta lo verá antes de tu próxima sesión. ¿Algo más?`;
}

/**
 * Apply one plain-words correction to an activity log, by rules (no model call). Only the
 * field the patient talks about changes. Returns null when nothing in the text is a field.
 */
export function applyActivityCorrection(f: ActivityFields, text: string): ActivityFields | null {
  const t = normalize(text);
  const next = { ...f };
  let changed = false;

  if (/\b(empez\w*|comenz\w*|a los|al minuto|minuto \d|desde el (inicio|principio))\b/.test(t)) {
    const onset = parseOnset(text.replace(/^.*?(a los|al minuto|minuto|desde)/i, "$1"));
    if (onset !== null) {
      next.onset_min = onset;
      changed = true;
    }
  } else {
    const duration = /\b(min|mins|minutos|hora|horas|h)\b/.test(t) ? parseDuration(text) : null;
    if (duration !== null) {
      next.duration_min = duration;
      changed = true;
    }
  }

  const painText = /\bdolor\b/.test(t) ? text.replace(/^.*?dolor\s*(fue|era|es|de|como|un|:)*\s*/i, "") : text;
  if (/\b(dolor|sin dolor|no me dolio|no dolio)\b/.test(t) || /^\s*(10|[0-9])(\s*\/\s*10)?\s*$/.test(text)) {
    const { pain } = parsePainReply(/\b(sin dolor|no me dolio|no dolio)\b/.test(t) ? "sin dolor" : painText);
    if (pain !== null) {
      next.pain_nprs = pain;
      next.no_pain = pain === 0;
      if (pain === 0) {
        next.pain_location = null;
        next.onset_min = null;
        next.pain_duration = null;
      }
      changed = true;
    }
  }

  const where = /\b(?:me dolio|dolio|duele|dolor|fue) (?:en )?(?:el |la |los |las |mi )?((?:rodilla|tobillo|cadera|espalda|hombro|cuello|pie|pierna|brazo|codo|muneca|mano|gemelo|pantorrilla|muslo|talon|planta)\b.*)$/.exec(t);
  const whereOnly = /^(?:en )?(?:el |la |mi )?((?:rodilla|tobillo|cadera|espalda|hombro|cuello|pie|pierna|brazo|codo|muneca|mano|gemelo|pantorrilla|muslo|talon|planta)\b.*)$/.exec(t);
  const loc = where?.[1] ?? whereOnly?.[1];
  if (loc) {
    next.pain_location = loc.slice(0, 120);
    changed = true;
  }

  const act = /^(?:fue|era|no fue \w+,? fue|la actividad (?:fue|era)) ([a-z ]{3,30})$/.exec(t);
  if (!changed && act) {
    next.activity = act[1].charAt(0).toUpperCase() + act[1].slice(1);
    changed = true;
  }
  return changed ? next : null;
}

// ---------------------------------------------------------------- P-7 questions

const QUESTION_START =
  /^(puedo|podria|debo|deberia|es normal|esta bien|esta mal|que hago|como hago|como le hago|cuantas|cuantos|cuanto|cuando|tengo que|hay que|se vale|me recomiendas|recomiendas|sirve|conviene|es bueno|es malo|por que|que pasa si|hago)\b/;

const TREATMENT_WORD =
  /\b(ejercicio\w*|rutina|repeticion\w*|series?|dolor|duele|doler|rodilla|tobillo|cadera|espalda|hombro|cuello|pie|pierna|brazo|codo|muneca|musculo\w*|estir\w*|hielo|calor|compresa|venda\w*|rodillera|plan|terapia|sesion|cita|correr|caminar|nadar|bici\w*|gym|gimnasio|pesas|entren\w*|deporte|jugar|futbol|medicamento\w*|pastilla\w*|crema|pomada|normal|descanso|descansar|reposo|hinchaz\w*|inflama\w*)\b/;

const PAST_REPORT = /\b(corri|camine|hice|fui|nade|subi|jugue|entrene|me dolio|termine|anduve|levante)\b/;

/**
 * P-7: a question about the treatment ("¿puedo correr mañana?", "es normal que me truene la
 * rodilla"). A report with a question at the end ("corrí 20 min, ¿es normal?") is an activity
 * log instead. Errs on the side of "not a question": an unrecognised message gets the menu.
 */
export function looksLikeTreatmentQuestion(text: string): boolean {
  const t = normalize(text);
  if (!TREATMENT_WORD.test(t)) return false;
  const starts = QUESTION_START.test(t);
  const marked = /\?/.test(text);
  if (starts && !PAST_REPORT.test(t)) return true;
  return marked && !PAST_REPORT.test(t);
}

/** A report of something already done ("corrí 20 min"), not a wish ("quiero volver a correr"). */
export function reportsPastActivity(text: string): boolean {
  return PAST_REPORT.test(normalize(text));
}

export function questionAckText(therapistFirstName: string | null): string {
  return therapistFirstName
    ? `Buena pregunta. Eso lo decide tu terapeuta, así que ya se la pasé a ${therapistFirstName}. Te responderá por aquí o en tu próxima sesión.`
    : "Buena pregunta. Eso lo decide tu terapeuta: pregúntale en tu próxima sesión o llama a la clínica.";
}

export function questionNoticeText(patientName: string, question: string): string {
  const q = question.length > 300 ? `${question.slice(0, 300)}…` : question;
  return `❓ Pregunta de ${patientName}: «${q}»\nNo la respondí. Contéstale por WhatsApp o en su próxima sesión.`;
}

// ---------------------------------------------------------------- discharged patients

export function dischargedText(firstName: string): string {
  return `Hola, ${firstName}. Tu tratamiento está cerrado. ¿Quieres retomarlo?`;
}

export function resumeNoticeText(patientName: string, message: string): string {
  const m = message.length > 200 ? `${message.slice(0, 200)}…` : message;
  return `🔄 ${patientName} quiere retomar su tratamiento.\nEscribió: «${m}»\nComunícate para agendar.`;
}

export function resumeAckText(therapistFirstName: string | null): string {
  return therapistFirstName
    ? `Listo, ya le avisé a ${therapistFirstName}. La clínica te contactará para agendar.`
    : "Listo. Escribe o llama a la clínica para agendar tu cita.";
}

export const RESUME_NO_TEXT = "Entendido. Si cambias de opinión, escríbeme aquí. ¡Que estés muy bien!";

// ---------------------------------------------------------------- the plan at home (W8)

export interface PlanLine {
  type: "exercise" | "activity";
  label: string; // describeExercise() for exercises, the item name for activities
  frequency_per_week: number | null;
}

function freq(n: number | null): string {
  if (!n) return "";
  return n >= 7 ? " · diario" : ` · ${n} ${n === 1 ? "vez" : "veces"} por semana`;
}

/** "*Tu plan en casa*" block, exercises first. Null when the plan is empty. */
export function planBlock(firstName: string, items: PlanLine[], reminderLine: string | null): string | null {
  const ex = items.filter((i) => i.type === "exercise");
  const act = items.filter((i) => i.type === "activity");
  if (ex.length === 0 && act.length === 0) return null;
  const parts = [`Hola, ${firstName}. Tu terapeuta actualizó tu plan.\n\n*Tu plan en casa*`];
  if (ex.length) parts.push(`Ejercicios:\n${ex.map((i) => `• ${i.label}${freq(i.frequency_per_week)}`).join("\n")}`);
  if (act.length) parts.push(`Actividades:\n${act.map((i) => `• ${i.label}${freq(i.frequency_per_week)}`).join("\n")}`);
  parts.push(reminderLine ?? "Escríbeme cuando hagas tus ejercicios o una actividad y lo anoto para tu terapeuta.");
  return parts.join("\n\n");
}

/** One line for a template variable: "Elevación de pierna 3×12; Correr 20 min". */
export function planOneLine(items: PlanLine[]): string {
  return items.map((i) => i.label).join("; ");
}
