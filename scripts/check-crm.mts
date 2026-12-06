// CRM patient list pure-logic checks (no network, no DB). Run: npm run check
import {
  buildListView,
  formatClinicDate,
  listHref,
  matches,
  normalize,
  parseListParams,
  type ListPatient,
  type ListStaff,
  type Viewer,
} from "../app/(crm)/_lib/patient-list.ts";
import { confirmTarget, escapeLike, loginEmail, proxyRedirects, quietLinkError } from "../app/(crm)/_lib/login-logic.ts";
import { DEMO_REASON } from "../lib/agents/therapist/onboarding-format.ts";
import {
  canChangeOwnEmail,
  canChangeRole,
  canDeactivate,
  canRemoveAdmin,
  duplicateError,
  deactivatedText,
  passedText,
  listoView,
  receiverOptions,
  roleLabel,
  staffRowsView,
  validateStaffInput,
  type StaffMember,
} from "../app/(crm)/_lib/staff-logic.ts";
import {
  cellText,
  checkRows,
  decodeCsv,
  importPhone,
  fileKind,
  importButtonText,
  importCounts,
  mapHeaders,
  matchTherapist,
  parseCsv,
  parseDate,
  parseSex,
  resultSummary,
  slimTable,
  tableError,
  TEMPLATE_HEADER,
  toTable,
  visitTimestamp,
  zipUncompressedSize,
} from "../app/(crm)/_lib/import-logic.ts";
import { ageOn, buildTimeline, capExerciseLogs, evaluationView, formatClinicDateTime, headerView, PATIENT_PAGE_CAP } from "../app/(crm)/_lib/patient-page.ts";
import { buildPrintRecord, printRange, rangeBounds } from "../app/(crm)/_lib/print-record.ts";
import { painChart, painSeries, planView } from "../app/(crm)/_lib/patient-trends.ts";
import { addendumText, canAddAddendum, sameAddendum, ADDENDUM_MAX } from "../app/(crm)/_lib/addendum-logic.ts";
import {
  buildPendingView,
  missingItems,
  parseSelection,
  pendingHref,
  pendingParams,
  reassignButton,
  reassignPlan,
  reassignText,
  recentlyWelcomed,
  WELCOME_RESEND_DAYS,
  welcomeButton,
  welcomeSummary,
  WELCOME_MAX,
  type PendingPatient,
} from "../app/(crm)/_lib/pending-logic.ts";
import { askHistory, askQuestion, canAsk, crmText, handoffFor, isUuid, richLines, ASK_MAX } from "../app/(crm)/_lib/brief-logic.ts";
import { AI_FAILED, NOTHING_CONFIRMED } from "../lib/agents/therapist/handoff-format.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}

// ---------------------------------------------------------------- fixtures (synthetic)
const ANA = "11111111-1111-4111-8111-111111111111"; // therapist (viewer)
const LUIS = "22222222-2222-4222-8222-222222222222"; // therapist
const OLD = "33333333-3333-4333-8333-333333333333"; // deactivated therapist
const COORD = "44444444-4444-4444-8444-444444444444"; // coordinator

const staff: ListStaff[] = [
  { id: ANA, full_name: "Ana Torres", role: "therapist", active: true },
  { id: LUIS, full_name: "Luis Báez", role: "therapist", active: true },
  { id: OLD, full_name: "Olga Vieja", role: "therapist", active: false },
  { id: COORD, full_name: "Carla Recepción", role: "coordinator", active: true },
];
const anaViewer: Viewer = { id: ANA, role: "therapist" };
const coordViewer: Viewer = { id: COORD, role: "coordinator" };
const luisViewer: Viewer = { id: LUIS, role: "therapist" };
const activeTherapistIds = [ANA, LUIS];

function patient(over: Partial<ListPatient> & { id: string; full_name: string }): ListPatient {
  return {
    phone: null,
    email: null,
    diagnosis: null,
    intake_reason: null,
    assigned_therapist_id: null,
    status: "active",
    first_visit_at: null,
    last_visit_at: null,
    discharged_at: null,
    discharge_reason: null,
    ...over,
  };
}

const patients: ListPatient[] = [
  patient({ id: "p1", full_name: "Lucía Prueba Uno", phone: "+5215500001001", assigned_therapist_id: ANA, diagnosis: "Esguince de tobillo", first_visit_at: "2026-11-12T16:00:00Z", last_visit_at: "2026-11-28T16:00:00Z" }),
  patient({ id: "p2", full_name: "Laura Méndez Ruiz", phone: "+5215500009102", assigned_therapist_id: LUIS, intake_reason: "rodilla derecha", last_visit_at: "2026-12-02T18:00:00Z" }),
  patient({ id: "p3", full_name: "Mateo Ensayo Ruiz", assigned_therapist_id: ANA, status: "discharged", discharged_at: "2026-11-30T20:00:00Z", discharge_reason: "Cumplió objetivos", last_visit_at: "2026-11-29T16:00:00Z" }),
  patient({ id: "p4", full_name: "Beto Nunca Visto", assigned_therapist_id: null }),
  patient({ id: "p5", full_name: "Demo Práctica AT", intake_reason: DEMO_REASON, assigned_therapist_id: ANA, last_visit_at: "2026-11-01T16:00:00Z" }),
  patient({ id: "p6", full_name: "Demo Práctica LB", intake_reason: DEMO_REASON, assigned_therapist_id: LUIS }),
  patient({ id: "p7", full_name: "Ángel Huérfano", assigned_therapist_id: OLD, email: "angel@example.com", last_visit_at: "2026-10-01T16:00:00Z" }),
  patient({ id: "p8", full_name: "Zoe Empate", assigned_therapist_id: LUIS, last_visit_at: "2026-12-02T18:00:00Z" }),
];

// ---------------------------------------------------------------- normalize and match
eq(normalize("  Lucía   PRUEBA "), "lucia prueba", "normalize: accents, case, spaces");
eq(normalize("Ñandú"), "nandu", "normalize: ñ and ú");
const lucia = patients[0];
eq(matches(lucia, "lucia"), true, "search ignores accents: lucia finds Lucía");
eq(matches(lucia, "LUCÍA uno"), true, "search: several words, any case");
eq(matches(lucia, "uno lucia"), true, "search: word order does not matter");
eq(matches(lucia, "lucia dos"), false, "search: every word must match");
eq(matches(lucia, ""), true, "search: empty query matches all");
eq(matches(lucia, "1001"), true, "search: phone digits");
eq(matches(lucia, "55 0000 1001"), true, "search: phone typed with spaces");
eq(matches(lucia, "+52 55 0000 1001"), true, "search: phone with +52 and without WhatsApp's 1");
eq(matches(lucia, "5215500001001"), true, "search: phone as stored");
eq(matches(lucia, "9999"), false, "search: other digits do not match");
eq(matches(patients[3], "1001"), false, "search: digits never match a patient without a phone");
eq(matches(lucia, "+52 55 0000"), true, "search: partial phone with +52 finds a number stored with WhatsApp's 1");
eq(matches(lucia, "+521 55 0000"), true, "search: partial phone with +521");
eq(matches(lucia, "+52 1 55 0000"), true, "search: partial phone with +52 1");
eq(matches(lucia, "+52 99"), false, "search: +52 with other digits");
eq(matches({ full_name: "Iñigo Fernández", phone: null }, "iñigo"), true, "search: ñ typed");
eq(matches({ full_name: "Iñigo Fernández", phone: null }, "inigo fernandez"), true, "search: ñ and á typed without accents");

// ---------------------------------------------------------------- address parsing
eq(parseListParams({}, anaViewer, activeTherapistIds), { q: "", therapist: ANA, discharged: false }, "therapist starts on their own patients");
eq(parseListParams({}, coordViewer, activeTherapistIds), { q: "", therapist: "all", discharged: false }, "coordinator starts on all patients");
eq(parseListParams({ terapeuta: "todos" }, anaViewer, activeTherapistIds).therapist, "all", "terapeuta=todos");
eq(parseListParams({ terapeuta: "sin" }, anaViewer, activeTherapistIds).therapist, "none", "terapeuta=sin");
eq(parseListParams({ terapeuta: LUIS }, anaViewer, activeTherapistIds).therapist, LUIS, "terapeuta=<id of an active therapist>");
eq(parseListParams({ terapeuta: OLD }, anaViewer, activeTherapistIds).therapist, ANA, "a deactivated therapist's id falls back to the default");
eq(parseListParams({ terapeuta: COORD }, anaViewer, activeTherapistIds).therapist, ANA, "a coordinator's id is not a therapist filter: default");
eq(parseListParams({ terapeuta: "x' or 1=1" }, coordViewer, activeTherapistIds).therapist, "all", "unknown value falls back to the default");
eq(parseListParams({ estado: "baja" }, anaViewer, activeTherapistIds).discharged, true, "estado=baja");
eq(parseListParams({ estado: "otra" }, anaViewer, activeTherapistIds).discharged, false, "unknown estado: active");
eq(parseListParams({ q: "  ana  " }, anaViewer, activeTherapistIds).q, "ana", "q is trimmed");
eq(parseListParams({ q: ["ana", "luis"] }, anaViewer, activeTherapistIds).q, "ana", "repeated q: the first one");
eq(parseListParams({ q: "x".repeat(300) }, anaViewer, activeTherapistIds).q.length, 100, "q is clipped to 100 characters");

// ---------------------------------------------------------------- links keep the other filters, defaults omitted
eq(listHref({ q: "", therapist: ANA, discharged: false }, anaViewer), "/pacientes", "default view: plain address");
eq(listHref({ q: "", therapist: "all", discharged: false }, coordViewer), "/pacientes", "coordinator default: plain address");
eq(listHref({ q: "", therapist: "all", discharged: false }, anaViewer), "/pacientes?terapeuta=todos", "therapist looking at all");
eq(listHref({ q: "lucía m", therapist: "none", discharged: true }, coordViewer), "/pacientes?q=luc%C3%ADa+m&terapeuta=sin&estado=baja", "all three, encoded");

// ---------------------------------------------------------------- dates in clinic time
eq(formatClinicDate("2026-11-28T16:00:00Z"), "28 nov 2026", "date: day, short Spanish month, year");
eq(formatClinicDate("2026-12-03T03:00:00Z"), "2 dic 2026", "date: 3 Dec 03:00 UTC is still 2 Dec in Mexico City");
eq(formatClinicDate("2026-01-05T12:00:00Z"), "5 ene 2026", "date: January is 'ene'");
eq(formatClinicDate(null), "—", "date: missing shows a dash");

// ---------------------------------------------------------------- the view
const view = (viewer: Viewer, raw: Record<string, string> = {}, list = patients) =>
  buildListView({ patients: list, staff, viewer, params: parseListParams(raw, viewer, activeTherapistIds), truncated: false });
const names = (v: ReturnType<typeof view>) => v.rows.map((r) => r.name);

eq(names(view(anaViewer)), ["Lucía Prueba Uno", "Demo Práctica AT"], "therapist default: own active patients, own practice patient included");
eq(names(view(anaViewer, { terapeuta: "todos" })), ["Laura Méndez Ruiz", "Zoe Empate", "Lucía Prueba Uno", "Demo Práctica AT", "Ángel Huérfano", "Beto Nunca Visto"],
  "all: last visit newest first, ties by name, never seen last, another therapist's practice patient hidden");
eq(names(view(coordViewer)), ["Laura Méndez Ruiz", "Zoe Empate", "Lucía Prueba Uno", "Ángel Huérfano", "Beto Nunca Visto"], "coordinator: all patients, no practice patients");
eq(names(view(coordViewer, { terapeuta: "sin" })), ["Beto Nunca Visto"], "Sin asignar");
eq(names(view(coordViewer, { terapeuta: LUIS })), ["Laura Méndez Ruiz", "Zoe Empate"], "one therapist, practice patient still hidden");
eq(names(view(anaViewer, { estado: "baja" })), ["Mateo Ensayo Ruiz"], "Dados de baja");
eq(names(view(coordViewer, { q: "ruiz" })), ["Laura Méndez Ruiz"], "search applies within the active tab");
eq(view(coordViewer).count, 5, "count of patients shown");

const rowOf = (v: ReturnType<typeof view>, name: string) => v.rows.find((r) => r.name === name)!;
const all = view(anaViewer, { terapeuta: "todos" });
const luciaRow = rowOf(all, "Lucía Prueba Uno");
eq(luciaRow.subtitle, "Esguince de tobillo", "subtitle: the diagnosis");
eq(rowOf(all, "Laura Méndez Ruiz").subtitle, "Motivo: rodilla derecha", "subtitle: the intake reason when there is no diagnosis");
eq(rowOf(all, "Beto Nunca Visto").subtitle, null, "subtitle: none");
eq(rowOf(all, "Demo Práctica AT").subtitle, null, "practice patient: no 'Motivo: Paciente de práctica'");
eq(rowOf(all, "Demo Práctica AT").practice, true, "practice patient: labelled");
eq(luciaRow.practice, false, "real patient: no label");
eq(luciaRow.phone, "+52 55 0000 1001", "phone shown with displayPhone");
eq(luciaRow.phoneHref, "tel:+525500001001", "tap to call without WhatsApp's 1");
eq(rowOf(all, "Beto Nunca Visto").phone, null, "no phone");
eq(luciaRow.therapist, "Ana Torres", "therapist name");
eq(rowOf(all, "Beto Nunca Visto").therapist, "Sin asignar", "unassigned");
eq(rowOf(all, "Ángel Huérfano").therapist, "Olga Vieja (fuera del equipo)", "deactivated therapist still named, marked (no gendered word)");
eq(rowOf(all, "Ángel Huérfano").email, "angel@example.com", "email");
eq([luciaRow.firstVisit, luciaRow.lastVisit], ["12 nov 2026", "28 nov 2026"], "visit dates");
const mateo = rowOf(view(anaViewer, { estado: "baja" }), "Mateo Ensayo Ruiz");
eq([mateo.dischargedOn, mateo.dischargeReason], ["30 nov 2026", "Cumplió objetivos"], "discharge date and reason");
eq(luciaRow.dischargedOn, null, "active patient: no discharge date");

// therapist filter options
eq(view(anaViewer).therapistOptions, [
  { value: "todos", label: "Todo el equipo", selected: false },
  { value: ANA, label: "Tú (Ana Torres)", selected: true },
  { value: LUIS, label: "Luis Báez", selected: false },
  { value: "sin", label: "Sin asignar", selected: false },
], "options for a therapist: Todos, Tú first, active therapists, Sin asignar");
eq(view(coordViewer).therapistOptions.map((o) => o.label), ["Todo el equipo", "Ana Torres", "Luis Báez", "Sin asignar"], "options for a coordinator: no coordinators, no deactivated");
eq(view(coordViewer).therapistOptions[0].selected, true, "coordinator: Todos selected");

// tabs
eq(view(anaViewer, { terapeuta: "todos", q: "ana" }).tabs, {
  active: { href: "/pacientes?q=ana&terapeuta=todos", current: true },
  discharged: { href: "/pacientes?q=ana&terapeuta=todos&estado=baja", current: false },
}, "tabs keep search and filter");

