import Link from "next/link";

/** An id that isn't someone in this clinic (a typo, an old link, another clinic's person). */
export function PersonNotFound() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="mx-auto mt-10 max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
        <p className="text-neutral-800">No encontramos a esta persona en tu clínica.</p>
        <Link
          href="/equipo"
          className="mt-4 inline-block rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800"
        >
          Ir a Equipo
        </Link>
      </div>
    </main>
  );
}
