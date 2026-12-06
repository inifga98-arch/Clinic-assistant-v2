// PDF export (C-7), pure: the date range and what gets printed. No runtime "@/" imports and no
// "server-only", so scripts/check-crm.mts can test it. Pages pass rows already limited to
// confirmed records. Design: docs/superpowers/specs/2026-12-05-crm-pdf-export-design.md

import { clinicTimeToUtc, clinicToday } from "../../../lib/agents/patient/time";
import {
  ageOn,
  evaluationView,
  formatClinicDateTime,
  formatDay,
  headerView,
  noteEntry,
  type AddendumRow,
  type HeaderPatient,
  type Line,
  type SessionRow,
} from "./patient-page";

// ---------------------------------------------------------------- range

export type PrintRange = {
  preset: "semana" | "mes" | "todo" | "fechas";
  /** Clinic dates (aaaa-mm-dd), both ends included; null = no bound. */
  from: string | null;
  to: string | null;
  title: string;
  warning: string | null;
};

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function isDate(v: unknown): v is string {
  // Years the database and the clinic can use; anything else falls back with a note.
  if (typeof v !== "string" || !/^(19|20)\d{2}-\d{2}-\d{2}$/.test(v) || v > "2100-12-31") return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The clinic's date of an instant. */
export function clinicDateOf(ts: string): string {
  return clinicToday(new Date(ts)).date;
}

function rangeTitle(from: string | null, to: string | null): string {
  if (!from && !to) return "Todas las notas";
  if (!from) return `Notas hasta el ${formatDay(to!)}`;
  if (from === to) return `Notas del ${formatDay(from)}`;
  const [fy, fm, fd] = from.split("-").map(Number);
  const sameYear = to!.slice(0, 4) === from.slice(0, 4);
  return `Notas del ${sameYear ? `${fd} ${MONTHS[fm - 1]}` : `${fd} ${MONTHS[fm - 1]} ${fy}`} al ${formatDay(to!)}`;
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The range from the address: `?rango=semana|mes|todo` or `?desde=&hasta=` (clinic dates).
 * Default the last week (7 days with today). Reversed dates are swapped; a bad date falls back.
 */
export function printRange(params: Record<string, string | string[] | undefined>, today: string): PrintRange {
  const preset = one(params.rango);
  const desde = one(params.desde)?.trim() || "";
  const hasta = one(params.hasta)?.trim() || "";
  const week = (warning: string | null): PrintRange => {
    const from = addDays(today, -6);
    return { preset: "semana", from, to: today, title: rangeTitle(from, today), warning };
  };

  if (desde || hasta) {
    if ((desde && !isDate(desde)) || (hasta && !isDate(hasta))) return week("No entendimos las fechas. Mostramos la última semana.");
    let from: string | null = desde || null;
    let to: string = hasta || today;
    if (from && from > to) [from, to] = [to, from];
    return { preset: "fechas", from, to, title: rangeTitle(from, to), warning: null };
  }
  if (preset === "todo") return { preset: "todo", from: null, to: null, title: rangeTitle(null, null), warning: null };
  if (preset === "mes") {
    const from = addDays(today, -29);
    return { preset: "mes", from, to: today, title: rangeTitle(from, today), warning: null };
  }
  return week(null);
}

/** UTC instants for the queries: from the start of `from` to the start of the day after `to`. */
export function rangeBounds(range: PrintRange): { fromUtc: string | null; toUtc: string | null } {
  return {
    fromUtc: range.from ? clinicTimeToUtc(range.from, "00:00").toISOString() : null,
    toUtc: range.to ? clinicTimeToUtc(addDays(range.to, 1), "00:00").toISOString() : null,
  };
}

const inRange = (date: string, range: PrintRange) => (!range.from || date >= range.from) && (!range.to || date <= range.to);

// ---------------------------------------------------------------- record

export type Signer = { name: string; license: string };
export type PrintEvaluationRow = { data: unknown; source: string | null; page_count: number | null; confirmed_at: string; therapist_id: string };
export type PrintAddendumRow = AddendumRow & { session_at: string };
export type PrintStaff = { id: string; full_name: string; license_no: string | null };

export type PrintRecord = {
  patientName: string;
  patientLine: string;
  rangeTitle: string;
  printedLine: string;
  evaluations: { key: string; title: string; view: ReturnType<typeof evaluationView>; signer: Signer }[];
  notes: { key: string; when: string; confirmedLate: string | null; signer: Signer; pain: string | null; sections: Line[]; missing: string | null; addenda: { when: string; signer: Signer; text: string }[] }[];
  /** Addenda written in the range to notes before it, so a late correction still reaches paper. */
  lateAddenda: { noteWhen: string; when: string; signer: Signer; text: string }[];
  /** What would print short of NOM-004 (no cédula, an author no longer in Equipo), to fix first. */
  gaps: string[];
  empty: boolean;
};

/** What the clinic prints, signs and files: evaluations and notes in the range, oldest first. */
export function buildPrintRecord(input: {
  patient: HeaderPatient;
  range: PrintRange;
  today: string;
  printedAt: string;
  staff: PrintStaff[];
  evaluations: PrintEvaluationRow[];
  /** `confirmed_at` lets a note from before the range, confirmed in it, still print. */
  sessions: (SessionRow & { confirmed_at?: string | null })[];
  addenda: PrintAddendumRow[];
}): PrintRecord {
  const { patient, range } = input;
  const byId = new Map(input.staff.map((s) => [s.id, s]));
  const used: string[] = [];
  const signer = (id: string): Signer => {
    if (!used.includes(id)) used.push(id);
    const s = byId.get(id);
    return { name: s?.full_name ?? "Alguien del equipo", license: s?.license_no?.trim() || "sin registrar" };
  };
  const header = headerView(patient, { therapist: null, today: input.today });

  const evaluations = input.evaluations
    .map((e) => {
      const formDate = (e.data as { form_date?: unknown } | null)?.form_date;
      return { e, date: isDate(formDate) ? formDate : clinicDateOf(e.confirmed_at) };
    })
    // By the form date, or the confirm date: a misread form date never hides an evaluation.
    .filter(({ e, date }) => inRange(date, range) || inRange(clinicDateOf(e.confirmed_at), range))
    .sort((a, b) => a.date.localeCompare(b.date) || a.e.confirmed_at.localeCompare(b.e.confirmed_at))
    .map(({ e, date }, i) => ({
      key: `eval-${i}-${e.confirmed_at}`,
      title: `Valoración inicial · ${formatDay(date)}`,
      view: evaluationView({ ...e, therapist: signer(e.therapist_id).name }),
      signer: signer(e.therapist_id),
    }));

  // A note from before the range that was confirmed in it prints now, marked, so a weekly print
  // never misses a note confirmed late.
  const confirmedLate = (s: { session_at: string; confirmed_at?: string | null }) =>
    !!range.from && !!s.confirmed_at && clinicDateOf(s.session_at) < range.from && inRange(clinicDateOf(s.confirmed_at), range);
  const sessions = input.sessions
    .filter((s) => inRange(clinicDateOf(s.session_at), range) || confirmedLate(s))
    .sort((a, b) => a.session_at.localeCompare(b.session_at));
  const printed = new Set(sessions.map((s) => s.id));
  const notes = sessions.map((s) => {
    const n = noteEntry(s, [], (id) => signer(id).name);
    return {
      key: n.key,
      when: n.when,
      confirmedLate: confirmedLate(s) ? `Confirmada el ${formatDay(clinicDateOf(s.confirmed_at!))}` : null,
      signer: signer(s.therapist_id),
      pain: n.pain,
      sections: n.sections,
      missing: n.missing,
      addenda: input.addenda
        .filter((a) => a.session_id === s.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((a) => ({ when: formatClinicDateTime(a.created_at), signer: signer(a.therapist_id), text: a.text })),
    };
  });

  const lateAddenda = input.addenda
    .filter((a) => !printed.has(a.session_id) && inRange(clinicDateOf(a.created_at), range) && !!range.from && clinicDateOf(a.session_at) < range.from)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((a) => ({ noteWhen: formatClinicDateTime(a.session_at), when: formatClinicDateTime(a.created_at), signer: signer(a.therapist_id), text: a.text }));

  const dob = patient.dob && isDate(patient.dob) ? `Nac. ${patient.dob.slice(8, 10)}/${patient.dob.slice(5, 7)}/${patient.dob.slice(0, 4)} (${ageOn(patient.dob, input.today)} años)` : null;
  return {
    patientName: patient.full_name,
    patientLine: [dob, header.subtitle].filter(Boolean).join(" · "),
    rangeTitle: range.title,
    printedLine: `Impreso el ${formatClinicDateTime(input.printedAt)}`,
    evaluations,
    notes,
    lateAddenda,
    gaps: [
      ...used.filter((id) => byId.has(id) && !byId.get(id)!.license_no?.trim()).map((id) => `${byId.get(id)!.full_name} no tiene cédula profesional registrada.`),
      ...(used.some((id) => !byId.has(id)) ? ["Una nota es de alguien que ya no aparece en Equipo."] : []),
    ],
    empty: evaluations.length === 0 && notes.length === 0 && lateAddenda.length === 0,
  };
}