// empty states
eq(view(coordViewer, {}, []).empty, { kind: "clinic" }, "empty: no patients in the clinic");
eq(view(coordViewer, {}, [patients[5]]).empty, { kind: "clinic" }, "empty: only someone else's practice patient counts as none");
eq(view(anaViewer, {}, [patients[1]]).empty, { kind: "mine", discharged: false, allHref: "/pacientes?terapeuta=todos" }, "empty: therapist with no patients of their own");
eq(view(luisViewer, { estado: "baja" }).empty, { kind: "mine", discharged: true, allHref: "/pacientes?terapeuta=todos&estado=baja" }, "empty: therapist with none of their own discharged, 'Ver todos' keeps the tab");
eq(view(coordViewer, { estado: "baja" }, patients.filter((p) => p.status === "active")).empty, { kind: "discharged" }, "empty: no discharged patients visible");
eq(view(anaViewer, { q: "zzz" }).empty, { kind: "match", q: "zzz", clearHref: "/pacientes?terapeuta=todos" }, "empty: search matches nothing");
eq(view(coordViewer, { terapeuta: LUIS, estado: "baja" }).empty, { kind: "match", q: "", clearHref: "/pacientes?estado=baja" }, "empty: filter matches nothing, keep the tab");
eq(view(coordViewer, {}, [patients[2]]).empty, { kind: "no-active", dischargedHref: "/pacientes?estado=baja" }, "empty: no active patients but some discharged → link to Dados de baja, not a dead-end 'Quitar filtros'");
eq(view(coordViewer, {}, [patients[2], patients[5]]).empty, { kind: "no-active", dischargedHref: "/pacientes?estado=baja" }, "empty: only someone else's practice patient is active → still 'no active'");
eq(view(anaViewer).empty, null, "not empty");

// truncation is passed through
eq(buildListView({ patients, staff, viewer: coordViewer, params: parseListParams({}, coordViewer, activeTherapistIds), truncated: true }).truncated, true, "1,000-row notice flag");

// ---------------------------------------------------------------- login helpers
eq(loginEmail("  Ana@Clinica.MX "), "ana@clinica.mx", "login email: trimmed, lower case");
eq(loginEmail("ana"), null, "login email: no @");
eq(loginEmail("ana@clinica"), null, "login email: no domain dot");
eq(loginEmail("ana @clinica.mx"), null, "login email: space inside");
eq(loginEmail(null), null, "login email: missing");
eq(loginEmail(`${"a".repeat(250)}@x.mx`), null, "login email: too long");
eq(loginEmail("*@clinicabosques.mx"), null, "login email: '*' refused (PostgREST reads it as a wildcard)");
eq(loginEmail("*@*.*"), null, "login email: wildcard-only refused");
eq(loginEmail("ana%@x.mx"), null, "login email: '%' refused");
eq(loginEmail("ana.torres+bitacora@clinica-bosques.com.mx"), "ana.torres+bitacora@clinica-bosques.com.mx", "login email: dots, plus, hyphen, subdomains");
eq(loginEmail("o'neil@x.mx"), "o'neil@x.mx", "login email: apostrophe");
eq(escapeLike("ana_t%@x.mx"), "ana\\_t\\%@x.mx", "ilike: wildcards escaped ('ana_t@' must not match 'anaxt@')");
eq(quietLinkError({ status: 429, code: "over_email_send_rate_limit" }), true, "link error: rate limit looks like 'sent' (doesn't reveal staff)");
eq(quietLinkError({ status: 429 }), true, "link error: any 429");
eq(quietLinkError({ code: "over_request_rate_limit" }), true, "link error: request rate limit");
eq(quietLinkError({ status: 500, code: "unexpected_failure" }), false, "link error: a real failure is shown");
eq(proxyRedirects({ method: "GET", path: "/pacientes", loggedIn: false }), true, "proxy: logged-out GET of a CRM page → /login");
eq(proxyRedirects({ method: "HEAD", path: "/", loggedIn: false }), true, "proxy: HEAD too");
eq(proxyRedirects({ method: "POST", path: "/pacientes", loggedIn: false }), false, "proxy: never redirects a POST (server actions check the login themselves)");
eq(proxyRedirects({ method: "GET", path: "/pacientes", loggedIn: true }), false, "proxy: logged in");
eq(proxyRedirects({ method: "GET", path: "/login", loggedIn: false }), false, "proxy: /login is public");
eq(proxyRedirects({ method: "GET", path: "/auth/confirm", loggedIn: false }), false, "proxy: /auth/confirm is public");
eq(proxyRedirects({ method: "GET", path: "/sin-acceso", loggedIn: false }), false, "proxy: /sin-acceso is public");
eq(proxyRedirects({ method: "GET", path: "/loginx", loggedIn: false }), true, "proxy: a look-alike path is not public");
eq(confirmTarget({ code: "abc" }), { kind: "code", code: "abc" }, "link: PKCE code");
eq(confirmTarget({ token_hash: "h", type: "email" }), { kind: "token", tokenHash: "h", type: "email" }, "link: token_hash, type email");
eq(confirmTarget({ token_hash: "h", type: "magiclink" }), { kind: "token", tokenHash: "h", type: "magiclink" }, "link: token_hash, type magiclink");
eq(confirmTarget({ token_hash: "h", type: "recovery" }), null, "link: other types refused");
eq(confirmTarget({ error: "access_denied", error_code: "otp_expired" }), null, "link: expired");
eq(confirmTarget({}), null, "link: nothing");

// ---------------------------------------------------------------- Equipo (staff screen)
const CLINIC = "c0000000-0000-4000-8000-000000000001";
const OTHER_CLINIC = "c0000000-0000-4000-8000-000000000002";
function member(over: Partial<StaffMember> & { id: string; full_name: string }): StaffMember {
  return { role: "therapist", active: true, is_admin: false, email: null, phone: null, license_no: null, ...over };
}
const team: StaffMember[] = [
  member({ id: ANA, full_name: "Ana Torres", is_admin: true, email: "ana@clinica.mx", phone: "+5215500001201", license_no: "1234567" }),
  member({ id: LUIS, full_name: "Luis Báez", email: "luis@clinica.mx", phone: "+5215500001202" }),
  member({ id: OLD, full_name: "Olga Vieja", active: false, phone: "+5215500001203" }),
  member({ id: COORD, full_name: "Carla Recepción", role: "coordinator", email: "carla@clinica.mx" }),
];

// validateStaffInput: what the form sends (strings; the checkbox is "on" or missing)
const okTherapist = validateStaffInput({ full_name: "  Persona   Prueba Equipo ", role: "therapist", email: " Persona@Clinica.MX ", phone: "55 0000 9801", license_no: " 1234 5678 ", is_admin: "on" });
eq(okTherapist, { ok: true, value: { full_name: "Persona Prueba Equipo", role: "therapist", email: "persona@clinica.mx", phone: "+5215500009801", license_no: "12345678", is_admin: true } }, "staff input: therapist trimmed, email lower case, phone +521, cédula digits, admin");
eq(validateStaffInput({ full_name: "Persona Prueba", role: "therapist", phone: "5500009801" }), { ok: true, value: { full_name: "Persona Prueba", role: "therapist", email: null, phone: "+5215500009801", license_no: null, is_admin: false } }, "staff input: a therapist may have no email (WhatsApp only) and no cédula");
eq(validateStaffInput({ full_name: "Persona Prueba", role: "coordinator", email: "c@clinica.mx", phone: "5500009801", license_no: "123456" }), { ok: true, value: { full_name: "Persona Prueba", role: "coordinator", email: "c@clinica.mx", phone: null, license_no: null, is_admin: false } }, "staff input: a coordinator never keeps a phone or cédula (a no-JS form still sends them)");
const bad = validateStaffInput({ full_name: "Persona", role: "therapist", email: "persona@", phone: "123", license_no: "12-ab" });
eq(bad.ok ? null : Object.keys(bad.errors).sort(), ["email", "full_name", "license_no", "phone"], "staff input: every bad field gets its own message");
eq(bad.ok ? null : bad.errors.full_name, "Escribe nombre y apellido.", "staff input: name needs two words");
eq(bad.ok ? null : bad.errors.phone, "Escribe su WhatsApp a 10 dígitos, por ejemplo 55 1234 5678.", "staff input: phone message with an example");
eq(bad.ok ? null : bad.errors.email, "Escribe un correo válido, por ejemplo nombre@clinica.com.", "staff input: email message with an example");
eq(bad.ok ? null : bad.errors.license_no, "La cédula son solo números, por ejemplo 12345678.", "staff input: cédula message");
const noPhone = validateStaffInput({ full_name: "Persona Prueba", role: "therapist", phone: "  " });
eq(noPhone.ok ? null : noPhone.errors.phone, "Escribe su WhatsApp a 10 dígitos, por ejemplo 55 1234 5678.", "staff input: a therapist needs a phone");
const coordNoEmail = validateStaffInput({ full_name: "Persona Prueba", role: "coordinator", email: "" });
eq(coordNoEmail.ok ? null : coordNoEmail.errors.email, "Coordinación entra solo al CRM: escribe su correo.", "staff input: a coordinator needs an email");
const adminNoEmail = validateStaffInput({ full_name: "Persona Prueba", role: "therapist", phone: "5500009801", is_admin: "on" });
eq(adminNoEmail.ok ? null : adminNoEmail.errors.is_admin, "Para administrar el equipo necesita correo: así entra al CRM.", "staff input: an admin needs an email");
const noRole = validateStaffInput({ full_name: "Persona Prueba", role: "admin", email: "c@clinica.mx" });
eq(noRole.ok ? null : noRole.errors.role, "Elige un rol.", "staff input: unknown role refused");
const longName = validateStaffInput({ full_name: `Persona ${"x".repeat(130)}`, role: "coordinator", email: "c@clinica.mx" });
eq(longName.ok ? null : longName.errors.full_name, "El nombre es muy largo (máximo 120 letras).", "staff input: name length");
const wildcard = validateStaffInput({ full_name: "Persona Prueba", role: "coordinator", email: "*@clinica.mx" });
eq(wildcard.ok, false, "staff input: the same strict email rule as /login");
eq(validateStaffInput({ full_name: "Persona Prueba", role: "therapist", phone: "+52 1 55 0000 9801", license_no: "" }).ok, true, "staff input: phone typed with +52 1");
const shortCedula = validateStaffInput({ full_name: "Persona Prueba", role: "therapist", phone: "5500009801", license_no: "1234" });
eq(shortCedula.ok, false, "staff input: a 4-digit cédula is a typo");

// admin rules
eq(canRemoveAdmin(team, ANA, LUIS), "Tiene que quedar al menos una persona que administre el equipo.", "admin: the last admin keeps it (defence: the action's viewer is always an admin, so the self rule usually answers first)");
eq(canChangeOwnEmail(team, ANA), "Eres la única persona que administra el equipo: con un correo mal escrito nadie podría entrar a Equipo. Primero da permiso a otra persona.", "own email: the only admin can't change it (a typo would lock the clinic out)");
eq(canChangeOwnEmail([...team.slice(0, 3), { ...team[3], is_admin: true }], ANA), null, "own email: fine with another admin");
eq(canRemoveAdmin([...team.slice(0, 3), { ...team[3], is_admin: true }], ANA, COORD), null, "admin: removing one of two admins is fine");
eq(canRemoveAdmin([...team.slice(0, 3), { ...team[3], is_admin: true }], ANA, ANA), "No puedes quitarte el permiso a ti. Pídeselo a otra persona que administre el equipo.", "admin: never your own (you'd lock yourself out mid-edit)");
eq(canRemoveAdmin([...team, member({ id: "x", full_name: "Xavi Fuera", active: false, is_admin: true })], ANA, LUIS), "Tiene que quedar al menos una persona que administre el equipo.", "admin: a deactivated admin doesn't count");
eq(canDeactivate(team, ANA, ANA), "No puedes desactivarte a ti. Pídeselo a otra persona que administre el equipo.", "deactivate: not yourself");
eq(canDeactivate(team, ANA, LUIS), "Tiene que quedar al menos una persona que administre el equipo.", "deactivate: not the last admin");
eq(canDeactivate(team, LUIS, ANA), null, "deactivate: someone else");
eq(canDeactivate(team, OLD, ANA), "Ya está fuera del equipo.", "deactivate: already out");
eq(canChangeRole("therapist", "coordinator", 3), "Tiene 3 pacientes activos y Coordinación no lleva pacientes. Primero pasa sus pacientes a otra persona.", "role: therapist with patients can't become a coordinator");
eq(canChangeRole("therapist", "coordinator", 1), "Tiene 1 paciente activo y Coordinación no lleva pacientes. Primero pasa su paciente a otra persona.", "role: singular");
eq(canChangeRole("therapist", "coordinator", 0), null, "role: therapist without patients → coordinator");
eq(canChangeRole("coordinator", "therapist", 0), null, "role: coordinator → therapist (the phone rule is the form's)");
eq(canChangeRole("therapist", "therapist", 9), null, "role: unchanged");

// who can receive patients
eq(receiverOptions(team, ANA), [{ id: LUIS, full_name: "Luis Báez" }], "receivers: active therapists other than the one leaving (no coordinators, no former staff)");
eq(receiverOptions([...team, member({ id: "z", full_name: "Álvaro Zeta" })], LUIS).map((r) => r.full_name), ["Álvaro Zeta", "Ana Torres"], "receivers: sorted by name, accents in place");

// duplicates: one number is one person, one email is one login, across clinics
eq(duplicateError({ field: "phone", owner: { kind: "staff", id: LUIS, full_name: "Luis Báez", clinic_id: CLINIC, active: true }, clinicId: CLINIC, selfId: null }), { message: "Ese número ya es de Luis Báez. Un número es una sola persona." }, "duplicate: phone of someone in the team");
eq(duplicateError({ field: "phone", owner: { kind: "staff", id: OLD, full_name: "Olga Vieja", clinic_id: CLINIC, active: false }, clinicId: CLINIC, selfId: null }), { message: "Ese número es de Olga Vieja (fuera del equipo). En vez de agregar otra vez, reactiva su cuenta.", reactivateId: OLD }, "duplicate: someone who left → reactivate (link)");
eq(duplicateError({ field: "phone", owner: { kind: "patient", id: "p1", full_name: "Lucía Prueba Uno", clinic_id: CLINIC, active: true }, clinicId: CLINIC, selfId: null }), { message: "Ese número ya es de Lucía Prueba Uno (paciente). Un número es una sola persona." }, "duplicate: a patient's phone");
eq(duplicateError({ field: "phone", owner: { kind: "patient", id: "p9", full_name: "Nombre Ajeno", clinic_id: OTHER_CLINIC, active: true }, clinicId: CLINIC, selfId: null }), { message: "Ese número ya está registrado en Bitácora con otra persona. Un número es una sola persona." }, "duplicate: another clinic's person is never named");
eq(duplicateError({ field: "email", owner: { kind: "staff", id: "s9", full_name: "Nombre Ajeno", clinic_id: OTHER_CLINIC, active: true }, clinicId: CLINIC, selfId: null }), { message: "Ese correo ya está registrado en Bitácora con otra persona." }, "duplicate: another clinic's email, no name");
eq(duplicateError({ field: "email", owner: { kind: "staff", id: LUIS, full_name: "Luis Báez", clinic_id: CLINIC, active: true }, clinicId: CLINIC, selfId: null }), { message: "Ese correo ya es de Luis Báez." }, "duplicate: email of someone in the team");
eq(duplicateError({ field: "phone", owner: { kind: "staff", id: LUIS, full_name: "Luis Báez", clinic_id: CLINIC, active: true }, clinicId: CLINIC, selfId: LUIS }), null, "duplicate: your own number when editing is not a duplicate");
eq(duplicateError({ field: "email", owner: { kind: "staff", id: OLD, full_name: "Olga Vieja", clinic_id: CLINIC, active: false }, clinicId: CLINIC, selfId: LUIS }), { message: "Ese correo es de Olga Vieja (fuera del equipo)." }, "duplicate: when editing, someone who left is named without a reactivate link");

