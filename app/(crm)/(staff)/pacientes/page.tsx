import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import {
  buildListView,
  LIST_LIMIT,
  LIST_PATH,
  parseListParams,
  PATIENT_COLUMNS,
  type ListPatient,
  type RawParams,
} from "../../_lib/patient-list";
import { getStaff } from "../../_lib/staff";
import { crmClient } from "../../_lib/supabase";
import { EmptyState } from "./empty-state";
import { PatientCards, PatientTable } from "./patient-rows";
import { TherapistSelect } from "./therapist-select";

export const metadata: Metadata = { title: "Pacientes · Bitácora" };

export default async function PacientesPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const { viewer, staff } = await getStaff();
  const activeTherapistIds = staff.filter((s) => s.active && s.role === "therapist").map((s) => s.id);
  const params = parseListParams(await searchParams, viewer, activeTherapistIds);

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
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <h1 className="text-2xl font-semibold tracking-tight">Pacientes</h1>

      <Form action={LIST_PATH} scroll={false} role="search" className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="q" className="sr-only">
          Buscar paciente por nombre o teléfono
        </label>
        <input
          key={params.q}
          id="q"
          name="q"
          type="search"
          defaultValue={params.q}
          placeholder="Buscar por nombre o teléfono"
          autoComplete="off"
          enterKeyHint="search"
          className="block w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base shadow-sm outline-none placeholder:text-neutral-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 sm:flex-1 sm:text-sm"
        />
        <div className="flex gap-2">
          <label htmlFor="terapeuta" className="sr-only">
            Terapeuta
          </label>
          <TherapistSelect options={view.therapistOptions} />
          {params.discharged && <input type="hidden" name="estado" value="baja" />}
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-teal-700 px-4 py-2.5 text-base font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:text-sm"
          >
            Buscar
          </button>
        </div>
      </Form>

      <div className="mt-5 flex items-end justify-between gap-4 border-b border-neutral-200">
        <nav aria-label="Estado de los pacientes" className="-mb-px flex gap-1">
          <Tab href={view.tabs.active.href} current={view.tabs.active.current}>
            Activos
          </Tab>
          <Tab href={view.tabs.discharged.href} current={view.tabs.discharged.current}>
            Dados de baja
          </Tab>
        </nav>
        {!view.empty && (
          <p className="pb-2 text-sm text-neutral-500" aria-live="polite">
            {view.count === 1 ? "1 paciente" : `${view.count.toLocaleString("es-MX")} pacientes`}
          </p>
        )}
      </div>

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
          <PatientTable rows={view.rows} discharged={params.discharged} />
          <PatientCards rows={view.rows} discharged={params.discharged} />
        </>
      )}
    </main>
  );
}

function Tab({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={current ? "page" : undefined}
      className={`border-b-2 px-3 py-2.5 text-sm font-medium ${
        current ? "border-teal-700 text-teal-800" : "border-transparent text-neutral-500 hover:text-neutral-800"
      }`}
    >
      {children}
    </Link>
  );
}
