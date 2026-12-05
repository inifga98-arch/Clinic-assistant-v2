// Self-checks for the patient agent's pure logic (no network, no DB). Run: npm run check
// Covers docs/superpowers/specs/2026-12-04-patient-finish-design.md (W1–W10).
import {
  detailsSummary, formatBirthDate, isSkip, missingDetails, parseBirthDate, parseContactPhone, parseEmail,
  parseEmergencyContact, parseSex, readDetailAnswer, shouldAskDetails,
} from "../lib/agents/patient/details-logic.ts";
import {
  PAUSE_MARKER, chooseChannel, flattenForTemplate, reminderPauseDecision, withinWindow,
} from "../lib/agents/patient/notify-logic.ts";
import {
  activityBlock, applyActivityCorrection, effectivePain, looksLikeTreatmentQuestion, planBlock, planOneLine, reportsPastActivity,
  cleanExtraction, groundMinutes, voiceEchoText, voiceMenuText, MENU, NEXT_AFTER_ACTIVITY,
} from "../lib/agents/patient/patient-format.ts";
import { detectRedFlags } from "../lib/agents/patient/signals.ts";
import { activityAnswer, activityNameIn, mentionsOnset, minutesSaid, parseOnset } from "../lib/agents/patient/parse.ts";
import { formatOptions } from "../lib/whatsapp/options.ts";
import { ACTIVITY_PROMPT, type ActivityFields } from "../lib/agents/patient/activity-schema.ts";
import { DETAIL_QUESTIONS } from "../lib/agents/patient/details-logic.ts";
import { RESUME_LEAD, onboardingQuestion } from "../lib/agents/patient/onboarding-logic.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}

const NOW = new Date("2026-12-04T18:00:00Z");

// ---------------------------------------------------------------- W1 details: what to ask
const empty = { consent_at: "2026-12-04T10:00:00Z", dob: null, sex: null, email: null } as const;
eq(missingDetails(empty), ["dob", "sex", "email", "emergency"], "all four asked when empty, in order");
eq(missingDetails({ ...empty, dob: "1991-03-14", sex: "female" }), ["email", "emergency"], "filled dob/sex (from an evaluation) are not asked");
eq(missingDetails({ ...empty, emergency_contact_name: "Rosa" }), ["dob", "sex", "email"], "a saved contact name counts as answered");
eq(shouldAskDetails(empty), true, "asked after consent");
eq(shouldAskDetails({ ...empty, consent_at: null }), false, "never before consent");
eq(shouldAskDetails({ ...empty, details_asked_at: "2026-12-04T10:05:00Z" }), false, "asked once only");
eq(shouldAskDetails({ ...empty, dob: "1990-01-01", sex: "male", email: "a@b.mx", emergency_contact_phone: "+5215511112222" }), false, "nothing missing, nothing asked");

// dates
eq(parseBirthDate("14/03/1991", NOW), "1991-03-14", "DD/MM/AAAA");
eq(parseBirthDate("14-3-91", NOW), "1991-03-14", "dashes and two-digit year");
eq(parseBirthDate("5/7/05", NOW), "2005-07-05", "two-digit year in this century");
eq(parseBirthDate("14 de marzo de 1991", NOW), "1991-03-14", "spelled month");
eq(parseBirthDate("nací el 2 de Septiembre del 1985", NOW), "1985-09-02", "spelled month inside a sentence");
eq(parseBirthDate("31/02/1990", NOW), null, "impossible date");
eq(parseBirthDate("14/03/2030", NOW), null, "future date");
eq(parseBirthDate("14/03/1850", NOW), null, "before 1900");
eq(parseBirthDate("marzo", NOW), null, "no day or year");
eq(formatBirthDate("1991-03-14"), "14/03/1991", "shown as DD/MM/AAAA");

// sex, email, skip
eq(parseSex("1"), "female", "1 = femenino");
eq(parseSex("Masculino"), "male", "title");
eq(parseSex("3"), "skip", "3 = prefer not to say");
eq(parseSex("prefiero no decir"), "skip", "prefer not, in words");
eq(parseSex("azul"), null, "nonsense is not an answer");
eq(parseEmail("es Laura.Mendez@Example.com gracias"), "laura.mendez@example.com", "email inside text, lowercased");
eq(parseEmail("laura arroba gmail"), null, "spoken email without @ is not accepted");
eq(isSkip("Omitir"), true, "omitir skips");
eq(isSkip("no tengo"), true, "no tengo skips");
eq(isSkip("no tengo correo"), false, "only whole-message skips");

