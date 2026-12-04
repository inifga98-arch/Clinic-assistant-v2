// Equipo (staff screen) rules: input checks, who may lose admin or be deactivated, who can receive
// patients, duplicate messages, list rows and the "Listo" message. Pure: no runtime "@/" imports
// and no "server-only", so scripts/check-crm.mts can test it.
// Design: docs/superpowers/specs/2026-12-04-crm-equipo-design.md

import { displayPhone, parsePatientPhone } from "../../../lib/agents/therapist/intake-logic";
import { loginEmail } from "./login-logic";
import { LIST_PATH } from "./patient-list";

export const STAFF_PATH = "/equipo";

export type StaffRole = "therapist" | "coordinator";

/** A staff row as the Equipo pages read it (the admin's own clinic only). */
export type StaffMember = {
  id: string;
  full_name: string;
  role: StaffRole;
  active: boolean;
  is_admin: boolean;
  email: string | null;
  phone: string | null;
  license_no: string | null;
};

export const STAFF_COLUMNS = "id, full_name, role, active, is_admin, email, phone, license_no";

/** What the add and edit forms save. */
export type StaffValue = {
  full_name: string;
  role: StaffRole;
  email: string | null;
  phone: string | null;
  license_no: string | null;
  is_admin: boolean;
};

export type StaffField = "full_name" | "role" | "email" | "phone" | "license_no" | "is_admin";
export type StaffErrors = Partial<Record<StaffField, string>>;
export type StaffValidation = { ok: true; value: StaffValue } | { ok: false; errors: StaffErrors };

const MAX_NAME = 120;

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export const ROLE_LABELS: Record<StaffRole, string> = { therapist: "Terapeuta", coordinator: "Coordinación" };

export function roleLabel(role: StaffRole): string {
  return ROLE_LABELS[role];
}

/**
 * The form's fields (strings; the admin checkbox is "on" when ticked). The same function runs in
 * the server action, so a tampered post gets the same checks. A coordinator never keeps a phone
 * or cédula: the database refuses a coordinator's phone, and the router would greet them as a
 * therapist.
 */
export function validateStaffInput(raw: Record<string, unknown>): StaffValidation {
  const errors: StaffErrors = {};

  const full_name = text(raw.full_name).replace(/\s+/g, " ");
  if (full_name.length > MAX_NAME) errors.full_name = `El nombre es muy largo (máximo ${MAX_NAME} letras).`;
  else if (full_name.split(" ").filter(Boolean).length < 2) errors.full_name = "Escribe nombre y apellido.";

  const role = raw.role === "therapist" || raw.role === "coordinator" ? raw.role : null;
  if (!role) errors.role = "Elige un rol.";

  const emailText = text(raw.email);
  const email = emailText ? loginEmail(emailText) : null;
  if (emailText && !email) errors.email = "Escribe un correo válido, por ejemplo nombre@clinica.com.";
  else if (!emailText && role === "coordinator") errors.email = "Coordinación entra solo al CRM: escribe su correo.";

  const is_admin = raw.is_admin === "on" || raw.is_admin === "true" || raw.is_admin === true;
  if (is_admin && !emailText) errors.is_admin = "Para administrar el equipo necesita correo: así entra al CRM.";

  let phone: string | null = null;
  let license_no: string | null = null;
  if (role === "therapist") {
    phone = parsePatientPhone(text(raw.phone) || null);
    if (!phone) errors.phone = "Escribe su WhatsApp a 10 dígitos, por ejemplo 55 1234 5678.";
    const cedula = text(raw.license_no).replace(/\s+/g, "");
    if (cedula && !/^\d{5,10}$/.test(cedula)) errors.license_no = "La cédula son solo números, por ejemplo 12345678.";
    license_no = cedula || null;
  }

  if (Object.keys(errors).length || !role) return { ok: false, errors };
  return { ok: true, value: { full_name, role, email, phone, license_no, is_admin } };
}

// ---------------------------------------------------------------- rules

const LAST_ADMIN = "Tiene que quedar al menos una persona que administre el equipo.";

function activeAdmins(staff: StaffMember[]): StaffMember[] {
  return staff.filter((s) => s.active && s.is_admin);
}

/** Taking admin away from `targetId`: never your own, never the clinic's last active admin. */
export function canRemoveAdmin(staff: StaffMember[], targetId: string, viewerId: string): string | null {
  if (targetId === viewerId) return "No puedes quitarte el permiso a ti. Pídeselo a otra persona que administre el equipo.";
  const admins = activeAdmins(staff);
  if (admins.some((a) => a.id === targetId) && admins.length <= 1) return LAST_ADMIN;
  return null;
}

