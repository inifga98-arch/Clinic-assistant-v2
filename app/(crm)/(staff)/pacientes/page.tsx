import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import {
  buildListView,
  LIST_LIMIT,
  LIST_PATH,
  listHref,
  parseListParams,
  PATIENT_COLUMNS,
  statusTabs,
  therapistOptions,
  type ListParams,
  type ListPatient,
  type ListStaff,
  type RawParams,
  type Viewer,
} from "../../_lib/patient-list";
import { getStaff } from "../../_lib/staff";
import { crmClient } from "../../_lib/supabase";
import { EmptyState } from "./empty-state";
import { PatientCards, PatientTable } from "./patient-rows";
import { SearchInput } from "./search-input";
import { TherapistSelect } from "./therapist-select";

export const metadata: Metadata = { title: "Pacientes · Bitácora" };

export default async function PacientesPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const { viewer, staff } = await getStaff();
  const activeTherapistIds = staff.filter((s) => s.active && s.role === "therapist").map((s) => s.id);
  const params = parseListParams(await searchParams, viewer, activeTherapistIds);
  const tabs = statusTabs(params, viewer);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Pacientes</h1>
        {/* Convenience only: the import page and action check requireAdmin() themselves. */}
        {viewer.isAdmin && (
          <Link
            href="/pacientes/importar"
            className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
          >
            Importar pacientes
          </Link>
        )}
      </div>

      {/* The search and filter stay on screen (and keep focus) while only the results reload. */}
      <Form action={LIST_PATH} scroll={false} role="search" className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="q" className="sr-only">
          Buscar paciente por nombre o teléfono
        </label>
        <SearchInput q={params.q} />
        <div className="flex gap-2">
          <label htmlFor="terapeuta" className="sr-only">
            Terapeuta
          </label>
          <TherapistSelect options={therapistOptions(staff, viewer, params)} />
          {params.discharged && <input type="hidden" name="estado" value="baja" />}
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-teal-700 px-4 py-2.5 text-base font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:text-sm"
          >
            Buscar
          </button>
        </div>
      </Form>

      <nav aria-label="Estado de los pacientes" className="mt-5 flex gap-1 border-b border-neutral-200">
        <Tab href={tabs.active.href} current={tabs.active.current}>
          Activos
        </Tab>
        <Tab href={tabs.discharged.href} current={tabs.discharged.current}>
          Dados de baja
        </Tab>
      </nav>

      <Suspense key={listHref(params, viewer)} fallback={<ResultsSkeleton />}>
        <Results params={params} viewer={viewer} staff={staff} />
      </Suspense>
    </main>
  );
}

async function Results({ params, viewer, staff }: { params: ListParams; viewer: Viewer; staff: ListStaff[] }) {
  // RLS limits this to the viewer's clinic; one extra row tells whether the cap was reached.
  const supabase = await crmClient();
  const { data, error } = await supabase
    .from("patients")
    .select(PATIENT_COLUMNS)
    .order("last_visit_at", { ascending: false, nullsFirst: false })
    .limit(LIST_LIMIT + 1);
  if (error) throw new Error(`CRM: could not read patients (${error.code})`);
  const rows = (data ?? []) as unknown as ListPatient[];

  const view = buildListView({
    patients: rows.slice(0, LIST_LIMIT),
    staff,
    viewer,
    params,
    truncated: rows.length > LIST_LIMIT,
  });

  return (
    <section aria-label="Resultados">
      {view.truncated && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          La lista muestra solo los {LIST_LIMIT.toLocaleString("es-MX")} pacientes con la visita más reciente. Pide al
          equipo de Bitácora que amplíe el límite.
        </p>
      )}
      {view.empty ? (
        <EmptyState empty={view.empty} />
      ) : (
        <>
          <p className="mt-4 text-sm text-neutral-500" role="status">
            {view.count === 1 ? "1 paciente" : `${view.count.toLocaleString("es-MX")} pacientes`}
          </p>
          <PatientTable rows={view.rows} discharged={params.discharged} />
          <PatientCards rows={view.rows} discharged={params.discharged} />
        </>
      )}
    </section>
  );
}

/** Shown in place of the results while they load (slow connection on a phone). */
function ResultsSkeleton() {
  return (
    <div className="mt-4 space-y-2" aria-busy="true">
      <span className="sr-only">Cargando pacientes…</span>
      <div className="h-4 w-24 animate-pulse rounded bg-neutral-200" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-xl bg-neutral-200/70" />
      ))}
    </div>
  );
}

function Tab({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={current ? "page" : undefined}
      className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-medium ${
        current ? "border-teal-700 text-teal-800" : "border-transparent text-neutral-500 hover:text-neutral-800"
      }`}
    >
      {children}
    </Link>
  );
}
