import type { Metadata } from "next";
import Link from "next/link";
import { clinicToday } from "@/lib/agents/patient/time";
import { hiddenFrom } from "@/lib/agents/therapist/onboarding-format";
import {
  buildTimeline,
  capExerciseLogs,
  evaluationView,
  headerView,
  PATIENT_PAGE_CAP as CAP,
  PATIENT_PAGE_COLUMNS,
  type ActivityLogRow,
  type AddendumRow,
  type ExerciseLogRow,
  type HeaderPatient,
  type SessionRow,
} from "../../../_lib/patient-page";
import { canAddAddendum } from "../../../_lib/addendum-logic";
import { canAsk } from "../../../_lib/brief-logic";
import { painChart, painSeries, planView, type PlanRow } from "../../../_lib/patient-trends";
import { getStaff } from "../../../_lib/staff";
import { crmClient } from "../../../_lib/supabase";
import { AskBox } from "./ask-box";
import { EvaluationSection, Timeline } from "./sections";
import { PainSection, PlanSection } from "./trends";

// The patient page (C-3 header, C-4 timeline, C-5 plan, C-6 pain). Read as the logged-in user: RLS limits every table to
// the clinic, so another clinic's patient simply isn't found. Clinical rows only when confirmed;
// draft and transcript columns are never selected. Nothing here writes.
// Design: docs/superpowers/specs/2026-12-05-crm-patient-page-design.md

// "Pregunta sobre este paciente" runs an AI call and a fact check in its server action.
export const maxDuration = 60;

