// Therapist onboarding pure-logic checks (no network, no DB). Run: npm run check
import { DEMO_REASON, demoName, hiddenFrom, validateTherapist, welcomeText } from "../lib/agents/therapist/onboarding-format.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}
const has = (t: string, part: string, label: string) => eq(t.includes(part), true, `${label} (${part})`);

// ---------------------------------------------------------------- welcome
const w = welcomeText("Ana", "Clínica Bosques", "Paciente Demo Ana");
const w2 = welcomeText("Ana", "Clínica Bosques", "Demo Práctica AT");
has(w2, "*Demo Práctica AT*", "welcome names the new practice patient");
has(w, "Hola, Ana. Soy el asistente de Clínica Bosques", "welcome: names the therapist and clinic");
has(w, "nota de voz", "welcome: voice notes first");
has(w, "*Paciente Demo Ana*", "welcome: names the practice patient");
eq(w.length <= 1500, true, "welcome: fits one WhatsApp message with room for the menu");
eq(welcomeText("Ana", "Clínica Bosques", null).includes("Paciente Demo"), false, "welcome without a practice patient");
eq(w.includes("Laura"), false, "welcome examples never name a real patient");
has(w, "Prepárame la sesión de Paciente Demo Ana", "examples use the practice patient");

// ---------------------------------------------------------------- practice patient
eq(demoName("Ana Torres Ruiz"), "Demo Práctica ATR", "demo name: no word a clinical note uses ('paciente'), no real first name");
eq(demoName("maría josé pérez"), "Demo Práctica MJP", "demo name: initials, upper case");
const demoOfAna = { id: "d1", full_name: "Demo Práctica AT", intake_reason: DEMO_REASON, assigned_therapist_id: "ana" };
const real = { id: "p1", full_name: "Laura Méndez", intake_reason: "rodilla", assigned_therapist_id: "ana" };
eq(hiddenFrom(demoOfAna, "luis"), true, "another therapist's practice patient is hidden");
eq(hiddenFrom(demoOfAna, "ana"), false, "your own practice patient is visible");
eq(hiddenFrom(real, "luis"), false, "real patients are visible to the clinic");

// ---------------------------------------------------------------- add-therapist input
eq(validateTherapist({ name: "Ana Torres", phone: "55 1234 5678" }), { ok: true, phone: "+5215512345678", email: null }, "valid: phone normalized");
eq(validateTherapist({ name: "Ana Torres", phone: "55 1234 5678", email: " Ana@Clinica.MX " }).email, "ana@clinica.mx", "email lowercased and trimmed");
eq(validateTherapist({ name: "Ana", phone: "55 1234 5678" }).ok, false, "a full name is required");
eq(validateTherapist({ name: "Ana Torres", phone: "1234" }).ok, false, "a short phone is refused");
eq(validateTherapist({ name: "Ana Torres", phone: "55 1234 5678", email: "no-arroba" }).ok, false, "a malformed email is refused");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nonboarding: all checks passed");
