// CRM patient list (pure): read the address, apply the practice-patient rule, search, filter,
// sort and turn rows into what the page shows. Design:
// docs/superpowers/specs/2026-12-03-crm-login-patient-list-design.md.
// No runtime "@/" imports and no "server-only" so scripts/check-crm.mts can test it.

import { CLINIC_TIME_ZONE } from "../../../lib/agents/patient/time";
import { displayPhone } from "../../../lib/agents/therapist/intake-logic";
import { DEMO_REASON, hiddenFrom } from "../../../lib/agents/therapist/onboarding-format";

export const LIST_PATH = "/pacientes";
/** Rows loaded per page view; above this the page shows a notice (no pagination yet). */
export const LIST_LIMIT = 1000;
const MAX_QUERY = 100;

/** The patient columns the list reads (RLS limits them to the viewer's clinic). */
export const PATIENT_COLUMNS =
  "id, full_name, phone, email, diagnosis, intake_reason, assigned_therapist_id, status, first_visit_at, last_visit_at, discharged_at, discharge_reason";

export type ListPatient = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  diagnosis: string | null;
  intake_reason: string | null;
  assigned_therapist_id: string | null;
  status: "active" | "discharged";
  first_visit_at: string | null;
  last_visit_at: string | null;
  discharged_at: string | null;
  discharge_reason: string | null;
};

/** A clinic staff row, without contact details (they never leave the server). */
export type ListStaff = { id: string; full_name: string; role: "therapist" | "coordinator"; active: boolean };
export type Viewer = { id: string; role: "therapist" | "coordinator" };

/** "all", "none" (unassigned) or a therapist id. */
export type TherapistFilter = string;
export type ListParams = { q: string; therapist: TherapistFilter; discharged: boolean };
export type RawParams = Record<string, string | string[] | undefined>;

const ALL = "all";
const NONE = "none";
const URL_ALL = "todos";
const URL_NONE = "sin";
const URL_DISCHARGED = "baja";

// ---------------------------------------------------------------- text and dates

/** Lower case, no accents, single spaces: "  Lucía  PRUEBA" → "lucia prueba". */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const digits = (s: string) => s.replace(/\D/g, "");

/** A query that is only a phone number: digits with spaces, "+", "-", dots or parentheses. */
function isPhoneQuery(q: string): boolean {
  return /\d/.test(q) && /^[\d\s+\-().]+$/.test(q);
}

/** A Mexican number's ten national digits ("+5215512345678" → "5512345678"); other numbers whole. */
function nationalDigits(phone: string): string {
  const d = digits(phone);
  const mx = /^521?(\d{10})$/.exec(d);
  return mx ? mx[1] : d;
}

/**
 * Every word of the query is in the name (accents and case ignored). A query that looks like a
 * phone matches the phone's digits. Typed with "+52" (or "+521", "+52 1"), it compares national
 * digits, so "+52 55 1234" finds a number stored with WhatsApp's 1 (+521…); ten or more digits
 * compare the last ten.
 */
export function matches(p: Pick<ListPatient, "full_name" | "phone">, q: string): boolean {
  const query = q.trim();
  if (!query) return true;
  if (isPhoneQuery(query)) {
    if (!p.phone) return false;
    let d = digits(query);
    if (query.startsWith("+52")) {
      d = d.replace(/^521?/, "");
      return nationalDigits(p.phone).includes(d);
    }
    return digits(p.phone).includes(d.length >= 10 ? d.slice(-10) : d);
  }
  const name = normalize(p.full_name);
  return normalize(query).split(" ").every((word) => name.includes(word));
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "28 nov 2026" in the clinic's time zone; "—" when missing. */
export function formatClinicDate(ts: string | null): string {
  if (!ts) return "—";
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((x) => x.type === type)?.value);
  return `${get("day")} ${MONTHS[get("month") - 1]} ${get("year")}`;
}

/** tel: link; Mexican mobiles are dialled without WhatsApp's 1. */
function telHref(e164: string): string {
  const mx = /^\+521(\d{10})$/.exec(e164);
  return `tel:${mx ? `+52${mx[1]}` : e164}`;
}

// ---------------------------------------------------------------- the address

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** A therapist starts on their own patients; a coordinator on all of them. */
export function defaultTherapist(viewer: Viewer): TherapistFilter {
  return viewer.role === "therapist" ? viewer.id : ALL;
}

/**
 * `/pacientes?q=&terapeuta=todos|sin|<id>&estado=baja`. Anything not recognised (an unknown or
 * deactivated therapist's id, a typo) falls back to the default view.
 */
export function parseListParams(raw: RawParams, viewer: Viewer, activeTherapistIds: string[]): ListParams {
  const t = first(raw.terapeuta);
  const therapist =
    t === URL_ALL ? ALL : t === URL_NONE ? NONE : activeTherapistIds.includes(t) ? t : defaultTherapist(viewer);
  return {
    q: first(raw.q).trim().slice(0, MAX_QUERY),
    therapist,
    discharged: first(raw.estado) === URL_DISCHARGED,
  };
}

/** The address for a view; defaults are left out so the plain `/pacientes` is the default view. */
export function listHref(params: ListParams, viewer: Viewer): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.therapist !== defaultTherapist(viewer)) {
    sp.set("terapeuta", params.therapist === ALL ? URL_ALL : params.therapist === NONE ? URL_NONE : params.therapist);
  }
  if (params.discharged) sp.set("estado", URL_DISCHARGED);
  const s = sp.toString();
  return s ? `${LIST_PATH}?${s}` : LIST_PATH;
}

// ---------------------------------------------------------------- the view

