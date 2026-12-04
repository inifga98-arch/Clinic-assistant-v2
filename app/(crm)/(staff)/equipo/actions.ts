"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { createDemoPatient } from "@/lib/agents/therapist/demo-patient";
import { DEMO_REASON } from "@/lib/agents/therapist/onboarding-format";
import { db } from "@/lib/db/server";
import { phoneVariants } from "@/lib/whatsapp/phone";
import { escapeLike } from "../../_lib/login-logic";
import { requireAdmin, type StaffContext } from "../../_lib/staff";
import {
  canChangeOwnEmail,
  canChangeRole,
  canDeactivate,
  canRemoveAdmin,
  duplicateError,
  receiverOptions,
  staffPath,
  STAFF_PATH,
  validateStaffInput,
  type Owner,
  type StaffErrors,
  type StaffMember,
  type StaffValue,
} from "../../_lib/staff-logic";
import { crmClient } from "../../_lib/supabase";
import { NOT_PRACTICE, readTeam } from "./data";

// Equipo writes. The database lets staff only read (staff_read policies), so every action here:
// 1. checks the login is an active admin (requireAdmin), whatever the page showed;
// 2. loads the person by id AND the admin's clinic (an id from another clinic finds nothing);
// 3. validates the input again with the form's own function;
// 4. writes with the service role, always filtered by that clinic.
// Nothing is deleted and no message is sent. Design: docs/superpowers/specs/2026-12-04-crm-equipo-design.md

export type FormErrors = StaffErrors & { form?: string };

export type FormState = {
  errors: FormErrors;
  /** What was typed, to fill the form again (React resets a form after its action). */
  values: Record<string, string>;
  /** A person who left with this number: the add form links to them. */
  reactivate?: { id: string; name: string };
  attempt: number;
} | null;

const NOT_ADMIN = "Solo quien administra el equipo puede hacer esto.";
const NOT_FOUND = "No encontramos a esta persona en tu clínica.";
const FAILED = "No pudimos guardar. Intenta de nuevo.";
const FIELDS = ["full_name", "role", "email", "phone", "license_no", "is_admin"] as const;

function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of FIELDS) {
    const v = formData.get(f);
    if (typeof v === "string") values[f] = v.slice(0, 300);
  }
  return values;
}

function fail(prev: FormState, values: Record<string, string>, errors: FormErrors, reactivate?: { id: string; name: string }): FormState {
  return { errors, values, reactivate, attempt: (prev?.attempt ?? 0) + 1 };
}

/** The clinic's team through the service role, filtered by the admin's clinic. */
async function team(admin: StaffContext): Promise<StaffMember[]> {
  return readTeam(db(), admin.clinicId);
}

async function activePatients(clinicId: string, therapistId: string): Promise<number> {
  const { count, error } = await db()
    .from("patients")
    .select("id", { count: "exact", head: true })
    .eq("clinic_id", clinicId)
    .eq("assigned_therapist_id", therapistId)
    .eq("status", "active")
    .or(NOT_PRACTICE);
  if (error) throw new Error(`Equipo: could not count patients (${error.code})`);
  return count ?? 0;
}

/** Everyone, in every clinic, who already has this phone (staff or patient) or this email (staff). */
async function owners(value: Pick<StaffValue, "phone" | "email">): Promise<{ phone: Owner[]; email: Owner[] }> {
  const variants = value.phone ? phoneVariants(value.phone) : [];
  const [staffByPhone, patientsByPhone, staffByEmail] = await Promise.all([
    variants.length ? db().from("therapists").select("id, full_name, clinic_id, active").in("phone", variants) : null,
    variants.length ? db().from("patients").select("id, full_name, clinic_id, status").in("phone", variants) : null,
    value.email ? db().from("therapists").select("id, full_name, clinic_id, active").ilike("email", escapeLike(value.email)) : null,
  ]);
  for (const r of [staffByPhone, patientsByPhone, staffByEmail]) {
    if (r?.error) throw new Error(`Equipo: could not check duplicates (${r.error.code})`);
  }
  type StaffHit = { id: string; full_name: string; clinic_id: string; active: boolean };
  type PatientHit = { id: string; full_name: string; clinic_id: string; status: string };
  const staffOwner = (s: StaffHit): Owner => ({ kind: "staff", ...s });
  return {
    phone: [
      ...((staffByPhone?.data ?? []) as StaffHit[]).map(staffOwner),
      ...((patientsByPhone?.data ?? []) as PatientHit[]).map(
        (p): Owner => ({ kind: "patient", id: p.id, full_name: p.full_name, clinic_id: p.clinic_id, active: p.status === "active" }),
      ),
    ],
    email: ((staffByEmail?.data ?? []) as StaffHit[]).map(staffOwner),
  };
}