// emergency contact
eq(parseEmergencyContact("Rosa Méndez, mi mamá, 55 1111 2222"), { name: "Rosa Méndez", relationship: "madre", phone: "+5215511112222" }, "name, relationship, phone");
eq(parseEmergencyContact("mi esposo Juan Pérez 5512345678"), { name: "Juan Pérez", relationship: "esposo", phone: "+5215512345678" }, "relationship first");
eq(parseEmergencyContact("Carlos (hermano)"), { name: "Carlos", relationship: "hermano", phone: null }, "phone missing -> null");
eq(parseContactPhone("es el 55 2222 3333"), "+5215522223333", "phone-only follow-up");

// one answer, any field (two messages sent at once)
eq(readDetailAnswer("14/03/1991", "dob", ["dob", "sex", "email", "emergency"], NOW), { field: "dob", value: "1991-03-14" }, "expected field");
eq(readDetailAnswer("laura@example.com", "dob", ["dob", "email", "emergency"], NOW), { field: "email", value: "laura@example.com" }, "an email answered while the date is asked is still saved as email");
eq(readDetailAnswer("1", "dob", ["dob", "sex"], NOW), null, "a lone 1 is not sex unless sex is asked");
eq(readDetailAnswer("3", "sex", ["sex"], NOW), { field: "sex", value: null }, "prefer not to say saves nothing");
eq(readDetailAnswer("omitir", "email", ["email"], NOW), { field: "email", skip: true }, "skip");
eq(readDetailAnswer("hola", "emergency", ["emergency"], NOW), null, "a greeting is not a contact");

// summary
eq(
  detailsSummary({ dob: "1991-03-14", sex: null, email: "laura@example.com", emergency_contact_name: "Rosa Méndez", emergency_contact_relationship: "madre", emergency_contact_phone: "+5215511112222" }, "Laura"),
  "*Tus datos*\nFecha de nacimiento: 14/03/1991\nCorreo: laura@example.com\nContacto de emergencia: Rosa Méndez (madre) +52 55 1111 2222\n\nGracias, Laura. Tu terapeuta ya puede verlos.",
  "summary block matches the spec",
);
eq(detailsSummary({ dob: null, sex: null, email: null, emergency_contact_name: null, emergency_contact_relationship: null, emergency_contact_phone: null }, "Laura").startsWith("Sin problema"), true, "all skipped: no empty block");

// ---------------------------------------------------------------- W3 numbness
for (const [text, flagged] of [
  ["se me durmió la mano", true],
  ["tengo la pierna dormida desde ayer", true],
  ["siento adormecimiento en el pie", true],
  ["se me duerme el pie cuando corro", true],
  ["no se me durmió nada", false],
  ["me dormí tarde y estoy cansado", false],
  ["dormí bien, sin dolor", false],
  ["me quedé dormida en el sillón", false],
] as const) {
  eq(detectRedFlags(text).includes("numbness"), flagged, `numbness: "${text}"`);
}

// ---------------------------------------------------------------- W5 notice channel
eq(withinWindow(new Date("2026-12-04T10:00:00Z"), NOW), true, "8 h ago: inside the window");
eq(withinWindow(new Date("2026-12-03T17:00:00Z"), NOW), false, "25 h ago: outside");
eq(withinWindow(new Date("2026-12-03T18:02:00Z"), NOW), false, "23 h 58 m ago: margin keeps it out");
eq(withinWindow(null, NOW), false, "never wrote: outside");
eq(chooseChannel(true, "HX1"), "text", "inside window: free text");
eq(chooseChannel(false, "HX1"), "template", "outside with a template: template");
eq(chooseChannel(false, ""), "text_risky", "outside without a template: risky text");
eq(flattenForTemplate("⚠️ Alerta de Ana\nSeñales: caída\n\nMensaje:   «me caí»"), "⚠️ Alerta de Ana · Señales: caída · Mensaje: «me caí»", "template variable has no line breaks or runs of spaces");
eq(flattenForTemplate("x".repeat(1000)).length, 900, "capped");

