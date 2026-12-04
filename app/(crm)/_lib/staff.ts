import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { ListStaff, Viewer } from "./patient-list";
import { crmClient, sessionEmail } from "./supabase";

export type StaffContext = {
  viewer: Viewer & { fullName: string; isAdmin: boolean };
  clinicId: string;
  clinicName: string;
  /** The clinic's staff, active or not, without emails or phones. */
  staff: ListStaff[];
};

export type StaffLookup =
  | { kind: "staff"; context: StaffContext }
  | { kind: "no-session" }
  | { kind: "no-access"; email: string };

/**
 * Who is logged in: an active staff member (with their clinic), nobody, or a login whose email
 * has no active staff row. Cached for one render, so the layout and the page share one lookup.
 */
export const lookupStaff = cache(async (): Promise<StaffLookup> => {
  const email = await sessionEmail();
  if (!email) return { kind: "no-session" };

  const supabase = await crmClient();
  // RLS: only the clinic of this login's email (current_clinic_id()) is readable.
  const [staffRes, clinicRes] = await Promise.all([
    supabase.from("therapists").select("id, full_name, role, active, is_admin, email"),
    supabase.from("clinics").select("id, name").maybeSingle(),
  ]);
  if (staffRes.error) throw new Error(`CRM: could not read staff (${staffRes.error.code})`);
  if (clinicRes.error) throw new Error(`CRM: could not read the clinic (${clinicRes.error.code})`);

  type Row = ListStaff & { is_admin: boolean; email: string | null };
  const rows = (staffRes.data ?? []) as Row[];
  const me = rows.find((r) => r.active && r.email?.toLowerCase() === email);
  if (!me || !clinicRes.data) return { kind: "no-access", email };

  return {
    kind: "staff",
    context: {
      viewer: { id: me.id, role: me.role, fullName: me.full_name, isAdmin: me.is_admin },
      clinicId: clinicRes.data.id as string,
      clinicName: clinicRes.data.name as string,
      staff: rows.map(({ id, full_name, role, active }) => ({ id, full_name, role, active })),
    },
  };
});

/**
 * The data access layer's door: every CRM page and action that reads clinic data calls this
 * first. No valid login → /login. A login without an active staff row → /sin-acceso.
 */
export async function getStaff(): Promise<StaffContext> {
  const found = await lookupStaff();
  if (found.kind === "no-session") redirect("/login");
  if (found.kind === "no-access") redirect("/sin-acceso");
  return found.context;
}

/**
 * The Equipo door: the context for an active admin, or null (the page explains, an action refuses).
 * Hiding the link is only convenience; every Equipo page and action calls this.
 */
export async function requireAdmin(): Promise<StaffContext | null> {
  const context = await getStaff();
  return context.viewer.isAdmin ? context : null;
}
