"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useState } from "react";
import { ADDENDUM_MAX, addendumText } from "../../../_lib/addendum-logic";
import { addAddendum, type AddendumState } from "./actions";

// Add an addendum to a confirmed note (C-8): write → review exactly what will be saved → confirm.
// Nothing is saved before "Sí, agregar adenda". Design: docs/superpowers/specs/2026-12-05-crm-addenda-design.md

type Step = "closed" | "write" | "review";

const button = "min-h-11 rounded-lg px-4 text-sm font-medium";
const UNSURE = "No pudimos confirmar si se guardó. Intenta de nuevo: no se guardará dos veces.";

export function AddendumForm({ sessionId, patientId, noteWhen, signer }: { sessionId: string; patientId: string; noteWhen: string; signer: string }) {
  const [step, setStep] = useState<Step>("closed");
  const [text, setText] = useState("");
  // Made when the therapist reaches review; a retry of the same submission reuses it.
  const [addendumId, setAddendumId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // The server's answer moves the form on: saved → closed with a confirmation; refused → back to
  // writing with the reason and the text kept; no answer (connection lost) → stay on review, where
  // trying again is safe (same id).
  const [, action, pending] = useActionState<AddendumState, FormData>(async (prev, formData) => {
    try {
      const result = await addAddendum(prev, formData);
      if (result?.ok) {
        setStep("closed");
        setText("");
        setAddendumId("");
        setDone(true);
      } else if (result) {
        setError(result.error);
        setStep("write");
      }
      return result;
    } catch (e) {
      unstable_rethrow(e); // a redirect (e.g. to the login) still happens
      setError(UNSURE);
      return prev;
    }
  }, null);

  const checked = addendumText(text);
  const length = checked.ok ? checked.text.length : text.trim().length;

  return (
    <div className="mt-3">
      {/* Always mounted, so screen readers announce the confirmation when it appears. */}
      <p role="status" className="text-sm text-teal-800 empty:hidden">
        {done && step === "closed" ? "✅ Adenda agregada." : ""}
      </p>

      {step === "closed" && (
        <button
          type="button"
          autoFocus={done}
          onClick={() => {
            setStep("write");
            setDone(false);
            setError(null);
          }}
          className={`${button} mt-1 border border-teal-700 text-teal-800 hover:bg-teal-50`}
        >
          ＋ Agregar adenda
        </button>
      )}

      {step === "write" && (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
          <label htmlFor={`adenda-${sessionId}`} className="text-sm font-medium text-neutral-800">
            Adenda a la nota del {noteWhen}
          </label>
          <p className="mt-0.5 text-xs text-neutral-600">Escribe la corrección o el dato que faltó. Ej.: «Dolor 4/10, no 3/10.» La nota original no cambia.</p>
          <textarea
            id={`adenda-${sessionId}`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            rows={4}
            autoFocus
            aria-describedby={error ? `adenda-error-${sessionId}` : undefined}
            className="mt-2 block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
          />
          <p className={`mt-1 text-xs ${length > ADDENDUM_MAX ? "font-medium text-red-700" : "text-neutral-500"}`}>
            {length.toLocaleString("es-MX")} / {ADDENDUM_MAX.toLocaleString("es-MX")}
          </p>
          {error && (
            <p id={`adenda-error-${sessionId}`} role="alert" className="mt-1 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                if (!checked.ok) return setError(checked.error);
                setText(checked.text);
                setAddendumId(crypto.randomUUID());
                setStep("review");
              }}
              className={`${button} bg-teal-700 text-white hover:bg-teal-800`}
            >
              Revisar
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("closed");
                setText("");
                setError(null);
              }}
              className={`${button} text-neutral-700 hover:bg-neutral-100`}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {step === "review" && (
        <form action={action} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <input type="hidden" name="session_id" value={sessionId} />
          <input type="hidden" name="patient_id" value={patientId} />
          <input type="hidden" name="addendum_id" value={addendumId} />
          <input type="hidden" name="text" value={text} />
          <p className="text-sm font-medium text-neutral-800">Así quedará en el expediente:</p>
          <div className="mt-2 rounded-lg border-l-4 border-teal-600 bg-white px-3 py-2 text-sm">
            <p className="text-xs text-neutral-600">
              Adenda · hoy · {signer}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-neutral-900 [overflow-wrap:anywhere]">{text}</p>
          </div>
          <p className="mt-2 text-sm text-amber-900">⚠️ Una vez agregada no se puede editar ni borrar.</p>
          {error && (
            <p role="alert" className="mt-1 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="submit" autoFocus disabled={pending} className={`${button} bg-teal-700 text-white hover:bg-teal-800 disabled:bg-neutral-400`}>
              {pending ? "Guardando…" : error ? "Intentar de nuevo" : "Sí, agregar adenda"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setError(null);
                setStep("write");
              }}
              className={`${button} text-neutral-700 hover:bg-neutral-100`}
            >
              Corregir
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
