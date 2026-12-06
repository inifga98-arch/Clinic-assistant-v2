// Pendientes (onboarding screen 3), pure: what each active patient is missing, the address, the
// counts, and the bulk actions' plans and result texts. No runtime "@/" imports and no
// "server-only", so scripts/check-crm.mts can test it.
// Design: docs/superpowers/specs/2026-12-05-crm-pendientes-design.md

import { displayPhone } from "../../../lib/agents/therapist/intake-logic";
import { DEMO_REASON } from "../../../lib/agents/therapist/onboarding-format";
import type { WelcomeTemplateResult } from "../../../lib/agents/patient/welcome";
import { matches, type ListStaff, type RawParams } from "./patient-list";

export const PENDING_PATH = "/pacientes/pendientes";
/** Rows read per view, as the patient list; above it the page shows a notice. */
export const PENDING_LIMIT = 1000;
/** Welcomes per click: each is a Twilio call inside one server action. */
export const WELCOME_MAX = 50;
/** A patient welcomed this recently is not sent the welcome again (they may have said no). */
export const WELCOME_RESEND_DAYS = 30;
const MAX_QUERY = 100;

/**
 * One read as the logged-in user (RLS: their clinic). The embedded counts are filtered to
 * confirmed rows by the query (`sessions.status = confirmed`, same for evaluations), so no clinical
 * content is read.
 */
export const PENDING_COLUMNS =
  "id, full_name, phone, intake_reason, assigned_therapist_id, status, last_visit_at, consent_at, sessions(count), initial_evaluations(count)";

export type PendingPatient = {
  id: string;
  full_name: string;
  phone: string | null;
  intake_reason: string | null;
  assigned_therapist_id: string | null;
  status: "active" | "discharged";
  last_visit_at: string | null;
  consent_at: string | null;
  sessions: { count: number }[] | null;
  initial_evaluations: { count: number }[] | null;
};

export type PendingItem = "therapist" | "phone" | "consent" | "evaluation" | "note";

/** The five items, in column order: label, the word in "Falta: …" and the address value. */
export const PENDING_ITEMS: { key: PendingItem; label: string; missing: string; url: string }[] = [
  { key: "therapist", label: "Terapeuta", missing: "terapeuta", url: "terapeuta" },
  { key: "phone", label: "Teléfono", missing: "teléfono", url: "telefono" },
  { key: "consent", label: "Aviso", missing: "aviso de privacidad", url: "aviso" },
  { key: "evaluation", label: "Valoración", missing: "valoración", url: "valoracion" },
  { key: "note", label: "Nota", missing: "nota", url: "nota" },
];

/** "all", "none" (unassigned) or a therapist id, as in the patient list. */
export type PendingParams = { q: string; therapist: string; missing: PendingItem | null; all: boolean };

const ALL = "all";
const NONE = "none";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const count = (rows: { count: number }[] | null) => rows?.[0]?.count ?? 0;
const byName = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" });
const n = (x: number) => x.toLocaleString("es-MX");
const isPractice = (p: Pick<PendingPatient, "intake_reason">) => p.intake_reason === DEMO_REASON;

// ---------------------------------------------------------------- the address

/** `?q=&terapeuta=todos|sin|<id>&falta=<item>&ver=todos`; anything unknown falls back to everyone. */
export function pendingParams(raw: RawParams, activeTherapistIds: string[]): PendingParams {
  const t = first(raw.terapeuta);
  const item = PENDING_ITEMS.find((i) => i.url === first(raw.falta));
  return {
    q: first(raw.q).trim().slice(0, MAX_QUERY),
    therapist: t === "sin" ? NONE : activeTherapistIds.includes(t) ? t : ALL,
    missing: item?.key ?? null,
    all: first(raw.ver) === "todos",
  };
}

export function pendingHref(params: PendingParams): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.therapist !== ALL) sp.set("terapeuta", params.therapist === NONE ? "sin" : params.therapist);
  const item = PENDING_ITEMS.find((i) => i.key === params.missing);
  if (item) sp.set("falta", item.url);
  if (params.all) sp.set("ver", "todos");
  const s = sp.toString();
  return s ? `${PENDING_PATH}?${s}` : PENDING_PATH;
}

// ---------------------------------------------------------------- what is missing

/** The items this patient is missing, in column order (onboarding spec, "Pendientes definitions"). */
export function missingItems(p: PendingPatient, staffById: Map<string, ListStaff>): PendingItem[] {
  const owner = p.assigned_therapist_id ? staffById.get(p.assigned_therapist_id) : undefined;
  const done: Record<PendingItem, boolean> = {
    therapist: !!owner && owner.active && owner.role === "therapist",
    phone: !!p.phone,
    consent: !!p.consent_at,
    evaluation: count(p.initial_evaluations) > 0,
    note: count(p.sessions) > 0,
  };
  return PENDING_ITEMS.map((i) => i.key).filter((k) => !done[k]);
}

// ---------------------------------------------------------------- the view

