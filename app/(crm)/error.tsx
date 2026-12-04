"use client"; // Error boundaries must be Client Components

/** A logged-in page failed to load (database unreachable, misconfiguration). */
export default function StaffError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-16">
      <div className="rounded-xl border border-neutral-200 bg-white px-6 py-12 text-center shadow-sm">
        <p className="text-neutral-800">No pudimos cargar la página.</p>
        <p className="mt-1 text-sm text-neutral-500">Revisa tu conexión e intenta de nuevo.</p>
        <button
          type="button"
          onClick={() => retry()}
          className="mt-5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800"
        >
          Intentar de nuevo
        </button>
      </div>
    </main>
  );
}