// ---------------------------------------------------------------- W10 reminder pause
const r = (status: string, due: string, template_name = "exercise_reminder") => ({ template_name, status, due_at: due }) as const;
eq(reminderPauseDecision([r("sent", "2026-12-03T01:00:00Z"), r("sent", "2026-12-02T01:00:00Z")], "2026-11-30T12:00:00Z"), "pause_and_notify", "two unanswered, no message since: pause and notify");
eq(reminderPauseDecision([r("answered", "2026-12-03T01:00:00Z"), r("sent", "2026-12-02T01:00:00Z")], null), "send", "last one answered: send");
eq(reminderPauseDecision([r("sent", "2026-12-03T01:00:00Z")], null), "send", "one miss is not enough");
eq(reminderPauseDecision([r("sent", "2026-12-03T01:00:00Z"), r("sent", "2026-12-02T01:00:00Z")], "2026-12-02T15:00:00Z"), "send", "wrote after the first missed one: send");
eq(reminderPauseDecision([r("sent", "2026-12-04T01:00:00Z", PAUSE_MARKER), r("sent", "2026-12-03T01:00:00Z"), r("sent", "2026-12-02T01:00:00Z")], "2026-11-30T12:00:00Z"), "paused", "already paused: skip silently, therapist told once");
eq(reminderPauseDecision([r("sent", "2026-12-04T01:00:00Z", PAUSE_MARKER), r("sent", "2026-12-03T01:00:00Z"), r("sent", "2026-12-02T01:00:00Z")], "2026-12-04T09:00:00Z"), "send", "a message after the pause ends it");

// ---------------------------------------------------------------- W2 design: options and cards
eq(formatOptions("¿Qué quieres registrar?", MENU), "¿Qué quieres registrar?\n\n1. 💪 Mis ejercicios de hoy\n2. 🏃 Una actividad", "menu has icons");
eq(NEXT_AFTER_ACTIVITY.every((o) => !!o.icon), true, "next-step options have icons");
const run: ActivityFields = { activity: "Correr", duration_min: 25, pain_nprs: 5, no_pain: false, pain_location: "frente de la rodilla", onset_min: 20, pain_duration: null, comment: null };
eq(activityBlock("Registrado", run), "*Registrado*\nActividad: Correr\nDuración: 25 min\nDolor: 5/10\nDónde: frente de la rodilla\nEmpezó: minuto 20", "activity information block");
eq(activityBlock("Registrado", { ...run, pain_nprs: null, no_pain: true }), "*Registrado*\nActividad: Correr\nDuración: 25 min\nDolor: sin dolor", "no pain hides location and onset");
eq(effectivePain({ pain_nprs: null, no_pain: true }), 0, "explicit no pain is 0");
eq(voiceEchoText("corrí 25 minutos", run).startsWith("🎙️ Esto entendí: «corrí 25 minutos»"), true, "voice echo starts with the transcript");

// corrections change only what the patient talks about
eq(applyActivityCorrection(run, "fueron 30 minutos")?.duration_min, 30, "duration corrected");
eq(applyActivityCorrection(run, "fueron 30 minutos")?.onset_min, 20, "onset untouched by a duration correction");
eq(applyActivityCorrection(run, "el dolor fue 4")?.pain_nprs, 4, "pain corrected");
eq(applyActivityCorrection(run, "el dolor fue 4")?.duration_min, 25, "duration untouched by a pain correction");
eq(applyActivityCorrection(run, "empezó a los 10 minutos")?.onset_min, 10, "onset corrected");
eq(applyActivityCorrection(run, "empezó a los 10 minutos")?.duration_min, 25, "duration untouched by an onset correction");
eq(applyActivityCorrection(run, "me dolió en el tobillo")?.pain_location, "tobillo", "location corrected");
eq(applyActivityCorrection(run, "sin dolor")?.pain_nprs, 0, "no pain");
eq(applyActivityCorrection(run, "fue caminar")?.activity, "Caminar", "activity name corrected");
eq(applyActivityCorrection(run, "gracias"), null, "nothing to correct");

// model-down fallback names the activity
eq(activityNameIn("corrí 25 minutos y me dolió"), "Correr", "fallback: corrí -> Correr");
eq(activityNameIn("fui al gym"), "Gimnasio", "fallback: gym");
eq(activityNameIn("me siento bien"), null, "fallback: no activity");

