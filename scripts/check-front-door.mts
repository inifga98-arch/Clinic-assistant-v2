// Voice front door pure-logic checks (no network, no DB). Run: npm run check
import { zodResponseFormat } from "openai/helpers/zod";
import { FrontDoorSchema } from "../lib/ai/front-door-schema.ts";
import { addsToOpenNote, routeOf, usesFrontDoor } from "../lib/agents/therapist/front-door-logic.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}

// ---------------------------------------------------------------- when the front door applies
const msg = (body: string, hasAudio = false, hasImage = false) => ({ body, hasAudio, hasImage });
eq(usesFrontDoor(msg("", true)), true, "a voice note");
eq(usesFrontDoor(msg("acabo de ver a Laura, dolor 3 de 10, flexión 120")), true, "a long text");
eq(["hola", "ok", "1", "menu", "buenas tardes", "gracias, listo"].map((b) => usesFrontDoor(msg(b))), [false, false, false, false, false, false], "greetings and short replies: the menu");
eq(usesFrontDoor(msg("", false, true)), false, "a photo alone: the menu");

// ---------------------------------------------------------------- routing
eq(routeOf("session_note", 1), "note", "note with one patient");
eq(routeOf("session_note", 2), "which", "note with two matches: ask which");
eq(routeOf("session_note", 0), "picker", "note with no match: picker, note kept");
eq(routeOf("prep", 1), "prep", "prep");
eq(routeOf("question", 1), "question", "question");
eq(routeOf("handoff", 1), "handoff", "handoff");
eq(routeOf("baja", 1), "baja", "baja");
eq(routeOf("evaluation", 1), "evaluation", "evaluation");
eq(routeOf("prep", 0), "ask_patient", "prep without a patient: ask which patient, keeping the request");
eq(routeOf("question", 0), "ask_patient", "a question without a patient: ask which patient");
eq(routeOf("prep", 3), "which", "prep with several matches: ask which");
eq(routeOf("new_patient", 0), "new_patient", "new patient needs no match");
eq(routeOf("new_patient", 1), "new_patient", "new patient even if the name exists (Flow A handles it)");
eq(routeOf("unclear", 1), "unclear", "unclear: ask, keeping the message");

// ---------------------------------------------------------------- review fixes
eq(routeOf("session_note", 1, false), "start_note", "'quiero hacer una nota de Laura': open the note, don't extract an empty one");
eq(routeOf("session_note", 1, true), "note", "a dictated note: straight to the card");
eq(addsToOpenNote({ patientId: "p1", step: "recording" }, "p1"), true, "an open note of the same patient still recording: add to it");
eq(addsToOpenNote({ patientId: "p1", step: "review" }, "p1"), false, "an open note already reviewed: a new one (corrections stay)");
eq(addsToOpenNote({ patientId: "p2", step: "recording" }, "p1"), false, "another patient's open note: a new one");
eq(addsToOpenNote(null, "p1"), false, "no open note");

eq(typeof zodResponseFormat(FrontDoorSchema, "front_door").json_schema.name, "string", "schema: structured outputs");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nfront door: all checks passed");