/** Field errors for a phone or email someone else has; `selfId` is the person being edited. */
async function duplicateErrors(
  value: Pick<StaffValue, "phone" | "email">,
  clinicId: string,
  selfId: string | null,
): Promise<{ errors: StaffErrors; reactivate?: { id: string; name: string } }> {
  const found = await owners(value);
  const errors: StaffErrors = {};
  let reactivate: { id: string; name: string } | undefined;
  for (const field of ["phone", "email"] as const) {
    for (const owner of found[field]) {
      const dup = duplicateError({ field, owner, clinicId, selfId });
      if (!dup) continue;
      errors[field] = dup.message;
      if (dup.reactivateId) reactivate = { id: dup.reactivateId, name: owner.full_name };
      break;
    }
  }
  return { errors, reactivate };
}

/** The database's unique constraints are the last line (two admins saving at the same moment). */
function uniqueViolation(error: { code?: string; message?: string } | null): StaffErrors | null {
  if (error?.code !== "23505") return null;
  if (error.message?.includes("email")) return { email: "Ese correo ya está registrado en Bitácora con otra persona." };
  return { phone: "Ese número ya está registrado en Bitácora con otra persona. Un número es una sola persona." };
}

/** Discharges this therapist's practice patient(s): a coordinator or someone who left owns none. */
async function dischargePractice(clinicId: string, therapistId: string, reason: string): Promise<void> {
  const { data, error } = await db()
    .from("patients")
    .select("id")
    .eq("clinic_id", clinicId)
    .eq("assigned_therapist_id", therapistId)
    .eq("status", "active")
    .eq("intake_reason", DEMO_REASON);
  if (error) throw new Error(`Equipo: could not find the practice patient (${error.code})`);
  for (const p of data ?? []) {
    const { error: rpcError } = await db().rpc("discharge_patient", { p_patient: p.id, p_reason: reason });
    if (rpcError) throw new Error(`Equipo: could not discharge the practice patient (${rpcError.code})`);
  }
}

async function hasPractice(clinicId: string, therapistId: string): Promise<boolean> {
  const { count, error } = await db()
    .from("patients")
    .select("id", { count: "exact", head: true })
    .eq("clinic_id", clinicId)
    .eq("assigned_therapist_id", therapistId)
    .eq("status", "active")
    .eq("intake_reason", DEMO_REASON);
  if (error) throw new Error(`Equipo: could not look for the practice patient (${error.code})`);
  return (count ?? 0) > 0;
}

/** A practice patient for a (new) therapist; false if it couldn't be made (the person stays saved). */
async function tryPractice(clinicId: string, id: string, fullName: string): Promise<boolean> {
  try {
    if (!(await hasPractice(clinicId, id))) await createDemoPatient({ id, clinic_id: clinicId, full_name: fullName });
    return true;
  } catch (err) {
    console.error("[equipo] practice patient failed", id, err);
    return false;
  }
}

function refresh(id?: string) {
  revalidatePath(STAFF_PATH);
  if (id) revalidatePath(staffPath(id));
  revalidatePath("/pacientes");
}

// ---------------------------------------------------------------- running an action

/** What an action's work ends in: a state for the form, or a page to go to. */
type Outcome<S> = { state: S } | { to: string; signOut?: boolean };

/**
 * Runs an action's work. A database error comes back to the form as a message (instead of the
 * page-level error screen, which would lose what was typed); redirects happen outside the guard.
 */
