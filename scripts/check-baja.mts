// "Dar de baja" pure-logic checks (no network, no DB). Run: npm run check
import { ASK_OPTIONS } from "../lib/agents/therapist/ask-format.ts";
import {
  REASONS,
  alreadyText,
  bajaCard,
  clipReason,
  confirmOptions,
  doneText,
  patientMessage,
  reasonLabel,
  freeReason,
  wantsBaja,
} from "../lib/agents/therapist/baja-format.ts";
import { NEXT_OPTIONS } from "../lib/agents/therapist/next-step-format.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}
const has = (text: string, part: string, label: string) => eq(text.includes(part), true, `${label} (${part})`);
const hasNot = (text: string, part: string, label: string) => eq(text.includes(part), false, `${label} (no ${part})`);

// ---------------------------------------------------------------- reasons
eq(REASONS.map((r) => `${r.icon} ${r.title}`), ["✅ Cumplió objetivos", "🚪 Dejó de venir", "↪️ Referencia a otro especialista", "✏️ Otro motivo"], "reasons");
eq(reasonLabel("goals"), "Cumplió objetivos", "reason label");
eq(reasonLabel("other", "  se mudó de ciudad  "), "se mudó de ciudad", "other reason in the therapist's words");
eq(clipReason("x".repeat(300)).length <= 200, true, "reason clipped to 200");
eq(clipReason("   "), "", "empty reason");

// ---------------------------------------------------------------- patient message
const goodbye = patientMessage("Laura", "Clínica Movimiento", false);
eq(goodbye, "Hola, Laura. Terminaste tu tratamiento en Clínica Movimiento. Ya no te enviaré recordatorios. Si vuelves a tener molestias, escríbenos aquí.", "goodbye message");
const neutral = patientMessage("Laura", "Clínica Movimiento", true);
has(neutral, "Cerramos tu plan por ahora", "neutral message for 'dejó de venir'");
hasNot(neutral, "Terminaste", "neutral message: no congratulation");

// ---------------------------------------------------------------- card
const card = bajaCard({
  name: "Laura Méndez Ruiz", firstName: "Laura", reason: "Cumplió objetivos", ownerName: "Terapeuta Simulador",
  lastNote: "2026-11-20", planStart: "2026-11-20", canNotify: true, clinicName: "Clínica Movimiento", left: false,
});
has(card, "🏁 *Baja de Laura Méndez Ruiz*\nMotivo: Cumplió objetivos", "card title and reason");
has(card, "A cargo de: Terapeuta Simulador · última nota: 20 nov", "card owner and last note");
has(card, "Se cierra su plan (desde 20 nov) y deja de recibir recordatorios.", "card plan line");
has(card, `Mensaje para Laura:\n«${goodbye}»`, "card shows the exact message");
const bare = bajaCard({
  name: "Lucía Prueba Uno", firstName: "Lucía", reason: "Dejó de venir", ownerName: null,
  lastNote: null, planStart: null, canNotify: false, clinicName: "Clínica Movimiento", left: true,
});
has(bare, "Sin terapeuta asignado · sin notas confirmadas", "card without owner or notes");
has(bare, "Deja de recibir recordatorios.", "card without plan doesn't promise to close one");
hasNot(bare, "Se cierra su plan", "card without plan");
hasNot(bare, "Mensaje para", "card without consent shows no message");
has(bare, "No le enviaré mensaje", "card says why there's no message");

// ---------------------------------------------------------------- options and results
eq(confirmOptions(true).map((o) => o.id), ["notify", "silent", "cancel"], "confirm options with consent");
eq(confirmOptions(false).map((o) => o.id), ["silent", "cancel"], "confirm options without consent");
eq(confirmOptions(true).map((o) => o.title), ["Dar de baja y avisarle", "Dar de baja sin avisarle", "Cancelar"], "confirm titles");
eq(doneText("Laura Méndez Ruiz", true), "Listo, dimos de baja a *Laura Méndez Ruiz*. Le envié el mensaje.", "done, message sent");
eq(doneText("Laura Méndez Ruiz", false), "Listo, dimos de baja a *Laura Méndez Ruiz*. No pude enviarle el mensaje.", "done, message failed");
eq(doneText("Laura Méndez Ruiz", null), "Listo, dimos de baja a *Laura Méndez Ruiz*.", "done, no message");
eq(alreadyText("Laura Méndez Ruiz", "2026-11-29"), "Ya habíamos dado de baja a *Laura Méndez Ruiz* (29 nov).", "already discharged");

// ---------------------------------------------------------------- entry points
const ids = (k: keyof typeof NEXT_OPTIONS) => NEXT_OPTIONS[k].map((o) => o.id);
eq(ids("after_prep"), ["ask", "note_same", "prep_other", "baja", "menu", "done"], "after prep offers baja");
eq(ids("after_handoff"), ["ask", "note_same", "handoff_other", "baja", "menu", "done"], "after handoff offers baja");
eq(ids("after_note"), ["note_other", "baja", "menu", "done"], "after a note offers baja");
eq(NEXT_OPTIONS.after_baja.map((o) => `${o.icon} ${o.title}`), ["🏁 Dar de baja a otro", "🏠 Menú principal", "✅ Es todo"], "after baja");
eq(ASK_OPTIONS.map((o) => o.id), ["note_same", "baja", "menu"], "asking offers baja");

// ---------------------------------------------------------------- review fixes
eq(["dar de baja", "Dale de baja", "darla de baja por favor", "quiero darlo de baja", "baja"].map(wantsBaja), [true, true, true, true, true], "asks to discharge in own words");
eq(["¿cuándo la dimos de baja?", "¿le bajó el dolor?", "bajó el dolor a 3", "nota de la sesión"].map(wantsBaja), [false, false, false, false], "questions and other text are not a discharge");
eq(freeReason("se mudó de ciudad"), "se mudó de ciudad", "a typed reason counts as 'otro'");
eq([freeReason("7"), freeReason(""), freeReason("ok")], [null, null, null], "a number, empty or one short word is not a reason");

// ---------------------------------------------------------------- rehearsal fixes
const withAlert = bajaCard({
  name: "Mateo Ensayo Ruiz", firstName: "Mateo", reason: "Dejó de venir", ownerName: "Terapeuta Simulador 2",
  lastNote: "2026-11-29", planStart: "2026-11-29", canNotify: true, clinicName: "Clínica Bosques", left: true,
  alert: { date: "2026-11-29", text: "Caer de la bicicleta: no puede levantar el brazo" },
});
has(withAlert, "⚠️ Alerta reciente (29 nov): Caer de la bicicleta: no puede levantar el brazo. Revísala antes de darle de baja.", "card warns about a recent alert");
hasNot(card, "Alerta reciente", "card without alerts has no warning");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nbaja: all checks passed");
