// Fact check pure-logic checks (no network). Run: npm run check
import { zodResponseFormat } from "openai/helpers/zod";
import { FactCheckSchema } from "../lib/ai/fact-check-schema.ts";
import { evidenceFor, keepConfirmed, keepConfirmedSections, verdictList } from "../lib/agents/therapist/fact-check-logic.ts";

let failed = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) failed++;
  console.log(pass ? "ok  " : "FAIL", label, pass ? "" : `got ${JSON.stringify(actual)}`);
}

const entries = [
  { label: "nota 20 nov", text: "Dolor 3/10. Frente de la rodilla." },
  { label: "registro 25 nov", text: "correr 25 min, dolor 5/10." },
  { label: "registro 25 nov", text: "correr 10 min, dolor 8/10." },
];
eq(evidenceFor(["nota 20 nov"], entries), "[nota 20 nov] Dolor 3/10. Frente de la rodilla.", "evidence: the cited entry");
eq(evidenceFor(["registro 25 nov"], entries).split("\n").length, 2, "evidence: every entry with that label");
eq(evidenceFor(["semana del 1 ene"], entries), "", "evidence: unknown label gives nothing");

eq(keepConfirmed(["a", "b", "c"], [true, false, true]), ["a", "c"], "keep only confirmed");
eq(keepConfirmed(["a", "b"], null), ["a", "b"], "check unavailable: keep what the guards passed");
eq(keepConfirmed(["a", "b"], [true]), ["a"], "a missing verdict counts as not confirmed");

eq(verdictList({ verdicts: [{ index: 1, supported: false }, { index: 0, supported: true }] }, 3), [true, false, false], "verdicts by index, missing = false");
eq(verdictList({ verdicts: [{ index: 7, supported: true }] }, 2), [false, false], "out-of-range index ignored");

eq(keepConfirmedSections([["a", "b"], [], ["c"]], [false, true, true]), [["b"], [], ["c"]], "sections checked in one call, split back");
eq(keepConfirmedSections([["a"], ["b"]], null), [["a"], ["b"]], "sections: check unavailable keeps all");

eq(typeof zodResponseFormat(FactCheckSchema, "fact_check").json_schema.name, "string", "schema: structured outputs");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nfact check: all checks passed");