/** Deactivating `targetId`: not yourself, not the last active admin, not someone already out. */
export function canDeactivate(staff: StaffMember[], targetId: string, viewerId: string): string | null {
  const target = staff.find((s) => s.id === targetId);
  if (!target?.active) return "Ya está fuera del equipo.";
  if (targetId === viewerId) return "No puedes desactivarte a ti. Pídeselo a otra persona que administre el equipo.";
  const admins = activeAdmins(staff);
  if (target.is_admin && admins.length <= 1) return LAST_ADMIN;
  return null;
}

/**
 * Your own email is your login. If you are the clinic's only admin, a typo would leave nobody able
 * to open Equipo, so another admin has to exist first.
 */
export function canChangeOwnEmail(staff: StaffMember[], viewerId: string): string | null {
  const others = activeAdmins(staff).filter((a) => a.id !== viewerId);
  if (others.length) return null;
  return "Eres la única persona que administra el equipo: con un correo mal escrito nadie podría entrar a Equipo. Primero da permiso a otra persona.";
}

/** Coordinators are never assigned patients, so a therapist with active patients stays one. */
export function canChangeRole(from: StaffRole, to: StaffRole, activePatients: number): string | null {
  if (from !== "therapist" || to !== "coordinator" || activePatients === 0) return null;
  const one = activePatients === 1;
  return `Tiene ${activePatients} ${one ? "paciente activo" : "pacientes activos"} y Coordinación no lleva pacientes. Primero pasa ${one ? "su paciente" : "sus pacientes"} a otra persona.`;
}

const byName = (a: { full_name: string }, b: { full_name: string }) => a.full_name.localeCompare(b.full_name, "es");

/** Who can take the patients of someone leaving: active therapists other than them. */
export function receiverOptions(staff: StaffMember[], leavingId: string): { id: string; full_name: string }[] {
  return staff
    .filter((s) => s.active && s.role === "therapist" && s.id !== leavingId)
    .sort(byName)
    .map(({ id, full_name }) => ({ id, full_name }));
}

// ---------------------------------------------------------------- duplicates

/** Someone who already has this phone or email, in any clinic. */
export type Owner = {
  kind: "staff" | "patient";
  id: string;
  full_name: string;
  clinic_id: string;
  /** Staff: still in the team. Patients: not discharged. */
  active: boolean;
};

/**
 * The message for a taken phone or email, or null when it's the person being edited. Another
 * clinic's people are never named. Someone who left this clinic gets a reactivate link on the
 * add form (`reactivateId`), not when editing someone else.
 */
export function duplicateError(input: {
  field: "phone" | "email";
  owner: Owner;
  clinicId: string;
  /** The person being edited; null on the add form. */
  selfId: string | null;
}): { message: string; reactivateId?: string } | null {
  const { field, owner, clinicId, selfId } = input;
  if (owner.kind === "staff" && owner.id === selfId) return null;
  const what = field === "phone" ? "Ese número" : "Ese correo";
  const onePerson = field === "phone" ? " Un número es una sola persona." : "";
  if (owner.clinic_id !== clinicId) return { message: `${what} ya está registrado en Bitácora con otra persona.${onePerson}` };
  if (owner.kind === "patient") return { message: `${what} ya es de ${owner.full_name} (paciente).${onePerson}` };
  if (owner.active) return { message: `${what} ya es de ${owner.full_name}.${onePerson}` };
  if (selfId === null && field === "phone") {
    return {
      message: `${what} es de ${owner.full_name} (fuera del equipo). En vez de agregar otra vez, reactiva su cuenta.`,
      reactivateId: owner.id,
    };
  }
  return { message: `${what} es de ${owner.full_name} (fuera del equipo).` };
}

// ---------------------------------------------------------------- list

export type StaffListRow = {
  id: string;
  name: string;
  role: string;
  badges: string[];
  phone: string | null;
  email: string | null;
  license: string | null;
  /** Active non-practice patients; null for coordinators. */
  patients: number | null;
  patientsHref: string | null;
  /** Patients left on someone out of the team or on a coordinator: something to fix. */
  leftover: string | null;
  href: string;
};

function patientCount(n: number): string {
  return n === 1 ? "1 paciente activo" : `${n} pacientes activos`;
}

export function staffPath(id: string): string {
  return `${STAFF_PATH}/${id}`;
}

/**
 * `activeCounts`: active patients per staff id, practice patients left out. Counted for everyone,
 * so patients stranded on someone who left (or on a coordinator) show up instead of hiding.
 */
