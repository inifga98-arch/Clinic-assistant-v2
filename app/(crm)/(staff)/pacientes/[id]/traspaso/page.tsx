import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hiddenFrom } from "@/lib/agents/therapist/onboarding-format";
import { isUuid } from "../../../../_lib/brief-logic";
import { getStaff } from "../../../../_lib/staff";
import { crmClient } from "../../../../_lib/supabase";
import { HandoffBrief } from "./handoff-brief";

// Handoff page (C-9): the WhatsApp handoff brief, on a page. Reads only the name as the logged-in
// user; the brief itself is built in a server action (record-actions.ts) when asked for.
// Design: docs/superpowers/specs/2026-12-05-crm-traspaso-preguntas-design.md

export const metadata: Metadata = { title: "Traspaso · Bitácora" };
// The brief is an AI call plus a fact check, inside the button's server action.
export const maxDuration = 60;

export default async function TraspasoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { viewer } = await getStaff();
  if (!isUuid(id)) notFound();
  const { data, error } = await (await crmClient()).from("patients").select("id, full_name, intake_reason, assigned_therapist_id").eq("id", id).maybeSingle();
  if (error) throw new Error(`CRM: could not read the patient (${error.code})`);
  const patient = data as { id: string; full_name: string; intake_reason: string | null; assigned_therapist_id: string | null } | null;
  if (!patient || hiddenFrom(patient, viewer.id)) notFound();

  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 print:max-w-none print:p-0">
      <Link href={`/pacientes/${id}`} className="text-sm font-medium text-teal-700 hover:text-teal-900 print:hidden">
        ← {patient.full_name}
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Traspaso · {patient.full_name}</h1>
      <p className="mt-1 text-sm text-neutral-600 print:hidden">
        Para quien atiende a este paciente por primera vez: su evolución, lo que hace ahora y qué vigilar. Solo del expediente
        confirmado.
      </p>
      <HandoffBrief patientId={id} />
    </main>
  );
}
