// Flow F messages (pure): the three-message handoff brief, its guards and the reassign texts.
// Design: docs/superpowers/specs/2026-11-29-flow-f-design.md. Facts are rendered by code; the
// model's statements pass groundedStatements and its open questions groundedOpinion.
// No runtime "@/" imports so scripts/check-flow-f.mts can test it.

import type { HandoffAi } from "../../ai/handoff-schema";
import type { Option } from "../../whatsapp/options";
import { groundedStatements } from "./ask-format";
import { groundedOpinion } from "./prep-logic";
import { shortDate } from "./prep-format";
import type { RecordEntry } from "./record-format";

/** Everything code knows for the brief, from confirmed rows and the patient's logs. */
export interface HandoffFacts {
  name: string;
  diagnosis: string | null; // or the intake reason
  doctor: string | null;
  age: number | null;
  therapistName: string | null; // assigned therapist
  notes: { count: number; first: string | null; last: string | null }; // confirmed notes, clinic dates
  plan: { start: string; lines: string[] } | null; // active plan
  weeks: { weekStart: string; days: number; did: number }[]; // exercise adherence, oldest first
  skipped: { name: string; times: number }[];
  comments: string[]; // patient comments on exercise logs
  activities: string[]; // newest activity lines, already described
  flags: { date: string; text: string }[]; // red-flag logs, newest first
}

export interface Grounded {
  text: string;
  sources: string[];
}
export interface HandoffAiGrounded {
  timeline: Grounded[];
  worked: Grounded[];
  precautions: Grounded[];
  openQuestions: string[];
}

export const AI_FAILED = "No pude redactar la evolución; usa 💬 para preguntar.";
/** The model answered but no statement passed the checks. */
export const NOTHING_CONFIRMED = "No pude confirmar la evolución en el expediente; usa 💬 para preguntar.";
export const OPEN_QUESTIONS_LABEL = "💡 *Preguntas abiertas (sugerencia de la IA, no es del expediente):*";
/** Each message is sent alone (1,600 characters); leave room. */
export const HANDOFF_MAX = 1400;
const MAX = { timeline: 5, worked: 3, precautions: 3, openQuestions: 3, weeks: 4, comments: 3, activities: 3, flags: 3 };

export const REASSIGN_OPTIONS: Option[] = [
  { id: "yes", title: "Sí, a mi cargo", icon: "✅" },
  { id: "no", title: "No, solo consultar", icon: "👀" },
];