// labels and the list
eq([roleLabel("therapist"), roleLabel("coordinator")], ["Terapeuta", "Coordinación"], "labels: no gendered words");
const rows = staffRowsView(team, { [ANA]: 12, [LUIS]: 0 }, COORD);
eq(rows.current.map((r) => r.name), ["Ana Torres", "Carla Recepción", "Luis Báez"], "list: in the team, sorted by name");
eq(rows.former.map((r) => r.name), ["Olga Vieja"], "list: people who left apart");
eq(rows.current[0], { id: ANA, name: "Ana Torres", role: "Terapeuta", badges: ["Admin"], phone: "+52 55 0000 1201", email: "ana@clinica.mx", license: "1234567", patients: 12, patientsHref: `/pacientes?terapeuta=${ANA}`, leftover: null, href: `/equipo/${ANA}` }, "list: a therapist row");
eq(rows.current[1].badges, ["Tú"], "list: the viewer is marked");
eq([rows.current[1].patients, rows.current[1].patientsHref, rows.current[1].phone], [null, null, null], "list: a coordinator has no patients column or phone");
eq([rows.current[2].patients, rows.current[2].patientsHref], [0, null], "list: zero patients is not a link");
eq(rows.former[0].patientsHref, null, "list: someone who left has no patients link");
eq(rows.former[0].leftover, null, "list: someone who left with no patients: nothing to flag");
const stuck = staffRowsView(team, { [ANA]: 12, [OLD]: 2, [COORD]: 1 }, ANA);
eq(stuck.former[0].leftover, "Aún tiene 2 pacientes activos", "list: someone who left with patients is flagged (a deactivation that failed halfway)");
eq([stuck.current[1].patients, stuck.current[1].leftover], [1, "Aún tiene 1 paciente activo"], "list: a coordinator with a patient (a registration racing a role change) is flagged");

// the Listo page
const listoT = listoView({ name: "Persona Prueba Equipo", role: "therapist", email: "persona@clinica.mx", phone: "+5215500009801", clinicNumber: "+14155238886", sandboxJoin: "east-people", demo: "Demo Práctica PPE", siteUrl: "https://clinic-assistant-v2.vercel.app" });
eq(listoT.message, [
  "Hola, Persona. Ya estás en Bitácora, el expediente de la clínica por WhatsApp.",
  "1. Guarda este número: +14155238886",
  "2. Mándale *join east-people* (solo la primera vez).",
  "3. Escríbele *hola*: te enseña cómo funciona, con un paciente de práctica, *Demo Práctica PPE*.",
  "También puedes ver a tus pacientes en https://clinic-assistant-v2.vercel.app/login con tu correo persona@clinica.mx.",
].join("\n"), "listo: therapist message, with the Sandbox line");
eq(listoT.whatsappHref, `https://wa.me/525500009801?text=${encodeURIComponent(listoT.message)}`, "listo: opens the admin's WhatsApp on that person's chat with the text ready");
eq(listoT.warnings, [], "listo: nothing missing");
const listoNoSandbox = listoView({ name: "Persona Prueba Equipo", role: "therapist", email: null, phone: "+5215500009801", clinicNumber: "+5215500000000", sandboxJoin: null, demo: "Demo Práctica PPE", siteUrl: "https://x.mx" });
eq(listoNoSandbox.message.split("\n"), [
  "Hola, Persona. Ya estás en Bitácora, el expediente de la clínica por WhatsApp.",
  "1. Guarda este número: +52 55 0000 0000",
  "2. Escríbele *hola*: te enseña cómo funciona, con un paciente de práctica, *Demo Práctica PPE*.",
], "listo: no Sandbox line when unset, no CRM line without email, Mexican number shown readable");
const listoNoDemo = listoView({ name: "Persona Prueba", role: "therapist", email: null, phone: "+5215500009801", clinicNumber: null, sandboxJoin: null, demo: null, demoFailed: true, siteUrl: "https://x.mx" });
eq(listoView({ name: "Persona Prueba", role: "therapist", email: null, phone: "+5215500009801", clinicNumber: "+14155238886", sandboxJoin: null, demo: null, siteUrl: "https://x.mx" }).warnings, [], "listo: no practice patient (already discharged) is not a failure");
eq(listoNoDemo.message.split("\n").slice(1), ["1. Guarda el número de Bitácora: (escríbelo aquí)", "2. Escríbele *hola*: te enseña cómo funciona."], "listo: no clinic number and no practice patient");
eq(listoNoDemo.warnings, ["Falta el número de WhatsApp de la clínica: escríbelo en el mensaje antes de mandarlo.", "No pudimos crear su paciente de práctica. Ya puede usar Bitácora; avisa al equipo de Bitácora para agregárselo."], "listo: says what's missing");
const listoC = listoView({ name: "Carla Prueba", role: "coordinator", email: "carla@clinica.mx", phone: null, clinicNumber: "+14155238886", sandboxJoin: "east-people", demo: null, siteUrl: "https://clinic-assistant-v2.vercel.app" });
eq(listoC.message, "Hola, Carla. Ya puedes entrar al CRM de Bitácora: abre https://clinic-assistant-v2.vercel.app/login y escribe tu correo, carla@clinica.mx. Te llega un enlace; ábrelo en el mismo navegador.", "listo: coordinator message (no WhatsApp, no Sandbox)");
eq([listoC.whatsappHref, listoC.warnings], [null, []], "listo: a coordinator has no WhatsApp link and no practice patient warning");
eq(deactivatedText("Ana Torres", "Luis Báez", 12), "Listo. Ana Torres ya no está en el equipo. Avísale a Luis Báez que ahora tiene 12 pacientes más.", "deactivated: who to tell");
eq(deactivatedText("Ana Torres", "Luis Báez", 1), "Listo. Ana Torres ya no está en el equipo. Avísale a Luis Báez que ahora tiene 1 paciente más.", "deactivated: singular");
eq(passedText("Luis Báez", 2), "Listo. Avísale a Luis Báez que ahora tiene 2 pacientes más.", "passed on: who to tell");
eq(passedText(null, 0), "Listo. No quedaban pacientes por pasar.", "passed on: nothing left (someone else finished it)");
eq(deactivatedText("Carla Recepción", null, 0), "Listo. Carla Recepción ya no está en el equipo.", "deactivated: nobody to tell");

// ---------------------------------------------------------------- Importar pacientes
const enc = (s: string) => new TextEncoder().encode(s);

// CSV: encodings, separators, quotes
eq(decodeCsv(new Uint8Array([0xef, 0xbb, 0xbf, ...enc("Nombre,Teléfono")])), "Nombre,Teléfono", "csv: UTF-8 with BOM (Excel's CSV UTF-8), BOM dropped");
eq(decodeCsv(enc("María Núñez")), "María Núñez", "csv: UTF-8 without BOM");
eq(decodeCsv(new Uint8Array([0x4d, 0x61, 0x72, 0xed, 0x61, 0x20, 0x4e, 0xfa, 0xf1, 0x65, 0x7a])), "María Núñez", "csv: Excel's plain CSV (Windows-1252) keeps accents");
eq(decodeCsv(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0xf1, 0x00])), "Añ", "csv: Excel's Unicode text (UTF-16)");
eq(parseCsv("Nombre,Teléfono\r\nAna Prueba,5500009701\r\n"), [["Nombre", "Teléfono"], ["Ana Prueba", "5500009701"]], "csv: comma, CRLF, trailing newline");
eq(parseCsv("Nombre;Teléfono;Diagnóstico\nAna Prueba;5500009701;Lumbalgia, crónica"), [["Nombre", "Teléfono", "Diagnóstico"], ["Ana Prueba", "5500009701", "Lumbalgia, crónica"]], "csv: semicolon separator (Excel in Spanish) keeps commas inside");
eq(parseCsv('Nombre,Diagnóstico\n"Pérez, Ana","Dolor ""agudo""\nrodilla"'), [["Nombre", "Diagnóstico"], ["Pérez, Ana", 'Dolor "agudo"\nrodilla']], "csv: quotes, escaped quotes and a line break inside a cell");
eq(parseCsv("Nombre\tTeléfono\nAna Prueba\t5500009701"), [["Nombre", "Teléfono"], ["Ana Prueba", "5500009701"]], "csv: tab separator (Unicode text)");
eq(parseCsv('Nombre;Diagnóstico\r\nAna;"Hombro\r\nderecho"\r\n'), [["Nombre", "Diagnóstico"], ["Ana", "Hombro\nderecho"]], "csv: a Windows line break inside a cell becomes a plain one");

// cells from Excel
eq([cellText(new Date(Date.UTC(1990, 5, 15))), cellText(5500009701), cellText(5215500009701), cellText(null), cellText("  Ana  ")], ["1990-06-15", "5500009701", "5215500009701", "", "Ana"], "cells: Excel dates as aaaa-mm-dd, phone numbers as digits, blanks empty, text trimmed");

// table: header + numbered rows, blank rows skipped (row numbers stay the spreadsheet's)
const table = toTable([["Nombre", "Teléfono"], ["Ana Prueba", "5500009701"], ["", " "], ["Beto Prueba", "5500009702"]]);
eq(table.rows.map((r) => r.row), [2, 4], "table: spreadsheet row numbers (header is row 1), blank rows skipped");

// headers
const headers = mapHeaders(["Nombre completo*", "TELEFONO (WhatsApp)", "Fisioterapeuta", "F. de nacimiento", "Género", "Dirección", "Notas", "Última visita"]);
eq(headers.columns, { full_name: 0, phone: 1, therapist: 2, sex: 4, last_visit: 7 }, "headers: accents, case, asterisks, parentheses and synonyms; any order");
eq(headers.unknown, ["F. de nacimiento", "Dirección", "Notas"], "headers: columns we don't use are listed");
eq(headers.missing, [], "headers: nothing required missing");
eq(mapHeaders(["Paciente", "Celular", "Correo electrónico"]).missing, ["Terapeuta"], "headers: a missing required column is named");
eq(mapHeaders(["Nombre", "Teléfono", "Terapeuta", "Celular"]).duplicated, ["Celular"], "headers: two columns for the same field are flagged");
eq(mapHeaders(["Nombre", "WhatsApp", "Terapeuta", "Fecha de nacimiento", "Sexo", "Email", "Diagnóstico", "Médico que refiere", "Primera visita", "Ultima cita"]).columns, { full_name: 0, phone: 1, therapist: 2, dob: 3, sex: 4, email: 5, diagnosis: 6, referring_doctor: 7, first_visit: 8, last_visit: 9 }, "headers: every field");

// values
const TODAY = "2026-12-05";
eq(parseDate("15/06/1990", "birth", TODAY), { ok: true, value: "1990-06-15" }, "date: dd/mm/aaaa");
eq(parseDate("5-6-1990", "birth", TODAY), { ok: true, value: "1990-06-05" }, "date: d-m-aaaa");
eq(parseDate("15.06.1990", "birth", TODAY), { ok: true, value: "1990-06-15" }, "date: dots");
eq(parseDate("1990-06-15", "birth", TODAY), { ok: true, value: "1990-06-15" }, "date: aaaa-mm-dd (and Excel date cells)");
eq(parseDate("06/15/1990", "birth", TODAY), { ok: false, error: "«06/15/1990»: ¿mes y día al revés? Usa dd/mm/aaaa." }, "date: never flipped from mm/dd");
eq(parseDate("15/06/90", "birth", TODAY), { ok: false, error: "«15/06/90»: escribe el año con 4 dígitos." }, "date: two-digit year refused");
eq(parseDate("31/02/2020", "visit", TODAY), { ok: false, error: "«31/02/2020» no es una fecha. Usa dd/mm/aaaa." }, "date: impossible date");
eq(parseDate("6/12/2026", "visit", TODAY), { ok: false, error: "«6/12/2026» es una fecha futura." }, "date: future visit");
eq(parseDate("2030-01-01", "birth", TODAY), { ok: false, error: "«01/01/2030» es una fecha futura." }, "date: an Excel date cell is shown as the coordinator sees it (dd/mm/aaaa)");
eq(parseDate("5/12/2026", "visit", TODAY), { ok: true, value: "2026-12-05" }, "date: today is fine");
eq(parseDate("01/01/1900", "birth", TODAY), { ok: false, error: "«01/01/1900»: más de 120 años." }, "date: birth over 120 years ago");
eq(parseDate("45425", "visit", TODAY), { ok: false, error: "«45425» no es una fecha. Usa dd/mm/aaaa." }, "date: a bare number is not guessed");
eq(visitTimestamp("2026-11-28"), "2026-11-28T06:00:00.000Z", "date: visits at 00:00 clinic time");
eq([parseSex("F"), parseSex("mujer"), parseSex("Masculino"), parseSex("otro"), parseSex("")], [{ ok: true, value: "female" }, { ok: true, value: "female" }, { ok: true, value: "male" }, { ok: true, value: "other" }, { ok: true, value: null }], "sexo: F / M / Otro and words");
eq(parseSex("H"), { ok: false, error: "Sexo «H»: escribe F, M u Otro." }, "sexo: anything else refused (never guessed)");

