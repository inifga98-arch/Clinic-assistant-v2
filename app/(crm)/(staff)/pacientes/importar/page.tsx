import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "../../../_lib/staff";
import { NotAdmin } from "../../equipo/not-admin";
import { ImportFlow } from "./import-flow";

export const metadata: Metadata = { title: "Importar pacientes · Bitácora" };

export default async function ImportarPage() {
  const admin = await requireAdmin();
  if (!admin) return <NotAdmin />;

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <Link href="/pacientes" className="text-sm font-medium text-teal-700 hover:text-teal-900">
        ← Pacientes
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Importar pacientes</h1>
      <ImportFlow />
    </main>
  );
}
