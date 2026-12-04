import type { Metadata } from "next";
import Link from "next/link";
import { canDeactivate, deactivatedText, passedText, receiverOptions, roleLabel, staffPath } from "../../../_lib/staff-logic";
import { requireAdmin } from "../../../_lib/staff";
import { crmClient } from "../../../_lib/supabase";
import { deactivateStaff, reactivateStaff, updateStaff } from "../actions";
import { activePatientCounts, practiceName, readTeam } from "../data";
import { NotAdmin } from "../not-admin";
import { StaffForm } from "../staff-form";
import { DoneBanner } from "./done-banner";
import { PersonNotFound } from "./person-not-found";
import { DeactivateForm, ReactivateForm } from "./status-forms";

export const metadata: Metadata = { title: "Persona del equipo · Bitácora" };

type Query = Record<string, string | string[] | undefined>;

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
  const admin = await requireAdmin();
  if (!admin) return <NotAdmin />;
  const [{ id }, query] = await Promise.all([params, searchParams]);

  // Read as the logged-in admin (RLS: their clinic only).
  const supabase = await crmClient();
  const team = await readTeam(supabase, admin.clinicId);
  const person = team.find((s) => s.id === id);
  if (!person) return <PersonNotFound />;

  const isSelf = person.id === admin.viewer.id;
  // Counted for any role: patients stranded on someone who left, or on a coordinator, must show.
  const patients = (await activePatientCounts(supabase, admin.clinicId, [id]))[id] ?? 0;
  const stranded = patients > 0 && (!person.active || person.role === "coordinator");
  const receivers = receiverOptions(team, id);
  const practice = person.role === "therapist" && person.active ? await practiceName(supabase, admin.clinicId, id) : null;
  const done = doneMessage(query, person.full_name, team);
  const firstName = person.full_name.split(" ")[0];

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <Link href="/equipo" className="text-sm font-medium text-teal-700 hover:text-teal-900">
        ← Equipo
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{person.full_name}</h1>
      <p className="mt-1 text-sm text-neutral-600">
        {roleLabel(person.role)}
        {person.is_admin && " · Admin"}
        {isSelf && " · Tú"}
        {!person.active && " · Fuera del equipo"}
        {person.role === "therapist" && person.active && (
          <>
            {" · "}
            {patients > 0 ? (
              <Link href={`/pacientes?terapeuta=${id}`} className="text-teal-700 hover:text-teal-900 hover:underline">
                {count(patients)}
              </Link>
            ) : (
              "Sin pacientes activos"
            )}
          </>
        )}
      </p>

      {done && <DoneBanner key={String(query.v)} text={done.text} warn={done.warn} />}

      {person.active && (
        <p className="mt-4 text-sm">
          <Link href={`${staffPath(id)}/listo`} className="font-medium text-teal-700 hover:text-teal-900">
            {person.role === "therapist" ? "Ver el mensaje de bienvenida" : "Ver el mensaje para entrar al CRM"}
          </Link>
        </p>
      )}

      <section aria-labelledby="datos" className="mt-6 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 id="datos" className="mb-4 text-base font-semibold">
          Datos
        </h2>
        <StaffForm
          key={String(query.v ?? "")}
          action={updateStaff.bind(null, id)}
          mode="edit"
          isSelf={isSelf}
          cancelHref="/equipo"
          initial={{
            full_name: person.full_name,
            role: person.role,
            email: person.email ?? "",
            phone: person.phone ? person.phone.replace(/^\+521(\d{10})$/, "$1") : "",
            license_no: person.license_no ?? "",
            is_admin: person.is_admin ? "on" : "",
          }}
        />
      </section>

      {stranded ? (
        <PassPatients id={id} patients={patients} receivers={receivers} left={!person.active} />
      ) : person.active ? (
        <Deactivate id={id} practice={practice} name={person.full_name} firstName={firstName} patients={patients} receivers={receivers} why={canDeactivate(team, id, admin.viewer.id)} />
      ) : (
        <section aria-labelledby="fuera" className="mt-6 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 id="fuera" className="text-base font-semibold">
            Fuera del equipo
          </h2>
          <p className="mt-2 text-sm text-neutral-700">
            No entra al CRM y Bitácora no reconoce su WhatsApp. Si vuelve, usa Reactivar: sus datos y notas siguen igual.
          </p>
          <ReactivateForm action={reactivateStaff.bind(null, id)} />
        </section>
      )}
    </main>
  );
}

