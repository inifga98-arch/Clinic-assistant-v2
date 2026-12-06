// Handoff page (C-9) and "Pregunta sobre este paciente" (C-10), pure: render Person 1's WhatsApp
// texts on a page, and check what the ask form sends. No runtime "@/" imports and no
// "server-only", so scripts/check-crm.mts can test it.
// Design: docs/superpowers/specs/2026-12-05-crm-traspaso-preguntas-design.md

export const ASK_MAX = 500;
/** As on WhatsApp (lib/agents/therapist/ask.ts): the last 3 turns, each capped. */
const HISTORY = 3;
const Q_MAX = 300;
const A_MAX = 600;

export type RichPart = { text: string; bold: boolean };
export type RichLine = { kind: "text" | "bullet" | "gap"; parts: RichPart[] };

/** "a *b* c" → a, b (bold), c. An unpaired "*" stays as typed. */
function parts(line: string): RichPart[] {
  const out: RichPart[] = [];
  // As WhatsApp: the asterisks touch the text ("*sí*"), so "2 * 3 * 4" stays as typed.
  const re = /\*(?!\s)([^*\n]+?)(?<!\s)\*/g;
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last), bold: false });
  return out;
}

/** WhatsApp formatting as lines for a page: "*bold*", "• " bullets, blank lines as one gap. */
export function richLines(text: string): RichLine[] {
  const lines: RichLine[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      if (lines.length && lines[lines.length - 1].kind !== "gap") lines.push({ kind: "gap", parts: [] });
      continue;
    }
    const bullet = /^\s*•\s?/.exec(line);
    lines.push(bullet ? { kind: "bullet", parts: parts(line.slice(bullet[0].length)) } : { kind: "text", parts: parts(line) });
  }
  while (lines.length && lines[lines.length - 1].kind === "gap") lines.pop();
  return lines;
}

/** The WhatsApp-only hint ("usa 💬 para preguntar") pointed at the CRM's ask box instead. */
export function crmText(text: string): string {
  return text.replaceAll("usa 💬 para preguntar", "usa «Pregunta sobre este paciente» en su página");
}

export function askQuestion(raw: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!text) return { ok: false, error: "Escribe una pregunta." };
  if (text.length > ASK_MAX) return { ok: false, error: "La pregunta es muy larga: máximo 500 caracteres." };
  return { ok: true, text };
}

export type AskTurn = { q: string; a: string };

/** The previous questions and answers the form sends back (JSON): only well-formed turns, the last 3, capped. */
export function askHistory(raw: unknown): AskTurn[] {
  if (typeof raw !== "string") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((t): t is AskTurn => !!t && typeof t === "object" && typeof (t as AskTurn).q === "string" && typeof (t as AskTurn).a === "string" && !!(t as AskTurn).q.trim() && !!(t as AskTurn).a.trim())
    .slice(-HISTORY)
    .map((t) => ({ q: t.q.slice(0, Q_MAX), a: t.a.slice(0, A_MAX) }));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}

/**
 * The handoff for this viewer: the AI's open questions are a clinical opinion, so only therapists
 * see them (as the ask box); the record statements are for all staff.
 */
export function handoffFor<T extends { openQuestions: string[] }>(ai: T | null, viewer: { role: "therapist" | "coordinator" }): T | null {
  if (!ai) return null;
  return canAsk(viewer) ? ai : { ...ai, openQuestions: [] };
}

/** Answers carry the AI's labelled clinical suggestion: therapists only (as addenda). */
export function canAsk(viewer: { role: "therapist" | "coordinator" }): boolean {
  return viewer.role === "therapist";
}