// therapist
type ImportStaffT = Parameters<typeof matchTherapist>[1][number];
const iStaff: ImportStaffT[] = [
  { id: ANA, full_name: "Ana Torres", role: "therapist", active: true, email: "ana@clinica.mx" },
  { id: LUIS, full_name: "Luis Báez", role: "therapist", active: true, email: "luis@clinica.mx" },
  { id: OLD, full_name: "Olga Vieja", role: "therapist", active: false, email: null },
  { id: COORD, full_name: "Carla Recepción", role: "coordinator", active: true, email: "carla@clinica.mx" },
];
eq(matchTherapist("luis baez", iStaff), { ok: true, id: LUIS, name: "Luis Báez" }, "therapist: by name, accents and case ignored");
eq(matchTherapist("ANA@clinica.mx", iStaff), { ok: true, id: ANA, name: "Ana Torres" }, "therapist: by email");
eq(matchTherapist("Carla Recepción", iStaff), { ok: false, error: "«Carla Recepción» es de Coordinación: no lleva pacientes. Escribe a quien atiende al paciente." }, "therapist: a coordinator refused");
eq(matchTherapist("Olga Vieja", iStaff), { ok: false, error: "«Olga Vieja» está fuera del equipo. Escribe a alguien que siga en Equipo." }, "therapist: someone who left refused");
eq(matchTherapist("Ana", iStaff), { ok: false, error: "No hay nadie en el equipo llamado «Ana». Escríbelo como aparece en Equipo, o usa su correo." }, "therapist: unknown (a first name alone isn't guessed)");
eq(matchTherapist("Ana Torres", [...iStaff, { id: "x", full_name: "Ana Torres", role: "therapist", active: true, email: null }]), { ok: false, error: "Hay dos personas llamadas «Ana Torres»: usa su correo." }, "therapist: same name twice");
eq(matchTherapist("Olga Vieja", [...iStaff, { id: "y", full_name: "Olga Vieja", role: "therapist", active: true, email: null }]), { ok: true, id: "y", name: "Olga Vieja" }, "therapist: the active one wins over someone who left");

// rows
const CL = "c0000000-0000-4000-8000-000000000001";
const cols = mapHeaders(["Nombre", "Teléfono", "Terapeuta", "Fecha de nacimiento", "Sexo", "Correo", "Diagnóstico", "Médico que refiere", "Primera visita", "Última visita"]).columns;
const r = (row: number, cells: string[]) => ({ row, cells });
const checked = checkRows({
  rows: [
    r(2, ["Paciente Importado Uno", "55 0000 9701", "Ana Torres", "15/06/1990", "F", "uno@example.com", "Lumbalgia", "Dr. Ejemplo", "01/11/2026", "28/11/2026"]),
    r(3, ["", "5500009702", "Ana Torres", "", "", "", "", "", "", ""]),
    r(4, ["Paciente Importado Tres", "123", "Ana Torres", "", "", "", "", "", "", ""]),
    r(5, ["Paciente Importado Cuatro", "5500001201", "Ana Torres", "", "", "", "", "", "", ""]),
    r(6, ["Paciente Importado Cinco", "5500009999", "Ana Torres", "", "", "", "", "", "", ""]),
    r(7, ["Paciente Importado Seis", "55 0000 9701", "Luis Báez", "", "", "", "", "", "", ""]),
    r(8, ["Rosa Díaz Prueba", "5500009708", "Luis Báez", "", "", "", "", "", "", ""]),
    r(9, ["Mateo Baja Prueba", "5500009709", "Luis Báez", "", "", "", "", "", "", ""]),
    r(10, ["Juan Pérez Prueba", "5500009710", "Luis Báez", "", "", "", "", "", "", ""]),
    r(11, ["Paciente Importado Once", "5500009711", "Nadie Conocido", "31/02/2020", "H", "mal@", "", "", "28/11/2026", "01/11/2026"]),
    r(12, ["juan perez prueba", "5500009712", "Ana Torres", "", "", "", "", "", "", ""]),
    r(13, ["Paciente Importado Uno", "5500009713", "Ana Torres", "", "", "", "", "", "", ""]),
  ],
  columns: cols,
  staff: iStaff,
  owners: [
    { kind: "staff", phone: "+5215500001201", full_name: "Ana Torres", clinic_id: CL },
    { kind: "patient", phone: "+525500009999", full_name: "Nombre Ajeno", clinic_id: "other-clinic", status: "active", therapist: null },
    { kind: "patient", phone: "+5215500009708", full_name: "Rosa Díaz Prueba", clinic_id: CL, status: "active", therapist: "Luis Báez" },
    { kind: "patient", phone: "+5215500009709", full_name: "Mateo Baja Prueba", clinic_id: CL, status: "discharged", therapist: "Luis Báez" },
  ],
  clinicNames: [{ full_name: "Juan Pérez Prueba", phone: "+5215500009000" }],
  clinicId: CL,
  today: TODAY,
});
const by = (row: number) => checked.find((c) => c.row === row)!;
eq(by(2).status, "new", "row: a good row is new");
eq(by(2).insert, { full_name: "Paciente Importado Uno", phone: "+5215500009701", assigned_therapist_id: ANA, dob: "1990-06-15", sex: "female", email: "uno@example.com", diagnosis: "Lumbalgia", referring_doctor: "Dr. Ejemplo", first_visit_at: "2026-11-01T06:00:00.000Z", last_visit_at: "2026-11-28T06:00:00.000Z" }, "row: insert values normalised");
eq([by(2).name, by(2).phone, by(2).therapist], ["Paciente Importado Uno", "+52 55 0000 9701", "Ana Torres"], "row: what the preview shows");
eq([by(3).status, by(3).detail], ["error", "Falta el nombre."], "row: missing name");
eq([by(4).status, by(4).detail], ["error", "«123» no es un celular: escribe 10 dígitos, por ejemplo 55 1234 5678."], "row: bad phone");
eq([by(5).status, by(5).detail], ["error", "Ese teléfono es de Ana Torres, del equipo."], "row: a staff member's phone");
eq([by(6).status, by(6).detail], ["error", "Ese teléfono ya está registrado en Bitácora con otra persona."], "row: another clinic's patient, never named (and +52 without the 1 still matches)");
eq([by(7).status, by(7).detail], ["error", "Teléfono repetido: ya está en la fila 2."], "row: phone repeated in the file");
eq([by(8).status, by(8).detail, by(8).insert], ["existing", "Ya está en Bitácora como Rosa Díaz Prueba, con Luis Báez. No se cambia nada.", null], "row: same phone in this clinic → skipped, never overwritten");
eq([by(9).status, by(9).detail], ["existing", "Ya está en Bitácora como Mateo Baja Prueba, dado de baja. Si volvió, regístralo por WhatsApp con «Nuevo paciente»."], "row: a discharged patient → how to bring them back");
eq([by(10).status, by(10).detail], ["duplicate", "Ya existe «Juan Pérez Prueba» con otro teléfono (+52 55 0000 9000)."], "row: same name, other phone → possible duplicate");
eq(by(10).insert?.phone, "+5215500009710", "row: a possible duplicate can still be created (if ticked)");
eq([by(11).status, by(11).detail], ["error", "No hay nadie en el equipo llamado «Nadie Conocido». Escríbelo como aparece en Equipo, o usa su correo. «31/02/2020» no es una fecha. Usa dd/mm/aaaa. Sexo «H»: escribe F, M u Otro. Correo «mal@» no válido, por ejemplo nombre@correo.com. La primera visita es después de la última."], "row: every problem of a row in one detail");
eq([by(12).status, by(12).detail], ["duplicate", "Ya existe «Juan Pérez Prueba» con otro teléfono (+52 55 0000 9000)."], "row: name match ignores case and accents");
eq([by(13).status, by(13).detail], ["duplicate", "Mismo nombre que la fila 2, con otro teléfono."], "row: same name as an earlier row of the file");

// counts and texts
eq(importCounts(checked), { total: 12, new: 1, existing: 2, duplicate: 3, error: 6 }, "counts");
eq([importButtonText(142), importButtonText(1), importButtonText(0)], ["Importar 142 pacientes", "Importar 1 paciente", "Nada que importar"], "button text");
eq(resultSummary([{ therapist: "Luis Báez" }, { therapist: "Ana Torres" }, { therapist: "Luis Báez" }]), { title: "Listo: 3 pacientes importados.", perTherapist: "Luis Báez 2 · Ana Torres 1" }, "result: per therapist, most first");
eq(resultSummary([{ therapist: "Ana Torres" }]).title, "Listo: 1 paciente importado.", "result: singular");
{
  const t = mapHeaders(TEMPLATE_HEADER);
  eq([Object.keys(t.columns).length, t.unknown, t.missing, t.duplicated], [10, [], [], []], "headers: the template's own titles all map");
}

// Review fixes (5 Dec): surnames, slim rows, strict phones, mm/dd columns, error hints.
{
  const h = mapHeaders(["Nombre(s)", "Apellido paterno", "Apellido materno", "Celular", "Terapeuta"]);
  eq([h.columns, h.unknown], [{ full_name: 0, paternal: 1, maternal: 2, phone: 3, therapist: 4 }, []], "headers: surname columns (common in Mexico) are recognised");
  eq(mapHeaders(["Nombres", "Apellidos", "Teléfono", "Terapeuta"]).columns, { full_name: 0, paternal: 1, phone: 2, therapist: 3 }, "headers: «Apellidos» in one column");
  const sur = checkRows({
    rows: [r(2, ["María", "López", "Ruiz", "5500009721", "Ana Torres"]), r(3, ["Pedro", "Soto", "", "5500009722", "Ana Torres"])],
    columns: h.columns,
    staff: iStaff,
    owners: [],
    clinicNames: [],
    clinicId: CL,
    today: TODAY,
  });
  eq([sur[0].name, sur[0].insert?.full_name, sur[1].name], ["María López Ruiz", "María López Ruiz", "Pedro Soto"], "row: name and surnames joined");

  // Only the columns we use go back to the browser, cells clipped (long ones still get their error).
  const slim = slimTable({
    header: ["Nombre", "Dirección", "Teléfono", "Terapeuta", "Diagnóstico"],
    rows: [r(2, ["Ana Prueba", "Calle 1", "5500009701", "Ana Torres", "x".repeat(5000)])],
  });
  eq(
    [slim.header, slim.unknown, slim.rows[0].cells.map((c) => c.length)],
    [["Nombre", "Teléfono", "Terapeuta", "Diagnóstico"], ["Dirección"], [10, 10, 10, 1001]],
    "slim: unused columns dropped, cells clipped",
  );

  // Phones: never turned into another valid number.
  eq(
    ["55 1234 5678", "+52 55 1234 5678", "52 1 55 1234 5678", "5215512345678", "+1 555 123 4567"].map(importPhone),
    ["+5215512345678", "+5215512345678", "+5215512345678", "+5215512345678", "+15551234567"],
    "phone: Mexican forms and a foreign number written with +",
  );
  eq(["52 1 55 1234 567", "1 55 1234 5678", "55 1234 56789", "123"].map(importPhone), [null, null, null, null], "phone: a missing or extra digit is refused, not reinterpreted");

  // A date column that is clearly mm/dd: its ambiguous dates aren't read as dd/mm.
  const vc = mapHeaders(["Nombre", "Teléfono", "Terapeuta", "Primera visita"]).columns;
  const md = checkRows({
    rows: [
      r(2, ["Paciente Importado A", "5500009731", "Ana Torres", "05/13/2024"]),
      r(3, ["Paciente Importado B", "5500009732", "Ana Torres", "06/05/2024"]),
      r(4, ["Paciente Importado C", "5500009733", "Ana Torres", "07/07/2024"]),
    ],
    columns: vc,
    staff: iStaff,
    owners: [],
    clinicNames: [],
    clinicId: CL,
    today: TODAY,
  });
  eq(
    [md[1].status, md[1].detail],
    ["error", "«06/05/2024»: esta columna tiene fechas en mm/dd, como «05/13/2024». Usa dd/mm/aaaa en toda la columna."],
    "date: ambiguous dates in an mm/dd column refused",
  );
  eq(md[2].status, "new", "date: the same day and month can't be read wrong");

  // Bad phone and no therapist: both said at once. Staff wins over a patient with the same phone.
  const two = checkRows({
    rows: [r(2, ["Paciente Importado D", "123", "", "", "", "", "", "", "", ""]), r(3, ["Paciente Importado E", "5500001201", "Ana Torres", "", "", "", "", "", "", ""])],
    columns: cols,
    staff: iStaff,
    owners: [
      { kind: "patient", phone: "+5215500001201", full_name: "Otra Persona", clinic_id: CL, status: "active", therapist: null },
      { kind: "staff", phone: "+5215500001201", full_name: "Ana Torres", clinic_id: CL },
    ],
    clinicNames: [],
    clinicId: CL,
    today: TODAY,
  });
  eq(two[0].detail, "«123» no es un celular: escribe 10 dígitos, por ejemplo 55 1234 5678. Falta el terapeuta.", "row: bad phone and missing therapist together");
  eq(two[1].detail, "Ese teléfono es de Ana Torres, del equipo.", "row: a staff phone wins over a patient with it");
}

// The uploaded file: kind by content (a renamed file isn't trusted), zip size before unzipping.
{
  const bytes = (...b: number[]) => new Uint8Array(b);
  eq(fileKind("pacientes.xlsx", bytes(0x50, 0x4b, 0x03, 0x04, 0)), "xlsx", "file: .xlsx by its zip signature");
  eq(fileKind("lista.csv", bytes(0x50, 0x4b, 0x03, 0x04, 0)), "xlsx", "file: an Excel file renamed .csv is still read as Excel");
  eq(fileKind("viejo.xls", bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1)), "xls", "file: old Excel (.xls) recognised");
  eq(fileKind("lista.CSV", new TextEncoder().encode("Nombre,Teléfono")), "csv", "file: .csv by name");
  eq(fileKind("lista.txt", new TextEncoder().encode("Nombre\tTeléfono")), "csv", "file: .txt (Excel's tab text) read as CSV");
  eq(fileKind("foto.jpg", bytes(0xff, 0xd8, 0xff)), null, "file: anything else refused");

  // A zip's central directory: one 46-byte record per entry, then the 22-byte end record.
  const zip = (sizes: number[]) => {
    const records = sizes.map((size, i) => {
      const name = new TextEncoder().encode(`f${i}.xml`);
      const r = new Uint8Array(46 + name.length);
      const v = new DataView(r.buffer);
      v.setUint32(0, 0x02014b50, true);
      v.setUint32(24, size, true);
      v.setUint16(28, name.length, true);
      r.set(name, 46);
      return r;
    });
    const cdSize = records.reduce((s, r) => s + r.length, 0);
    const prefix = 30;
    const out = new Uint8Array(prefix + cdSize + 22);
    let at = prefix;
    for (const r of records) {
      out.set(r, at);
      at += r.length;
    }
    const v = new DataView(out.buffer);
    v.setUint32(at, 0x06054b50, true);
    v.setUint16(at + 8, sizes.length, true);
    v.setUint16(at + 10, sizes.length, true);
    v.setUint32(at + 12, cdSize, true);
    v.setUint32(at + 16, prefix, true);
    return out;
  };
  eq(zipUncompressedSize(zip([1000, 2500])), 3500, "zip: sizes added before unzipping");
  eq(zipUncompressedSize(zip([0xffffffff])), Infinity, "zip: a zip64 size counts as too big");
  eq(zipUncompressedSize(bytes(1, 2, 3)), null, "zip: not a zip");

  const table = (header: string[], n: number) => ({ header, rows: Array.from({ length: n }, (_, i) => ({ row: i + 2, cells: ["x"] })) });
  const head = ["Nombre", "Teléfono", "Terapeuta"];
  eq(tableError(table(head, 3)), null, "table: fine");
  eq(tableError(table(head, 0)), "El archivo no tiene pacientes debajo de los títulos.", "table: no rows");
  eq(tableError(table(head, 1001)), "El archivo tiene 1,001 pacientes: el máximo es 1,000 por archivo. Divídelo en dos.", "table: too many rows");
  eq(
    tableError(table(["Nombre", "Celular"], 2)),
    "Falta la columna «Terapeuta». La primera fila deben ser los títulos: descarga la plantilla para ver cómo.",
    "table: a missing required column is named",
  );
  eq(
    tableError(table(["Paciente", "Dirección"], 2)),
    "Faltan las columnas «Teléfono (WhatsApp)» y «Terapeuta». La primera fila deben ser los títulos: descarga la plantilla para ver cómo.",
    "table: two missing columns",
  );
  eq(tableError(table([...head, "Celular"], 2)), "La columna «Celular» repite «Teléfono (WhatsApp)»: deja solo una.", "table: the same column twice");
}


