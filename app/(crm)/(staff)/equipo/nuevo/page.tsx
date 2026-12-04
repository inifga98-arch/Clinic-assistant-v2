import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "../../../_lib/staff";
import { addStaff } from "../actions";
import { NotAdmin } from "../not-admin";
import { StaffForm } from "../staff-form";

export const metadata: Metadata = { title: "Agregar persona · Bitácora" };

export default async function NuevoPage() {
  if (!(await requireAdmin())) return <NotAdmin />;
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <Link href="/equipo" className="text-sm font-medium text-teal-700 hover:text-teal-900">
        ← Equipo
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Agregar persona</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Al guardar te damos un mensaje para mandarle por WhatsApp con lo que tiene que hacer.
      </p>
      <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
        <StaffForm action={addStaff} initial={{ role: "therapist" }} mode="add" cancelHref="/equipo" />
      </div>
    </main>
  );
}
