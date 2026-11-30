// Flow F (patient handoff) pure-logic checks (no network, no DB). Run: npm run check
import { zodResponseFormat } from "openai/helpers/zod";
import { HandoffSchema } from "../lib/ai/handoff-schema.ts";
import {
  AI_FAILED,
  NOTHING_CONFIRMED,
  REASSIGN_OPTIONS,
  ageOn,
  groundHandoff,
  handoffMessages,
  notifyText,
  reassignText,
  reassignedText,
  reassignAnswer,
  type HandoffFacts,
} from "../lib/agents/therapist/handoff-format.ts";
import { NEXT_OPTIONS, nextStepText } from "../lib/agents/therapist/next-step-format.ts";
import type { RecordEntry } from "../lib/agents/therapist/record-format.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}
const has = (text: string, part: string, label: string) => eq(text.includes(part), true, `${label} (${part})`);
const hasNot = (text: string, part: string, label: string) => eq(text.includes(part), false, `${label} (no ${part})`);

// ---------------------------------------------------------------- age
eq(ageOn("1991-03-14", "2026-11-29"), 35, "age: birthday passed");
eq(ageOn("1991-12-14", "2026-11-29"), 34, "age: birthday not reached yet");
eq(ageOn("1991-11-29", "2026-11-29"), 35, "age: birthday today");

// ---------------------------------------------------------------- facts and record
const facts: HandoffFacts = {
  name: "Laura Méndez Ruiz",
  diagnosis: "Condromalacia rotuliana derecha",
  doctor: "Dr. Ruiz",
  age: 35,
  therapistName: "Terapeuta Simulador",
  notes: { count: 6, first: "2026-11-03", last: "2026-11-20" },
  plan: { start: "2026-11-20", lines: ["Sentadilla en pared 3×10, diario", "Elevación de pierna recta 3×12, diario", "Correr, 3×/semana"] },
  weeks: [
    { weekStart: "2026-10-26", days: 7, did: 1 },
    { weekStart: "2026-11-02", days: 7, did: 5 },
    { weekStart: "2026-11-09", days: 7, did: 6 },
    { weekStart: "2026-11-16", days: 4, did: 3 },
    { weekStart: "2026-11-23", days: 6, did: 4 },
  ],
  skipped: [{ name: "Sentadilla en pared", times: 2 }],
  comments: ["sentadilla en pared me costó mucho"],
  activities: ["correr 25 min, dolor 5/10 en frente de la rodilla desde el minuto 20 (28 nov)"],
  flags: [{ date: "2026-11-28", text: "correr 10 min, dolor 8/10 en rodilla: La rodilla se inflamó" }],
};
const entries: RecordEntry[] = [
  { label: "paciente", text: "Laura Méndez Ruiz. Diagnóstico: Condromalacia rotuliana derecha." },
  { label: "valoración 3 nov", text: 'Dolor 6/10. Flexión 95°. Precauciones: evitar impacto.' },
  { label: "nota 20 nov", text: "Dolor 3/10. S: Menos dolor. O: rodilla derecha flexión 115°. tratamiento: terapia manual." },
];
const recordStr = entries.map((e, i) => `${i + 1}. [${e.label}] ${e.text}`).join("\n");

const ai = groundHandoff(
  {
    timeline: [
      { text: "Inició con dolor 6/10 y flexión 95°", sources: [2] },
      { text: "La flexión llegó a 115°", sources: [3] },
      { text: "La flexión llegó a 130°", sources: [3] }, // number not in the cited entry
      { text: "Mejoró mucho", sources: [99] }, // no real source
    ],
    worked: [{ text: "La terapia manual redujo el dolor a 3/10", sources: [3] }],
    precautions: [{ text: "Evitar impacto", sources: [2] }],
    openQuestions: ["¿Tolera ya correr más de 20 minutos sin dolor?", "¿Sigue con dolor desde el 2 dic?"],
  },
  entries,
  recordStr,
);
eq(ai.timeline.map((s) => s.text), ["Inició con dolor 6/10 y flexión 95°.", "La flexión llegó a 115°."], "ground: invented number and fake source dropped");
eq(ai.timeline[0].sources, ["valoración 3 nov"], "ground: sources rendered from labels");
eq(ai.openQuestions, ["¿Tolera ya correr más de 20 minutos sin dolor?"], "ground: open question with a date not in the record dropped");