// ---------------------------------------------------------------- patient page (C-3, C-4)
{
  const T = "2026-12-05";
  eq(formatClinicDateTime("2026-11-12T16:00:00+00:00"), "12 nov 2026, 10:00", "page: date and time in clinic time");
  eq(formatClinicDateTime("2026-11-13T05:30:00Z"), "12 nov 2026, 23:30", "page: late evening stays on the clinic's day");
  eq([ageOn("1991-03-03", T), ageOn("1991-12-06", T), ageOn("1991-12-05", T)], [35, 34, 35], "page: age on the clinic's date");

  const base = {
    full_name: "Ana López", phone: "+5215512345678", email: null, diagnosis: null, intake_reason: "rodilla derecha",
    dob: "1991-03-03", sex: "female" as const, referring_doctor: null, status: "active" as const,
    first_visit_at: "2026-10-01T16:00:00Z", last_visit_at: "2026-11-12T16:00:00Z", discharged_at: null, discharge_reason: null,
    emergency_contact_name: null, emergency_contact_relationship: null, emergency_contact_phone: null,
    consent_at: "2026-10-08T16:30:00Z", reminders_opt_in: true, reminder_time: "19:00:00",
  };
  const h = headerView(base, { therapist: "Luis Báez", today: T });
  eq(h.subtitle, "Motivo: rodilla derecha", "header: the registration reason until there is a diagnosis");
  eq(headerView({ ...base, diagnosis: "Síndrome patelofemoral" }, { therapist: "Luis Báez", today: T }).subtitle, "Síndrome patelofemoral", "header: the diagnosis when there is one");
  eq(h.status, null, "header: no status line for an active patient");
  eq(
    h.lines,
    [
      { label: "Terapeuta", value: "Luis Báez" },
      { label: "WhatsApp", value: "+52 55 1234 5678" },
      { label: "Nacimiento", value: "03/03/1991 (35 años)" },
      { label: "Sexo", value: "Femenino" },
      { label: "Primera visita", value: "1 oct 2026" },
      { label: "Última visita", value: "12 nov 2026" },
      { label: "Recordatorios", value: "diario a las 19:00" },
    ],
    "header: Label: value lines, empty ones left out",
  );
  const h2 = headerView(
    {
      ...base,
      status: "discharged",
      discharged_at: "2026-12-03T18:00:00Z",
      discharge_reason: "Cumplió objetivos",
      consent_at: null,
      emergency_contact_name: "Rosa López",
      emergency_contact_relationship: "madre",
      emergency_contact_phone: "+5215598765432",
      email: "ana@example.com",
      referring_doctor: "Dr. Ruiz",
    },
    { therapist: null, today: T },
  );
  eq(h2.status, "Baja el 3 dic 2026: Cumplió objetivos", "header: discharged with date and reason");
  eq(
    h2.lines.map((l) => `${l.label}: ${l.value}`),
    [
      "Terapeuta: Sin asignar",
      "WhatsApp: +52 55 1234 5678",
      "Correo: ana@example.com",
      "Nacimiento: 03/03/1991 (35 años)",
      "Sexo: Femenino",
      "Médico que refiere: Dr. Ruiz",
      "Primera visita: 1 oct 2026",
      "Última visita: 12 nov 2026",
      "Contacto de emergencia: Rosa López (madre) +52 55 9876 5432",
      "Recordatorios: aviso de privacidad pendiente",
    ],
    "header: every field, no therapist, privacy notice pending",
  );
  eq(headerView({ ...base, reminders_opt_in: false }, { therapist: "Luis Báez", today: T }).lines.at(-1), { label: "Recordatorios", value: "no activados" }, "header: reminders off");

  // Initial evaluation: today's shape and the older one, same sections.
  const current = {
    form_region: "lower_limb",
    form_date: "2026-10-02",
    performed_by: "Luis Báez",
    identification: {
      full_name: "Ana López", age: 35, dob: null, occupation: "Contadora", sex: "female", marital_status: null, fall_risk: null,
      physician: { name: null, specialty: null, phone: null }, emergency_contact: { name: null, relationship: null, phone: null },
    },
    family_history: [{ condition: "Diabetes", relatives: ["madre"] }],
    non_pathological: { substance_use: "Niega", activity_type: "correr", activity_frequency: "3 veces por semana", activity_hours_daily: null },
    pathological: { allergies: "Niega", transfusions: null, surgeries: null, orthopedic_surgeries: null, trauma: null, illnesses: null, medications_supplements: null },
    vital_signs: { temperature: null, blood_pressure: "120/80", respiratory_rate: null, spo2: null, heart_rate: "72" },
    chief_complaint: "Dolor de rodilla al correr",
    injury_mechanism: null,
    pain: { onset: "hace 2 meses", location: "rodilla derecha", type: null, intensity_nprs: 6, radiation: null, modifiers: null },
    exam: {
      posture: null, gait: null, observations: null,
      goniometry: [{ joint: "Rodilla", movement: "Flexión", right: "105°", left: "135°" }],
      strength_mrc: [{ muscle_or_movement: "Cuádriceps", right: 4, left: 5 }],
      orthopedic_tests: [], complementary_tests: null, sensation: null, reflexes: null, spasm_location: null,
      surgical_scar: { location: null, features: [] }, edema: { location: null, type: null, characteristics: null, godet_sign: null },
    },
    auxiliary_studies: null,
    diagnostic_impression: "Síndrome patelofemoral",
    pt_diagnosis: "Déficit de fuerza de cuádriceps",
    treatment_plan: { goals: ["Correr sin dolor"], instructions: [] },
    unreadable: ["Signos vitales: FR"],
  };
  const ev = evaluationView({ data: current, source: "photo", page_count: 2, confirmed_at: "2026-10-02T17:00:00Z", therapist: "Luis Báez" });
  eq(ev.meta, "Miembro inferior · 2 oct 2026 · Luis Báez · Foto (2 hojas)", "evaluation: meta line");
  eq(
    ev.summary,
    [
      { label: "Impresión diagnóstica", value: "Síndrome patelofemoral" },
      { label: "Diagnóstico fisioterapéutico", value: "Déficit de fuerza de cuádriceps" },
    ],
    "evaluation: diagnoses always visible",
  );
  eq(ev.unreadable, "No se pudo leer: Signos vitales: FR", "evaluation: unreadable fields named");
  eq(
    ev.sections.map((s) => s.title),
    ["Ficha", "Antecedentes heredofamiliares", "Antecedentes no patológicos", "Antecedentes patológicos", "Signos vitales", "Motivo", "Dolor", "Exploración", "Diagnóstico", "Plan de tratamiento"],
    "evaluation: the paper form's order, empty sections left out",
  );
  eq(
    ev.sections[2].lines,
    [
      { label: "Toxicomanías", value: "Niega" },
      { label: "Actividad física", value: "correr, 3 veces por semana" },
    ],
    "evaluation: «Niega» kept as written, empty left out",
  );
  eq(
    ev.sections[7].lines,
    [
      { label: "Rodilla flexión", value: "D 105° / I 135°" },
      { label: "Fuerza cuádriceps", value: "D 4 / I 5" },
    ],
    "evaluation: right and left as on WhatsApp",
  );
  const old = {
    form_region: "lower_limb",
    reason: { chief_complaint: "Dolor anterior de rodilla" },
    diagnosis: { physio: "Déficit de fuerza", medical: "Síndrome patelofemoral" },
    pain: { nprs: 6, onset: "hace 2 meses", location: "rodilla derecha" },
    exam: {
      goniometry: [{ joint: "rodilla", movement: "flexión", right: "105°", left: "135°" }],
      strength_mrc: [{ muscle_or_movement: "cuádriceps", right: 4, left: 5 }],
    },
    treatment_plan: { goals: "Subir escaleras sin dolor", indications: "2 sesiones por semana" },
  };
  const ov = evaluationView({ data: old, source: "voice", page_count: null, confirmed_at: "2026-10-02T17:00:00Z", therapist: null });
  eq(ov.meta, "Miembro inferior · confirmada el 2 oct 2026 · Voz", "evaluation (older shape): meta");
  eq(ov.summary.map((l) => l.value), ["Síndrome patelofemoral", "Déficit de fuerza"], "evaluation (older shape): diagnoses read");
  eq(ov.sections.map((s) => s.title), ["Motivo", "Dolor", "Exploración", "Diagnóstico", "Plan de tratamiento"], "evaluation (older shape): sections read without crashing");
  eq(ov.sections[1].lines.find((l) => l.label === "Intensidad"), { label: "Intensidad", value: "6/10" }, "evaluation (older shape): pain intensity");
  eq(ov.sections[2].lines[0], { label: "Rodilla flexión", value: "D 105° / I 135°" }, "evaluation: a lowercase joint still starts the label with a capital");
  eq(
    ov.sections[4].lines,
    [
      { label: "Objetivos", value: "Subir escaleras sin dolor" },
      { label: "Indicaciones", value: "2 sesiones por semana" },
    ],
    "evaluation (older shape): plan as text",
  );
  eq(evaluationView({ data: null, source: null, page_count: null, confirmed_at: "2026-10-02T17:00:00Z", therapist: null }).sections, [], "evaluation: no data, no crash");

  // Timeline: notes, addenda, exercise days and activities, newest first.
  const staffNames = new Map([
    [ANA, "Ana Torres"],
    [LUIS, "Luis Báez"],
  ]);
  const tl = buildTimeline({
    sessions: [
      {
        id: "s1", therapist_id: LUIS, session_at: "2026-11-12T16:00:00Z", subjective: "Dolor 3/10 al correr.",
        objective: { rom: [{ joint: "rodilla derecha", movement: "flexión", degrees: 120 }], strength: [{ muscle: "cuádriceps derecho", grade_0_5: 4 }], special_tests: ["Valgo doloroso"], treatment_given: ["Terapia manual", "Step-ups"] },
        assessment: "Progresa.", plan_text: "2 sesiones por semana.", pain_nprs: 3, missing_fields: [],
      },
      { id: "s2", therapist_id: ANA, session_at: "2026-11-08T16:00:00Z", subjective: null, objective: null, assessment: null, plan_text: "Igual.", pain_nprs: null, missing_fields: ["subjective", "assessment"] },
    ],
    addenda: [{ session_id: "s2", therapist_id: LUIS, text: "Olvidé anotar: dolor 4/10.", created_at: "2026-11-09T15:00:00Z" }],
    exerciseLogs: [
      { log_date: "2026-11-13", done: true, pain_nprs: 2, comment: null, item: "Elevación de pierna recta" },
      { log_date: "2026-11-13", done: false, pain_nprs: 4, comment: "me dolió", item: "Sentadilla en pared" },
      { log_date: "2026-11-10", done: true, pain_nprs: null, comment: null, item: "Elevación de pierna recta" },
    ],
    activityLogs: [{ id: "a1", activity: "Correr", duration_min: 25, pain_nprs: 7, pain_location: "rodilla derecha", comment: null, red_flag: true, logged_at: "2026-11-15T14:30:00Z" }],
    staffNames,
  });
  eq(
    tl.map((e) => `${e.kind} ${e.when}`),
    ["activity 15 nov 2026, 8:30", "exercises 13 nov 2026", "note 12 nov 2026, 10:00", "exercises 10 nov 2026", "note 8 nov 2026, 10:00"],
    "timeline: everything merged, newest first",
  );
  const note = tl[2] as Extract<(typeof tl)[number], { kind: "note" }>;
  eq([note.therapist, note.pain], ["Luis Báez", "Dolor 3/10"], "timeline: note author and pain");
  eq(
    note.sections,
    [
      { label: "S", value: "Dolor 3/10 al correr." },
      { label: "O", value: "flexión de rodilla derecha 120°; cuádriceps derecho 4/5; Valgo doloroso; Tratamiento: Terapia manual, Step-ups" },
      { label: "A", value: "Progresa." },
      { label: "P", value: "2 sesiones por semana." },
    ],
    "timeline: SOAP as on WhatsApp",
  );
  const gap = tl[4] as Extract<(typeof tl)[number], { kind: "note" }>;
  eq([gap.sections.map((s) => s.label), gap.missing], [["P"], "Falta: subjetivo, valoración"], "timeline: empty parts left out, gaps named");
  eq(gap.addenda, [{ when: "9 nov 2026, 9:00", therapist: "Luis Báez", text: "Olvidé anotar: dolor 4/10." }], "timeline: an addendum under its note");
  const day = tl[1] as Extract<(typeof tl)[number], { kind: "exercises" }>;
  eq(
    [day.title, day.pain, day.items],
    [
      "Ejercicios: 1 de 2 hechos",
      "Dolor hasta 4/10",
      [
        { name: "Elevación de pierna recta", done: true, detail: "dolor 2/10" },
        { name: "Sentadilla en pared", done: false, detail: "dolor 4/10 · me dolió" },
      ],
    ],
    "timeline: one row per day of exercises",
  );
  const act = tl[0] as Extract<(typeof tl)[number], { kind: "activity" }>;
  eq([act.title, act.pain, act.redFlag], ["Actividad: Correr, 25 min", "Dolor 7/10 en rodilla derecha", true], "timeline: an activity with its red flag");
  eq(buildTimeline({ sessions: [], addenda: [], exerciseLogs: [], activityLogs: [], staffNames }), [], "timeline: empty");

  // What the patient agent logs that is not an activity keeps its own name and icon.
  const logged = (activity: string, red_flag = false) => ({ id: activity, activity, duration_min: null, pain_nprs: null, pain_location: null, comment: "texto", red_flag, logged_at: "2026-11-15T14:30:00Z" });
  const msgs = buildTimeline({
    sessions: [],
    addenda: [],
    exerciseLogs: [],
    activityLogs: [logged("Pregunta del paciente"), logged("Quiere retomar su tratamiento"), logged("Reporte del paciente", true), logged("Correr")],
    staffNames,
  }) as Extract<(typeof tl)[number], { kind: "activity" }>[];
  eq(
    msgs.map((m) => `${m.icon} ${m.title}`).sort(),
    ["⚠️ Reporte del paciente", "💬 Pregunta del paciente", "💬 Quiere retomar su tratamiento", "🚶 Actividad: Correr"].sort(),
    "timeline: questions and reports are not shown as activities",
  );

  // Same day: the exercise day (end of day) above the morning note; items in the plan's order;
  // several addenda oldest first; an addendum for a note not on the page is left out.
  const same = buildTimeline({
    sessions: [{ id: "s1", therapist_id: LUIS, session_at: "2026-11-12T16:00:00Z", subjective: "x", objective: null, assessment: null, plan_text: null, pain_nprs: null, missing_fields: null }],
    addenda: [
      { session_id: "s1", therapist_id: LUIS, text: "segunda", created_at: "2026-11-14T15:00:00Z" },
      { session_id: "s1", therapist_id: ANA, text: "primera", created_at: "2026-11-13T15:00:00Z" },
      { session_id: "s9", therapist_id: ANA, text: "otra nota", created_at: "2026-11-13T15:00:00Z" },
    ],
    exerciseLogs: [
      { log_date: "2026-11-12", done: true, pain_nprs: null, comment: null, item: "Puente", position: 2 },
      { log_date: "2026-11-12", done: true, pain_nprs: null, comment: null, item: "Sentadilla", position: 0 },
    ],
    activityLogs: [],
    staffNames,
  });
  eq(same.map((e) => e.kind), ["exercises", "note"], "timeline: a day of exercises sorts above that day's note");
  eq((same[0] as Extract<(typeof tl)[number], { kind: "exercises" }>).items.map((i) => i.name), ["Sentadilla", "Puente"], "timeline: exercises in the plan's order");
  eq((same[1] as Extract<(typeof tl)[number], { kind: "note" }>).addenda.map((a) => a.text), ["primera", "segunda"], "timeline: addenda oldest first, only this note's");

  // The cap cuts whole days, so the oldest day shown is never half counted.
  const ex = (log_date: string) => ({ log_date, done: true, pain_nprs: null, comment: null, item: "x" });
  eq(capExerciseLogs([ex("2026-11-13"), ex("2026-11-12"), ex("2026-11-12")], 3), { rows: [ex("2026-11-13"), ex("2026-11-12"), ex("2026-11-12")], truncated: false }, "cap: under the cap, all rows");
  eq(capExerciseLogs([ex("2026-11-13"), ex("2026-11-12"), ex("2026-11-12"), ex("2026-11-12")], 3), { rows: [ex("2026-11-13")], truncated: true }, "cap: the cut day is dropped whole");
  eq(PATIENT_PAGE_CAP < 1000, true, "cap: one more than the cap still fits in Supabase's 1,000-row response");

  // Practice patients: no "Motivo" subtitle, marked as practice.
  const hp = headerView({ ...base, intake_reason: "Paciente de práctica" }, { therapist: "Luis Báez", today: T });
  eq([hp.subtitle, hp.practice], [null, true], "header: a practice patient is marked, without a reason line");
  eq(headerView(base, { therapist: "Luis Báez", today: T }).practice, false, "header: a real patient is not practice");

  // Older or free-text evaluation values are shown as written, never as garbage.
  const odd = evaluationView({
    data: { identification: { dob: "3 de marzo de 1991" }, exam: { goniometry: ["rodilla flexión 100°"], strength_mrc: ["cuádriceps 4/5"], orthopedic_tests: ["Lachman negativo"] } },
    source: null,
    page_count: null,
    confirmed_at: "2026-10-02T17:00:00Z",
    therapist: null,
  });
  eq(odd.sections[0].lines, [{ label: "Nacimiento", value: "3 de marzo de 1991" }], "evaluation: a date that is not aaaa-mm-dd is shown as written");
  eq(
    odd.sections[1].lines,
    [
      { label: "Goniometría", value: "rodilla flexión 100°" },
      { label: "Fuerza", value: "cuádriceps 4/5" },
      { label: "Prueba", value: "Lachman negativo" },
    ],
    "evaluation: exam entries written as text keep their words",
  );
  eq(odd.meta, "confirmada el 2 oct 2026", "evaluation: without a form date, the confirm date is labelled");
}

