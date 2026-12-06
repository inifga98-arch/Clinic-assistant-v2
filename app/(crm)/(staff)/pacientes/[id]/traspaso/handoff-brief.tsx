"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { prepareHandoff, type HandoffResult } from "../record-actions";
import { RichText } from "../rich-text";

// Nothing runs until "Preparar resumen de traspaso" (each run is an AI call).

const button = "min-h-11 rounded-lg px-4 text-sm font-medium";
const TITLES = ["Quién es y cómo ha ido", "Qué hace ahora", "Qué vigilar y qué averiguar"];

export function HandoffBrief({ patientId }: { patientId: string }) {
  const [result, setResult] = useState<HandoffResult | null>(null);
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      try {
        setResult(await prepareHandoff(patientId));
      } catch (e) {
        unstable_rethrow(e); // an expired login still goes to /login
        setResult({ ok: false, error: "No pudimos preparar el resumen. Intenta de nuevo." });
      }
      // The button is disabled while it runs: put focus on what came back.
      requestAnimationFrame(() => document.getElementById("traspaso-resultado")?.focus());
    });

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button type="button" onClick={run} disabled={pending} className={`${button} bg-teal-700 text-white hover:bg-teal-800 disabled:bg-neutral-400`}>
          {pending ? "Preparando…" : result?.ok ? "Volver a preparar" : "Preparar resumen de traspaso"}
        </button>
        {result?.ok && !pending && (
          <button type="button" onClick={() => window.print()} className={`${button} border border-teal-700 text-teal-800 hover:bg-teal-50`}>
            🖨️ Imprimir
          </button>
        )}
      </div>

      <div id="traspaso-resultado" tabIndex={-1} role="status" className="mt-3 text-sm outline-none print:hidden">
        {pending ? (
          <p className="text-neutral-700">La IA está leyendo el expediente confirmado. Tarda unos segundos…</p>
        ) : !result ? (
          <p className="text-neutral-600">Tarda unos segundos: la IA lee el expediente confirmado y cada dato lleva su fuente.</p>
        ) : !result.ok ? (
          <p className="text-red-700">{result.error}</p>
        ) : (
          <p className="sr-only">Resumen listo: tres secciones.</p>
        )}
      </div>

      {result?.ok && !pending && (
        <div className="mt-2 space-y-4">
          {result.parts.map((part, i) => (
            <section key={i} aria-labelledby={`traspaso-${i}`} className="break-inside-avoid rounded-xl border border-neutral-200 bg-white p-4 shadow-sm print:border-neutral-300 print:shadow-none">
              <h2 id={`traspaso-${i}`} className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-500">
                {TITLES[i]}
              </h2>
              <RichText text={part} />
            </section>
          ))}
          <p className="text-xs text-neutral-500">
            Entre paréntesis, la fuente de cada dato en el expediente. Lo marcado como sugerencia de la IA no es del expediente.
          </p>
        </div>
      )}
    </div>
  );
}
