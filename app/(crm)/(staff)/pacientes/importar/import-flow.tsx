"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { importButtonText, importCounts, MAX_BYTES, MAX_ROWS, type RowStatus } from "../../../_lib/import-logic";
import { importStep, type ImportRow, type ImportState } from "./actions";

// The three steps of Importar pacientes on one page: file → preview (nothing saved) → done.
// The server action keeps the state; this only shows it. Ticks and the tab are kept here.

const primary =
  "rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:bg-neutral-300";
const secondary =
  "rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-neutral-800 shadow-sm hover:bg-neutral-50";

export function ImportFlow() {
  const [state, action, pending] = useActionState(importStep, null);
  // A new key per answer resets the file input, the tab and the ticks.
  const key = state?.attempt ?? 0;
  if (state?.step === "preview") return <Preview key={key} state={state} action={action} pending={pending} />;
  if (state?.step === "done") return <Done state={state} action={action} />;
  return <FileStep key={key} error={state?.step === "file" ? state.error : null} action={action} pending={pending} />;
}

// ---------------------------------------------------------------- step 1

const COLUMNS: { label: string; hint?: string; required?: boolean }[] = [
  { label: "Nombre completo", required: true },
  { label: "Teléfono (WhatsApp)", hint: "10 dígitos", required: true },
  { label: "Terapeuta", hint: "nombre o correo, como en Equipo", required: true },
  { label: "Fecha de nacimiento" },
  { label: "Sexo", hint: "F, M u Otro" },
  { label: "Correo" },
  { label: "Diagnóstico o motivo" },
  { label: "Médico que refiere" },
  { label: "Primera visita" },
  { label: "Última visita" },
];