// ---------------------------------------------------------------- PDF export (C-7)
{
  const T = "2026-12-05";
  const r = (p: Record<string, string>) => printRange(p, T);
  eq(r({}), { preset: "semana", from: "2026-11-29", to: "2026-12-05", title: "Notas del 29 nov al 5 dic 2026", warning: null }, "range: the last week by default");
  eq([r({ rango: "mes" }).from, r({ rango: "mes" }).to], ["2026-11-06", "2026-12-05"], "range: the last 30 days");
  eq(r({ rango: "todo" }), { preset: "todo", from: null, to: null, title: "Todas las notas", warning: null }, "range: everything");
  eq(r({ desde: "2026-11-01", hasta: "2026-11-30" }).title, "Notas del 1 nov al 30 nov 2026", "range: chosen dates");
  eq(r({ desde: "2026-11-30", hasta: "2026-11-01" }).from, "2026-11-01", "range: reversed dates are swapped");
  eq(r({ desde: "2026-11-30", hasta: "2026-11-30" }).title, "Notas del 30 nov 2026", "range: one day");
  eq(r({ desde: "2025-12-30", hasta: "2026-01-02" }).title, "Notas del 30 dic 2025 al 2 ene 2026", "range: across years");
  eq([r({ desde: "2026-11-01" }).to, r({ desde: "2026-11-01" }).preset], ["2026-12-05", "fechas"], "range: only a start date runs to today");
  eq([r({ hasta: "2026-11-01" }).from, r({ hasta: "2026-11-01" }).title], [null, "Notas hasta el 1 nov 2026"], "range: only an end date");
  const bad = r({ desde: "2026-02-30", hasta: "2026-03-01" });
  eq([bad.preset, bad.warning], ["semana", "No entendimos las fechas. Mostramos la última semana."], "range: an impossible date falls back, with a note");
  eq(rangeBounds(r({})), { fromUtc: "2026-11-29T06:00:00.000Z", toUtc: "2026-12-06T06:00:00.000Z" }, "range: clinic-day bounds in UTC, end exclusive");
  eq(rangeBounds(r({ rango: "todo" })), { fromUtc: null, toUtc: null }, "range: no bounds for everything");

  const patient = {
    full_name: "Ana López", phone: null, email: null, diagnosis: "Síndrome patelofemoral", intake_reason: null, dob: "1991-03-03",
    sex: null, referring_doctor: null, status: "active" as const, first_visit_at: null, last_visit_at: null, discharged_at: null,
    discharge_reason: null, emergency_contact_name: null, emergency_contact_relationship: null, emergency_contact_phone: null,
    consent_at: null, reminders_opt_in: false, reminder_time: null,
  };
  const staff = [
    { id: LUIS, full_name: "Luis Báez", license_no: "1234567" },
    { id: ANA, full_name: "Ana Torres", license_no: null },
  ];
  const session = (id: string, session_at: string, therapist_id = LUIS) => ({
    id, therapist_id, session_at, subjective: "Mejor.", objective: null, assessment: null, plan_text: null, pain_nprs: 3, missing_fields: ["assessment"],
  });
  const rec = buildPrintRecord({
    patient,
    range: r({}),
    today: T,
    printedAt: "2026-12-06T05:10:00Z",
    staff,
    evaluations: [
      { data: { form_date: "2026-11-30", form_region: "lower_limb", pt_diagnosis: "Déficit" }, source: "voice", page_count: null, confirmed_at: "2026-11-30T18:00:00Z", therapist_id: ANA },
      { data: { form_date: "2026-10-01" }, source: "voice", page_count: null, confirmed_at: "2026-10-01T18:00:00Z", therapist_id: LUIS },
    ],
    // 29 nov 05:00 UTC is 28 nov 23:00 at the clinic: outside the week.
    sessions: [session("s3", "2026-12-04T16:00:00Z"), session("s2", "2026-11-30T16:00:00Z", ANA), session("s1", "2026-11-29T05:00:00Z")],
    addenda: [
      { session_id: "s2", therapist_id: LUIS, text: "Corrijo: dolor 4/10.", created_at: "2026-12-01T15:00:00Z", session_at: "2026-11-30T16:00:00Z" },
      { session_id: "s0", therapist_id: ANA, text: "Faltó anotar la fuerza.", created_at: "2026-12-02T15:00:00Z", session_at: "2026-11-20T16:00:00Z" },
      { session_id: "s00", therapist_id: ANA, text: "Antigua.", created_at: "2026-11-21T15:00:00Z", session_at: "2026-11-20T16:00:00Z" },
    ],
  });
  eq(
    [rec.patientName, rec.patientLine, rec.rangeTitle, rec.printedLine],
    ["Ana López", "Nac. 03/03/1991 (35 años) · Síndrome patelofemoral", "Notas del 29 nov al 5 dic 2026", "Impreso el 5 dic 2026, 23:10"],
    "print: title lines",
  );
  eq(rec.evaluations.map((e) => [e.title, e.signer]), [["Valoración inicial · 30 nov 2026", { name: "Ana Torres", license: "sin registrar" }]], "print: only the evaluation in the range, signed");
  eq(rec.notes.map((n) => [n.when, n.signer.name]), [["30 nov 2026, 10:00", "Ana Torres"], ["4 dic 2026, 10:00", "Luis Báez"]], "print: notes in the clinic's range, oldest first");
  eq([rec.notes[1].signer, rec.notes[1].pain, rec.notes[1].missing], [{ name: "Luis Báez", license: "1234567" }, "Dolor 3/10", "Falta: valoración"], "print: cédula, pain and gaps on each note");
  eq(rec.notes[0].addenda, [{ when: "1 dic 2026, 9:00", signer: { name: "Luis Báez", license: "1234567" }, text: "Corrijo: dolor 4/10." }], "print: an addendum under its note, with its own signer");
  eq(rec.lateAddenda, [{ noteWhen: "20 nov 2026, 10:00", when: "2 dic 2026, 9:00", signer: { name: "Ana Torres", license: "sin registrar" }, text: "Faltó anotar la fuerza." }], "print: a correction to an older note, written in the range, still prints");
  eq(rec.empty, false, "print: not empty");
  const none = buildPrintRecord({ patient, range: r({ desde: "2026-01-01", hasta: "2026-01-31" }), today: T, printedAt: "2026-12-06T05:10:00Z", staff, evaluations: [], sessions: [], addenda: [] });
  eq([none.empty, none.notes, none.lateAddenda], [true, [], []], "print: an empty range");
  const all = buildPrintRecord({ patient, range: r({ rango: "todo" }), today: T, printedAt: "2026-12-06T05:10:00Z", staff, evaluations: [], sessions: [session("s1", "2026-11-29T05:00:00Z")], addenda: [] });
  eq(all.notes.length, 1, "print: everything has no bounds");
  eq(buildPrintRecord({ patient, range: r({}), today: T, printedAt: "2026-12-06T05:10:00Z", staff: [], evaluations: [], sessions: [session("s3", "2026-12-04T16:00:00Z")], addenda: [] }).notes[0].signer, { name: "Alguien del equipo", license: "sin registrar" }, "print: an unknown author still gets a signature line");

  // Review fixes.
  const base1 = { patient, range: r({}), today: T, printedAt: "2026-12-06T05:10:00Z", staff, evaluations: [] as never[], sessions: [] as never[], addenda: [] as never[] };
  eq(
    buildPrintRecord({ ...base1, staff: [...staff], sessions: [session("s3", "2026-12-04T16:00:00Z", ANA), session("s4", "2026-12-04T17:00:00Z", ANA), session("s5", "2026-12-04T18:00:00Z", "x")] }).gaps,
    ["Ana Torres no tiene cédula profesional registrada.", "Una nota es de alguien que ya no aparece en Equipo."],
    "print: missing cédulas and unknown authors are named before printing, once each",
  );
  eq(buildPrintRecord({ ...base1, sessions: [session("s3", "2026-12-04T16:00:00Z")] }).gaps, [], "print: no gaps when every signer has a cédula");
  // A form date the AI misread (May instead of December) still prints by its confirm date.
  const misread = buildPrintRecord({ ...base1, evaluations: [{ data: { form_date: "2026-05-12" }, source: "photo", page_count: 1, confirmed_at: "2026-12-05T18:00:00Z", therapist_id: LUIS }] });
  eq(misread.evaluations.map((e) => e.title), ["Valoración inicial · 12 may 2026"], "print: an evaluation confirmed in the range prints, whatever its form date");
  eq(
    buildPrintRecord({ ...base1, evaluations: [{ data: {}, source: "voice", page_count: null, confirmed_at: "2026-12-01T18:00:00Z", therapist_id: LUIS }] }).evaluations.map((e) => e.title),
    ["Valoración inicial · 1 dic 2026"],
    "print: an evaluation without a form date goes by its confirm date",
  );
  // A note from before the range, confirmed in it, prints (the week it was confirmed), marked.
  const lateNote = buildPrintRecord({ ...base1, sessions: [{ ...session("s0", "2026-11-20T16:00:00Z"), confirmed_at: "2026-12-02T15:00:00Z" }, { ...session("s3", "2026-12-04T16:00:00Z"), confirmed_at: "2026-12-04T17:00:00Z" }] });
  eq(lateNote.notes.map((n) => [n.when, n.confirmedLate]), [["20 nov 2026, 10:00", "Confirmada el 2 dic 2026"], ["4 dic 2026, 10:00", null]], "print: a note confirmed late prints in the week it was confirmed");
  // The query's end bound and the pure filter agree: 05:59:59Z on the 6th is still the 5th.
  eq(buildPrintRecord({ ...base1, sessions: [session("e1", "2026-12-06T05:59:59Z"), session("e2", "2026-12-06T06:00:00Z")] }).notes.map((n) => n.key), ["note-e1"], "print: the last clinic day is included, the next one not");
  eq(buildPrintRecord({ ...base1, range: r({ rango: "todo" }), addenda: [{ session_id: "s0", therapist_id: ANA, text: "x", created_at: "2026-12-02T15:00:00Z", session_at: "2026-11-20T16:00:00Z" }] }).lateAddenda, [], "print: no late addenda when everything prints");
  // Extreme years fall back instead of reaching the database.
  eq([r({ desde: "0000-01-01" }).warning, r({ hasta: "9999-12-31" }).preset], ["No entendimos las fechas. Mostramos la última semana.", "semana"], "range: years outside 1900–2100 fall back");
}