// The answer to "¿Qué actividad hiciste?" is a name only when it names an activity.
eq(activityAnswer("1"), null, "a bare number is not an activity name");
eq(activityAnswer("sí"), null, "a reply with no activity word is not a name");
eq(activityAnswer("corrí"), "Correr", "corrí -> Correr");
eq(activityAnswer("fui a nadar un rato"), "Nadar", "activity inside a sentence");

// Answers to "¿En qué minuto empezó el dolor?"
eq(parseOnset("a los 10"), 10, "a los 10");
eq(parseOnset("como a los 15 min"), 15, "a los 15 min");
eq(parseOnset("a los veinte"), 20, "a los veinte");
eq(parseOnset("al final"), null, "words without a minute: null");

// ---------------------------------------------------------------- W7 questions
for (const [text, q] of [
  ["¿Puedo correr mañana?", true],
  ["es normal que me truene la rodilla", true],
  ["cuantas repeticiones hago de sentadilla", true],
  ["¿me pongo hielo o calor en la rodilla?", true],
  ["corrí 20 minutos y me dolió, ¿es normal?", false],
  ["hola, ¿cómo estás?", false],
  ["gracias", false],
  ["hice mis ejercicios", false],
] as const) {
  eq(looksLikeTreatmentQuestion(text), q, `question: "${text}"`);
}

// discharged patients: a past report is logged, a wish is not
eq(reportsPastActivity("corrí 20 minutos"), true, "discharged: past report");
eq(reportsPastActivity("quiero volver a correr"), false, "discharged: a wish is not a log");

// ---------------------------------------------------------------- W8 plan message
const plan = [
  { type: "exercise" as const, label: "Elevación de pierna recta 3×12", frequency_per_week: 7 },
  { type: "activity" as const, label: "Correr 20 min", frequency_per_week: 2 },
];
eq(
  planBlock("Laura", plan, null),
  "Hola, Laura. Tu terapeuta actualizó tu plan.\n\n*Tu plan en casa*\n\nEjercicios:\n• Elevación de pierna recta 3×12 · diario\n\nActividades:\n• Correr 20 min · 2 veces por semana\n\nEscríbeme cuando hagas tus ejercicios o una actividad y lo anoto para tu terapeuta.",
  "plan block",
);
eq(planBlock("Laura", [], null), null, "empty plan: nothing sent");
eq(planOneLine(plan), "Elevación de pierna recta 3×12; Correr 20 min", "one-line plan for a template");

// ---------------------------------------------------------------- F1 minutes are never guessed
// Simulator run 6 Dec: "ya casi al final me empezó a doler" was saved as "Empezó: minuto 20".
const said = (text: string) => [...minutesSaid(text)].sort((a, b) => a - b);
eq(said("corrí 25 min, a los 20 me dolió"), [20, 25], "digits");
eq(said("salí a correr como veinticinco minutos"), [25], "number word");
eq(said("caminé treinta y cinco minutos"), [35], "tens y units");
eq(said("nadé una hora"), [60], "one hour");
eq(said("bici dos horas y media"), [150], "hours and a half");
eq(said("caminé media hora"), [30], "half an hour");
eq(said("corrí hora y media"), [90], "hour and a half");
eq(said("subí escaleras un cuarto de hora"), [15], "quarter of an hour");
eq(said("me dolió desde el inicio"), [0], "from the start = 0");
eq(said("ya casi al final me empezó a doler"), [], "no number, no minutes");

