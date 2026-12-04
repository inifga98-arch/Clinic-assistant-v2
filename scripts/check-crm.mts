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

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall CRM checks passed");