export type PendingRow = {
  id: string;
  name: string;
  href: string;
  therapist: string;
  /** The therapist id the page showed: the compare-and-set value for "Reasignar". */
  expected: string | null;
  phone: string | null;
  done: Record<PendingItem, boolean>;
  missingText: string;
  /** No privacy notice yet and a phone to send it to. */
  canWelcome: boolean;
};

export type PendingFilter = { key: PendingItem; label: string; count: number; current: boolean; href: string };

export type PendingEmpty = { kind: "no-patients" } | { kind: "all-done"; allHref: string } | { kind: "no-match"; clearHref: string };

export type PendingView = {
  rows: PendingRow[];
  counts: Record<PendingItem, number>;
  filters: PendingFilter[];
  /** The address without the item filter ("Todos"). */
  clearHref: string;
  /** "Ver todos los activos" / "Solo con pendientes". */
  toggleHref: string;
  withPending: number;
  totalActive: number;
  /** "8 con pendientes de 9 activos", "1 sin aviso de privacidad de 4 activos", "9 activos · 8 con pendientes". */
  countText: string;
  params: PendingParams;
  empty: PendingEmpty | null;
  truncated: boolean;
};

function therapistLabel(id: string | null, staffById: Map<string, ListStaff>): string {
  if (!id) return "Sin asignar";
  const owner = staffById.get(id);
  if (!owner) return "—";
  return owner.active && owner.role === "therapist" ? owner.full_name : `${owner.full_name} (fuera del equipo)`;
}

export function buildPendingView(input: { patients: PendingPatient[]; staff: ListStaff[]; params: PendingParams; truncated: boolean }): PendingView {
  const { params } = input;
  const staffById = new Map(input.staff.map((s) => [s.id, s]));

  // Practice patients are each therapist's own demo: never pending, never reassigned or welcomed.
  const active = input.patients.filter((p) => p.status === "active" && !isPractice(p));
  const scoped = active
    .filter((p) =>
      params.therapist === ALL ? true : params.therapist === NONE ? p.assigned_therapist_id === null : p.assigned_therapist_id === params.therapist,
    )
    .filter((p) => matches(p, params.q))
    .map((p) => ({ p, missing: missingItems(p, staffById) }));

  const counts = Object.fromEntries(PENDING_ITEMS.map((i) => [i.key, 0])) as Record<PendingItem, number>;
  for (const { missing } of scoped) for (const m of missing) counts[m]++;

  const lastVisit = (p: PendingPatient) => (p.last_visit_at ? Date.parse(p.last_visit_at) : -Infinity);
  const shown = scoped
    .filter(({ missing }) => (params.missing ? missing.includes(params.missing) : params.all || missing.length > 0))
    .sort((a, b) => b.missing.length - a.missing.length || lastVisit(b.p) - lastVisit(a.p) || byName(a.p.full_name, b.p.full_name));

  const rows: PendingRow[] = shown.map(({ p, missing }) => ({
    id: p.id,
    name: p.full_name,
    href: `/pacientes/${p.id}`,
    therapist: therapistLabel(p.assigned_therapist_id, staffById),
    expected: p.assigned_therapist_id,
    phone: p.phone ? displayPhone(p.phone) : null,
    done: Object.fromEntries(PENDING_ITEMS.map((i) => [i.key, !missing.includes(i.key)])) as Record<PendingItem, boolean>,
    missingText: missing.length
      ? `Falta: ${missing.map((m) => PENDING_ITEMS.find((i) => i.key === m)!.missing).join(", ")}`
      : "✓ Completo",
    canWelcome: !p.consent_at && !!p.phone,
  }));

  const withPending = scoped.filter(({ missing }) => missing.length > 0).length;
  let empty: PendingEmpty | null = null;
  if (active.length === 0) empty = { kind: "no-patients" };
  else if (rows.length === 0) {
    const filtered = !!params.q || params.therapist !== ALL || !!params.missing;
    empty = filtered
      ? { kind: "no-match", clearHref: pendingHref({ q: "", therapist: ALL, missing: null, all: params.all }) }
      : { kind: "all-done", allHref: pendingHref({ ...params, all: true }) };
  }

  return {
    rows,
    counts,
    filters: PENDING_ITEMS.map((i) => ({
      key: i.key,
      label: `Sin ${i.missing}`,
      count: counts[i.key],
      current: params.missing === i.key,
      href: pendingHref({ ...params, missing: i.key }),
    })),
    clearHref: pendingHref({ ...params, missing: null }),
    toggleHref: pendingHref({ ...params, missing: null, all: !params.all }),
    withPending,
    totalActive: scoped.length,
    countText: params.missing
      ? `${n(rows.length)} sin ${PENDING_ITEMS.find((i) => i.key === params.missing)!.missing} de ${n(scoped.length)} activos`
      : params.all
        ? `${n(scoped.length)} activos · ${n(withPending)} con pendientes`
        : `${n(withPending)} con pendientes de ${n(scoped.length)} activos`,
    params,
    empty,
    truncated: input.truncated,
  };
}

// ---------------------------------------------------------------- Reasignar

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Selected = { id: string; expected: string | null };

