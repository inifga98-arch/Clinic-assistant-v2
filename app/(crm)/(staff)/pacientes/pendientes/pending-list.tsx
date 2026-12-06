"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useActionState, useState } from "react";
import { PENDING_ITEMS, reassignButton, WELCOME_MAX, welcomeButton, type PendingRow } from "../../../_lib/pending-logic";
import { reassignPatients, sendWelcomes, type BulkState } from "./actions";

// The Pendientes list with selection and the two bulk actions. The bar sticks to the bottom while
// any patient is selected. Design: docs/superpowers/specs/2026-12-05-crm-pendientes-design.md

const button = "min-h-11 rounded-lg px-4 text-sm font-medium";
const RESULT_ID = "pendientes-resultado";
const UNSURE = "No pudimos confirmar el resultado. Revisa la lista e intenta de nuevo.";

type Therapist = { id: string; name: string };

export function PendingList({ rows, therapists, welcomeReady }: { rows: PendingRow[]; therapists: Therapist[]; welcomeReady: boolean }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [receiver, setReceiver] = useState("");
  const [confirmWelcome, setConfirmWelcome] = useState(false);
  const [result, setResult] = useState<BulkState>(null);
  // After "Cancelar" in the welcome confirm, focus returns to the button that opened it.
  const [backToWelcome, setBackToWelcome] = useState(false);

  const chosen = rows.filter((r) => selected.has(r.id));
  const welcomable = chosen.filter((r) => r.canWelcome);
  const allSelected = rows.length > 0 && chosen.length === rows.length;
  const receiverName = therapists.find((t) => t.id === receiver)?.name;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clear = () => {
    setSelected(new Set());
    setConfirmWelcome(false);
  };

  // The server's answer is shown above the list, and focus goes there (the bar it came from may
  // close); a success clears the selection.
  const show = (r: BulkState) => {
    setResult(r);
    requestAnimationFrame(() => {
      const banner = document.getElementById(RESULT_ID);
      banner?.focus({ preventScroll: true });
      banner?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  };
  const wrap = (fn: (prev: BulkState, f: FormData) => Promise<BulkState>) => async (prev: BulkState, formData: FormData) => {
    try {
      const r = await fn(prev, formData);
      if (r?.ok) clear();
      setConfirmWelcome(false);
      show(r);
      return r;
    } catch (e) {
      unstable_rethrow(e);
      const r: BulkState = { ok: false, title: UNSURE, note: null, attempt: (prev?.attempt ?? 0) + 1 };
      show(r);
      return r;
    }
  };
  const [, reassign, reassigning] = useActionState(wrap(reassignPatients), null);
  const [, welcome, welcoming] = useActionState(wrap(sendWelcomes), null);
  const pending = reassigning || welcoming;

  const welcomeBlocked = !welcomeReady
    ? "Falta aprobar la plantilla de bienvenida."
    : welcomable.length === 0
      ? "Ninguno de los seleccionados necesita la bienvenida."
      : welcomable.length > WELCOME_MAX
        ? `Elige hasta ${WELCOME_MAX} a la vez para la bienvenida.`
        : null;

  const hidden = (list: PendingRow[]) =>
    list.map((r) => <input key={r.id} type="hidden" name="patient" value={`${r.id}:${r.expected ?? ""}`} />);

  return (
    <>
      {/* Always rendered (and never display:none) so screen readers announce the result. */}
      <div id={RESULT_ID} role="status" tabIndex={-1} className="scroll-mt-28 outline-none">
        {result && (
          <div className={`mt-3 rounded-lg border px-3 py-2.5 text-sm ${result.ok ? "border-teal-200 bg-teal-50 text-teal-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            <p className="font-medium">{result.title}</p>
            {result.note && <p className="mt-0.5">{result.note}</p>}
          </div>
        )}
      </div>

      <label className="mt-3 flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm text-neutral-800">
        <input
          type="checkbox"
          checked={allSelected}
          ref={(el) => {
            if (el) el.indeterminate = chosen.length > 0 && !allSelected;
          }}
          onChange={() => (allSelected ? clear() : setSelected(new Set(rows.map((r) => r.id))))}
          className="size-5 accent-teal-700"
        />
        Seleccionar {rows.length === 1 ? "al paciente" : `los ${rows.length.toLocaleString("es-MX")}`}
      </label>

      <Table rows={rows} selected={selected} toggle={toggle} />
      <Cards rows={rows} selected={selected} toggle={toggle} />

      {chosen.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-neutral-200 bg-white/95 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur print:hidden">
          <div className="mx-auto max-w-6xl px-4 py-3">
            {confirmWelcome ? (
              <form action={welcome} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                {hidden(welcomable)}
                <p className="text-sm text-neutral-800">
                  Se enviará la bienvenida de la clínica (con el aviso de privacidad) a{" "}
                  <strong>{welcomable.length === 1 ? "1 paciente" : `${welcomable.length} pacientes`}</strong> por WhatsApp. Cada uno decide si
                  acepta.
                </p>
                <div className="flex shrink-0 gap-2">
                  <button type="submit" autoFocus disabled={pending} className={`${button} bg-teal-700 text-white hover:bg-teal-800 disabled:bg-neutral-400`}>
                    {welcoming ? "Enviando…" : "Sí, enviar"}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setConfirmWelcome(false);
                      setBackToWelcome(true);
                    }}
                    className={`${button} text-neutral-700 hover:bg-neutral-100`}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <p className="flex flex-wrap items-center text-sm text-neutral-800">
                  <strong>{chosen.length === 1 ? "1 seleccionado" : `${chosen.length.toLocaleString("es-MX")} seleccionados`}</strong>
                  <button type="button" onClick={clear} className="ml-2 inline-flex min-h-11 items-center px-1 font-medium text-teal-700 hover:text-teal-900">
                    Quitar selección
                  </button>
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <form action={reassign} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    {hidden(chosen)}
                    <label htmlFor="receiver" className="text-sm text-neutral-700">
                      Pasar a
                    </label>
                    <select
                      id="receiver"
                      name="receiver"
                      value={receiver}
                      onChange={(e) => setReceiver(e.currentTarget.value)}
                      className="min-h-11 rounded-lg border border-neutral-300 bg-white px-3 text-base sm:text-sm"
                    >
                      <option value="">Elige terapeuta…</option>
                      {therapists.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={!receiverName || pending}
                      className={`${button} bg-teal-700 text-white hover:bg-teal-800 disabled:bg-neutral-300 disabled:text-neutral-600`}
                    >
                      {reassigning ? "Pasando…" : receiverName ? reassignButton(chosen.length, receiverName) : "Reasignar"}
                    </button>
                  </form>
                  <div className="flex flex-col gap-1 sm:items-start">
                    <button
                      type="button"
                      disabled={!!welcomeBlocked || pending}
                      aria-describedby={welcomeBlocked ? "welcome-why" : undefined}
                      autoFocus={backToWelcome}
                      onClick={() => {
                        setBackToWelcome(false);
                        setConfirmWelcome(true);
                      }}
                      className={`${button} border border-teal-700 text-teal-800 hover:bg-teal-50 disabled:border-neutral-300 disabled:text-neutral-500 disabled:hover:bg-transparent`}
                    >
                      {welcomeButton(welcomable.length)}
                    </button>
                    {welcomeBlocked && (
                      <p id="welcome-why" className="text-xs text-neutral-600">
                        {welcomeBlocked}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Mark({ done }: { done: boolean }) {
  return done ? (
    <span className="text-teal-700">
      <span aria-hidden>✓</span>
      <span className="sr-only">Sí</span>
    </span>
  ) : (
    <span className="font-medium text-amber-800">
      <span aria-hidden>—</span>
      <span className="sr-only">Falta</span>
    </span>
  );
}

type ListProps = { rows: PendingRow[]; selected: Set<string>; toggle: (id: string) => void };

/** From `md` up: one row per patient, a column per item. */
function Table({ rows, selected, toggle }: ListProps) {
  const th = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-neutral-500";
  return (
    <div className="mt-2 hidden overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm md:block">
      <table className="w-full">
        <thead className="border-b border-neutral-200 bg-neutral-50">
          <tr>
            <th scope="col" className="w-11 py-2.5">
              <span className="sr-only">Seleccionar</span>
            </th>
            <th scope="col" className={th}>Nombre</th>
            {PENDING_ITEMS.map((i) => (
              <th key={i.key} scope="col" className={th}>
                {i.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => (
            <tr key={r.id} className={selected.has(r.id) ? "bg-teal-50/60" : undefined}>
              <td className="p-0">
                <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={() => toggle(r.id)}
                    aria-label={`Seleccionar a ${r.name}`}
                    className="size-5 accent-teal-700"
                  />
                </label>
              </td>
              <td className="px-3 py-2 text-sm">
                <Link href={r.href} className="font-medium text-neutral-900 hover:text-teal-800 hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className={`px-3 py-2 text-sm ${r.done.therapist ? "text-neutral-800" : "text-amber-900"}`}>
                {r.done.therapist ? r.therapist : <><Mark done={false} /> <span className="text-xs">{r.therapist}</span></>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-sm text-neutral-800">{r.phone ?? <Mark done={false} />}</td>
              <td className="px-3 py-2 text-sm"><Mark done={r.done.consent} /></td>
              <td className="px-3 py-2 text-sm"><Mark done={r.done.evaluation} /></td>
              <td className="px-3 py-2 text-sm"><Mark done={r.done.note} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Below `md`: a card per patient with what is missing in words. */
function Cards({ rows, selected, toggle }: ListProps) {
  return (
    <ul className="mt-2 space-y-2 md:hidden">
      {rows.map((r) => (
        <li key={r.id} className={`flex gap-1 rounded-xl border py-1.5 pl-1 pr-3 shadow-sm ${selected.has(r.id) ? "border-teal-300 bg-teal-50/60" : "border-neutral-200 bg-white"}`}>
          <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              checked={selected.has(r.id)}
              onChange={() => toggle(r.id)}
              aria-label={`Seleccionar a ${r.name}`}
              className="size-5 accent-teal-700"
            />
          </label>
          <div className="min-w-0 py-1.5">
            <Link href={r.href} className="font-medium text-neutral-900 hover:text-teal-800 hover:underline">
              {r.name}
            </Link>
            <p className="mt-0.5 text-sm text-neutral-600">{[r.therapist, r.phone].filter(Boolean).join(" · ")}</p>
            <p className={`mt-1 text-sm ${r.missingText.startsWith("✓") ? "text-teal-800" : "font-medium text-amber-900"}`}>{r.missingText}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