function FileStep({ error, action, pending }: { error: string | null; action: (f: FormData) => void; pending: boolean }) {
  const [tooBig, setTooBig] = useState(false);
  const message = tooBig ? "El archivo pesa más de 1 MB. Divide la lista en dos archivos." : error;
  return (
    <div className="mt-3 max-w-2xl">
      <p className="text-neutral-700">
        Sube la lista de pacientes de la clínica en Excel (.xlsx) o CSV. Antes de guardar te mostramos qué se va a crear. No
        se le manda nada a ningún paciente.
      </p>

      <section aria-labelledby="columnas" className="mt-5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <h2 id="columnas" className="text-sm font-semibold text-neutral-900">
          Columnas <span className="font-normal text-neutral-500">(la primera fila son los títulos; el orden no importa)</span>
        </h2>
        <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm text-neutral-700 sm:grid-cols-2">
          {COLUMNS.map((c) => (
            <li key={c.label}>
              <span className={c.required ? "font-medium text-neutral-900" : undefined}>{c.label}</span>
              {c.required && <span className="text-neutral-500"> (obligatorio)</span>}
              {c.hint && <span className="text-neutral-500"> · {c.hint}</span>}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-neutral-600">Fechas como dd/mm/aaaa, por ejemplo 28/11/2026.</p>
        <a href="/pacientes/importar/plantilla" download className={`${secondary} mt-4 inline-block`}>
          Descargar plantilla
        </a>
      </section>

      <form action={action} className="mt-5 space-y-3">
        <input type="hidden" name="intent" value="preview" />
        <label htmlFor="file" className="block text-sm font-medium text-neutral-800">
          Archivo
        </label>
        <input
          id="file"
          name="file"
          type="file"
          required
          accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          aria-invalid={message ? true : undefined}
          aria-describedby="file-hint file-error"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            const big = !!file && file.size > MAX_BYTES;
            setTooBig(big);
            if (big) e.currentTarget.value = "";
          }}
          className="block w-full text-sm text-neutral-700 file:mr-3 file:rounded-lg file:border file:border-neutral-300 file:bg-white file:px-4 file:py-2.5 file:text-sm file:font-medium file:text-neutral-800 hover:file:bg-neutral-50"
        />
        <p id="file-hint" className="text-sm text-neutral-500">
          Hasta {MAX_ROWS.toLocaleString("en-US")} pacientes por archivo.
        </p>
        {message && (
          <p id="file-error" role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
            {message}
          </p>
        )}
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Revisando…" : "Revisar archivo"}
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- step 2

type Preview = Extract<ImportState, { step: "preview" }>;

const STATUS: Record<RowStatus, { label: string; tab: string; tone: string }> = {
  error: { label: "❌ Error", tab: "Con error", tone: "text-red-800" },
  existing: { label: "⚠️ Ya en Bitácora", tab: "Ya están en Bitácora", tone: "text-amber-900" },
  duplicate: { label: "⚠️ Posible duplicado", tab: "Posibles duplicados", tone: "text-amber-900" },
  new: { label: "✅ Nuevo", tab: "Nuevos", tone: "text-teal-800" },
};
const TAB_ORDER: RowStatus[] = ["new", "existing", "duplicate", "error"];

function Preview({ state, action, pending }: { state: Preview; action: (f: FormData) => void; pending: boolean }) {
  const counts = importCounts(state.checked);
  // Errors first when there are any: that's what needs work.
  const [tab, setTab] = useState<RowStatus>(counts.error ? "error" : counts.new ? "new" : (TAB_ORDER.find((s) => counts[s]) ?? "new"));
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const toCreate = counts.new + ticked.size;
  // The rows as read go back with "Importar" (the server checks them again); built once per preview.
  const sent = useMemo(() => JSON.stringify({ header: state.header, rows: state.rows, unknown: state.unknown }), [state]);
  /** "2,3,14": what the button promises; the server refuses if its fresh check gives other rows. */
  const promised = state.checked
    .filter((r) => r.status === "new" || (r.status === "duplicate" && ticked.has(r.row)))
    .map((r) => r.row)
    .sort((a, b) => a - b)
    .join(",");
  const shown = state.checked.filter((r) => r.status === tab);
  const toggle = (row: number, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(row);
      else next.delete(row);
      return next;
    });

  return (
    <>
      {/* "Subir otro archivo" posts this empty form, not the rows. */}
      <form id="reset-import" action={action}>
        <input type="hidden" name="intent" value="reset" />
      </form>
      <form action={action} className="mt-3">
        <p className="text-sm text-neutral-600">
          <span className="font-medium text-neutral-900">{state.fileName}</span> ·{" "}
          {counts.total === 1 ? "1 fila" : `${counts.total.toLocaleString("en-US")} filas`} · Todavía no se guarda nada.
        </p>
        {state.notice && (
          <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            {state.notice}
          </p>
        )}
        {state.unknown.length > 0 && <p className="mt-2 text-sm text-neutral-500">No usamos: {state.unknown.join(", ")}.</p>}
  
        <div role="group" aria-label="Filtrar filas" className="mt-4 flex flex-wrap gap-2">
          {TAB_ORDER.filter((s) => counts[s] > 0 || s === "new").map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={tab === s}
              onClick={() => setTab(s)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                tab === s ? "border-teal-700 bg-teal-700 text-white" : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
              }`}
            >
              {STATUS[s].tab} {counts[s].toLocaleString("en-US")}
            </button>
          ))}
        </div>
  
        {shown.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500">
            Ninguna fila nueva para importar.
          </p>
        ) : (
          <>
            <RowsTable rows={shown} ticked={ticked} toggle={toggle} />
            <RowsCards rows={shown} ticked={ticked} toggle={toggle} />
          </>
        )}
  
        <input type="hidden" name="rows" value={sent} />
        <input type="hidden" name="fileName" value={state.fileName} />
        <input type="hidden" name="promised" value={promised} />
        {[...ticked].map((row) => (
          <input key={row} type="hidden" name="crear" value={row} />
        ))}
  
        <div className="sticky bottom-0 -mx-4 mt-5 border-t border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" name="intent" value="import" disabled={pending || toCreate === 0} className={primary}>
              {pending ? "Importando…" : importButtonText(toCreate)}
            </button>
            <button type="submit" form="reset-import" disabled={pending} className={secondary}>
              Subir otro archivo
            </button>
          </div>
        </div>
        <p className="mt-3 text-sm text-neutral-600">
          Las filas con error no se importan. Corrígelas en tu archivo y vuelve a subirlo: las que ya importaste aparecerán como
          «Ya en Bitácora».
        </p>
      </form>
    </>
  );
}

type RowsProps = { rows: ImportRow[]; ticked: Set<number>; toggle: (row: number, on: boolean) => void };

function Tick({ row, ticked, toggle }: { row: ImportRow; ticked: Set<number>; toggle: RowsProps["toggle"] }) {
  if (row.status !== "duplicate") return null;
  return (
    <label className="mt-1.5 flex items-center gap-2 text-sm font-medium text-neutral-800">
      <input
        type="checkbox"
        checked={ticked.has(row.row)}
        onChange={(e) => toggle(row.row, e.currentTarget.checked)}
        className="size-4 rounded border-neutral-300 accent-teal-700"
      />
      Crear de todos modos
    </label>
  );
}

function RowsTable({ rows, ticked, toggle }: RowsProps) {
  return (
    <div className="mt-4 hidden overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm md:block">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-50 text-neutral-600">
          <tr>
            <th scope="col" className="px-3 py-2.5 font-medium">Fila</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Estado</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Nombre</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Teléfono</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Terapeuta</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Detalle</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => (
            <tr key={r.row} className="align-top">
              <td className="px-3 py-2.5 tabular-nums text-neutral-500">{r.row}</td>
              <td className={`whitespace-nowrap px-3 py-2.5 font-medium ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</td>
              <td className="px-3 py-2.5 text-neutral-900">{r.name || "—"}</td>
              <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-neutral-700">{r.phone || "—"}</td>
              <td className="px-3 py-2.5 text-neutral-700">{r.therapist || "—"}</td>
              <td className="px-3 py-2.5 text-neutral-700">
                {r.detail}
                <Tick row={r} ticked={ticked} toggle={toggle} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowsCards({ rows, ticked, toggle }: RowsProps) {
  return (
    <ul className="mt-4 space-y-2 md:hidden">
      {rows.map((r) => (
        <li key={r.row} className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-neutral-900">{r.name || "Sin nombre"}</span>
            <span className="shrink-0 text-xs tabular-nums text-neutral-500">Fila {r.row}</span>
          </div>
          <p className={`mt-0.5 text-sm font-medium ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</p>
          <p className="mt-1 text-sm text-neutral-700">{[r.phone, r.therapist].filter(Boolean).join(" · ")}</p>
          {r.detail && <p className="mt-1 text-sm text-neutral-700">{r.detail}</p>}
          <Tick row={r} ticked={ticked} toggle={toggle} />
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- step 3

function Done({ state, action }: { state: Extract<ImportState, { step: "done" }>; action: (f: FormData) => void }) {
  return (
    <div className="mt-4 max-w-2xl rounded-xl border border-teal-200 bg-teal-50 p-5" role="status">
      <p className="text-lg font-semibold text-teal-900">{state.title}</p>
      <p className="mt-1 text-sm text-teal-900">{state.perTherapist}</p>
      <p className="mt-4 text-sm text-neutral-800">
        No les mandamos nada. Para que empiecen a usar Bitácora, pídeles que escriban <strong>hola</strong> al número de la
        clínica: ahí aceptan el aviso de privacidad y eligen sus recordatorios.
      </p>
      <form action={action} className="mt-5 flex flex-wrap gap-3">
        <Link href="/pacientes/pendientes" className={primary}>
          Ver pendientes
        </Link>
        <Link href="/pacientes" className={secondary}>
          Ver pacientes
        </Link>
        <button type="submit" name="intent" value="reset" className={secondary}>
          Importar otro archivo
        </button>
      </form>
    </div>
  );
}