async function run<S>(label: string, work: () => Promise<Outcome<S>>, onError: () => S): Promise<S> {
  let out: Outcome<S>;
  try {
    out = await work();
  } catch (err) {
    unstable_rethrow(err);
    console.error(`[equipo] ${label} failed`, err);
    return onError();
  }
  if ("state" in out) return out.state;
  if (out.signOut) {
    const supabase = await crmClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect(out.to);
}

// ---------------------------------------------------------------- Agregar persona

export async function addStaff(prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const admin = await requireAdmin();
  if (!admin) return fail(prev, values, { form: NOT_ADMIN });

  return run(
    "add",
    async (): Promise<Outcome<FormState>> => {
      const checked = validateStaffInput(values);
      if (!checked.ok) return { state: fail(prev, values, checked.errors) };
      const value = checked.value;

      const dup = await duplicateErrors(value, admin.clinicId, null);
      if (Object.keys(dup.errors).length) return { state: fail(prev, values, dup.errors, dup.reactivate) };

      const { data, error } = await db()
        .from("therapists")
        .insert({ clinic_id: admin.clinicId, ...value, active: true })
        .select("id")
        .single();
      const unique = uniqueViolation(error);
      if (unique) return { state: fail(prev, values, unique) };
      if (error || !data) throw new Error(`insert: ${error?.code} ${error?.message}`);
      const id = data.id as string;

      const practiceOk = value.role === "therapist" ? await tryPractice(admin.clinicId, id, value.full_name) : true;
      refresh(id);
      return { to: `${staffPath(id)}/listo?nuevo=1${practiceOk ? "" : "&practica=no"}` };
    },
    () => fail(prev, values, { form: FAILED }),
  );
}

// ---------------------------------------------------------------- Editar

export async function updateStaff(id: string, prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData);
  const admin = await requireAdmin();
  if (!admin) return fail(prev, values, { form: NOT_ADMIN });

  return run(
    "update",
    async (): Promise<Outcome<FormState>> => {
      const staff = await team(admin);
      const target = staff.find((s) => s.id === id);
      if (!target) return { state: fail(prev, values, { form: NOT_FOUND }) };

      const checked = validateStaffInput(values);
      if (!checked.ok) return { state: fail(prev, values, checked.errors) };
      const value = checked.value;

      const isSelf = id === admin.viewer.id;
      const emailChanged = value.email !== (target.email?.toLowerCase() ?? null);
      const errors: StaffErrors = {};
      if (target.is_admin && !value.is_admin) {
        const why = canRemoveAdmin(staff, id, admin.viewer.id);
        if (why) errors.is_admin = why;
      }
      if (isSelf && emailChanged) {
        const why = canChangeOwnEmail(staff, admin.viewer.id);
        if (why) errors.email = why;
      }
      if (target.role !== value.role) {
        const why = canChangeRole(target.role, value.role, await activePatients(admin.clinicId, id));
        if (why) errors.role = why;
      }
      if (Object.keys(errors).length) return { state: fail(prev, values, errors) };

      const dup = await duplicateErrors(value, admin.clinicId, id);
      if (Object.keys(dup.errors).length) return { state: fail(prev, values, dup.errors) };

      const { error } = await db().from("therapists").update(value).eq("id", id).eq("clinic_id", admin.clinicId);
      const unique = uniqueViolation(error);
      if (unique) return { state: fail(prev, values, unique) };
      if (error) throw new Error(`update: ${error.code} ${error.message}`);

      // A coordinator owns no practice patient: discharged on every save as one, so a save after a
      // failed discharge finishes it. Someone who becomes a therapist gets one (and, with a number
      // that never wrote to Bitácora, the welcome when they write).
      let practiceOk = true;
      if (value.role === "coordinator") {
        await dischargePractice(admin.clinicId, id, "Pasó a Coordinación");
      } else if (target.role === "coordinator" && target.active) {
        practiceOk = await tryPractice(admin.clinicId, id, value.full_name);
      }
      refresh(id);

      // Your own email changed: this session no longer matches a staff row. Log in again with the new one.
      if (isSelf && emailChanged) return { to: "/login?aviso=correo", signOut: true };
      return { to: `${staffPath(id)}?hecho=${practiceOk ? "guardado" : "guardado-sin-practica"}&v=${Date.now()}` };
    },
    () => fail(prev, values, { form: FAILED }),
  );
}

// ---------------------------------------------------------------- Desactivar

export type ActionState = { error: string; attempt: number } | null;