export function staffRowsView(
  staff: StaffMember[],
  activeCounts: Record<string, number>,
  viewerId: string,
): { current: StaffListRow[]; former: StaffListRow[] } {
  const row = (s: StaffMember): StaffListRow => {
    const count = activeCounts[s.id] ?? 0;
    const patients = s.role === "therapist" || count > 0 ? count : null;
    const stranded = count > 0 && (!s.active || s.role === "coordinator");
    return {
      id: s.id,
      name: s.full_name,
      role: roleLabel(s.role),
      badges: [...(s.is_admin ? ["Admin"] : []), ...(s.id === viewerId ? ["Tú"] : [])],
      phone: s.phone ? displayPhone(s.phone) : null,
      email: s.email,
      license: s.license_no,
      patients,
      patientsHref: s.active && s.role === "therapist" && count ? `${LIST_PATH}?terapeuta=${s.id}` : null,
      leftover: stranded ? `Aún tiene ${patientCount(count)}` : null,
      href: staffPath(s.id),
    };
  };
  const sorted = [...staff].sort(byName);
  return { current: sorted.filter((s) => s.active).map(row), former: sorted.filter((s) => !s.active).map(row) };
}

// ---------------------------------------------------------------- after saving

export type ListoView = {
  /** The text the admin copies into their own WhatsApp (WhatsApp formatting: *bold*). */
  message: string;
  /** Opens the admin's WhatsApp on that therapist's chat with the message ready; null for coordinators. */
  whatsappHref: string | null;
  warnings: string[];
};

/** wa.me wants the number without "+"; Mexican mobiles go without WhatsApp's "1". */
function waNumber(e164: string): string {
  const mx = /^\+521(\d{10})$/.exec(e164);
  return mx ? `52${mx[1]}` : e164.replace(/\D/g, "");
}

/**
 * What the admin sends the new person. We send nothing ourselves: WhatsApp lets a business answer
 * only someone who wrote first (the 24 h rule), so the person writes *hola* and gets the welcome.
 */
export function listoView(input: {
  name: string;
  role: StaffRole;
  email: string | null;
  phone: string | null;
  /** The clinic's Bitácora WhatsApp number (E.164), or null if nobody set it. */
  clinicNumber: string | null;
  /** The Twilio Sandbox code ("east-people") while the clinic uses the Sandbox. */
  sandboxJoin: string | null;
  /** The practice patient's name, or null (none, or already discharged after practicing). */
  demo: string | null;
  /** It couldn't be created just now: say so. */
  demoFailed?: boolean;
  siteUrl: string;
}): ListoView {
  const first = input.name.trim().split(/\s+/)[0];
  const login = `${input.siteUrl.replace(/\/+$/, "")}/login`;

  if (input.role === "coordinator") {
    return {
      message: `Hola, ${first}. Ya puedes entrar al CRM de Bitácora: abre ${login} y escribe tu correo, ${input.email}. Te llega un enlace; ábrelo en el mismo navegador.`,
      whatsappHref: null,
      warnings: [],
    };
  }

  const warnings: string[] = [];
  const steps = [
    input.clinicNumber
      ? `Guarda este número: ${displayPhone(input.clinicNumber)}`
      : "Guarda el número de Bitácora: (escríbelo aquí)",
  ];
  if (!input.clinicNumber) warnings.push("Falta el número de WhatsApp de la clínica: escríbelo en el mensaje antes de mandarlo.");
  if (input.sandboxJoin) steps.push(`Mándale *join ${input.sandboxJoin}* (solo la primera vez).`);
  steps.push(
    input.demo
      ? `Escríbele *hola*: te enseña cómo funciona, con un paciente de práctica, *${input.demo}*.`
      : "Escríbele *hola*: te enseña cómo funciona.",
  );
  if (input.demoFailed) warnings.push("No pudimos crear su paciente de práctica. Ya puede usar Bitácora; avisa al equipo de Bitácora para agregárselo.");

  const lines = [
    `Hola, ${first}. Ya estás en Bitácora, el expediente de la clínica por WhatsApp.`,
    ...steps.map((s, i) => `${i + 1}. ${s}`),
  ];
  if (input.email) lines.push(`También puedes ver a tus pacientes en ${login} con tu correo ${input.email}.`);
  const message = lines.join("\n");
  return {
    message,
    whatsappHref: input.phone ? `https://wa.me/${waNumber(input.phone)}?text=${encodeURIComponent(message)}` : null,
    warnings,
  };
}

/** After a deactivation: who to tell, and how many patients moved. */
export function deactivatedText(name: string, receiver: string | null, moved: number): string {
  if (!receiver || moved === 0) return `Listo. ${name} ya no está en el equipo.`;
  return `Listo. ${name} ya no está en el equipo. Avísale a ${receiver} que ahora tiene ${moved} ${moved === 1 ? "paciente" : "pacientes"} más.`;
}

/** After passing on patients left on someone out of the team or on a coordinator. */
export function passedText(receiver: string | null, moved: number): string {
  if (!receiver || moved === 0) return "Listo. No quedaban pacientes por pasar.";
  return `Listo. Avísale a ${receiver} que ahora tiene ${moved} ${moved === 1 ? "paciente" : "pacientes"} más.`;
}
