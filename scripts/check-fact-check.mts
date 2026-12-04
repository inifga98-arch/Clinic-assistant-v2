// Fact check pure-logic checks (no network). Run: npm run check
import { zodResponseFormat } from "openai/helpers/zod";
import { FactCheckSchema } from "../lib/ai/fact-check-schema.ts";
import { checkTimeout, evidenceFor, keepConfirmed, keepConfirmedSections, verdictList } from "../lib/agents/therapist/fact-check-logic.ts";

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

eq(verdictList({ verdicts: [{ index: 1, supported: false }, { index: 0, supported: true }] }, 2), [true, false], "verdicts by index");
eq(verdictList({ verdicts: [{ index: 1, supported: false }, { index: 0, supported: true }] }, 3), null, "an incomplete reply: the check failed, not 'unsupported'");
eq(verdictList({ verdicts: [{ index: 1, supported: true }, { index: 2, supported: true }] }, 2), null, "1-based or out-of-range indices: the check failed");
eq(verdictList({ verdicts: [] }, 0), [], "nothing to check");

eq(keepConfirmedSections([["a", "b"], [], ["c"]], [false, true, true]), [["b"], [], ["c"]], "sections checked in one call, split back");
eq(keepConfirmedSections([["a"], ["b"]], null), [["a"], ["b"]], "sections: check unavailable keeps all");

// The 60 s webhook: the check gets what is left before ~52 s, at most its own limit, or is skipped.
const arrived = new Date(1_000_000);
eq(checkTimeout(arrived, 10_000, 1_000_000 + 20_000), 10_000, "time left: its own limit");
eq(checkTimeout(arrived, 10_000, 1_000_000 + 45_000), 7_000, "little time left: what remains before 52 s");
eq(checkTimeout(arrived, 10_000, 1_000_000 + 50_000), null, "under 3 s left: skip the check (keep what the guards passed)");

eq(typeof zodResponseFormat(FactCheckSchema, "fact_check").json_schema.name, "string", "schema: structured outputs");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nfact check: all checks passed");
