import type { Metadata } from "next";
import Link from "next/link";
import { clinicToday } from "@/lib/agents/patient/time";
import { hiddenFrom } from "@/lib/agents/therapist/onboarding-format";
import { PATIENT_PAGE_CAP as CAP, PATIENT_PAGE_COLUMNS, type HeaderPatient, type Line, type SessionRow } from "../../../../_lib/patient-page";
import { buildPrintRecord, printRange, rangeBounds, type PrintAddendumRow, type PrintEvaluationRow, type PrintStaff, type Signer } from "../../../../_lib/print-record";
import { getStaff } from "../../../../_lib/staff";
import { crmClient } from "../../../../_lib/supabase";
import { PrintButton } from "./print-button";

// PDF export (C-7): the confirmed record in a date range, laid out for paper. The browser's print
// dialog saves it as PDF. Read as the logged-in user (RLS); only confirmed notes and evaluations;
// draft and transcript columns are never selected. Nothing here writes.
// Design: docs/superpowers/specs/2026-12-05-crm-pdf-export-design.md

export const metadata: Metadata = { title: "Imprimir expediente · Bitácora" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Paper layout: margins, page numbers (browsers that support page margin boxes), no app chrome.
const PRINT_CSS = `
@page { size: auto; margin: 16mm 14mm; @bottom-right { content: "Página " counter(page) " de " counter(pages); font-size: 9pt; color: #555; } }
@media print { html, body { background: #fff !important; color: #000 !important; } }
`;

export default async function PrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { viewer, clinicName } = await getStaff();
  const { id } = await params;
  if (!UUID.test(id)) return <NotFound />;

  const supabase = await crmClient();
  const { data: patient, error } = await supabase.from("patients").select(PATIENT_PAGE_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`CRM: could not read the patient (${error.code})`);
  if (!patient) return <NotFound />;
  const p = patient as unknown as HeaderPatient & { id: string; assigned_therapist_id: string | null };
  if (hiddenFrom(p, viewer.id)) return <NotFound />;

  const today = clinicToday().date;
  const range = printRange(await searchParams, today);
  const { fromUtc, toUtc } = rangeBounds(range);

  let sessionQuery = supabase
    .from("sessions")
    .select("id, therapist_id, session_at, confirmed_at, subjective, objective, assessment, plan_text, pain_nprs, missing_fields")
    .eq("patient_id", id)
    .eq("status", "confirmed");
  // Notes held in the range, or confirmed in it (a late confirm still reaches the weekly print).
  const within = (col: string) => [fromUtc && `${col}.gte.${fromUtc}`, toUtc && `${col}.lt.${toUtc}`].filter(Boolean).join(",");
  if (fromUtc || toUtc) sessionQuery = sessionQuery.or(`and(${within("session_at")}),and(${within("confirmed_at")})`);

  const [staffRes, evalRes, sessionRes, addendaRes] = await Promise.all([
    supabase.from("therapists").select("id, full_name, license_no"),
    supabase
      .from("initial_evaluations")
      .select("data, source, page_count, confirmed_at, therapist_id")
      .eq("patient_id", id)
      .eq("status", "confirmed")
      .order("confirmed_at", { ascending: true })
      .limit(CAP + 1),
    sessionQuery.order("session_at", { ascending: true }).limit(CAP + 1),
    supabase
      .from("session_addenda")
      .select("session_id, therapist_id, text, created_at, sessions!inner(patient_id, status, session_at)")
      .eq("sessions.patient_id", id)
      .eq("sessions.status", "confirmed")
      // Newest first, so a cap would drop the oldest (never the ones in the range).
      .order("created_at", { ascending: false })
      .limit(CAP),
  ]);
  for (const r of [staffRes, evalRes, sessionRes, addendaRes]) {
    if (r.error) throw new Error(`CRM: could not read the record to print (${r.error.code})`);
  }

  type AddendumRaw = Omit<PrintAddendumRow, "session_at"> & { sessions: { session_at: string } | { session_at: string }[] | null };
  const addenda: PrintAddendumRow[] = ((addendaRes.data ?? []) as unknown as AddendumRaw[]).flatMap((a) => {
    const s = Array.isArray(a.sessions) ? a.sessions[0] : a.sessions;
    return s ? [{ session_id: a.session_id, therapist_id: a.therapist_id, text: a.text, created_at: a.created_at, session_at: s.session_at }] : [];
  });
  const truncated = [evalRes.data, sessionRes.data].some((d) => (d?.length ?? 0) > CAP);

  // Signers: the clinic's staff (RLS), active or not; cédula from Equipo.
  const signers = (staffRes.data ?? []) as PrintStaff[];
  const record = buildPrintRecord({
    patient: p,
    range,
    today,
    printedAt: new Date().toISOString(),
    staff: signers,
    evaluations: ((evalRes.data ?? []) as PrintEvaluationRow[]).slice(0, CAP),
    sessions: ((sessionRes.data ?? []) as SessionRow[]).slice(0, CAP),
    addenda,
  });

  const base = `/pacientes/${id}/imprimir`;
  const presets = [
    { key: "semana", label: "Última semana", href: base },
    { key: "mes", label: "Último mes", href: `${base}?rango=mes` },
    { key: "todo", label: "Todo", href: `${base}?rango=todo` },
  ] as const;

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 print:max-w-none print:p-0">
      <style>{PRINT_CSS}</style>

      {/* Controls: never printed. */}
      <div className="print:hidden">
        <Link href={`/pacientes/${id}`} className="text-sm font-medium text-teal-700 hover:text-teal-900">
          ← Volver al paciente
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Imprimir expediente</h1>
        <p className="mt-1 text-sm text-neutral-600">Elige qué notas imprimir. Cada nota lleva el nombre y la cédula de quien la escribió y una línea para firmar.</p>

        <div className="mt-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="text-sm font-medium text-neutral-800">Rango</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Rango">
            {presets.map((x) => (
              <Link
                key={x.key}
                href={x.href}
                aria-current={range.preset === x.key ? "page" : undefined}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                  range.preset === x.key ? "border-teal-700 bg-teal-700 text-white" : "border-neutral-300 text-neutral-800 hover:border-teal-700 hover:text-teal-800"
                }`}
              >
                {x.label}
              </Link>
            ))}
          </div>
          <form action={base} method="get" className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm text-neutral-700">
              Desde
              <input type="date" name="desde" defaultValue={range.from ?? ""} className="mt-1 block rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm" />
            </label>
            <label className="text-sm text-neutral-700">
              Hasta
              <input type="date" name="hasta" defaultValue={range.to ?? ""} className="mt-1 block rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm" />
            </label>
            <button type="submit" className="rounded-lg border border-teal-700 px-3 py-1.5 text-sm font-medium text-teal-800 hover:bg-teal-50">
              Ver fechas
            </button>
          </form>
          {range.warning && <p className="mt-2 text-sm text-amber-800">⚠️ {range.warning}</p>}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <PrintButton disabled={record.empty} />
          <p className="text-sm text-neutral-600">{record.empty ? "No hay nada que imprimir en este rango." : "En el cuadro de impresión elige «Guardar como PDF» o tu impresora."}</p>
        </div>
        {record.gaps.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            <p className="font-medium">⚠️ Antes de imprimir: la norma pide nombre y cédula de quien firma cada nota.</p>
            <ul className="mt-1 list-disc pl-5">
              {record.gaps.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
            <p className="mt-1">
              {viewer.isAdmin ? (
                <Link href="/equipo" className="font-medium text-teal-800 underline hover:text-teal-950">
                  Agrégala en Equipo
                </Link>
              ) : (
                "Pide a quien administra Equipo que la agregue."
              )}
            </p>
          </div>
        )}
        {truncated && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            Este rango tiene más de {CAP.toLocaleString("es-MX")} registros: elige un rango más corto para imprimirlo completo.
          </p>
        )}
        <p className="mt-6 text-xs font-medium uppercase tracking-wide text-neutral-500">Vista previa</p>
      </div>

      {/* The document. */}
      <article className="mt-2 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm print:mt-0 print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="border-b border-neutral-300 pb-3">
          <p className="text-sm text-neutral-600">{clinicName} · Expediente de fisioterapia</p>
          <p className="mt-1 text-xl font-semibold">{record.patientName}</p>
          {record.patientLine && <p className="text-sm text-neutral-800">{record.patientLine}</p>}
          <p className="mt-1 text-sm text-neutral-600">
            {record.rangeTitle} · {record.printedLine}
          </p>
        </header>

        {record.empty ? (
          <p className="mt-6 text-sm text-neutral-700">No hay notas confirmadas en este rango. Elige otro rango arriba.</p>
        ) : (
          <div className="mt-4 space-y-6">
            {record.evaluations.map((e) => (
              <section key={e.key} className="break-inside-avoid-page">
                <h2 className="text-base font-semibold">
                  {e.title} · {record.patientName}
                </h2>
                {e.view.meta && <p className="text-sm text-neutral-600">{e.view.meta}</p>}
                <div className="mt-2">
                  <Lines lines={e.view.summary} />
                </div>
                {e.view.unreadable && <p className="mt-1 text-sm">{e.view.unreadable}</p>}
                <div className="mt-3 space-y-3">
                  {e.view.sections.map((s) => (
                    <div key={s.title} className="break-inside-avoid">
                      <h3 className="text-sm font-semibold">{s.title}</h3>
                      <Lines lines={s.lines} />
                    </div>
                  ))}
                </div>
                <Signature signer={e.signer} />
              </section>
            ))}

            {record.notes.map((n) => (
              <section key={n.key} className="break-inside-avoid border-t border-neutral-300 pt-4 first:border-t-0 first:pt-0">
                <h2 className="text-base font-semibold">
                  Nota de sesión · {record.patientName} · {n.when}
                </h2>
                {n.confirmedLate && <p className="text-sm text-neutral-700">{n.confirmedLate}</p>}
                {n.pain && <p className="text-sm">{n.pain}</p>}
                <div className="mt-2">{n.sections.length ? <Lines lines={n.sections} /> : <p className="text-sm">La nota no tiene texto.</p>}</div>
                {n.missing && <p className="mt-1 text-sm">{n.missing}</p>}
                <Signature signer={n.signer} />
                {n.addenda.map((a, i) => (
                  <div key={i} className="mt-3 break-inside-avoid border-l-4 border-neutral-400 pl-3">
                    <p className="text-sm font-medium">
                      Adenda · {record.patientName} · {a.when}
                    </p>
                    <p className="whitespace-pre-wrap text-sm">{a.text}</p>
                    <Signature signer={a.signer} />
                  </div>
                ))}
              </section>
            ))}

            {record.lateAddenda.length > 0 && (
              <section className="border-t border-neutral-300 pt-4">
                <h2 className="text-base font-semibold">Adendas a notas anteriores · {record.patientName}</h2>
                {record.lateAddenda.map((a, i) => (
                  <div key={i} className="mt-3 break-inside-avoid border-l-4 border-neutral-400 pl-3">
                    <p className="text-sm font-medium">
                      Adenda · {record.patientName} · {a.when} · a la nota del {a.noteWhen}
                    </p>
                    <p className="whitespace-pre-wrap text-sm">{a.text}</p>
                    <Signature signer={a.signer} />
                  </div>
                ))}
              </section>
            )}
          </div>
        )}
      </article>
    </main>
  );
}

function Lines({ lines }: { lines: Line[] }) {
  return (
    <dl className="space-y-0.5 text-sm">
      {lines.map((l, i) => (
        <div key={`${l.label}-${i}`} className="flex gap-1.5">
          <dt className="shrink-0 font-medium">{l.label}:</dt>
          <dd className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{l.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Who wrote it, their cédula and a line to sign by hand (NOM-004). */
function Signature({ signer }: { signer: Signer }) {
  return (
    // Kept on the same page as the text it signs.
    <div className="mt-4 grid break-before-avoid break-inside-avoid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 print:grid-cols-2">
      <p>
        Terapeuta: {signer.name}
        <br />
        Cédula profesional: {signer.license}
      </p>
      <p className="flex items-end gap-2">
        <span>Firma:</span>
        <span aria-hidden className="h-6 flex-1 border-b border-neutral-900" />
      </p>
    </div>
  );
}

function NotFound() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="mx-auto mt-10 max-w-md rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
        <p className="text-neutral-800">No encontramos a este paciente.</p>
        <Link href="/pacientes" className="mt-4 inline-block rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800">
          Ir a Pacientes
        </Link>
      </div>
    </main>
  );
}