// ---------------------------------------------------------------- plan panel (C-5) and pain chart (C-6)
{
  // 5 Dec 2026 is a Saturday: this week is Mon 30 Nov – Fri 4 Dec (+ today once logged).
  const T = "2026-12-05";
  const item = (id: string, over: Partial<PlanItemRowT>): PlanItemRowT => ({
    id, type: "exercise", name: id, sets: null, reps: null, hold_seconds: null, frequency_per_week: null, days_of_week: null, instructions: null, position: 0, ...over,
  });
  type PlanItemRowT = Parameters<typeof planView>[0][number]["plan_items"][number];
  const active = {
    id: "p2", start_date: "2026-11-20", end_date: null, status: "active" as const,
    plan_items: [
      item("a1", { type: "activity", name: "Correr 20 min", frequency_per_week: 3, position: 2 }),
      item("e2", { name: "Puente de glúteo", sets: 3, reps: 12, frequency_per_week: 3, days_of_week: [1, 3, 5], position: 1 }),
      item("e1", { name: "Sentadilla en pared", sets: 3, reps: 10, frequency_per_week: 7, position: 0 }),
    ],
  };
  const old = { id: "p1", start_date: "2026-11-01", end_date: "2026-11-20", status: "superseded" as const, plan_items: [item("o1", { name: "Caminar", type: "activity" })] };
  const log = (plan_item_id: string, log_date: string, done: boolean, comment: string | null = null) => ({ plan_item_id, log_date, done, comment });
  const logs = [
    log("e1", "2026-11-30", true), log("e2", "2026-11-30", true), // complete
    log("e1", "2026-12-01", true), // complete (what was logged was done)
    log("e1", "2026-12-02", false), log("e2", "2026-12-02", true), // partial
    // 3 Dec: no reply
    log("e1", "2026-12-04", false), log("e2", "2026-12-04", false), // none
  ];
  const pv = planView([old, active], T, logs);
  eq(pv.current?.title, "Desde 20 nov 2026", "plan: the active plan and its start");
  eq(
    pv.current?.lines,
    [
      { icon: "🏋️", text: "Sentadilla en pared 3×10, diario" },
      { icon: "🏋️", text: "Puente de glúteo 3×12, 3×/semana · lun, mié, vie" },
      { icon: "🚶", text: "Correr 20 min, 3×/semana" },
    ],
    "plan: lines as the patient sees them, in the plan's order, with named days",
  );
  eq(
    pv.current?.adherence,
    [
      { label: "Esta semana", text: "hizo sus ejercicios 3 de 5 días", detail: "2 completos · 1 parcial · 1 sin hacer · 1 sin respuesta" },
      { label: "Semana pasada", text: "hizo sus ejercicios 0 de 7 días", detail: "7 sin respuesta" },
    ],
    "plan: adherence this week (to yesterday) and last week, the prep brief's count",
  );
  eq(planView([active], T, [...logs, log("e1", T, true)]).current?.adherence[0].text, "hizo sus ejercicios 4 de 6 días", "plan: today counts once the patient logged it");
  eq(
    planView([{ ...active, plan_items: [active.plan_items[1]] }], T, logs).current?.adherence[0].text,
    "hizo sus ejercicios 2 de 3 días",
    "plan: only days an exercise is due count (lun, mié, vie)",
  );
  const fresh = planView([{ ...active, start_date: "2026-12-02" }], T, logs).current?.adherence;
  eq([fresh?.length, fresh?.[0].text], [1, "hizo sus ejercicios 1 de 3 días"], "plan: weeks start no earlier than the plan; no last week before it");
  eq(
    planView([active], "2026-11-30", []).current?.adherence,
    [
      { label: "Esta semana", text: "todavía no hay días que contar", detail: null },
      { label: "Semana pasada", text: "hizo sus ejercicios 0 de 7 días", detail: "7 sin respuesta" },
    ],
    "plan: Monday before the check-in still shows last week",
  );
  eq(planView([{ ...active, plan_items: [active.plan_items[0]] }], T, logs).current?.adherence, [], "plan: no adherence for a plan without exercises");
  eq(pv.past, [{ title: "1 nov 2026 – 20 nov 2026", lines: [{ icon: "🚶", text: "Caminar" }] }], "plan: earlier plans with their dates");
  const ended = planView([{ ...active, status: "ended" as const, end_date: "2026-12-03" }], T, logs);
  eq([ended.current, ended.past[0].title, ended.empty], [null, "20 nov 2026 – 3 dic 2026 · terminó con el alta", "Sin plan activo."], "plan: a discharged patient's plan is history");
  eq(planView([], T, []).empty, "Sin plan en casa. El terapeuta lo deja al confirmar una nota por WhatsApp.", "plan: empty state");

  // Pain: sessions and the patient's own logs, one point per patient day (the highest).
  const series = painSeries({
    sessions: [
      { session_at: "2026-10-02T16:00:00Z", pain_nprs: 6 },
      { session_at: "2026-11-20T17:00:00Z", pain_nprs: 3 },
      { session_at: "2026-11-25T17:00:00Z", pain_nprs: null },
    ],
    exerciseLogs: [
      { log_date: "2026-11-13", pain_nprs: 2 },
      { log_date: "2026-11-13", pain_nprs: 4 },
      { log_date: "2026-11-14", pain_nprs: null },
    ],
    // 14 Nov 03:00 UTC is 13 Nov 21:00 at the clinic.
    activityLogs: [
      { logged_at: "2026-11-14T03:00:00Z", pain_nprs: 5 },
      { logged_at: "2026-12-05T20:00:00Z", pain_nprs: 2 },
    ],
  });
  eq(series.session.map((p) => [p.date, p.value]), [["2026-10-02", 6], ["2026-11-20", 3]], "pain: sessions with a pain score, oldest first");
  eq(series.patient.map((p) => [p.date, p.value]), [["2026-11-13", 5], ["2026-12-05", 2]], "pain: the patient's highest pain per clinic day");
  eq(series.summary, "En sesión: de 6/10 (2 oct 2026) a 3/10 (20 nov 2026). Último registro del paciente: 2/10 (5 dic 2026).", "pain: a one-line read");
  eq(painSeries({ sessions: [{ session_at: "2026-10-02T16:00:00Z", pain_nprs: 6 }], exerciseLogs: [], activityLogs: [] }).summary, "En sesión: 6/10 (2 oct 2026).", "pain: one session");
  eq(painSeries({ sessions: [], exerciseLogs: [], activityLogs: [] }).summary, null, "pain: nothing to say without data");

  const ch = painChart(series, { width: 600, height: 200 });
  eq(ch.yTicks.map((t) => t.label), ["0", "5", "10"], "chart: a fixed 0–10 scale");
  eq([ch.yTicks[0].y, ch.yTicks[2].y], [ch.plot.y0, ch.plot.y1], "chart: 0 at the bottom, 10 at the top");
  eq([ch.session[0].x, ch.patient[ch.patient.length - 1].x], [ch.plot.x0, ch.plot.x1], "chart: from the first point to the last");
  eq(ch.session[0].title, "6/10 · 2 oct 2026 · sesión", "chart: each marker says what it is");
  eq(ch.sessionPath.startsWith(`M${ch.plot.x0} `), true, "chart: the session line starts at the first session");
  eq(ch.xTicks.length >= 2 && ch.xTicks.length <= 5, true, "chart: two to five date ticks");
  const single = painChart(painSeries({ sessions: [{ session_at: "2026-10-02T16:00:00Z", pain_nprs: 6 }], exerciseLogs: [], activityLogs: [] }), { width: 600, height: 200 });
  eq([single.session.length, Number.isFinite(single.session[0].x)], [1, true], "chart: one point still draws");
  eq(single.xTicks.every((t) => t.x >= single.plot.x0 && t.x <= single.plot.x1), true, "chart: date ticks stay inside the plot when all points share a day");
  const sameDay = painSeries({ sessions: [{ session_at: "2026-11-23T16:00:00Z", pain_nprs: 3 }, { session_at: "2026-11-23T16:01:00Z", pain_nprs: 2 }], exerciseLogs: [], activityLogs: [] });
  eq(sameDay.summary, "En sesión: de 3/10 a 2/10 (23 nov 2026).", "pain: two sessions on one day name the day once");

  // Review fixes.
  eq(
    planView([{ ...active, plan_items: [item("e9", { name: "Plancha", days_of_week: [] })] }], T, logs).current?.adherence,
    [{ label: "Esta semana", text: "todavía no hay días que contar", detail: null }],
    "plan: an empty day list is never due, as in the check-in",
  );
  eq(
    planView([{ ...active, start_date: "2026-12-03" }], T, logs).current?.adherence[0].text,
    "hizo sus ejercicios 0 de 1 día",
    "plan: the day a new plan starts counts only if it was logged on the new plan",
  );
  const guessed = painSeries({
    sessions: [],
    exerciseLogs: [{ log_date: "2026-12-05", pain_nprs: 3 }],
    activityLogs: [{ logged_at: "2026-12-05T20:00:00Z", pain_nprs: 9, activity: "Reporte del paciente" }],
  });
  eq(guessed.patient.map((p) => p.value), [3], "pain: a red-flag report's guessed number is not plotted");
  const both = painChart(painSeries({ sessions: [{ session_at: "2026-11-20T16:00:00Z", pain_nprs: 3 }], exerciseLogs: [{ log_date: "2026-11-20", pain_nprs: 3 }], activityLogs: [] }), { width: 360, height: 170 });
  eq(both.patient[0].x !== both.session[0].x, true, "chart: a patient point on a session's day is nudged so both show");
}

// ---------------------------------------------------------------- addenda (C-8)
{
  eq(addendumText("  Dolor 4/10, no 3/10.  "), { ok: true, text: "Dolor 4/10, no 3/10." }, "addendum: trimmed, kept as written");
  eq(addendumText("Primera línea\r\n\r\n\r\n\r\nSegunda"), { ok: true, text: "Primera línea\n\nSegunda" }, "addendum: line breaks kept, long gaps collapsed");
  eq(addendumText("   \n  "), { ok: false, error: "Escribe la adenda." }, "addendum: empty is refused");
  eq(addendumText(null), { ok: false, error: "Escribe la adenda." }, "addendum: missing is refused");
  eq(addendumText("x".repeat(ADDENDUM_MAX)).ok, true, "addendum: up to the limit");
  eq(addendumText("x".repeat(ADDENDUM_MAX + 1)), { ok: false, error: "La adenda es muy larga: máximo 2,000 caracteres." }, "addendum: too long is refused");
  eq([canAddAddendum({ role: "therapist" }), canAddAddendum({ role: "coordinator" })], [true, false], "addendum: therapists only");
  // A repeat of the same submission (same addendum id) is recognised by its content, so a retry
  // after a dropped connection reports success instead of saving twice or failing.
  const input = { session_id: "s1", therapist_id: ANA, text: "Dolor 4/10." };
  eq(sameAddendum({ ...input }, input), true, "addendum: the same id with the same note, author and text is the same addendum");
  eq(sameAddendum({ ...input, text: "Otra cosa." }, input), false, "addendum: an id reused for other words is refused");
  eq(sameAddendum({ ...input, therapist_id: LUIS }, input), false, "addendum: an id reused by someone else is refused");
  eq(sameAddendum(null, input), false, "addendum: no row, not the same");
  eq(addendumText("a\n \n \n \nb"), { ok: true, text: "a\n\nb" }, "addendum: blank lines with spaces collapse too");
  const once = addendumText("  Uno\r\n\r\n\r\n  dos  ");
  eq(once.ok && addendumText(once.text), once, "addendum: normalising twice changes nothing (what was reviewed is what is saved)");
}