/** Whole years on `today` (both "YYYY-MM-DD"). */
export function ageOn(dob: string, today: string): number {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/** The model's sections after the guards, capped. */
export function groundHandoff(raw: HandoffAi, entries: RecordEntry[], recordText: string): HandoffAiGrounded {
  return {
    timeline: groundedStatements(raw.timeline, entries).slice(0, MAX.timeline),
    worked: groundedStatements(raw.worked, entries).slice(0, MAX.worked),
    precautions: groundedStatements(raw.precautions, entries).slice(0, MAX.precautions),
    openQuestions: raw.openQuestions
      .map((q) => groundedOpinion(q, recordText))
      .filter((q): q is string => !!q)
      .slice(0, MAX.openQuestions),
  };
}

/** A heading with its bullets; a section with a heading and no bullet that fits is left out. */
interface Section {
  head?: string;
  items: string[];
  gap?: boolean; // blank line before
}

const clip = (t: string, max: number) => (t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/** Add lines in order while the message fits; never an empty heading. */
function fit(sections: Section[], max = HANDOFF_MAX): string {
  const out: string[] = [];
  const size = (lines: string[]) => lines.join("\n").length;
  for (const s of sections) {
    let started = false;
    for (const item of s.items) {
      const lead = started ? [] : [...(s.gap && out.length ? [""] : []), ...(s.head ? [s.head] : [])];
      const line = clip(item, 400);
      if (size([...out, ...lead, line]) > max) break;
      out.push(...lead, line);
      started = true;
    }
  }
  return out.join("\n");
}

const bullet = (s: Grounded) => `• ${s.text} (${s.sources.join("; ")})`;

export function handoffMessages(f: HandoffFacts, ai: HandoffAiGrounded | null): [string, string, string] {
  // 1. Who, and how it has gone.
  const id = [f.diagnosis && `Dx: ${f.diagnosis}`, f.doctor && `Médico: ${f.doctor}`, f.age != null && `${f.age} años`].filter(Boolean).join(" · ");
  const n = f.notes;
  const notes = !n.count
    ? "Sin notas confirmadas."
    : n.count === 1 || n.first === n.last
      ? `${n.count} ${n.count === 1 ? "sesión" : "sesiones"} (${shortDate(n.last!)})`
      : `${n.count} sesiones (${shortDate(n.first!)} – ${shortDate(n.last!)}) · última: ${shortDate(n.last!)}`;
  const owner = f.therapistName ? `A cargo de: ${f.therapistName}` : "Sin terapeuta asignado";
  const header: Section = { items: [`🔄 *Traspaso · ${f.name}*`, ...(id ? [id] : []), `${owner} · ${notes}`] };
  let m1: string;
  if (!ai || (!ai.timeline.length && !ai.worked.length)) {
    m1 = fit([header, { items: [ai ? NOTHING_CONFIRMED : AI_FAILED], gap: true }]);
  } else {
    // "Lo que ha funcionado" gets its own room so a long evolution can't push it out.
    const worked = fit([{ head: "✅ *Lo que ha funcionado:*", items: ai.worked.map(bullet) }], HANDOFF_MAX / 3);
    const top = fit([header, { head: "📖 *Evolución:*", items: ai.timeline.map(bullet), gap: true }], HANDOFF_MAX - worked.length - 2);
    m1 = [top, worked].filter(Boolean).join("\n\n");
  }

  // 2. What they do now.
  const plan: Section = f.plan
    ? { head: `📋 *Plan actual (desde ${shortDate(f.plan.start)}):*`, items: f.plan.lines.map((l, i) => `${i + 1}. ${l}`) }
    : { items: ["📋 Sin plan activo."] };
  const weeks = f.weeks.slice(-MAX.weeks).map((w) => `semana del ${shortDate(w.weekStart)}: ${w.did} de ${w.days} ${w.days === 1 ? "día" : "días"}`);
  const adherence = [
    ...(weeks.length ? [`• ${weeks.join(" · ")}`] : []),
    ...(f.skipped.length ? [`• Lo que más se salta: ${f.skipped.map((s) => `${s.name} (${s.times} ${s.times === 1 ? "vez" : "veces"})`).join(", ")}`] : []),
    ...f.comments.slice(0, MAX.comments).map((c) => `• «${clip(c, 200)}»`),
  ];
  const m2 = fit([
    plan,
    { head: "📊 *Cumplimiento:*", items: adherence, gap: true },
    { head: "🏃 *Actividad:*", items: f.activities.slice(0, MAX.activities).map((a) => `• ${a}`), gap: true },
  ]);

  // 3. What to watch, and what to find out.
  const flags = f.flags.slice(0, MAX.flags).map((x) => `• ⚠️ ${shortDate(x.date)}: ${x.text}`);
  const precautions = [...flags, ...(ai?.precautions ?? []).map(bullet)];
  const questions = (ai?.openQuestions ?? []).map((q) => `• ${q}`);
  // The open questions get their own room so long precautions can't push them out.
  const questionsText = fit([{ head: OPEN_QUESTIONS_LABEL, items: questions }], HANDOFF_MAX / 2);
  const precautionsText = precautions.length
    ? fit([{ head: "⚠️ *Precauciones:*", items: precautions }], HANDOFF_MAX - questionsText.length - 2)
    : ai
      ? "⚠️ No encontré alertas ni precauciones en el expediente."
      : "⚠️ Sin alertas en los registros del paciente."; // the AI didn't run: say nothing about the rest of the record
  const m3 = [precautionsText, questionsText].filter(Boolean).join("\n\n");

  return [m1, m2, m3];
}

const YES = new Set(["si", "si por favor", "si claro", "claro", "si a mi cargo", "a mi cargo"]);
const NO = new Set(["no", "no gracias", "solo consultar", "no solo consultar"]);
/** A typed answer to the reassign question ("Sí", "no gracias"); null for anything else, including sentences. */
export function reassignAnswer(text: string): "yes" | "no" | null {
  const t = text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (t.includes("?")) return null;
  const words = t.replace(/[.,!¡;:]/g, " ").replace(/\s+/g, " ").trim();
  return YES.has(words) ? "yes" : NO.has(words) ? "no" : null;
}

export function reassignText(patientName: string, ownerName: string | null): string {
  const now = ownerName ? `Ahora está con ${ownerName}.` : "Ahora no tiene terapeuta asignado."; // no gendered pronoun
  return `¿Quieres que *${patientName}* quede a tu cargo? ${now}`;
}

/** After the reassign: `notified` is whether the notice to the previous therapist was sent. */
export function reassignedText(patientName: string, previousName: string | null, notified: boolean): string {
  const lead = `Listo, *${patientName}* ahora está a tu cargo.`;
  if (!previousName) return lead;
  return notified ? `${lead} Le envié un aviso a ${previousName}.` : `${lead} No pude avisarle a ${previousName}; coméntaselo.`;
}

export function notifyText(patientName: string, newName: string): string {
  return `🔄 *${patientName}* pasó a cargo de ${newName}.`;
}
