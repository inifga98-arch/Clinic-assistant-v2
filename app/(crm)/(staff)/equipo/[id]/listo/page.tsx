import type { Metadata } from "next";
import Link from "next/link";
import { normalizePhone } from "@/lib/whatsapp/phone";
import { listoView, staffPath } from "../../../../_lib/staff-logic";
import { requireAdmin } from "../../../../_lib/staff";
import { crmClient } from "../../../../_lib/supabase";
import { CopyButton } from "../../copy-button";
import { practiceName, readTeam, siteOrigin } from "../../data";
import { NotAdmin } from "../../not-admin";
import { PersonNotFound } from "../person-not-found";

export const metadata: Metadata = { title: "Mensaje de bienvenida · Bitácora" };

/** The Sandbox code from TWILIO_SANDBOX_JOIN ("east-people" or "join east-people"); null when unset. */
function sandboxJoin(): string | null {
  const code = process.env.TWILIO_SANDBOX_JOIN?.trim().replace(/^join\s+/i, "");
  return code || null;
}

export default async function ListoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireAdmin();
  if (!admin) return <NotAdmin />;
  const [{ id }, query] = await Promise.all([params, searchParams]);

  // Read as the logged-in admin (RLS: their clinic only).
  const supabase = await crmClient();
  const person = (await readTeam(supabase, admin.clinicId)).find((s) => s.id === id);
  if (!person) return <PersonNotFound />;

  const isNew = query.nuevo === "1";
  const firstName = person.full_name.split(" ")[0];
  if (!person.active) {
    return (
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        <p className="mt-6 text-neutral-800">{person.full_name} está fuera del equipo.</p>
        <Link href={staffPath(id)} className="mt-3 inline-block text-sm font-medium text-teal-700 hover:text-teal-900">
          Ver su ficha
        </Link>
      </main>
    );
  }

  const [clinic, demo, siteUrl] = await Promise.all([
    supabase.from("clinics").select("whatsapp_number").eq("id", admin.clinicId).maybeSingle(),
    person.role === "therapist" ? practiceName(supabase, admin.clinicId, id) : null,
    siteOrigin(),
  ]);
  const fallback = process.env.TWILIO_WHATSAPP_FROM;
  const clinicNumber = (clinic.data?.whatsapp_number as string | null) ?? (fallback ? normalizePhone(fallback) : null);
  const view = listoView({
    name: person.full_name,
    role: person.role,
    email: person.email,
    phone: person.phone,
    clinicNumber,
    sandboxJoin: person.role === "therapist" ? sandboxJoin() : null,
    demo,
    demoFailed: isNew && query.practica === "no",
    siteUrl,
  });

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <Link href={isNew ? "/equipo" : staffPath(id)} className="text-sm font-medium text-teal-700 hover:text-teal-900">
        ← {isNew ? "Equipo" : person.full_name}
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">
        {isNew ? `Listo: ${person.full_name} ya está en el equipo` : `Mensaje para ${person.full_name}`}
      </h1>
      <p className="mt-2 text-neutral-700">
        {person.role === "therapist"
          ? `Mándale este mensaje a ${firstName} desde tu WhatsApp. Bitácora no puede escribirle primero: WhatsApp solo nos deja contestar a quien ya escribió.`
          : `Mándale este mensaje a ${firstName} por WhatsApp o correo.`}
      </p>

      {view.warnings.map((w) => (
        <p key={w} role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {w}
        </p>
      ))}

      <div className="mt-5 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-neutral-900 [overflow-wrap:anywhere]">{view.message}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <CopyButton text={view.message} />
          {view.whatsappHref && (
            <a
              href={view.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-neutral-800 shadow-sm hover:bg-neutral-50"
            >
              Abrir en WhatsApp
            </a>
          )}
        </div>
      </div>
      {person.role === "therapist" && (
        <p className="mt-3 text-sm text-neutral-500">Los *asteriscos* salen en negritas en WhatsApp.</p>
      )}

      <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
        <Link href={staffPath(id)} className="text-teal-700 hover:text-teal-900">
          Ver su ficha
        </Link>
        {isNew && (
          <Link href="/equipo/nuevo" className="text-teal-700 hover:text-teal-900">
            Agregar otra persona
          </Link>
        )}
        <Link href="/equipo" className="text-teal-700 hover:text-teal-900">
          Ir a Equipo
        </Link>
      </div>
    </main>
  );
}