const [m1, m2, m3] = handoffMessages(facts, ai);
has(m1, "🔄 *Traspaso · Laura Méndez Ruiz*", "m1 title");
has(m1, "Dx: Condromalacia rotuliana derecha · Médico: Dr. Ruiz · 35 años", "m1 header");
has(m1, "A cargo de: Terapeuta Simulador · 6 sesiones (3 nov – 20 nov) · última: 20 nov", "m1 owner and notes");
has(m1, "📖 *Evolución:*\n• Inició con dolor 6/10 y flexión 95°. (valoración 3 nov)", "m1 timeline with source");
has(m1, "✅ *Lo que ha funcionado:*", "m1 worked");
has(m2, "📋 *Plan actual (desde 20 nov):*\n1. Sentadilla en pared 3×10, diario\n2. Elevación", "m2 plan numbered");
has(m2, "semana del 2 nov: 5 de 7 días", "m2 adherence");
hasNot(m2, "26 oct", "m2 adherence: last 4 weeks only");
has(m2, "Lo que más se salta: Sentadilla en pared (2 veces)", "m2 skipped");
has(m2, "«sentadilla en pared me costó mucho»", "m2 comments");
has(m2, "🏃 *Actividad:*", "m2 activity");
has(m3, "⚠️ *Precauciones:*\n• ⚠️ 28 nov: correr 10 min", "m3 flags first with date");
has(m3, "• Evitar impacto. (valoración 3 nov)", "m3 model precaution");
has(m3, "💡 *Preguntas abiertas (sugerencia de la IA, no es del expediente):*\n• ¿Tolera ya correr", "m3 open questions labelled");

// one note: singular
has(handoffMessages({ ...facts, notes: { count: 1, first: "2026-11-20", last: "2026-11-20" } }, ai)[0], "1 sesión (20 nov)", "m1 one note");

// ---------------------------------------------------------------- empty patient
const empty: HandoffFacts = {
  name: "Lucía Prueba Uno", diagnosis: null, doctor: null, age: null, therapistName: null,
  notes: { count: 0, first: null, last: null }, plan: null, weeks: [], skipped: [], comments: [], activities: [], flags: [],
};
const e = handoffMessages(empty, { timeline: [], worked: [], precautions: [], openQuestions: [] });
has(e[0], "Sin terapeuta asignado", "empty: no owner");
has(e[0], "Sin notas confirmadas.", "empty: no notes");
has(e[1], "📋 Sin plan activo.", "empty: no plan");
has(e[2], "No encontré alertas ni precauciones en el expediente.", "empty: no precautions");
for (const [i, m] of e.entries()) {
  for (const heading of ["📖 *Evolución:*", "✅ *Lo que ha funcionado:*", "📊 *Cumplimiento:*", "🏃 *Actividad:*", "💡 *Preguntas"]) {
    hasNot(m, heading, `empty m${i + 1}`);
  }
}
hasNot(e[0], "Dx:", "empty: no empty header line");

// ---------------------------------------------------------------- AI failed
const f = handoffMessages(facts, null);
has(f[0], AI_FAILED, "ai null: the failure line");
has(f[2], "⚠️ 28 nov", "ai null: code flags still shown");

// ---------------------------------------------------------------- long record
const long = "La flexión de rodilla derecha mejoró de forma sostenida durante las sesiones con terapia manual y ejercicio activo";
const bigAi = {
  timeline: Array.from({ length: 25 }, () => ({ text: long, sources: ["nota 20 nov"] })),
  worked: Array.from({ length: 10 }, () => ({ text: long, sources: ["nota 20 nov"] })),
  precautions: Array.from({ length: 10 }, () => ({ text: long, sources: ["nota 20 nov"] })),
  openQuestions: Array.from({ length: 10 }, () => `${long}?`),
};
const bigFacts = {
  ...facts,
  plan: { start: "2026-11-20", lines: Array.from({ length: 30 }, () => long) },
  comments: Array.from({ length: 10 }, () => long),
  activities: Array.from({ length: 10 }, () => long),
  flags: Array.from({ length: 10 }, () => ({ date: "2026-11-28", text: long })),
};
const big = handoffMessages(bigFacts, bigAi);
eq(big.length, 3, "long: three messages");
eq(big.map((m) => m.length <= 1600), [true, true, true], "long: each ≤ 1,600");
has(big[2], "⚠️ *Precauciones:*", "long: m3 present");
has(big[2], "💡 *Preguntas abiertas", "long: open questions kept");

