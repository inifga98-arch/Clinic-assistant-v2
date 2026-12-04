// Fact check (pure): the evidence a statement cites, and which statements to keep.
// Design: docs/superpowers/specs/2026-12-04-fact-check-design.md.
// No runtime "@/" imports so scripts/check-fact-check.mts can test it.

import type { FactCheck } from "../../ai/fact-check-schema";
import type { RecordEntry } from "./record-format";

/** The text of every entry whose label a statement cites (labels like "registro 25 nov" can repeat). */
export function evidenceFor(sources: string[], entries: RecordEntry[]): string {
  return entries
    .filter((e) => sources.includes(e.label))
    .map((e) => `[${e.label}] ${e.text}`)
    .join("\n");
}

/** The model's verdicts as one boolean per statement; a missing or out-of-range one is false. */
export function verdictList(check: FactCheck, count: number): boolean[] {
  const out = Array.from({ length: count }, () => false);
  for (const v of check.verdicts) if (Number.isInteger(v.index) && v.index >= 0 && v.index < count) out[v.index] = v.supported;
  return out;
}

/**
 * Keep the confirmed items. `verdicts` null (the check failed or timed out): keep everything,
 * since the code guards already ran (availability over strictness, see the design).
 */
export function keepConfirmed<T>(items: T[], verdicts: boolean[] | null): T[] {
  if (!verdicts) return items;
  return items.filter((_, i) => verdicts[i] === true);
}

/** Several sections checked in one call (verdicts in order across them), split back per section. */
export function keepConfirmedSections<T>(sections: T[][], verdicts: boolean[] | null): T[][] {
  if (!verdicts) return sections;
  let at = 0;
  return sections.map((items) => {
    const kept = items.filter((_, i) => verdicts[at + i] === true);
    at += items.length;
    return kept;
  });
}