const fromVoice: ActivityFields = { ...run, duration_min: 25, pain_nprs: 4, onset_min: 20, pain_duration: "ya casi al final" };
const voiceText = "Hoy salí a correr como veinticinco minutos. Ya casi al final me empezó a doler la rodilla derecha, como un cuatro.";
eq(groundMinutes(fromVoice, voiceText).onset_min, null, "guessed onset (20 never said) is dropped");
eq(groundMinutes(fromVoice, voiceText).duration_min, 25, "said duration (veinticinco) is kept");
eq(groundMinutes({ ...run, duration_min: 40 }, "corrí un rato y me dolió a los 20").duration_min, null, "guessed duration is dropped");
eq(groundMinutes(run, "corrí 25 min, a los 20 me dolió la rodilla, como un 5"), run, "said minutes are untouched");
eq(groundMinutes({ ...run, onset_min: 0 }, "me dolió desde el principio").onset_min, 0, "desde el principio keeps 0");
eq(groundMinutes({ ...run, onset_min: 0 }, "corrí 25 min y me dolió").onset_min, null, "0 needs 'desde el inicio'");
eq(groundMinutes({ ...run, duration_min: 90 }, "caminé hora y media").duration_min, 90, "hora y media keeps 90");
eq(ACTIVITY_PROMPT.includes("casi al final"), true, "prompt names the no-number onset case");
// Simulator run 6 Dec: the model returned the string "null", saved as "Actividad: null".
const stringy = { ...run, activity: "null", pain_location: " ", pain_duration: "None", comment: "N/A" };
const cleaned = cleanExtraction(stringy, "corrí 25 min, a los 20 me dolió, como un 5");
eq([cleaned.activity, cleaned.pain_location, cleaned.pain_duration, cleaned.comment], [null, null, null, null], "\"null\", blank, None, N/A strings are empty");
eq(cleanExtraction(run, "corrí 25 min, a los 20 me dolió la rodilla, como un 5"), run, "real values untouched");
eq(cleanExtraction({ ...run, onset_min: 7 }, "corrí 25 min").onset_min, null, "cleanExtraction also grounds minutes");
// When the patient said when it started in words, don't ask for the minute again.
eq(mentionsOnset("ya casi al final me empezó a doler"), true, "onset in words: not asked again");
eq(mentionsOnset("a la mitad me dolió"), true, "a la mitad");
eq(mentionsOnset("corrí 25 minutos y me dolió la rodilla"), false, "no onset said: ask it");
eq(mentionsOnset("empecé a correr a las 7 y me dolió"), false, "starting the run is not the pain starting");

// ---------------------------------------------------------------- F2/F3 onboarding is resumed
// After a red flag or a forwarded question, the pending welcome/details question is asked again.
const wq = (step: string, context: Record<string, unknown> = {}) => onboardingQuestion({ flow: "welcome", step, context });
eq(wq("awaiting_consent")?.options?.map((o) => o.id), ["consent_yes", "consent_no"], "consent re-asked with its options");
eq(wq("awaiting_opt_in")?.options?.map((o) => o.id), ["optin_yes", "optin_no"], "reminders re-asked with its options");
eq(wq("awaiting_time")?.options?.length, 3, "time re-asked with the three times");
eq(wq("awaiting_opt_in")?.body.startsWith(RESUME_LEAD), true, "re-ask says we are picking up where we were");
const dq = (step: string, context: Record<string, unknown> = { asked: [], retried: [] }) => onboardingQuestion({ flow: "details", step, context });
eq(dq("awaiting_dob")?.body, `${RESUME_LEAD} ${DETAIL_QUESTIONS.dob}`, "details: date re-asked");
eq(dq("awaiting_sex")?.options?.map((o) => o.id), ["female", "male", "skip"], "details: sex re-asked with options");
eq(dq("awaiting_emergency")?.options, undefined, "details: free-text question has no options");
eq(dq("awaiting_emergency_phone", { asked: [], retried: [], contactName: "Rosa Méndez" })?.body.includes("Rosa Méndez"), true, "details: contact phone names the contact");
eq(onboardingQuestion({ flow: "activity", step: "awaiting_confirm", context: {} }), null, "not onboarding: nothing to re-ask");
eq(onboardingQuestion(null), null, "no state: nothing to re-ask");
eq(onboardingQuestion({ flow: "welcome", step: "weird", context: {} }), null, "unknown step: nothing to re-ask");

// ---------------------------------------------------------------- F4 a voice note is always echoed
eq(voiceMenuText("Laura", "la paciente tolera bien la sentadilla"), "🎙️ Esto entendí: «la paciente tolera bien la sentadilla»\n\nLaura, ¿qué quieres registrar?", "unrecognised voice note: echo, then the menu question");
eq(voiceMenuText("Laura", "x".repeat(500)).includes("…"), true, "long transcript is cut");

if (failed > 0) {
  console.error(`\n${failed} patient check(s) failed`);
  process.exit(1);
}
console.log("\nall patient checks passed");
