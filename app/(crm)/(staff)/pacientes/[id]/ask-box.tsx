"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useState } from "react";
import { ASK_MAX } from "../../../_lib/brief-logic";
import { askAboutPatient, type AskState } from "./record-actions";
import { RichText } from "./rich-text";

// "Pregunta sobre este paciente" (C-10): the WhatsApp ask, next to the record. Answers come only
// from the confirmed record (with sources); the AI's opinion is labelled. Writes nothing.

type Turn = { q: string; a: string; id: number };

export function AskBox({ patientId, patientName }: { patientId: string; patientName: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [, action, pending] = useActionState<AskState, FormData>(async (prev, formData) => {
    try {
      const r = await askAboutPatient(prev, formData);
      if (r?.ok) {
        setTurns((t) => [...t, { q: r.question, a: r.answer, id: r.attempt }]);
        setQuestion("");
        setError(null);
        // The button was disabled while it ran: move focus to the new answer (read out from there).
        requestAnimationFrame(() => document.getElementById(`respuesta-${r.attempt}`)?.focus());
      } else if (r) setError(r.error);
      return r;
    } catch (e) {
      unstable_rethrow(e);
      setError("No pude responder ahora. Intenta de nuevo en un momento.");
      return prev;
    }
  }, null);

  return (
    <section aria-labelledby="pregunta" className="mt-6 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm print:hidden">
      <h2 id="pregunta" className="text-base font-semibold">💬 Pregunta sobre este paciente</h2>
      <p className="mt-0.5 text-sm text-neutral-600">La respuesta sale solo del expediente confirmado de {patientName}, con la fuente de cada dato.</p>
      <form action={action} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
        <input type="hidden" name="patient_id" value={patientId} />
        <input type="hidden" name="history" value={JSON.stringify(turns.slice(-3).map(({ q, a }) => ({ q, a })))} />
        <label htmlFor="question" className="sr-only">
          Tu pregunta
        </label>
        <input
          id="question"
          name="question"
          value={question}
          onChange={(e) => {
            setQuestion(e.currentTarget.value);
            setError(null);
          }}
          maxLength={ASK_MAX}
          placeholder="Ej.: ¿Cómo ha evolucionado el dolor?"
          autoComplete="off"
          aria-describedby={error ? "pregunta-error" : undefined}
          className="block min-h-11 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 text-base shadow-sm outline-none placeholder:text-neutral-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 sm:flex-1 sm:text-sm"
        />
        <button type="submit" disabled={pending} className="min-h-11 shrink-0 rounded-lg bg-teal-700 px-4 text-sm font-medium text-white hover:bg-teal-800 disabled:bg-neutral-400">
          {pending ? "Buscando…" : "Preguntar"}
        </button>
      </form>
      {error && (
        <p id="pregunta-error" role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div role="status" className="sr-only">
        {pending ? "Buscando en el expediente…" : ""}
      </div>
      {pending && <p className="mt-3 text-sm text-neutral-600">Buscando en el expediente… tarda unos segundos.</p>}
      {turns.length > 0 && (
        <ol className="mt-4 space-y-4">
          {[...turns].reverse().map((t) => (
            <li key={t.id} id={`respuesta-${t.id}`} tabIndex={-1} className="border-t border-neutral-100 pt-3 outline-none first:border-t-0 first:pt-0">
              <p className="text-sm font-medium text-neutral-900">{t.q}</p>
              <div className="mt-1.5 rounded-lg bg-neutral-50 px-3 py-2">
                <RichText text={t.a} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