/**
 * "Desactivar": pass the active patients to the chosen therapist, discharge the practice patient,
 * set active = false, then pass anyone registered in between. Each step is safe to repeat, so the
 * same button finishes a job that failed halfway. The same form also passes on patients left on
 * someone already out, or on a coordinator (a registration racing a role change), without
 * deactivating anyone.
 */
export async function deactivateStaff(id: string, prev: ActionState, formData: FormData): Promise<ActionState> {
  const failWith = (error: string): ActionState => ({ error, attempt: (prev?.attempt ?? 0) + 1 });
  const admin = await requireAdmin();
  if (!admin) return failWith(NOT_ADMIN);

  return run(
    "deactivate",
    async (): Promise<Outcome<ActionState>> => {
      const staff = await team(admin);
      const target = staff.find((s) => s.id === id);
      if (!target) return { state: failWith(NOT_FOUND) };

      const pending = await activePatients(admin.clinicId, id);
      const onlyPass = pending > 0 && (!target.active || target.role === "coordinator");
      if (!onlyPass) {
        const why = canDeactivate(staff, id, admin.viewer.id);
        if (why) return { state: failWith(why) };
      }

      const receiverId = formData.get("receiver");
      const receiver = receiverOptions(staff, id).find((r) => r.id === receiverId) ?? null;
      if (pending > 0 && !receiver) {
        refresh(id); // the page may have loaded before these patients arrived: show the picker
        return { state: failWith("Elige quién recibe sus pacientes.") };
      }

      const move = async (to: string | null): Promise<number> => {
        const { data, error } = await db()
          .from("patients")
          .update({ assigned_therapist_id: to })
          .eq("clinic_id", admin.clinicId)
          .eq("assigned_therapist_id", id)
          .eq("status", "active")
          .or(NOT_PRACTICE)
          .select("id");
        if (error) throw new Error(`move: ${error.code}`);
        return data?.length ?? 0;
      };

      let moved = receiver ? await move(receiver.id) : 0;
      if (!onlyPass) {
        await dischargePractice(admin.clinicId, id, "Fuera del equipo");
        if (target.active) {
          const { error } = await db().from("therapists").update({ active: false }).eq("id", id).eq("clinic_id", admin.clinicId);
          if (error) throw new Error(`deactivate: ${error.code}`);
        }
        // Registered while this ran (a WhatsApp registration at the same moment): pass them too, or
        // leave them "Sin asignar" (visible in the list's filter) when nobody was chosen.
        moved += await move(receiver?.id ?? null);
      }
      refresh(id);
      if (receiver) refresh(receiver.id);
      const hecho = onlyPass ? "pasados" : "baja";
      return { to: `${staffPath(id)}?hecho=${hecho}&n=${moved}${receiver ? `&a=${receiver.id}` : ""}&v=${Date.now()}` };
    },
    () => {
      refresh(id);
      return failWith("No pudimos terminar. Intenta de nuevo: lo que ya se hizo no se repite.");
    },
  );
}

// ---------------------------------------------------------------- Reactivar

export async function reactivateStaff(id: string, prev: ActionState): Promise<ActionState> {
  const failWith = (error: string): ActionState => ({ error, attempt: (prev?.attempt ?? 0) + 1 });
  const admin = await requireAdmin();
  if (!admin) return failWith(NOT_ADMIN);

  return run(
    "reactivate",
    async (): Promise<Outcome<ActionState>> => {
      const staff = await team(admin);
      const target = staff.find((s) => s.id === id);
      if (!target) return { state: failWith(NOT_FOUND) };
      if (target.active) return { state: failWith("Ya está en el equipo.") };

      const retry = " Cambia su número o correo arriba y luego reactiva.";
      const dup = await duplicateErrors({ phone: target.phone, email: target.email }, admin.clinicId, id);
      const taken = dup.errors.phone ?? dup.errors.email;
      if (taken) return { state: failWith(`${taken}${retry}`) };

      const { error } = await db().from("therapists").update({ active: true }).eq("id", id).eq("clinic_id", admin.clinicId);
      const unique = uniqueViolation(error);
      if (unique) return { state: failWith(`${unique.phone ?? unique.email}${retry}`) };
      if (error) throw new Error(`reactivate: ${error.code}`);
      refresh(id);
      return { to: `${staffPath(id)}?hecho=alta&v=${Date.now()}` };
    },
    () => failWith(FAILED),
  );
}
