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

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall CRM checks passed");