const count = (n: number) => (n === 1 ? "1 paciente activo" : `${n} pacientes activos`);

/** Nobody to pass patients to: say so and how to fix it (no dead end). */
function NoReceivers({ patients }: { patients: number }) {
  return (
    <p className="mt-2 text-sm text-neutral-700">
      Tiene {count(patients)} y no hay nadie más en el equipo que lleve pacientes.{" "}
      <Link href="/equipo/nuevo" className="font-medium text-teal-700 hover:text-teal-900">
        Agrega a alguien
      </Link>{" "}
      primero para pasárselos.
    </p>
  );
}

/**
 * Patients left on someone out of the team (a deactivation that failed halfway) or on a
 * coordinator (a registration racing a role change): pass them on to finish.
 */
function PassPatients(props: { id: string; patients: number; receivers: { id: string; full_name: string }[]; left: boolean }) {
  const { id, patients, receivers, left } = props;
  return (
    <section aria-labelledby="pasar" className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-5 shadow-sm sm:p-6">
      <h2 id="pasar" className="text-base font-semibold text-amber-950">
        {left ? "Fuera del equipo, con pacientes" : "Coordinación, con pacientes"}
      </h2>
      {receivers.length === 0 ? (
        <NoReceivers patients={patients} />
      ) : (
        <>
          <p className="mt-2 text-sm text-amber-950">
            Aún tiene {count(patients)}. {left ? "Nadie los atiende" : "Coordinación no lleva pacientes"}: pasa{" "}
            {patients === 1 ? "su paciente" : "sus pacientes"} a otra persona.
          </p>
          <DeactivateForm action={deactivateStaff.bind(null, id)} patients={patients} receivers={receivers} button="Pasar pacientes" />
        </>
      )}
    </section>
  );
}

function Deactivate(props: {
  id: string;
  practice: string | null;
  name: string;
  firstName: string;
  patients: number;
  receivers: { id: string; full_name: string }[];
  why: string | null;
}) {
  const { id, practice, name, firstName, patients, receivers, why } = props;
  return (
    <section aria-labelledby="desactivar" className="mt-6 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 id="desactivar" className="text-base font-semibold">
        Desactivar
      </h2>
      {why ? (
        <p className="mt-2 text-sm text-neutral-700">{why}</p>
      ) : patients > 0 && receivers.length === 0 ? (
        <NoReceivers patients={patients} />
      ) : (
        <details className="mt-2">
          <summary className="cursor-pointer select-none text-sm font-medium text-red-700 hover:text-red-800">
            Desactivar a {name}
          </summary>
          <p className="mt-3 text-sm text-neutral-700">
            {firstName} dejará de entrar al CRM y Bitácora ya no reconocerá su WhatsApp. Sus notas se quedan con su nombre.
            {practice && ` Su paciente de práctica, ${practice}, se da de baja.`}
          </p>
          <DeactivateForm
            action={deactivateStaff.bind(null, id)}
            patients={patients}
            receivers={receivers}
            button={patients === 0 ? "Desactivar" : patients === 1 ? "Desactivar y pasar 1 paciente" : `Desactivar y pasar ${patients} pacientes`}
          />
        </details>
      )}
    </section>
  );
}

/** The banner after an action redirected here (?hecho=…). Names come from the team, never the address. */
function doneMessage(query: Query, name: string, team: { id: string; full_name: string }[]): { text: string; warn?: boolean } | null {
  const done = typeof query.hecho === "string" ? query.hecho : null;
  if (done === "guardado") return { text: "Cambios guardados." };
  if (done === "guardado-sin-practica") {
    return { text: "Cambios guardados, pero no pudimos crear su paciente de práctica. Ya puede usar Bitácora.", warn: true };
  }
  if (done === "alta") return { text: `Listo. ${name} está otra vez en el equipo.` };
  if (done === "pasados") {
    const receiver = team.find((s) => s.id === query.a)?.full_name ?? null;
    const moved = Number.parseInt(typeof query.n === "string" ? query.n : "0", 10);
    return { text: passedText(receiver, Number.isFinite(moved) && moved > 0 ? moved : 0) };
  }
  if (done === "baja") {
    const receiver = team.find((s) => s.id === query.a)?.full_name ?? null;
    const moved = Number.parseInt(typeof query.n === "string" ? query.n : "0", 10);
    return { text: deactivatedText(name, receiver, Number.isFinite(moved) && moved > 0 ? moved : 0) };
  }
  return null;
}
