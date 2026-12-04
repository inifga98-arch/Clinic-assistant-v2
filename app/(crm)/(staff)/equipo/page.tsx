import type { Metadata } from "next";
import Link from "next/link";
import { staffRowsView } from "../../_lib/staff-logic";
import { requireAdmin } from "../../_lib/staff";
import { crmClient } from "../../_lib/supabase";
import { activePatientCounts, readTeam } from "./data";
import { NotAdmin } from "./not-admin";
import { FormerStaff, StaffCards, StaffTable } from "./staff-rows";

export const metadata: Metadata = { title: "Equipo · Bitácora" };

export default async function EquipoPage() {
  const admin = await requireAdmin();
  if (!admin) return <NotAdmin />;

  // Read as the logged-in admin (RLS: their clinic only).
  const supabase = await crmClient();
  const team = await readTeam(supabase, admin.clinicId);
  // Everyone is counted, so patients left on someone out of the team (or on a coordinator) show.
  const counts = await activePatientCounts(supabase, admin.clinicId, team.map((s) => s.id));
  const { current, former } = staffRowsView(team, counts, admin.viewer.id);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Equipo</h1>
          <p className="mt-1 text-sm text-neutral-600">
            {current.length === 1 ? "1 persona" : `${current.length} personas`} en el equipo
          </p>
        </div>
        <Link
          href="/equipo/nuevo"
          className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
        >
          + Agregar persona
        </Link>
      </div>

      <StaffTable rows={current} />
      <StaffCards rows={current} />
      <FormerStaff rows={former} />
    </main>
  );
}