export type ListRow = {
  id: string;
  name: string;
  /** The diagnosis, or "Motivo: …" from registration; never for a practice patient. */
  subtitle: string | null;
  practice: boolean;
  phone: string | null;
  phoneHref: string | null;
  email: string | null;
  therapist: string;
  firstVisit: string;
  lastVisit: string;
  dischargedOn: string | null;
  dischargeReason: string | null;
};

export type TherapistOption = { value: string; label: string; selected: boolean };

export type EmptyState =
  | { kind: "clinic" }
  | { kind: "mine"; discharged: boolean; allHref: string }
  | { kind: "discharged" }
  | { kind: "no-active"; dischargedHref: string }
  | { kind: "match"; q: string; clearHref: string };

export type ListView = {
  rows: ListRow[];
  count: number;
  params: ListParams;
  therapistOptions: TherapistOption[];
  tabs: { active: { href: string; current: boolean }; discharged: { href: string; current: boolean } };
  empty: EmptyState | null;
  truncated: boolean;
};

const byName = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" });

/** Last visit newest first, patients never seen last, then by name. */
function compareRows(a: ListPatient, b: ListPatient): number {
  const ta = a.last_visit_at ? Date.parse(a.last_visit_at) : null;
  const tb = b.last_visit_at ? Date.parse(b.last_visit_at) : null;
  if (ta !== tb) {
    if (ta === null) return 1;
    if (tb === null) return -1;
    return tb - ta;
  }
  return byName(a.full_name, b.full_name);
}

function toRow(p: ListPatient, staffById: Map<string, ListStaff>): ListRow {
  const practice = p.intake_reason === DEMO_REASON;
  const diagnosis = p.diagnosis?.trim();
  const reason = p.intake_reason?.trim();
  const owner = p.assigned_therapist_id ? staffById.get(p.assigned_therapist_id) : undefined;
  return {
    id: p.id,
    name: p.full_name,
    subtitle: practice ? null : diagnosis || (reason ? `Motivo: ${reason}` : null),
    practice,
    phone: p.phone ? displayPhone(p.phone) : null,
    phoneHref: p.phone ? telHref(p.phone) : null,
    email: p.email,
    therapist: !p.assigned_therapist_id
      ? "Sin asignar"
      : owner
        ? owner.active
          ? owner.full_name
          : `${owner.full_name} (fuera del equipo)`
        : "—",
    firstVisit: formatClinicDate(p.first_visit_at),
    lastVisit: formatClinicDate(p.last_visit_at),
    dischargedOn: p.status === "discharged" ? formatClinicDate(p.discharged_at) : null,
    dischargeReason: p.status === "discharged" ? p.discharge_reason : null,
  };
}

export function buildListView(input: {
  patients: ListPatient[];
  staff: ListStaff[];
  viewer: Viewer;
  params: ListParams;
  truncated: boolean;
}): ListView {
  const { staff, viewer, params } = input;
  const staffById = new Map(staff.map((s) => [s.id, s]));

  // Another therapist's practice patient is not part of this viewer's clinic list at all.
  const visible = input.patients.filter((p) => !hiddenFrom(p, viewer.id));
  const status = params.discharged ? "discharged" : "active";
  const shown = visible
    .filter((p) => p.status === status)
    .filter((p) =>
      params.therapist === ALL
        ? true
        : params.therapist === NONE
          ? p.assigned_therapist_id === null
          : p.assigned_therapist_id === params.therapist,
    )
    .filter((p) => matches(p, params.q))
    .sort(compareRows);

  let empty: EmptyState | null = null;
  if (visible.length === 0) empty = { kind: "clinic" };
  else if (shown.length === 0) {
    const clearHref = listHref({ q: "", therapist: ALL, discharged: params.discharged }, viewer);
    if (params.q) empty = { kind: "match", q: params.q, clearHref };
    else if (params.therapist === viewer.id) {
      empty = { kind: "mine", discharged: params.discharged, allHref: clearHref };
    } else if (params.therapist === ALL) {
      empty = params.discharged
        ? { kind: "discharged" }
        : { kind: "no-active", dischargedHref: listHref({ q: "", therapist: ALL, discharged: true }, viewer) };
    } else empty = { kind: "match", q: "", clearHref };
  }

  return {
    rows: shown.map((p) => toRow(p, staffById)),
    count: shown.length,
    params,
    therapistOptions: therapistOptions(staff, viewer, params),
    tabs: statusTabs(params, viewer),
    empty,
    truncated: input.truncated,
  };
}

/** The therapist filter: everyone, "Tú" first for a therapist, active therapists, unassigned. */
export function therapistOptions(staff: ListStaff[], viewer: Viewer, params: ListParams): TherapistOption[] {
  const therapists = staff
    .filter((s) => s.active && s.role === "therapist" && s.id !== viewer.id)
    .sort((a, b) => byName(a.full_name, b.full_name));
  const me = staff.find((s) => s.id === viewer.id && s.role === "therapist");
  return [
    { value: URL_ALL, label: "Todo el equipo", selected: params.therapist === ALL },
    ...(me ? [{ value: me.id, label: `Tú (${me.full_name})`, selected: params.therapist === me.id }] : []),
    ...therapists.map((s) => ({ value: s.id, label: s.full_name, selected: params.therapist === s.id })),
    { value: URL_NONE, label: "Sin asignar", selected: params.therapist === NONE },
  ];
}

/** Activos / Dados de baja, each keeping the search and the therapist filter. */
export function statusTabs(params: ListParams, viewer: Viewer): ListView["tabs"] {
  return {
    active: { href: listHref({ ...params, discharged: false }, viewer), current: !params.discharged },
    discharged: { href: listHref({ ...params, discharged: true }, viewer), current: params.discharged },
  };
}
