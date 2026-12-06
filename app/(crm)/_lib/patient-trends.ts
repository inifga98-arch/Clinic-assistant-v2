// Patient page: the home plan with adherence (C-5) and the pain chart (C-6), pure. No runtime "@/"
// imports and no "server-only", so scripts/check-crm.mts can test it.
// Design: docs/superpowers/specs/2026-12-05-crm-plan-pain-design.md

import { describePlanItem, type PlanItemInput } from "../../../lib/agents/therapist/note-draft";
import { exerciseSummary, type ExerciseLogLite } from "../../../lib/agents/therapist/prep-logic";
import { formatDay } from "./patient-page";
import { clinicDateOf } from "./print-record";

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = domingo
const mondayOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- plan (C-5)

export type PlanItemRow = PlanItemInput & { id: string; position: number };
export type PlanRow = { id: string; start_date: string; end_date: string | null; status: "active" | "superseded" | "ended"; plan_items: PlanItemRow[] };
export type PlanLine = { icon: string; text: string };
export type AdherenceLine = { label: string; text: string; detail: string | null };

const DAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** The line the patient sees on WhatsApp, plus the days when the plan names them. */
function planLines(items: PlanItemRow[]): PlanLine[] {
  return [...items]
    .sort((a, b) => a.position - b.position)
    .map((i) => {
      const days = i.days_of_week?.length && i.days_of_week.length < 7 ? [...i.days_of_week].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]) : [];
      return { icon: i.type === "exercise" ? "🏋️" : "🚶", text: `${describePlanItem(i)}${days.length ? ` · ${days.join(", ")}` : ""}` };
    });
}

/** Days from `from` to `to` (both included) on which at least one exercise is due. */
function dueDays(from: string, to: string, exercises: PlanItemRow[]): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    // As the check-in asks (checkin.ts): no day list = every day; an empty list = never.
    if (exercises.some((e) => !e.days_of_week || e.days_of_week.includes(weekday(d)))) days.push(d);
  }
  return days;
}

function adherenceLine(label: string, days: string[], logs: ExerciseLogLite[], exercises: PlanItemRow[]): AdherenceLine {
  if (!days.length) return { label, text: "todavía no hay días que contar", detail: null };
  // Each day classified as the prep brief does (exerciseSummary). Unlike the prep brief, which
  // counts every day, only days an exercise is due are passed in, as the check-in only asks then.
  const s = exerciseSummary(days, logs, exercises.map((e) => ({ id: e.id, name: e.name })));
  const detail = [
    s.complete && plural(s.complete, "completo", "completos"),
    s.partial && plural(s.partial, "parcial", "parciales"),
    s.none && `${s.none} sin hacer`,
    s.noReply && `${s.noReply} sin respuesta`,
  ].filter(Boolean);
  return { label, text: `hizo sus ejercicios ${s.complete + s.partial} de ${plural(days.length, "día", "días")}`, detail: detail.join(" · ") || null };
}

/**
 * The active plan (lines, adherence this week and last week) and earlier plans. This week runs
 * Monday to yesterday, plus today once logged (today's check-in usually comes later); weeks start
 * no earlier than the plan, and only days with an exercise due count (as the daily check-in asks).
 */
export function planView(
  plans: PlanRow[],
  today: string,
  logs: ExerciseLogLite[],
): { current: { title: string; lines: PlanLine[]; adherence: AdherenceLine[] } | null; past: { title: string; lines: PlanLine[] }[]; empty: string | null } {
  const active = plans.find((p) => p.status === "active") ?? null;
  const past = plans
    .filter((p) => p !== active)
    .sort((a, b) => b.start_date.localeCompare(a.start_date))
    .map((p) => ({
      title: `${formatDay(p.start_date)} – ${p.end_date ? formatDay(p.end_date) : "…"}${p.status === "ended" ? " · terminó con el alta" : ""}`,
      lines: planLines(p.plan_items),
    }));

  let current = null;
  if (active) {
    const exercises = active.plan_items.filter((i) => i.type === "exercise");
    const adherence: AdherenceLine[] = [];
    if (exercises.length) {
      const ids = new Set(exercises.map((e) => e.id));
      const monday = mondayOf(today);
      const loggedToday = logs.some((l) => l.log_date === today && ids.has(l.plan_item_id));
      // The day a plan changes, the check-in may have logged the old plan's items: that day
      // counts only if the new plan was logged on it.
      const start = logs.some((l) => l.log_date === active.start_date && ids.has(l.plan_item_id)) ? active.start_date : addDays(active.start_date, 1);
      const thisFrom = monday < start ? start : monday;
      adherence.push(adherenceLine("Esta semana", dueDays(thisFrom, loggedToday ? today : addDays(today, -1), exercises), logs, exercises));
      const lastSunday = addDays(monday, -1);
      if (lastSunday >= start) {
        const lastMonday = addDays(monday, -7);
        const days = dueDays(lastMonday < start ? start : lastMonday, lastSunday, exercises);
        if (days.length) adherence.push(adherenceLine("Semana pasada", days, logs, exercises));
      }
    }
    current = { title: `Desde ${formatDay(active.start_date)}`, lines: planLines(active.plan_items), adherence };
  }

  return {
    current,
    past,
    empty: current ? null : past.length ? "Sin plan activo." : "Sin plan en casa. El terapeuta lo deja al confirmar una nota por WhatsApp.",
  };
}