/**
 * The form sends each selected patient as "patientId:therapistId" (empty therapist = unassigned),
 * the therapist being the one the page showed. Anything malformed refuses the whole selection.
 */
export function parseSelection(raw: unknown[]): Selected[] | null {
  if (raw.length === 0 || raw.length > PENDING_LIMIT) return null;
  const seen = new Map<string, Selected>();
  for (const entry of raw) {
    if (typeof entry !== "string") return null;
    const [id, expected, ...rest] = entry.split(":");
    if (rest.length || !UUID.test(id ?? "") || (expected !== "" && !UUID.test(expected ?? ""))) return null;
    if (!seen.has(id)) seen.set(id, { id, expected: expected || null });
  }
  return [...seen.values()];
}

export type ReassignPlan = { ok: true; groups: { expected: string | null; ids: string[] }[]; already: number } | { ok: false; error: string };

/** One compare-and-set update per therapist the rows had; rows already with the receiver are left alone. */
export function reassignPlan(selection: Selected[], receiverId: string, activeTherapistIds: string[]): ReassignPlan {
  if (!activeTherapistIds.includes(receiverId)) return { ok: false, error: "Elige a un terapeuta activo." };
  const groups: { expected: string | null; ids: string[] }[] = [];
  let already = 0;
  for (const s of selection) {
    if (s.expected === receiverId) {
      already++;
      continue;
    }
    const group = groups.find((g) => g.expected === s.expected);
    if (group) group.ids.push(s.id);
    else groups.push({ expected: s.expected, ids: [s.id] });
  }
  return { ok: true, groups, already };
}

const patients = (n: number) => (n === 1 ? "1 paciente" : `${n.toLocaleString("es-MX")} pacientes`);

export function reassignButton(selected: number, receiver: string): string {
  return `Pasar ${patients(selected)} a ${receiver}`;
}

/**
 * The result of "Reasignar". A success clears the selection; when nothing could move because the
 * rows changed meanwhile, it is not one, and the selection stays (with the fresh therapists).
 */
export function reassignText(r: { receiver: string; selected: number; moved: number; already: number }): { ok: boolean; title: string; note: string | null } {
  const changed = r.selected - r.moved - r.already;
  if (r.moved === 0 && changed === 0) {
    return { ok: true, title: r.already === 1 ? `✅ Ya era de ${r.receiver}.` : `✅ Los ${n(r.already)} ya eran de ${r.receiver}.`, note: null };
  }
  const title = r.moved === 0 ? "No se pasó ningún paciente." : `✅ ${patients(r.moved)} ${r.moved === 1 ? "pasó" : "pasaron"} a ${r.receiver}.`;
  const notes = [
    r.already > 0 ? `${r.already} ya ${r.already === 1 ? "era" : "eran"} de ${r.receiver}.` : null,
    changed > 0 ? `${changed} ya ${changed === 1 ? "había" : "habían"} cambiado de terapeuta: revisa la lista.` : null,
  ].filter(Boolean);
  return { ok: r.moved > 0, title, note: notes.length ? notes.join(" ") : null };
}

// ---------------------------------------------------------------- Enviar bienvenida

export type WelcomeOutcome = WelcomeTemplateResult | "already_sent" | "error";

/** Phones that were sent this welcome template (outbound `messages` are logged as "[template <sid>] …"). */
export function recentlyWelcomed(sent: { phone: string; body: string | null }[], templateSid: string): Set<string> {
  return new Set(sent.filter((m) => m.body?.startsWith(`[template ${templateSid}]`)).map((m) => m.phone));
}

export function welcomeButton(n: number): string {
  return n > 0 ? `Enviar bienvenida a ${n.toLocaleString("es-MX")}` : "Enviar bienvenida";
}

/** What happened to each patient, counted: "✅ Enviada a 11. 1 ya había aceptado el aviso." */
export function welcomeSummary(outcomes: WelcomeOutcome[]): string {
  if (outcomes.includes("no_template")) return "Falta aprobar la plantilla de bienvenida.";
  const n = (pred: (o: WelcomeOutcome) => boolean) => outcomes.filter(pred).length;
  const sent = n((o) => o === "sent");
  const consented = n((o) => o === "already_consented");
  const recent = n((o) => o === "already_sent");
  const noPhone = n((o) => o === "no_phone");
  const inactive = n((o) => o === "discharged" || o === "not_found");
  const failed = n((o) => o === "error");
  return [
    sent > 0 ? `✅ Enviada a ${sent}.` : null,
    recent > 0 ? `${recent} ya la ${recent === 1 ? "recibió" : "recibieron"} en los últimos ${WELCOME_RESEND_DAYS} días.` : null,
    consented > 0 ? `${consented} ya ${consented === 1 ? "había" : "habían"} aceptado el aviso.` : null,
    noPhone > 0 ? `${noPhone} sin teléfono.` : null,
    inactive > 0 ? `${inactive} ya no ${inactive === 1 ? "está activo" : "están activos"}.` : null,
    failed > 0 ? `No se pudo enviar a ${failed}: intenta más tarde.` : null,
  ]
    .filter(Boolean)
    .join(" ");
}
