/** Shown while the list loads (slow connection on a phone). */
export default function Loading() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6" aria-busy="true">
      <span className="sr-only">Cargando pacientes…</span>
      <div className="h-8 w-40 animate-pulse rounded bg-neutral-200" />
      <div className="mt-4 h-11 animate-pulse rounded-lg bg-neutral-200" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-neutral-200/70" />
        ))}
      </div>
    </main>
  );
}