// ---------------------------------------------------------------- Pendientes (onboarding screen 3)
{
  const pp = (over: Partial<PendingPatient> & { id: string; full_name: string }): PendingPatient => ({
    phone: "+5215500009001",
    intake_reason: null,
    assigned_therapist_id: ANA,
    status: "active",
    last_visit_at: null,
    consent_at: "2026-11-20T16:00:00Z",
    sessions: [{ count: 1 }],
    initial_evaluations: [{ count: 1 }],
    ...over,
  });
  const P1 = "a0000000-0000-4000-8000-000000000001";
  const P2 = "a0000000-0000-4000-8000-000000000002";
  const P3 = "a0000000-0000-4000-8000-000000000003";
  const byId = new Map(staff.map((s) => [s.id, s]));

  // The five items, exactly as the onboarding spec defines them.
  eq(missingItems(pp({ id: P1, full_name: "Completa" }), byId), [], "pendientes: nothing missing");
  eq(
    missingItems(pp({ id: P1, full_name: "Nueva", assigned_therapist_id: null, phone: null, consent_at: null, sessions: [{ count: 0 }], initial_evaluations: [{ count: 0 }] }), byId),
    ["therapist", "phone", "consent", "evaluation", "note"],
    "pendientes: an empty import misses all five, in column order",
  );
  eq(missingItems(pp({ id: P1, full_name: "X", assigned_therapist_id: OLD }), byId), ["therapist"], "pendientes: a therapist out of the team counts as missing");
  eq(missingItems(pp({ id: P1, full_name: "X", assigned_therapist_id: COORD }), byId), ["therapist"], "pendientes: a coordinator is not a therapist");
  eq(missingItems(pp({ id: P1, full_name: "X", assigned_therapist_id: "99999999-9999-4999-8999-999999999999" }), byId), ["therapist"], "pendientes: an unknown therapist counts as missing");
  eq(missingItems(pp({ id: P1, full_name: "X", sessions: null, initial_evaluations: [] }), byId), ["evaluation", "note"], "pendientes: no embedded count reads as none");

  // The address: everyone by default (an onboarding screen), unknown values fall back.
  eq(pendingParams({}, activeTherapistIds), { q: "", therapist: "all", missing: null, all: false }, "pendientes: default view");
  eq(
    pendingParams({ q: " lucía ", terapeuta: LUIS, falta: "aviso", ver: "todos" }, activeTherapistIds),
    { q: "lucía", therapist: LUIS, missing: "consent", all: true },
    "pendientes: params read",
  );
  eq(pendingParams({ terapeuta: OLD, falta: "nada" }, activeTherapistIds), { q: "", therapist: "all", missing: null, all: false }, "pendientes: unknown therapist and item fall back");
  eq(pendingParams({ terapeuta: "sin" }, activeTherapistIds).therapist, "none", "pendientes: unassigned filter");
  eq(pendingHref({ q: "", therapist: "all", missing: null, all: false }), "/pacientes/pendientes", "pendientes: default address is plain");
  eq(pendingHref({ q: "ana", therapist: "none", missing: "evaluation", all: true }), "/pacientes/pendientes?q=ana&terapeuta=sin&falta=valoracion&ver=todos", "pendientes: address round trip");
  const back = pendingParams(Object.fromEntries(new URL(`http://x${pendingHref({ q: "a b", therapist: LUIS, missing: "note", all: false })}`).searchParams), activeTherapistIds);
  eq(back, { q: "a b", therapist: LUIS, missing: "note", all: false }, "pendientes: href parses back to the same view");

  const list: PendingPatient[] = [
    pp({ id: P1, full_name: "Lucía Prueba", consent_at: null, initial_evaluations: [{ count: 0 }], sessions: [{ count: 0 }], last_visit_at: "2026-11-28T16:00:00Z" }),
    pp({ id: P2, full_name: "Pedro Sintético", assigned_therapist_id: null, initial_evaluations: [{ count: 0 }], sessions: [{ count: 0 }] }),
    pp({ id: P3, full_name: "Carla Completa", assigned_therapist_id: LUIS }),
    pp({ id: "p-demo", full_name: "Demo Práctica AT", intake_reason: DEMO_REASON, consent_at: null }),
    pp({ id: "p-baja", full_name: "Beto Baja", status: "discharged", consent_at: null }),
    pp({ id: "p-old", full_name: "Óscar Huérfano", assigned_therapist_id: OLD, phone: null, last_visit_at: "2026-12-01T16:00:00Z" }),
  ];
  const base = { patients: list, staff, truncated: false };
  const view = buildPendingView({ ...base, params: pendingParams({}, activeTherapistIds) });
  eq(view.rows.map((r) => r.name), ["Lucía Prueba", "Pedro Sintético", "Óscar Huérfano"], "pendientes: only active, non-practice patients with something missing; most missing first, then last visit");
  eq(view.counts, { therapist: 2, phone: 1, consent: 1, evaluation: 2, note: 2 }, "pendientes: counts per item");
  eq([view.withPending, view.totalActive], [3, 4], "pendientes: 3 of 4 active patients have something missing");
  const lucia = view.rows[0];
  eq(
    { therapist: lucia.therapist, expected: lucia.expected, done: lucia.done, missingText: lucia.missingText, canWelcome: lucia.canWelcome, href: lucia.href },
    { therapist: "Ana Torres", expected: ANA, done: { therapist: true, phone: true, consent: false, evaluation: false, note: false }, missingText: "Falta: aviso de privacidad, valoración, nota", canWelcome: true, href: `/pacientes/${P1}` },
    "pendientes: a row",
  );
  const oscar = view.rows[2];
  eq([oscar.therapist, oscar.expected, oscar.phone, oscar.canWelcome], ["Olga Vieja (fuera del equipo)", OLD, null, false], "pendientes: out-of-team therapist shown, expected kept for compare-and-set; no phone, no welcome");
  eq(view.rows[1].therapist, "Sin asignar", "pendientes: unassigned label");

  const all = buildPendingView({ ...base, params: pendingParams({ ver: "todos" }, activeTherapistIds) });
  eq(all.rows.map((r) => [r.name, r.missingText]), [["Lucía Prueba", "Falta: aviso de privacidad, valoración, nota"], ["Pedro Sintético", "Falta: terapeuta, valoración, nota"], ["Óscar Huérfano", "Falta: terapeuta, teléfono"], ["Carla Completa", "✓ Completo"]], "pendientes: 'Ver todos' adds the complete ones last");
  const consentOnly = buildPendingView({ ...base, params: pendingParams({ falta: "aviso" }, activeTherapistIds) });
  eq(consentOnly.rows.map((r) => r.name), ["Lucía Prueba"], "pendientes: filter by one item");
  eq(consentOnly.counts, view.counts, "pendientes: the counts ignore the item filter (they are the filter's choices)");
  eq(
    consentOnly.filters.map((f) => [f.label, f.count, f.current, f.href]),
    [
      ["Sin terapeuta", 2, false, "/pacientes/pendientes?falta=terapeuta"],
      ["Sin teléfono", 1, false, "/pacientes/pendientes?falta=telefono"],
      ["Sin aviso de privacidad", 1, true, "/pacientes/pendientes?falta=aviso"],
      ["Sin valoración", 2, false, "/pacientes/pendientes?falta=valoracion"],
      ["Sin nota", 2, false, "/pacientes/pendientes?falta=nota"],
    ],
    "pendientes: item filters with counts and the current one marked",
  );
  eq(consentOnly.clearHref, "/pacientes/pendientes", "pendientes: clearing the item filter keeps the rest");
  const luisOnly = buildPendingView({ ...base, params: pendingParams({ terapeuta: LUIS, ver: "todos" }, activeTherapistIds) });
  eq([luisOnly.rows.map((r) => r.name), luisOnly.counts.consent], [["Carla Completa"], 0], "pendientes: the therapist filter narrows rows and counts");
  eq(buildPendingView({ ...base, params: pendingParams({ q: "pedro" }, activeTherapistIds) }).rows.map((r) => r.name), ["Pedro Sintético"], "pendientes: search by name");

  // Empty states: no active patients, nothing missing, a filter with no match.
  eq(buildPendingView({ ...base, patients: [list[3], list[4]], params: pendingParams({}, activeTherapistIds) }).empty, { kind: "no-patients" }, "pendientes: no active patients");
  eq(buildPendingView({ ...base, patients: [list[2]], params: pendingParams({}, activeTherapistIds) }).empty, { kind: "all-done", allHref: "/pacientes/pendientes?ver=todos" }, "pendientes: nothing missing");
  eq(buildPendingView({ ...base, params: pendingParams({ q: "nadie" }, activeTherapistIds) }).empty, { kind: "no-match", clearHref: "/pacientes/pendientes" }, "pendientes: no match");
  eq(view.empty, null, "pendientes: rows, no empty state");
  eq(view.countText, "3 con pendientes de 4 activos", "pendientes: count line");
  eq(consentOnly.countText, "1 sin aviso de privacidad de 4 activos", "pendientes: count line names the item filtered");
  eq(all.countText, "4 activos · 3 con pendientes", "pendientes: count line when showing everyone");

  // Reasignar: each selected patient comes with the therapist the page showed (compare-and-set).
  eq(parseSelection([`${P1}:${ANA}`, `${P2}:`, `${P1}:${ANA}`]), [{ id: P1, expected: ANA }, { id: P2, expected: null }], "reassign: selection parsed, duplicates dropped");
  eq(parseSelection(["nope:", `${P1}:x`, 7]), null, "reassign: a malformed entry refuses the whole selection");
  eq(parseSelection([]), null, "reassign: nothing selected");
  const sel = [
    { id: P1, expected: ANA },
    { id: P2, expected: null },
    { id: P3, expected: LUIS },
    { id: "a0000000-0000-4000-8000-000000000004", expected: OLD },
  ];
  eq(
    reassignPlan(sel, ANA, activeTherapistIds),
    { ok: true, groups: [{ expected: null, ids: [P2] }, { expected: LUIS, ids: [P3] }, { expected: OLD, ids: ["a0000000-0000-4000-8000-000000000004"] }], already: 1 },
    "reassign: grouped by the therapist each row had; rows already with the receiver are left alone",
  );
  eq(reassignPlan(sel, OLD, activeTherapistIds), { ok: false, error: "Elige a un terapeuta activo." }, "reassign: only an active therapist receives");
  eq(reassignPlan(sel, COORD, activeTherapistIds), { ok: false, error: "Elige a un terapeuta activo." }, "reassign: never a coordinator");
  eq(reassignText({ receiver: "Ana Torres", selected: 4, moved: 3, already: 1 }), { ok: true, title: "✅ 3 pacientes pasaron a Ana Torres.", note: "1 ya era de Ana Torres." }, "reassign: result");
  eq(reassignText({ receiver: "Ana Torres", selected: 3, moved: 1, already: 0 }), { ok: true, title: "✅ 1 paciente pasó a Ana Torres.", note: "2 ya habían cambiado de terapeuta: revisa la lista." }, "reassign: rows changed meanwhile are reported");
  eq(reassignText({ receiver: "Ana Torres", selected: 2, moved: 0, already: 0 }), { ok: false, title: "No se pasó ningún paciente.", note: "2 ya habían cambiado de terapeuta: revisa la lista." }, "reassign: nothing moved is not a success (the selection stays)");
  eq(reassignText({ receiver: "Ana Torres", selected: 2, moved: 0, already: 2 }), { ok: true, title: "✅ Los 2 ya eran de Ana Torres.", note: null }, "reassign: all already with the receiver is done, said plainly");
  eq(reassignText({ receiver: "Ana Torres", selected: 1, moved: 0, already: 1 }), { ok: true, title: "✅ Ya era de Ana Torres.", note: null }, "reassign: one already with the receiver");
  eq(reassignText({ receiver: "Ana Torres", selected: 3, moved: 0, already: 1 }), { ok: false, title: "No se pasó ningún paciente.", note: "1 ya era de Ana Torres. 2 ya habían cambiado de terapeuta: revisa la lista." }, "reassign: some already, the rest changed meanwhile");
  eq(reassignButton(1, "Luis Báez"), "Pasar 1 paciente a Luis Báez", "reassign: button says exactly what happens");
  eq(reassignButton(8, "Luis Báez"), "Pasar 8 pacientes a Luis Báez", "reassign: plural button");

  // Enviar bienvenida: only selected patients without the notice and with a phone; at most 50.
  eq(welcomeSummary(["sent", "sent", "already_consented", "error", "no_phone", "discharged"]), "✅ Enviada a 2. 1 ya había aceptado el aviso. 1 sin teléfono. 1 ya no está activo. No se pudo enviar a 1: intenta más tarde.", "welcome: outcomes counted");
  eq(welcomeSummary(["sent"]), "✅ Enviada a 1.", "welcome: one sent");
  eq(welcomeSummary(["sent", "already_sent", "already_sent"]), "✅ Enviada a 1. 2 ya la recibieron en los últimos 30 días.", "welcome: recently welcomed are not sent again");
  eq(welcomeSummary(["already_sent"]), "1 ya la recibió en los últimos 30 días.", "welcome: one recently welcomed");
  const SID = "HX0000000000000000000000000000test";
  eq(
    [...recentlyWelcomed([{ phone: "+5215500009001", body: `[template ${SID}] {"1":"Ana"}` }, { phone: "+5215500009002", body: "[template HXother] {}" }, { phone: "+5215500009003", body: "hola" }, { phone: "+5215500009004", body: null }], SID)],
    ["+5215500009001"],
    "welcome: only this template's sends count as welcomed",
  );
  eq(WELCOME_RESEND_DAYS, 30, "welcome: not sent again within 30 days");
  eq(welcomeSummary(["no_template", "no_template"]), "Falta aprobar la plantilla de bienvenida.", "welcome: no template");
  eq(welcomeSummary(["error"]), "No se pudo enviar a 1: intenta más tarde.", "welcome: none sent");
  eq(welcomeButton(12), "Enviar bienvenida a 12", "welcome: button");
  eq(welcomeButton(0), "Enviar bienvenida", "welcome: no count when nobody selected needs it");
  eq(WELCOME_MAX, 50, "welcome: at most 50 per click");
}
// ---------------------------------------------------------------- handoff page and ask box (C-9, C-10)
{
  // WhatsApp formatting, rendered: *bold* segments, "• " bullets, blank lines between blocks.
  eq(
    richLines("🔄 *Traspaso · Lucía*\nDx: esguince\n\n📖 *Evolución:*\n• Dolor de 7 a 3 (12 nov; 26 nov)"),
    [
      { kind: "text", parts: [{ text: "🔄 ", bold: false }, { text: "Traspaso · Lucía", bold: true }] },
      { kind: "text", parts: [{ text: "Dx: esguince", bold: false }] },
      { kind: "gap", parts: [] },
      { kind: "text", parts: [{ text: "📖 ", bold: false }, { text: "Evolución:", bold: true }] },
      { kind: "bullet", parts: [{ text: "Dolor de 7 a 3 (12 nov; 26 nov)", bold: false }] },
    ],
    "brief: bold, bullets and gaps",
  );
  eq(richLines("2 * 3 = 6"), [{ kind: "text", parts: [{ text: "2 * 3 = 6", bold: false }] }], "brief: a lone asterisk stays as typed");
  eq(richLines("a\n\n\n\nb").map((l) => l.kind), ["text", "gap", "text"], "brief: several blank lines are one gap");
  eq(
    crmText("No pude redactar la evolución; usa 💬 para preguntar."),
    "No pude redactar la evolución; usa «Pregunta sobre este paciente» en su página.",
    "brief: the WhatsApp-only hint becomes the CRM's",
  );
  eq(askQuestion("  ¿Cómo va el dolor?  "), { ok: true, text: "¿Cómo va el dolor?" }, "ask: question trimmed");
  eq(askQuestion(" "), { ok: false, error: "Escribe una pregunta." }, "ask: empty refused");
  eq(askQuestion(42), { ok: false, error: "Escribe una pregunta." }, "ask: missing refused");
  eq(askQuestion("x".repeat(ASK_MAX + 1)), { ok: false, error: "La pregunta es muy larga: máximo 500 caracteres." }, "ask: too long refused");
  eq(
    askHistory(JSON.stringify([{ q: "uno", a: "A1" }, { q: "dos", a: "A2" }, { q: "tres", a: "A3" }, { q: "cuatro", a: "A4" }])),
    [{ q: "dos", a: "A2" }, { q: "tres", a: "A3" }, { q: "cuatro", a: "A4" }],
    "ask: the last 3 turns are the context",
  );
  const capped = askHistory(JSON.stringify([{ q: "x".repeat(400), a: "y".repeat(700) }]));
  eq([capped[0].q.length, capped[0].a.length], [300, 600], "ask: turns are capped as on WhatsApp");
  eq(askHistory("not json"), [], "ask: a broken history is ignored");
  eq(askHistory(JSON.stringify([{ q: 1 }, "x", { q: "ok", a: "bien" }])), [{ q: "ok", a: "bien" }], "ask: malformed turns dropped");
  eq(askHistory(null), [], "ask: no history");
  eq([canAsk({ role: "therapist" }), canAsk({ role: "coordinator" })], [true, false], "ask: therapists only");
  eq(richLines("2 * 3 * 4"), [{ kind: "text", parts: [{ text: "2 * 3 * 4", bold: false }] }], "brief: asterisks with spaces are not bold (as WhatsApp)");
  eq(richLines("*a* y *b c*").map((l) => l.parts.filter((p) => p.bold).map((p) => p.text)), [["a", "b c"]], "brief: several bold segments");
  // Person 1's texts, imported, so a change there is caught here.
  eq([crmText(AI_FAILED).includes("💬"), crmText(NOTHING_CONFIRMED).includes("💬")], [false, false], "brief: no WhatsApp-only hint left in the handoff's fallbacks");
  eq(crmText(NOTHING_CONFIRMED).endsWith("usa «Pregunta sobre este paciente» en su página."), true, "brief: the fallback points to the CRM's ask box");
  eq(askQuestion("¿Y la\n\trodilla?"), { ok: true, text: "¿Y la rodilla?" }, "ask: line breaks and tabs collapse");
  eq(askHistory(JSON.stringify({ q: "a", a: "b" })), [], "ask: a history that is not a list is ignored");
  eq(askHistory(JSON.stringify([{ q: "", a: "b" }, { q: "ok", a: "" }])), [], "ask: empty turns dropped");
  eq([isUuid("633361ca-2ad8-46c4-9d73-71e9261dc220"), isUuid("-".repeat(36)), isUuid(7)], [true, false, false], "ids: strict UUID");
  const guarded = { timeline: [], worked: [], precautions: [], openQuestions: ["¿Se descartó lesión?"] };
  eq([handoffFor(guarded, { role: "therapist" })?.openQuestions.length, handoffFor(guarded, { role: "coordinator" })?.openQuestions.length, handoffFor(null, { role: "coordinator" })], [1, 0, null], "handoff: the AI's open questions (an opinion) are for therapists only");
}
if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall CRM checks passed");