export const metadata: Metadata = { title: "Paciente · Bitácora" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PatientPage({ params }: { params: Promise<{ id: string }> }) {
  const { staff, viewer } = await getStaff();
  const { id } = await params;
  if (!UUID.test(id)) return <PatientNotFound />;

  const supabase = await crmClient();
  const { data: patient, error } = await supabase.from("patients").select(PATIENT_PAGE_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`CRM: could not read the patient (${error.code})`);
  if (!patient) return <PatientNotFound />;
  const p = patient as unknown as HeaderPatient & { id: string; assigned_therapist_id: string | null };
  // Another therapist's practice patient is not part of this viewer's clinic (as in the list).
  if (hiddenFrom(p, viewer.id)) return <PatientNotFound />;

  const [evalRes, sessionRes, exerciseRes, activityRes, addendaRes, planRes] = await Promise.all([
    supabase
      .from("initial_evaluations")
      .select("data, source, page_count, confirmed_at, therapist_id")
      .eq("patient_id", id)
      .eq("status", "confirmed")
      .order("confirmed_at", { ascending: false })
      .limit(1),
    supabase
      .from("sessions")
      .select("id, therapist_id, session_at, subjective, objective, assessment, plan_text, pain_nprs, missing_fields")
      .eq("patient_id", id)
      .eq("status", "confirmed")
      .order("session_at", { ascending: false })
      .limit(CAP + 1),
    supabase
      .from("exercise_logs")
      .select("plan_item_id, log_date, done, pain_nprs, comment, plan_items(name, position)")
      .eq("patient_id", id)
      .order("log_date", { ascending: false })
      .limit(CAP + 1),
    supabase
      .from("activity_logs")
      .select("id, activity, duration_min, pain_nprs, pain_location, comment, red_flag, logged_at")
      .eq("patient_id", id)
      .order("logged_at", { ascending: false })
      .limit(CAP + 1),
    // Addenda of this patient's confirmed notes, joined here rather than listing note ids in the URL.
    supabase
      .from("session_addenda")
      .select("session_id, therapist_id, text, created_at, sessions!inner(patient_id, status)")
      .eq("sessions.patient_id", id)
      .eq("sessions.status", "confirmed")
      // Newest first, so a cap would drop the oldest; each note sorts its own addenda.
      .order("created_at", { ascending: false })
      .limit(CAP + 1),
    // Home plans (active, superseded, ended at discharge) with their items.
    supabase
      .from("plans")
      .select("id, start_date, end_date, status, plan_items(id, type, name, sets, reps, hold_seconds, frequency_per_week, days_of_week, instructions, position)")
      .eq("patient_id", id)
      .order("start_date", { ascending: false })
      .limit(50),
  ]);
  for (const r of [evalRes, sessionRes, exerciseRes, activityRes, addendaRes, planRes]) {
    if (r.error) throw new Error(`CRM: could not read the patient's record (${r.error.code})`);
  }

  const sessions = ((sessionRes.data ?? []) as SessionRow[]).slice(0, CAP);

  type PlanItem = { name: string; position: number };
  type ExerciseRaw = Omit<ExerciseLogRow, "item" | "position"> & { plan_items: PlanItem | PlanItem[] | null };
  const exercise = capExerciseLogs(
    ((exerciseRes.data ?? []) as unknown as ExerciseRaw[]).map(({ plan_items, ...l }) => {
      const item = Array.isArray(plan_items) ? plan_items[0] : plan_items;
      return { ...l, item: item?.name ?? null, position: item?.position ?? null };
    }),
    CAP,
  );
  const activityLogs = ((activityRes.data ?? []) as ActivityLogRow[]).slice(0, CAP);
  const addenda = ((addendaRes.data ?? []) as unknown as (AddendumRow & { sessions: unknown })[]).slice(0, CAP).map((a) => ({ session_id: a.session_id, therapist_id: a.therapist_id, text: a.text, created_at: a.created_at }));
  const truncated = exercise.truncated || [sessionRes.data, activityRes.data, addendaRes.data].some((d) => (d?.length ?? 0) > CAP);

  const today = clinicToday().date;
  const staffNames = new Map(staff.map((s) => [s.id, s.full_name]));
  const header = headerView(p, {
    therapist: p.assigned_therapist_id ? (staffNames.get(p.assigned_therapist_id) ?? null) : null,
    today,
  });
  const adherenceLogs = ((exerciseRes.data ?? []) as unknown as { plan_item_id: string; log_date: string; done: boolean; comment: string | null }[]).map(
    ({ plan_item_id, log_date, done, comment }) => ({ plan_item_id, log_date, done, comment }),
  );
  const plan = planView((planRes.data ?? []) as unknown as PlanRow[], today, adherenceLogs);
  const pain = painSeries({ sessions, exerciseLogs: exercise.rows, activityLogs });
  const chart = painChart(pain, { width: 360, height: 170 });
  const evalRow = (evalRes.data ?? [])[0] as { data: unknown; source: string | null; page_count: number | null; confirmed_at: string; therapist_id: string } | undefined;
  const evaluation = evalRow ? evaluationView({ ...evalRow, therapist: staffNames.get(evalRow.therapist_id) ?? null }) : null;
  const timeline = buildTimeline({ sessions, addenda, exerciseLogs: exercise.rows, activityLogs, staffNames });

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/pacientes" className="text-sm font-medium text-teal-700 hover:text-teal-900">
          ← Pacientes
        </Link>
        <div className="flex flex-wrap justify-end gap-2">
          <Link
            href={`/pacientes/${id}/traspaso`}
            className="inline-flex min-h-11 items-center rounded-lg border border-teal-700 px-3 text-sm font-medium text-teal-800 hover:bg-teal-50"
          >
            🔄 Traspaso
          </Link>
          <Link
            href={`/pacientes/${id}/imprimir`}
            className="inline-flex min-h-11 items-center rounded-lg border border-teal-700 px-3 text-sm font-medium text-teal-800 hover:bg-teal-50"
          >
            🖨️ Imprimir / PDF
          </Link>
        </div>
      </div>

      <header className="mt-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{header.name}</h1>
          {header.practice && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900">Práctica</span>}
          {header.status ? (
            <span className="rounded-full bg-neutral-200 px-2.5 py-0.5 text-xs font-medium text-neutral-800">{header.status}</span>
          ) : (
            <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-medium text-teal-900">Activo</span>
          )}
        </div>
        {header.subtitle && <p className="mt-1 text-neutral-700">{header.subtitle}</p>}
        <dl className="mt-4 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {header.lines.map((l) => (
            <div key={l.label} className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-neutral-500">{l.label}:</dt>
              <dd className="min-w-0 text-neutral-900 [overflow-wrap:anywhere]">{l.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="mt-8 grid gap-8 md:grid-cols-2 md:gap-6">
        <PlanSection plan={plan} />
        <PainSection series={pain} chart={chart} />
      </div>

      {canAsk(viewer) && <AskBox patientId={id} patientName={header.name} />}

      <EvaluationSection evaluation={evaluation} />

      {truncated && (
        <p className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          El historial muestra los {CAP.toLocaleString("es-MX")} registros más recientes de cada tipo.
        </p>
      )}
      <Timeline entries={timeline} addendum={canAddAddendum(viewer) ? { patientId: id, signer: viewer.fullName } : null} />
    </main>
  );
}

/** A bad id, a removed patient or another clinic's: say so, with a way back (no hint it exists elsewhere). */
function PatientNotFound() {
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
