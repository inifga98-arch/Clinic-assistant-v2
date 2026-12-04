import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { DEMO_REASON } from "@/lib/agents/therapist/onboarding-format";
import { STAFF_COLUMNS, type StaffMember } from "../../_lib/staff-logic";

// Reads for the Equipo pages and actions. Pages pass the logged-in client (RLS: their clinic);
// actions pass db() and always filter by the admin's clinic themselves.

/** Practice patients ("Paciente de práctica") never count as someone's patients. */
export const NOT_PRACTICE = `intake_reason.is.null,intake_reason.neq."${DEMO_REASON}"`;

export async function readTeam(client: SupabaseClient, clinicId: string): Promise<StaffMember[]> {
  const { data, error } = await client.from("therapists").select(STAFF_COLUMNS).eq("clinic_id", clinicId);
  if (error) throw new Error(`Equipo: could not read staff (${error.code})`);
  return (data ?? []) as StaffMember[];
}

/** Active, non-practice patients per therapist id (one count per person: a clinic has few staff). */
export async function activePatientCounts(
  client: SupabaseClient,
  clinicId: string,
  therapistIds: string[],
): Promise<Record<string, number>> {
  const counts = await Promise.all(
    therapistIds.map(async (id) => {
      const { count, error } = await client
        .from("patients")
        .select("id", { count: "exact", head: true })
        .eq("clinic_id", clinicId)
        .eq("assigned_therapist_id", id)
        .eq("status", "active")
        .or(NOT_PRACTICE);
      if (error) throw new Error(`Equipo: could not count patients (${error.code})`);
      return [id, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(counts);
}

/** The practice patient's name, if this therapist still has one. */
export async function practiceName(client: SupabaseClient, clinicId: string, therapistId: string): Promise<string | null> {
  const { data, error } = await client
    .from("patients")
    .select("full_name")
    .eq("clinic_id", clinicId)
    .eq("assigned_therapist_id", therapistId)
    .eq("status", "active")
    .eq("intake_reason", DEMO_REASON)
    .limit(1);
  if (error) throw new Error(`Equipo: could not read the practice patient (${error.code})`);
  return (data?.[0]?.full_name as string | undefined) ?? null;
}

/** The site's address as the browser sees it, for the login link in messages. */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