// ---------------------------------------------------------------- pain (C-6)

export type PainPoint = { date: string; value: number };
export type PainSeries = { session: PainPoint[]; patient: PainPoint[]; summary: string | null };

/** Pain the therapist recorded at each confirmed session, and the patient's highest pain per day. */
export function painSeries(input: {
  sessions: { session_at: string; pain_nprs: number | null }[];
  exerciseLogs: { log_date: string; pain_nprs: number | null }[];
  activityLogs: { logged_at: string; pain_nprs: number | null; activity?: string }[];
}): PainSeries {
  const session = input.sessions
    .filter((s) => typeof s.pain_nprs === "number")
    .map((s) => ({ date: clinicDateOf(s.session_at), value: s.pain_nprs as number, at: s.session_at }))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ date, value }) => ({ date, value }));

  const byDay = new Map<string, number>();
  const add = (date: string, v: number | null) => {
    if (typeof v === "number") byDay.set(date, Math.max(v, byDay.get(date) ?? -1));
  };
  for (const l of input.exerciseLogs) add(l.log_date, l.pain_nprs);
  // A red-flag report's pain is a number guessed from the message (safety.ts), never plotted.
  for (const a of input.activityLogs) if (a.activity !== "Reporte del paciente") add(clinicDateOf(a.logged_at), a.pain_nprs);
  const patient = [...byDay].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));

  const first = session[0];
  const last = session.at(-1);
  const lastLog = patient.at(-1);
  const parts = [
    first &&
      last &&
      (session.length === 1
        ? `En sesión: ${first.value}/10 (${formatDay(first.date)}).`
        : first.date === last.date
          ? `En sesión: de ${first.value}/10 a ${last.value}/10 (${formatDay(first.date)}).`
          : `En sesión: de ${first.value}/10 (${formatDay(first.date)}) a ${last.value}/10 (${formatDay(last.date)}).`),
    lastLog && `Último registro del paciente: ${lastLog.value}/10 (${formatDay(lastLog.date)}).`,
  ].filter(Boolean);
  return { session, patient, summary: parts.length ? parts.join(" ") : null };
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const dayNumber = (date: string) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86_400_000;
const fromDayNumber = (n: number) => new Date(Math.round(n) * 86_400_000).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 10) / 10;

export type Marker = { x: number; y: number; title: string };

/** SVG geometry: a fixed 0–10 scale, time from the first point to the last (a week at least). */
export function painChart(
  series: PainSeries,
  size: { width: number; height: number },
): { plot: { x0: number; x1: number; y0: number; y1: number }; yTicks: { y: number; label: string }[]; xTicks: { x: number; label: string }[]; sessionPath: string; session: Marker[]; patient: Marker[] } {
  const plot = { x0: 28, x1: size.width - 12, y0: size.height - 24, y1: 10 };
  const dates = [...series.session, ...series.patient].map((p) => dayNumber(p.date));
  let lo = dates.length ? Math.min(...dates) : 0;
  let hi = dates.length ? Math.max(...dates) : 7;
  if (hi - lo < 7) {
    // A week around the points, on whole days so every date tick lands inside the plot.
    lo = Math.floor((lo + hi) / 2 - 3.5);
    hi = lo + 7;
  }
  const x = (date: string) => round(plot.x0 + ((dayNumber(date) - lo) / (hi - lo)) * (plot.x1 - plot.x0));
  const y = (v: number) => round(plot.y0 - (v / 10) * (plot.y0 - plot.y1));

  const n = hi - lo >= 28 ? 5 : 3;
  const xTicks: { x: number; label: string }[] = [];
  for (let i = 0; i < n; i++) {
    const date = fromDayNumber(lo + (i * (hi - lo)) / (n - 1));
    const label = `${+date.slice(8, 10)} ${MONTHS[+date.slice(5, 7) - 1]}`;
    if (!xTicks.some((t) => t.label === label)) xTicks.push({ x: x(date), label });
  }

  const session = series.session.map((p) => ({ x: x(p.date), y: y(p.value), title: `${p.value}/10 · ${formatDay(p.date)} · sesión` }));
  return {
    plot,
    yTicks: [0, 5, 10].map((v) => ({ y: y(v), label: String(v) })),
    xTicks,
    sessionPath: session.map((m, i) => `${i ? "L" : "M"}${m.x} ${m.y}`).join(" "),
    session,
    // On a session's day the patient's square sits a little to the right, so both stay visible.
    patient: series.patient.map((p) => ({ x: x(p.date) + (series.session.some((q) => q.date === p.date) ? 6 : 0), y: y(p.value), title: `${p.value}/10 · ${formatDay(p.date)} · registro del paciente` })),
  };
}
