// Register a therapist until the CRM's "Equipo" screen exists (onboarding piece 1).
//
//   npm run add-therapist -- --name "Ana Torres Ruiz" --phone "55 1234 5678" [--cedula 1234567] [--email ana@clinica.mx]
//   npm run add-therapist -- ... --clinic-id <uuid>      another clinic (default: Terapeuta Simulador's)
//   npm run add-therapist -- ... --no-demo               without the practice patient
//   npm run add-therapist -- --demo-only --phone "55 …"  only a (new) practice patient for a registered therapist
//
// Refuses a number that already belongs to a therapist or a patient (the router tells who is
// writing by phone) and an email already in use. Creates the practice patient "Demo Práctica
// <iniciales>" and prints what to send the therapist. Writes real data: check the details first.

import { createDemoPatient } from "@/lib/agents/therapist/demo-patient";
import { demoName, validateTherapist } from "@/lib/agents/therapist/onboarding-format";
import { db } from "@/lib/db/server";
import { phoneVariants } from "@/lib/whatsapp/phone";

const args = process.argv.slice(2);
const arg = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

async function main() {
  if (args.includes("--demo-only")) return demoOnly();
  const name = arg("--name")?.trim() ?? "";
  const input = validateTherapist({ name, phone: arg("--phone") ?? "", email: arg("--email") });
  if (!input.ok) throw new Error(`Revisa los datos: ${input.error}`);

  let clinicId = arg("--clinic-id");
  if (!clinicId) {
    const { data: sim, error } = await db().from("therapists").select("clinic_id").eq("phone", "+5215500009999").maybeSingle();
    if (error || !sim) throw new Error("no --clinic-id and Terapeuta Simulador not found");
    clinicId = sim.clinic_id as string;
  }
  const { data: clinic, error: cErr } = await db().from("clinics").select("id, name, whatsapp_number").eq("id", clinicId).maybeSingle();
  if (cErr || !clinic) throw new Error(`clinic ${clinicId} not found`);

  const variants = phoneVariants(input.phone);
  const [t, p] = await Promise.all([
    db().from("therapists").select("full_name").in("phone", variants),
    db().from("patients").select("full_name").in("phone", variants),
  ]);
  if (t.error || p.error) throw new Error((t.error ?? p.error)!.message);
  if (t.data.length) throw new Error(`ese número ya es del terapeuta ${t.data[0].full_name}`);
  if (p.data.length) throw new Error(`ese número ya es del paciente ${p.data[0].full_name}; un número es una sola persona`);
  if (input.email) {
    // ilike for case, with its wildcards escaped ("ana_t@…" must not match "anaxt@…").
    const { data: e, error: eErr } = await db().from("therapists").select("full_name, email").ilike("email", input.email.replace(/[\\%_]/g, (c) => `\\${c}`));
    if (eErr) throw new Error(eErr.message);
    if (e.length) throw new Error(`ese correo ya es de ${e[0].full_name}`);
  }

  const { data: therapist, error } = await db()
    .from("therapists")
    .insert({ clinic_id: clinic.id, full_name: name, phone: input.phone, email: input.email, license_no: arg("--cedula") ?? null, active: true })
    .select("id, clinic_id, full_name")
    .single();
  if (error || !therapist) throw new Error(`no pude registrar al terapeuta: ${error?.message}`);
  console.log(`✅ ${therapist.full_name} (${input.phone}) registrado en ${clinic.name}.`);

  if (!args.includes("--no-demo")) {
    await createDemoPatient(therapist as { id: string; clinic_id: string; full_name: string });
    console.log(`🧪 Paciente de práctica: ${demoName(therapist.full_name)}.`);
  }

  const number = clinic.whatsapp_number ?? process.env.TWILIO_WHATSAPP_FROM?.replace(/^whatsapp:/, "") ?? "(número de la clínica)";
  console.log(`\nMándale la guía (docs/onboarding/guia-terapeuta.md) y esto:\n`);
  console.log(`  1. Guarda en tus contactos el número de Bitácora: ${number}`);
  console.log(`  2. Mientras estemos en pruebas, mándale primero el mensaje: join east-people`);
  console.log(`  3. Luego escríbele «hola».`);
}

/** A practice patient for a therapist already registered (or after a failed one was discharged). */
async function demoOnly() {
  const raw = arg("--phone") ?? "";
  const { data: t, error } = await db().from("therapists").select("id, clinic_id, full_name").in("phone", phoneVariants(raw)).eq("active", true).maybeSingle();
  if (error || !t) throw new Error(`no active therapist with phone ${raw}`);
  await createDemoPatient(t as { id: string; clinic_id: string; full_name: string });
  console.log(`🧪 Paciente de práctica de ${t.full_name}: ${demoName(t.full_name as string)}.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
