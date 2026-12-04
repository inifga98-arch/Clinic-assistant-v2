import Link from "next/link";

/** A non-admin who opens an Equipo page: say why, and a way back (no dead end, no error). */
export function NotAdmin() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="mx-auto mt-10 max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
        <p className="text-neutral-800">Esta página es solo para quien administra el equipo.</p>
        <Link
          href="/pacientes"
          className="mt-4 inline-block rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800"
        >
          Ir a Pacientes
        </Link>
      </div>
    </main>
  );
}
