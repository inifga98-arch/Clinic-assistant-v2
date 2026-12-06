import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import type { RawParams, TherapistOption } from "../../../_lib/patient-list";
import {
  buildPendingView,
  PENDING_COLUMNS,
  PENDING_ITEMS,
  PENDING_LIMIT,
  PENDING_PATH,
  pendingHref,
  pendingParams,
  type PendingParams,
  type PendingPatient,
} from "../../../_lib/pending-logic";
import { requireAdmin, type StaffContext } from "../../../_lib/staff";
import { crmClient } from "../../../_lib/supabase";
import { NOT_PRACTICE } from "../../equipo/data";
import { NotAdmin } from "../../equipo/not-admin";
import { SearchInput } from "../search-input";
import { TherapistSelect } from "../therapist-select";
import { PendingList } from "./pending-list";

// Pendientes (onboarding screen 3): what each active patient is missing, with bulk "Reasignar" and
// "Enviar bienvenida". Admins only; reads as the logged-in user (RLS: their clinic).
// Design: docs/superpowers/specs/2026-12-05-crm-pendientes-design.md

export const metadata: Metadata = { title: "Pendientes · Bitácora" };
// "Enviar bienvenida" makes up to 50 Twilio calls in one server action.
export const maxDuration = 60;

export default async function PendientesPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const admin = await requireAdmin();
  if (!admin) return <NotAdmin />;

  const therapists = admin.staff
    .filter((s) => s.active && s.role === "therapist")
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "es", { sensitivity: "base" }));
  const params = pendingParams(await searchParams, therapists.map((t) => t.id));
  const options: TherapistOption[] = [
    { value: "todos", label: "Todo el equipo", selected: params.therapist === "all" },
    ...therapists.map((t) => ({ value: t.id, label: t.full_name, selected: params.therapist === t.id })),
    { value: "sin", label: "Sin asignar", selected: params.therapist === "none" },
  ];

  // Room under the list for the selection bar (taller on phones, where it stacks).
  return (
    <main className="mx-auto max-w-6xl px-4 pb-72 pt-6 lg:pb-32">
      <h1 className="text-2xl font-semibold tracking-tight">Pendientes</h1>
      <p className="mt-1 text-sm text-neutral-600">Lo que le falta a cada paciente activo para usar Bitácora.</p>

      <Form action={PENDING_PATH} scroll={false} role="search" className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="q" className="sr-only">
          Buscar paciente por nombre o teléfono
        </label>
        <SearchInput q={params.q} />
        <div className="flex gap-2">
          <label htmlFor="terapeuta" className="sr-only">
            Terapeuta
          </label>
          <TherapistSelect options={options} />
          {params.missing && <input type="hidden" name="falta" value={PENDING_ITEMS.find((i) => i.key === params.missing)!.url} />}
          {params.all && <input type="hidden" name="ver" value="todos" />}
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-teal-700 px-4 py-2.5 text-base font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 sm:text-sm"
          >
            Buscar
          </button>
        </div>
      </Form>

      <Suspense key={pendingHref(params)} fallback={<Skeleton />}>
        <Results params={params} admin={admin} therapists={therapists.map((t) => ({ id: t.id, name: t.full_name }))} />
      </Suspense>
    </main>
  );
}

async function Results({ params, admin, therapists }: { params: PendingParams; admin: StaffContext; therapists: { id: string; name: string }[] }) {
  const supabase = await crmClient();
  const { data, error } = await supabase
    .from("patients")
    .select(PENDING_COLUMNS)
    .eq("status", "active")
    .or(NOT_PRACTICE)
    .eq("sessions.status", "confirmed")
    .eq("initial_evaluations.status", "confirmed")
    // Above the cap, keep the patients this page is for: never seen yet (just imported) first.
    .order("last_visit_at", { ascending: false, nullsFirst: true })
    .order("id")
    .limit(PENDING_LIMIT + 1);
  if (error) throw new Error(`CRM: could not read pending patients (${error.code})`);
  const rows = (data ?? []) as unknown as PendingPatient[];
  const view = buildPendingView({ patients: rows.slice(0, PENDING_LIMIT), staff: admin.staff, params, truncated: rows.length > PENDING_LIMIT });

  return (
    <section aria-label="Resultados" className="mt-5">
      {view.truncated && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          Se revisan solo {PENDING_LIMIT.toLocaleString("es-MX")} pacientes: primero los que aún no tienen visita, luego los de
          visita más reciente. Pide al equipo de Bitácora que amplíe el límite.
        </p>
      )}

      {view.empty?.kind === "no-patients" ? (
        <Empty>
          <p>Aún no hay pacientes activos.</p>
          <Link href="/pacientes/importar" className="mt-4 inline-block rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800">
            Importar pacientes
          </Link>
        </Empty>
      ) : (
        <>
          <nav aria-label="Filtrar por lo que falta" className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-neutral-700">Ver:</span>
            <Chip href={view.clearHref} current={!params.missing}>
              Todos
            </Chip>
            {view.filters.map((f) => (
              <Chip key={f.key} href={f.href} current={f.current}>
                {f.label} <span className="tabular-nums">{f.count.toLocaleString("es-MX")}</span>
              </Chip>
            ))}
          </nav>

          {view.empty?.kind === "all-done" ? (
            <Empty>
              <p>✅ Ningún paciente tiene pendientes.</p>
              <Link href={view.empty.allHref} className="mt-3 inline-block text-sm font-medium text-teal-700 hover:text-teal-900">
                Ver todos los activos
              </Link>
            </Empty>
          ) : view.empty?.kind === "no-match" ? (
            <Empty>
              <p>Ningún paciente coincide con estos filtros.</p>
              <Link href={view.empty.clearHref} className="mt-3 inline-block text-sm font-medium text-teal-700 hover:text-teal-900">
                Quitar filtros
              </Link>
            </Empty>
          ) : (
            <>
              <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <p className="text-neutral-600">{view.countText}</p>
                {!params.missing && (
                  <Link href={view.toggleHref} scroll={false} className="font-medium text-teal-700 hover:text-teal-900">
                    {params.all ? "Solo con pendientes" : "Ver todos los activos"}
                  </Link>
                )}
              </div>
              <PendingList
                key={pendingHref(params)}
                rows={view.rows}
                therapists={therapists}
                welcomeReady={!!process.env.TWILIO_TEMPLATE_WELCOME}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

function Chip({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={current ? "page" : undefined}
      className={`inline-flex min-h-11 items-center sm:min-h-9 gap-1.5 rounded-full border px-3 text-sm ${
        current ? "border-teal-700 bg-teal-700 font-medium text-white" : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
      }`}
    >
      {children}
    </Link>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 rounded-xl border border-neutral-200 bg-white p-6 text-center text-neutral-800 shadow-sm">{children}</div>;
}

function Skeleton() {
  return (
    <div className="mt-5 space-y-2" aria-busy="true">
      <span className="sr-only">Cargando pendientes…</span>
      <div className="h-8 w-2/3 animate-pulse rounded bg-neutral-200" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-xl bg-neutral-200/70" />
      ))}
    </div>
  );
}