// ---------------------------------------------------------------- review fixes
// Realistic statement lengths: "Lo que ha funcionado" must not be pushed out of message 1.
const st = (n: number) => ({ text: `${"La flexión de rodilla mejoró con terapia manual y ejercicio ".repeat(4).slice(0, n)}`, sources: ["nota 20 nov", "nota 6 nov", "valoración 3 nov"] });
const realAi = { timeline: Array.from({ length: 5 }, () => st(200)), worked: Array.from({ length: 3 }, () => st(200)), precautions: [], openQuestions: [] };
const real1 = handoffMessages(facts, realAi)[0];
has(real1, "✅ *Lo que ha funcionado:*", "fix: worked survives long timeline");
eq(real1.length <= 1600, true, "fix: m1 still fits");
// No claim of "no precautions" when the AI didn't run or returned nothing checkable.
const noFlags = { ...facts, flags: [] };
has(handoffMessages(noFlags, null)[2], "⚠️ Sin alertas en los registros del paciente.", "fix: ai failed → only alerts claimed");
hasNot(handoffMessages(noFlags, null)[2], "precauciones en el expediente", "fix: ai failed → no precautions claim");
has(handoffMessages(noFlags, { timeline: [], worked: [], precautions: [], openQuestions: [] })[2], "⚠️ No encontré alertas ni precauciones en el expediente.", "fix: ai empty wording");
// Everything dropped by the guards leaves a trace in message 1.
has(handoffMessages(facts, { timeline: [], worked: [], precautions: [], openQuestions: [] })[0], NOTHING_CONFIRMED, "fix: all dropped → notice");
// Typed yes/no words answer the reassign question.
eq(["si", "Sí", "SI", "sí.", "No", "no gracias", "¿sí?", "si, a mi cargo"].map(reassignAnswer), ["yes", "yes", "yes", "yes", "no", "no", null, "yes"], "fix: reassign words");
eq(["si tolera correr hoy", "no ha mejorado", "sí ya mejoró la rodilla"].map(reassignAnswer), [null, null, null], "fix: sentences are not answers");

// ---------------------------------------------------------------- reassign texts
eq(REASSIGN_OPTIONS.map((o) => o.id), ["yes", "no"], "reassign: options");
has(reassignText("Laura Méndez Ruiz", "Terapeuta Simulador"), "¿Quieres que *Laura Méndez Ruiz* quede a tu cargo? Ahora está con Terapeuta Simulador.", "reassign: question");
has(reassignText("Laura Méndez Ruiz", null), "Ahora no tiene terapeuta asignado", "reassign: no owner");
has(reassignedText("Laura Méndez Ruiz", "Terapeuta Simulador", true), "Le envié un aviso a Terapeuta Simulador.", "reassigned: notified");
has(reassignedText("Laura Méndez Ruiz", "Terapeuta Simulador", false), "No pude avisarle a Terapeuta Simulador; coméntaselo.", "reassigned: not notified");
hasNot(reassignedText("Laura Méndez Ruiz", null, false), "avis", "reassigned: nobody to notify");
eq(notifyText("Laura Méndez Ruiz", "Terapeuta Simulador 2"), "🔄 *Laura Méndez Ruiz* pasó a cargo de Terapeuta Simulador 2.", "notify text");

// ---------------------------------------------------------------- next step
eq(NEXT_OPTIONS.after_handoff.map((o) => o.id), ["ask", "note_same", "handoff_other", "baja", "menu", "done"], "next step: after_handoff options");
eq(nextStepText("after_handoff", "Listo.", "Laura Méndez Ruiz"), "Listo.\n\n¿Algo más con *Laura Méndez Ruiz*?", "next step: names the patient");

// ---------------------------------------------------------------- schema
eq(typeof zodResponseFormat(HandoffSchema, "handoff").json_schema.name, "string", "schema: structured outputs");

// ---------------------------------------------------------------- rehearsal fixes
eq(reassignText("Mateo Ensayo Ruiz", "Terapeuta Simulador"), "¿Quieres que *Mateo Ensayo Ruiz* quede a tu cargo? Ahora está con Terapeuta Simulador.", "reassign: no gendered pronoun");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nFlow F checks passed");
