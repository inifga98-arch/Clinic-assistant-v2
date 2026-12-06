// Patient page (C-3 header, C-4 timeline), pure. No runtime "@/" imports and no "server-only", so
// scripts/check-crm.mts can test it. Pages pass rows already filtered to confirmed records.
// Design: docs/superpowers/specs/2026-12-05-crm-patient-page-design.md

import { CLINIC_TIME_ZONE, clinicTimeToUtc } from "../../../lib/agents/patient/time";
import { displayPhone } from "../../../lib/agents/therapist/intake-logic";
import { MISSING_LABELS } from "../../../lib/agents/therapist/note-draft";
import { DEMO_REASON } from "../../../lib/agents/therapist/onboarding-format";
import { formatClinicDate } from "./patient-list";

export type Line = { label: string; value: string };

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function clinicParts(ts: string): Record<string, number> | null {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((x) => x.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/** "12 nov 2026, 10:00" in the clinic's time zone. */
export function formatClinicDateTime(ts: string): string {
  const p = clinicParts(ts);
  if (!p) return "—";
  return `${p.day} ${MONTHS[p.month - 1]} ${p.year}, ${p.hour}:${String(p.minute).padStart(2, "0")}`;
}

/** "2 oct 2026" from a date (aaaa-mm-dd). */
export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : date;
}

/** "03/03/1991" from aaaa-mm-dd; anything else (an older or free-text date) as written. */
function dmy(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : date;
}

/** Whole years on the clinic's date `today` (aaaa-mm-dd). */
export function ageOn(dob: string, today: string): number {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const line = (label: string, v: unknown): Line | null => {
  const value = text(v);
  return value ? { label, value } : null;
};
const present = <T>(xs: (T | null | undefined | false | "")[]): T[] => xs.filter((x): x is T => !!x);

// ---------------------------------------------------------------- header (C-3)

export type HeaderPatient = {
  full_name: string;
  phone: string | null;
  email: string | null;
  diagnosis: string | null;
  intake_reason: string | null;
  dob: string | null;
  sex: "female" | "male" | "other" | null;
  referring_doctor: string | null;
  status: "active" | "discharged";
  first_visit_at: string | null;
  last_visit_at: string | null;
  discharged_at: string | null;
  discharge_reason: string | null;
  emergency_contact_name: string | null;
  emergency_contact_relationship: string | null;
  emergency_contact_phone: string | null;
  consent_at: string | null;
  reminders_opt_in: boolean;
  reminder_time: string | null;
};

export const PATIENT_PAGE_COLUMNS =
  "id, full_name, phone, email, diagnosis, intake_reason, dob, sex, referring_doctor, assigned_therapist_id, status, first_visit_at, last_visit_at, discharged_at, discharge_reason, emergency_contact_name, emergency_contact_relationship, emergency_contact_phone, consent_at, reminders_opt_in, reminder_time";

const SEX: Record<string, string> = { female: "Femenino", male: "Masculino", other: "Otro" };

export function headerView(
  p: HeaderPatient,
  ctx: { therapist: string | null; today: string },
): { name: string; subtitle: string | null; practice: boolean; status: string | null; lines: Line[] } {
  // A practice patient's reason is only the practice marker, shown as a badge (as in the list).
  const practice = p.intake_reason === DEMO_REASON;
  const contact = present([
    text(p.emergency_contact_name),
    text(p.emergency_contact_relationship) && `(${text(p.emergency_contact_relationship)})`,
    p.emergency_contact_phone && displayPhone(p.emergency_contact_phone),
  ]).join(" ");
  const reminders = !p.consent_at
    ? "aviso de privacidad pendiente"
    : p.reminders_opt_in && p.reminder_time
      ? `diario a las ${p.reminder_time.slice(0, 5).replace(/^0/, "")}`
      : "no activados";
  return {
    name: p.full_name,
    subtitle: text(p.diagnosis) ?? (!practice && text(p.intake_reason) ? `Motivo: ${text(p.intake_reason)}` : null),
    practice,
    status:
      p.status === "discharged"
        ? present([`Baja${p.discharged_at ? ` el ${formatClinicDate(p.discharged_at)}` : ""}`, text(p.discharge_reason)]).join(": ")
        : null,
    lines: present([
      { label: "Terapeuta", value: ctx.therapist ?? "Sin asignar" },
      p.phone && { label: "WhatsApp", value: displayPhone(p.phone) },
      line("Correo", p.email),
      p.dob && { label: "Nacimiento", value: `${dmy(p.dob)} (${ageOn(p.dob, ctx.today)} años)` },
      p.sex && { label: "Sexo", value: SEX[p.sex] ?? p.sex },
      line("Médico que refiere", p.referring_doctor),
      p.first_visit_at && { label: "Primera visita", value: formatClinicDate(p.first_visit_at) },
      p.last_visit_at && { label: "Última visita", value: formatClinicDate(p.last_visit_at) },
      contact && { label: "Contacto de emergencia", value: contact },
      { label: "Recordatorios", value: reminders },
    ]),
  };
}

// ---------------------------------------------------------------- initial evaluation

export type EvaluationRow = { data: unknown; source: string | null; page_count: number | null; confirmed_at: string; therapist: string | null };
export type EvaluationSection = { title: string; lines: Line[] };

const REGION: Record<string, string> = { upper_limb: "Miembro superior", lower_limb: "Miembro inferior", spine: "Columna" };

/** A field of stored JSON, whatever its shape (older evaluations have other keys). */
function at(obj: unknown, ...path: string[]): unknown {
  let cur = obj;
  for (const k of path) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const joined = (v: unknown, sep: string): string | null => {
  if (Array.isArray(v)) return present(v.map(text)).join(sep) || null;
  return text(v);
};
const side = (right: unknown, left: unknown) => `D ${text(right) ?? "—"} / I ${text(left) ?? "—"}`;
const lower = (v: unknown) => (text(v) ?? "").toLowerCase();
const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** An exam entry an older evaluation wrote as plain text: kept as written under a generic label. */
const asWritten = (v: unknown, label: string): Line | null => (typeof v === "string" ? line(label, v) : null);

/**
 * The newest confirmed evaluation in the paper form's order, with the WhatsApp review's labels.
 * Reads today's schema (lib/ai/intake-schema.ts) and the older one (reason / diagnosis objects),
 * and never throws on missing keys. "Niega" is kept as written; empty fields are left out.
 */
export function evaluationView(row: EvaluationRow): { meta: string; summary: Line[]; unreadable: string | null; sections: EvaluationSection[] } {
  const e = row.data;
  const id = at(e, "identification");
  const np = at(e, "non_pathological");
  const pa = at(e, "pathological");
  const vs = at(e, "vital_signs");
  const pain = at(e, "pain");
  const x = at(e, "exam");
  const tp = at(e, "treatment_plan");

  const region = REGION[String(at(e, "form_region"))];
  const formDate = text(at(e, "form_date"));
  const source = row.source === "photo" ? `Foto${row.page_count ? ` (${row.page_count} ${row.page_count === 1 ? "hoja" : "hojas"})` : ""}` : row.source === "voice" ? "Voz" : null;
  const meta = present([region, formDate ? formatDay(formDate) : `confirmada el ${formatClinicDate(row.confirmed_at)}`, row.therapist ?? text(at(e, "performed_by")), source]).join(" · ");

  const impression = text(at(e, "diagnostic_impression")) ?? text(at(e, "diagnosis", "medical"));
  const ptDiagnosis = text(at(e, "pt_diagnosis")) ?? text(at(e, "diagnosis", "physio"));
  const summary = present([line("Impresión diagnóstica", impression), line("Diagnóstico fisioterapéutico", ptDiagnosis)]);
  const unreadableList = present(list(at(e, "unreadable")).map(text));

  const person = (o: unknown) => present([text(at(o, "name")), text(at(o, "specialty")) && `(${text(at(o, "specialty"))})`, text(at(o, "relationship")) && `(${text(at(o, "relationship"))})`, text(at(o, "phone"))]).join(" ");
  const sexValue = text(at(id, "sex"));
  const vitals = present([
    line("T", at(vs, "temperature")),
    line("TA", at(vs, "blood_pressure")),
    line("FR", at(vs, "respiratory_rate")),
    line("SatO2", at(vs, "spo2")),
    line("FC", at(vs, "heart_rate")),
  ]);
  const intensity = at(pain, "intensity_nprs") ?? at(pain, "nprs");
  const scar = present([text(at(x, "surgical_scar", "location")), joined(at(x, "surgical_scar", "features"), ", ")]).join("; ");
  const edema = present([
    text(at(x, "edema", "location")),
    text(at(x, "edema", "type")),
    text(at(x, "edema", "characteristics")),
    text(at(x, "edema", "godet_sign")) && `Godet ${text(at(x, "edema", "godet_sign"))}`,
  ]).join("; ");

  const section = (title: string, lines: (Line | null | false | undefined | "")[]): EvaluationSection | null => {
    const kept = present(lines);
    return kept.length ? { title, lines: kept } : null;
  };

  const sections = present([
    section("Ficha", [
      line("Edad", at(id, "age")),
      text(at(id, "dob")) && { label: "Nacimiento", value: dmy(String(at(id, "dob"))) },
      line("Ocupación", at(id, "occupation")),
      sexValue && { label: "Sexo", value: SEX[sexValue] ?? sexValue },
      line("Estado civil", at(id, "marital_status")),
      line("Riesgo de caídas", at(id, "fall_risk")),
      line("Médico", person(at(id, "physician"))),
      line("Contacto de emergencia", person(at(id, "emergency_contact"))),
    ]),
    section(
      "Antecedentes heredofamiliares",
      list(at(e, "family_history")).map((f) => {
        const condition = text(at(f, "condition"));
        const relatives = joined(at(f, "relatives"), ", ");
        return condition ? { label: condition, value: relatives ?? "sí" } : null;
      }),
    ),
    section("Antecedentes no patológicos", [
      line("Toxicomanías", at(np, "substance_use")),
      line(
        "Actividad física",
        present([text(at(np, "activity_type")), text(at(np, "activity_frequency")), text(at(np, "activity_hours_daily")) && `${text(at(np, "activity_hours_daily"))} h/día`]).join(", "),
      ),
    ]),
    section("Antecedentes patológicos", [
      line("Alergias", at(pa, "allergies")),
      line("Transfusiones", at(pa, "transfusions")),
      line("Quirúrgicos", at(pa, "surgeries")),
      line("Quirúrgicos ortopédicos", at(pa, "orthopedic_surgeries")),
      line("Trauma", at(pa, "trauma")),
      line("Enfermedades", at(pa, "illnesses")),
      line("Medicamentos/suplementos", at(pa, "medications_supplements")),
    ]),
    section("Signos vitales", vitals),
    section("Motivo", [
      line("Motivo de consulta", at(e, "chief_complaint") ?? at(e, "reason", "chief_complaint")),
      line("Mecanismo de lesión", at(e, "injury_mechanism")),
    ]),
    section("Dolor", [
      line("Inicio", at(pain, "onset")),
      line("Localización", at(pain, "location")),
      line("Tipo", at(pain, "type")),
      typeof intensity === "number" && { label: "Intensidad", value: `${intensity}/10` },
      line("Irradiación", at(pain, "radiation")),
      line("Aumenta/disminuye con", at(pain, "modifiers")),
    ]),
    section("Exploración", [
      line("Postura", at(x, "posture")),
      line("Marcha", at(x, "gait")),
      line("Observaciones", at(x, "observations")),
      ...list(at(x, "goniometry")).map((g) =>
        asWritten(g, "Goniometría") ?? { label: capitalized(`${text(at(g, "joint")) ?? ""} ${lower(at(g, "movement"))}`.trim()), value: side(at(g, "right"), at(g, "left")) },
      ),
      ...list(at(x, "strength_mrc")).map((s) => asWritten(s, "Fuerza") ?? { label: `Fuerza ${lower(at(s, "muscle_or_movement"))}`.trim(), value: side(at(s, "right"), at(s, "left")) }),
      ...list(at(x, "orthopedic_tests")).map((t) => asWritten(t, "Prueba") ?? { label: text(at(t, "test")) ?? "Prueba", value: side(at(t, "right"), at(t, "left")) }),
      line("Pruebas complementarias", at(x, "complementary_tests")),
      line("Sensibilidad", at(x, "sensation")),
      line("Reflejos", at(x, "reflexes")),
      line("Espasmo/contractura", at(x, "spasm_location")),
      line("Cicatriz quirúrgica", scar),
      line("Edema", edema),
    ]),
    section("Estudios auxiliares", [line("Estudios", at(e, "auxiliary_studies"))]),
    section("Diagnóstico", summary),
    section("Plan de tratamiento", [
      line("Objetivos", joined(at(tp, "goals"), "; ")),
      line("Indicaciones", joined(at(tp, "instructions"), "; ") ?? joined(at(tp, "indications"), "; ")),
    ]),
  ]);

  return { meta, summary, unreadable: unreadableList.length ? `No se pudo leer: ${unreadableList.join(", ")}` : null, sections };
}

// ---------------------------------------------------------------- timeline (C-4)

export type SessionRow = {
  id: string;
  therapist_id: string;
  session_at: string;
  subjective: string | null;
  objective: unknown;
  assessment: string | null;
  plan_text: string | null;
  pain_nprs: number | null;
  missing_fields: string[] | null;
};
export type AddendumRow = { session_id: string; therapist_id: string; text: string; created_at: string };
/** `position` is the plan item's order (as the patient sees the plan). */
export type ExerciseLogRow = { log_date: string; done: boolean; pain_nprs: number | null; comment: string | null; item: string | null; position?: number | null };

/**
 * Rows per table on the page. One more is asked for to know whether there are older ones, and
 * that must still fit in Supabase's 1,000-row response.
 */
export const PATIENT_PAGE_CAP = 999;

/** Exercise logs (newest first) up to the cap, cut at a whole day so no day is half counted. */
export function capExerciseLogs(rows: ExerciseLogRow[], cap: number): { rows: ExerciseLogRow[]; truncated: boolean } {
  if (rows.length <= cap) return { rows, truncated: false };
  const cut = rows[cap].log_date;
  return { rows: rows.slice(0, cap).filter((r) => r.log_date !== cut), truncated: true };
}

/** What the patient agent logs in activity_logs that is not an activity (forward.ts, safety.ts). */
const MESSAGE_LOGS: Record<string, string> = {
  "Pregunta del paciente": "💬",
  "Quiere retomar su tratamiento": "💬",
  "Reporte del paciente": "⚠️",
};
export type ActivityLogRow = {
  id: string;
  activity: string;
  duration_min: number | null;
  pain_nprs: number | null;
  pain_location: string | null;
  comment: string | null;
  red_flag: boolean;
  logged_at: string;
};

export type TimelineEntry =
  | {
      kind: "note";
      sessionId: string;
      key: string;
      at: string;
      when: string;
      therapist: string;
      pain: string | null;
      sections: Line[];
      missing: string | null;
      addenda: { when: string; therapist: string; text: string }[];
    }
  | { kind: "exercises"; key: string; at: string; when: string; title: string; pain: string | null; items: { name: string; done: boolean; detail: string | null }[] }
  | { kind: "activity"; key: string; at: string; when: string; icon: string; title: string; pain: string | null; comment: string | null; redFlag: boolean };

/** The O of a note as the WhatsApp review writes it. */
function objectiveText(o: unknown): string | null {
  const parts = [
    ...list(at(o, "rom")).map((r) => `${text(at(r, "movement")) ?? ""} de ${text(at(r, "joint")) ?? ""} ${text(at(r, "degrees")) ?? "—"}°`.trim()),
    ...list(at(o, "strength")).map((s) => `${text(at(s, "muscle")) ?? ""} ${text(at(s, "grade_0_5")) ?? "—"}/5`.trim()),
    ...present(list(at(o, "special_tests")).map(text)),
    joined(at(o, "treatment_given"), ", ") && `Tratamiento: ${joined(at(o, "treatment_given"), ", ")}`,
  ];
  return present(parts).join("; ") || null;
}

/** One confirmed note as the WhatsApp review shows it, with its addenda oldest first (also printed, C-7). */
export function noteEntry(s: SessionRow, addenda: AddendumRow[], who: (id: string) => string): Extract<TimelineEntry, { kind: "note" }> {
  const missing = present((s.missing_fields ?? []).map((f) => MISSING_LABELS[f as keyof typeof MISSING_LABELS] ?? f));
  return {
    kind: "note",
    key: `note-${s.id}`,
    sessionId: s.id,
    at: new Date(s.session_at).toISOString(),
    when: formatClinicDateTime(s.session_at),
    therapist: who(s.therapist_id),
    pain: s.pain_nprs === null ? null : `Dolor ${s.pain_nprs}/10`,
    sections: present([line("S", s.subjective), line("O", objectiveText(s.objective)), line("A", s.assessment), line("P", s.plan_text)]),
    missing: missing.length ? `Falta: ${missing.join(", ")}` : null,
    addenda: addenda
      .filter((a) => a.session_id === s.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((a) => ({ when: formatClinicDateTime(a.created_at), therapist: who(a.therapist_id), text: a.text })),
  };
}

const ORDER = { activity: 0, exercises: 1, note: 2 } as const;

/** Confirmed notes (addenda under each), exercise logs per day and activity logs, newest first. */
export function buildTimeline(input: {
  sessions: SessionRow[];
  addenda: AddendumRow[];
  exerciseLogs: ExerciseLogRow[];
  activityLogs: ActivityLogRow[];
  staffNames: Map<string, string>;
}): TimelineEntry[] {
  const who = (id: string) => input.staffNames.get(id) ?? "Alguien del equipo";
  const entries: TimelineEntry[] = [];

  for (const s of input.sessions) entries.push(noteEntry(s, input.addenda, who));

  const days = new Map<string, ExerciseLogRow[]>();
  for (const l of input.exerciseLogs) days.set(l.log_date, [...(days.get(l.log_date) ?? []), l]);
  for (const [date, logs] of days) {
    const pains = present(logs.map((l) => (l.pain_nprs === null ? null : String(l.pain_nprs)))).map(Number);
    entries.push({
      kind: "exercises",
      key: `ex-${date}`,
      // A day of logs sorts as the end of that day in the clinic.
      at: clinicTimeToUtc(date, "23:59").toISOString(),
      when: formatDay(date),
      title: `Ejercicios: ${logs.filter((l) => l.done).length} de ${logs.length} ${logs.length === 1 ? "hecho" : "hechos"}`,
      pain: pains.length ? `Dolor hasta ${Math.max(...pains)}/10` : null,
      items: [...logs].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.item ?? "").localeCompare(b.item ?? "")).map((l) => ({
        name: l.item ?? "Ejercicio",
        done: l.done,
        // Comments are shown as written: the agent already quotes the patient («…»).
        detail: present([l.pain_nprs === null ? null : `dolor ${l.pain_nprs}/10`, text(l.comment)]).join(" · ") || null,
      })),
    });
  }

  for (const a of input.activityLogs) {
    const message = MESSAGE_LOGS[a.activity];
    entries.push({
      kind: "activity",
      key: `act-${a.id}`,
      at: new Date(a.logged_at).toISOString(),
      when: formatClinicDateTime(a.logged_at),
      icon: message ?? "🚶",
      title: message ? a.activity : `Actividad: ${a.activity}${a.duration_min ? `, ${a.duration_min} min` : ""}`,
      pain: a.pain_nprs === null ? null : `Dolor ${a.pain_nprs}/10${text(a.pain_location) ? ` en ${text(a.pain_location)}` : ""}`,
      comment: text(a.comment),
      redFlag: a.red_flag,
    });
  }

  return entries.sort((a, b) => b.at.localeCompare(a.at) || ORDER[a.kind] - ORDER[b.kind]);
}
