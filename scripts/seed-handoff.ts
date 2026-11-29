// Test setup for Flow F (patient handoff).
//
//   npm run seed-handoff                            Laura Méndez Ruiz (+52 55 0000 9102)
//   npm run seed-handoff -- --phone +5215500009101  another test patient
//
// Creates "Terapeuta Simulador 2" (+52 1 55 0000 9998, same clinic as Terapeuta Simulador) if
// missing, and assigns the test patient to Terapeuta Simulador. Then simulate as Simulador 2
// (`npm run simulate -- --as +5215500009998`) to receive the patient. Test numbers only.

import { db } from "@/lib/db/server";

const SIM = "+5215500009999";
const SIM2 = "+5215500009998";
const args = process.argv.slice(2);
const phone = args.includes("--phone") ? args[args.indexOf("--phone") + 1] : "+5215500009102";

async function main() {
  if (!/^\+5215500009\d{3}$/.test(phone)) throw new Error(`only test patients (+5215500009xxx), not ${phone}`);
  const { data: sim, error: sErr } = await db().from("therapists").select("id, clinic_id").eq("phone", SIM).maybeSingle();
  if (sErr || !sim) throw new Error(`Terapeuta Simulador (${SIM}) not found`);

  const { data: sim2, error: s2Err } = await db().from("therapists").select("id").eq("phone", SIM2).maybeSingle();
  if (s2Err) throw new Error(s2Err.message);
  if (!sim2) {
    const { error } = await db().from("therapists").insert({ clinic_id: sim.clinic_id, full_name: "Terapeuta Simulador 2", phone: SIM2, active: true });
    if (error) throw new Error(`could not create Terapeuta Simulador 2: ${error.message}`);
    console.log(`Created Terapeuta Simulador 2 (${SIM2}).`);
  }

  const { data: patient, error: pErr } = await db()
    .from("patients")
    .update({ assigned_therapist_id: sim.id })
    .eq("phone", phone)
    .eq("clinic_id", sim.clinic_id)
    .select("full_name")
    .maybeSingle();
  if (pErr || !patient) throw new Error(`no test patient with phone ${phone} in the simulator's clinic`);
  console.log(`${patient.full_name} is now with Terapeuta Simulador. Simulate as ${SIM2} to take them over.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
