// Flow E facts (pure): the window since the last session, home-exercise adherence, activity
// lines and the guards that keep the AI's lines grounded in those facts. No runtime "@/"
// imports so scripts/check-flow-e.mts can test it.

export interface ExerciseLogLite {
  plan_item_id: string;
  log_date: string; // YYYY-MM-DD
  done: boolean;
  comment: string | null;
}

export interface ActivityLogLite {
  activity: string;
  duration_min: number | null;
  pain_nprs: number | null;
  pain_location: string | null;
  onset_min: number | null;
  red_flag: boolean;
  comment: string | null;
  logged_at: string;
}

export interface ExerciseSummary {
  complete: number; // days every logged exercise was done
  partial: number; // days some were
  none: number; // days the patient answered and did none
  noReply: number; // days without a log
  skipped: { name: string; times: number; comment: string | null }[];
  comments: string[]; // the patient's own words in the window, oldest first
}

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The days after the last session's clinic date through yesterday (today's check-in is usually still to come). */
export function prepWindow(lastSessionDate: string | null, today: string): { from: string | null; days: string[] } {
  if (!lastSessionDate) return { from: null, days: [] };
  const days: string[] = [];
  for (let d = addDays(lastSessionDate, 1); d < today; d = addDays(d, 1)) days.push(d);
  return { from: lastSessionDate, days };
}

/** Adherence over the window, counting only the active plan's exercises. */
export function exerciseSummary(
  days: string[],
  logs: ExerciseLogLite[],
  items: { id: string; name: string }[],
): ExerciseSummary {
  const inWindow = new Set(days);
  const names = new Map(items.map((i) => [i.id, i.name]));
  const relevant = logs
    .filter((l) => inWindow.has(l.log_date) && names.has(l.plan_item_id))
    .sort((a, b) => a.log_date.localeCompare(b.log_date));

  const byDay = new Map<string, ExerciseLogLite[]>();
  for (const l of relevant) byDay.set(l.log_date, [...(byDay.get(l.log_date) ?? []), l]);

  const out: ExerciseSummary = { complete: 0, partial: 0, none: 0, noReply: 0, skipped: [], comments: [] };
  for (const day of days) {
    const rows = byDay.get(day);
    if (!rows?.length) out.noReply++;
    else if (rows.every((r) => r.done)) out.complete++;
    else if (rows.some((r) => r.done)) out.partial++;
    else out.none++;
  }

  const skipped = new Map<string, { name: string; times: number; comment: string | null; order: number }>();
  items.forEach((item, order) => {
    const missed = relevant.filter((l) => l.plan_item_id === item.id && !l.done);
    if (missed.length) {
      const comment = missed.map((l) => l.comment?.trim()).filter(Boolean).pop() ?? null;
      skipped.set(item.id, { name: item.name, times: missed.length, comment, order });
    }
  });
  out.skipped = [...skipped.values()]
    .sort((a, b) => b.times - a.times || a.order - b.order)
    .map(({ name, times, comment }) => ({ name, times, comment }));

  for (const l of relevant) {
    const c = l.comment?.trim();
    if (c && !out.comments.includes(c)) out.comments.push(c);
  }
  return out;
}

/** A patient's comment on one line (the patient side saves "summary\nPaciente: «…»"). */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * What an alert line shows of the comment: the summary the patient side writes first, without
 * the patient's own quote that follows ("summary\nPaciente: «…»"); the quote when it's all there is.
 */
export function alertComment(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const summary = lines.filter((l) => !/^Paciente:/i.test(l));
  return oneLine((summary.length ? summary : lines).join(" "));
}

/** One compact line per activity log: "correr 25 min, dolor 5/10 frente de la rodilla desde el min 20". */
export function describeActivity(a: ActivityLogLite): string {
  let s = a.activity.trim();
  if (a.duration_min != null) s += ` ${a.duration_min} min`;
  if (a.pain_nprs === 0) s += ", sin dolor";
  else if (a.pain_nprs != null) {
    s += `, dolor ${a.pain_nprs}/10`;
    if (a.pain_location) s += ` ${a.pain_location.trim()}`;
    if (a.onset_min != null) s += ` desde el min ${a.onset_min}`;
  }
  return s;
}

/**
 * The newest `max` activities, how many more there are, and every red-flag log with its words.
 * Red-flag logs are listed only in `flags` (the brief's ⚠️ line), not twice.
 */
export function activityLines(logs: ActivityLogLite[], max = 3): { lines: string[]; more: number; flags: string[] } {
  const newest = [...logs].sort((a, b) => b.logged_at.localeCompare(a.logged_at));
  const plain = newest.filter((a) => !a.red_flag);
  return {
    lines: plain.slice(0, max).map(describeActivity),
    more: Math.max(0, plain.length - max),
    flags: newest
      .filter((a) => a.red_flag)
      .map((a) => (a.comment?.trim() ? `${describeActivity(a)}: ${alertComment(a.comment)}` : describeActivity(a))),
  };
}

// ---------------------------------------------------------------- guards for the AI lines

/** Every number written in a text ("115°", "3/10" → "115", "3", "10"). */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));
}

/** Numbers that carry a unit: scores "3/10" (also "3 de 10"), degrees "115°" ("115 grados"), sets × reps "3×10". */
const SCORE = /\d+(?:[.,]\d+)?\s*\/\s*\d+/g;
const DEGREES = /\d+(?:[.,]\d+)?\s*°/g;
const SETS = /\d+\s*[×x]\s*\d+/gi;
const tokenOf = (t: string) => t.replace(/\s+/g, "").replace(",", ".").toLowerCase().replace("x", "×");
const tokens = (text: string, re: RegExp) => (text.match(re) ?? []).map(tokenOf);
const withoutUnits = (text: string) => text.replace(SCORE, " ").replace(DEGREES, " ").replace(SETS, " ");
/** "3 de 10" → "3/10", "115 grados" → "115°", so the same value written two ways matches. */
const normalizeUnits = (text: string) =>
  text.replace(/(\d+(?:[.,]\d+)?)\s+de\s+(\d+)/g, "$1/$2").replace(/(\d+(?:[.,]\d+)?)\s*grados?\b/gi, "$1°");

/** Spanish number words; allowed only when the same word is in the facts ("los dos ejercicios"). */
const NUMBER_WORDS =
  /\b(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|diecis[eé]is|diecisiete|dieciocho|diecinueve|veinte|veinti\w+|treinta|cuarenta|cincuenta|sesenta|noventa|cien|ciento)\b/gi;

/** "no había", "sin pérdida", "nunca hizo": the negation and the word after it. */
const NEGATION = /(?<![\p{L}])(no|sin|nunca)\s+(\p{L}+)(?:\s+(\p{L}+))?/gu;
/** "sin embargo", "no obstante": connectors, not negations. */
const CONNECTORS = new Set(["sin embargo", "no obstante", "no solo", "no sólo", "sin duda"]);
/** After these, the negated word is the next one: "no había pérdida", "no se observa", "no le duele". */
const AUXILIARIES = new Set(["había", "hay", "ha", "han", "habían", "tiene", "tenía", "tenían", "se", "le", "les", "lo", "la", "es", "era", "fue", "está", "estaba", "presenta", "presentaba", "refiere", "reporta"]);

/** Irregular verbs whose tenses share no stem ("pudo" / "puede"): one key per verb. */
const IRREGULAR: Record<string, string> = Object.fromEntries(
  [
    ["poder", "puede pueden pudo pudieron podía podían pude puedo"],
    ["hacer", "hace hacen hizo hicieron hacía hacían hago hice"],
    ["tener", "tiene tienen tuvo tuvieron tenía tenían tengo tuve"],
    ["ir", "va van fue fueron iba iban voy fui"],
    ["querer", "quiere quieren quiso quisieron quería querían"],
    ["sentir", "siente sienten sintió sintieron sentía sentían"],
  ].flatMap(([key, forms]) => forms.split(" ").map((f) => [f, key])),
);

/**
 * Two forms of the same word: an irregular verb's forms, or the same stem (the word without its
 * last two letters, at least four letters: "presenta" / "presentaba", "realizó" / "realizaba").
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (IRREGULAR[a] || IRREGULAR[b]) return IRREGULAR[a] === IRREGULAR[b];
  const stem = (w: string) => w.slice(0, Math.max(4, w.length - 2));
  return a.length >= 4 && b.length >= 4 && (stem(a) === stem(b) || a.startsWith(stem(b)) || b.startsWith(stem(a)));
}

/** Every negation in the line ("no había pérdida") is written the same way in the facts. */
function negationsInFacts(line: string, factsLower: string): boolean {
  for (const [, neg, word, next] of line.toLowerCase().matchAll(NEGATION)) {
    if (CONNECTORS.has(`${neg} ${word}`)) continue;
    // Another tense of the same verb still matches ("no pudo apoyar" / "no puede apoyar"); a
    // different word doesn't. The fact check (fact-check.ts) judges the meaning on top.
    const aux = AUXILIARIES.has(word) && !!next;
    const found = [...factsLower.matchAll(NEGATION)].some(
      ([, n, w, x]) => n === neg && sameWord(w, word) && (!aux || (!!x && sameWord(x, next!))),
    );
    if (!found) return false;
  }
  return true;
}

/** Dates relative to today can't be checked against the record ("ayer", "hace 3 días"). */
const RELATIVE_DATE = /\b(ayer|anteayer|antier|hoy|mañana|semana pasada|mes pasado|esta semana|este mes|hace\s+\S+)\b/i;
const RELATIVE_PAST = /\b(ayer|anteayer|antier|semana pasada|mes pasado|hace\s+\S+)\b/i;

/** A day and month: "20 nov", "20 de noviembre". Month names only, so "3 de marcha" is not a date. */
const DATE =
  /\b(\d{1,2})\s+(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:tiembre)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\b\.?/gi;
const datesIn = (text: string) => [...text.matchAll(DATE)].map((m) => `${Number(m[1])} ${m[2].slice(0, 3).toLowerCase()}`);
const withoutDates = (text: string) => text.replace(DATE, " ");
const factsBody = (factsText: string) => factsText.replace(/^\s*\d+\.\s/gm, "");

/**
 * The AI's line if it invents nothing checkable; null otherwise (or when empty).
 * - Dates must be dates in the facts; dates relative to today are not allowed.
 * - Scores, degrees and sets × reps must appear with the same unit in the facts.
 * - Any other number must appear in the facts as a plain number (the 10 of "3/10" or the 20 of
 *   "20 nov" doesn't count).
 * - Number words must appear as words in the facts.
 */
export function groundedLine(
  line: string | null | undefined,
  factsText: string,
  /** false for opinions ("No aumentar carga…"), which may say "no" without the facts saying it. */
  checkNegations = true,
): string | null {
  const t = line?.trim();
  if (!t) return null;
  if (RELATIVE_DATE.test(t)) return null;
  const body = factsBody(factsText);
  const lower = body.toLowerCase();
  // A negation must be written in the facts: "no había pérdida de fuerza" when the note says
  // 4/5 is a false claim with no number to catch it (pilot rehearsal).
  if (checkNegations && !negationsInFacts(t, lower)) return null;
  for (const word of t.match(NUMBER_WORDS) ?? []) {
    if (!new RegExp(`\\b${word.toLowerCase()}\\b`).test(lower)) return null;
  }
  const knownDates = new Set(datesIn(body));
  if (!datesIn(t).every((d) => knownDates.has(d))) return null;
  const facts = normalizeUnits(withoutDates(body));
  const rest = normalizeUnits(withoutDates(t));
  for (const re of [SCORE, DEGREES, SETS]) {
    const known = new Set(tokens(facts, re));
    if (!tokens(rest, re).every((u) => known.has(u))) return null;
  }
  const knownPlain = new Set(numbersIn(withoutUnits(facts)));
  return numbersIn(withoutUnits(rest)).every((n) => knownPlain.has(n)) ? t : null;
}

/**
 * An opinion (the 💡 suggestion) may propose new values ("4 series"), but it must not invent
 * record facts: every date and every score or degree measure in it must be in the facts.
 */
export function groundedOpinion(line: string | null | undefined, factsText: string): string | null {
  const t = line?.trim();
  if (!t) return null;
  if (RELATIVE_PAST.test(t)) return null; // "hoy" (today's session) is fine in an opinion
  const body = factsBody(factsText);
  const knownDates = new Set(datesIn(body));
  if (!datesIn(t).every((d) => knownDates.has(d))) return null;
  const facts = normalizeUnits(withoutDates(body));
  const rest = normalizeUnits(withoutDates(t));
  for (const re of [SCORE, DEGREES]) {
    const known = new Set(tokens(facts, re));
    if (!tokens(rest, re).every((u) => known.has(u))) return null;
  }
  return t;
}

/** Suggestions that cite at least one real fact (1-based) and invent no numbers. */
export function groundedSuggestions(
  suggestions: { focus: string; facts: number[] }[],
  factCount: number,
  factsText: string,
): string[] {
  return suggestions
    .filter((s) => s.facts.some((f) => Number.isInteger(f) && f >= 1 && f <= factCount))
    .map((s) => groundedLine(s.focus, factsText, false))
    .filter((s): s is string => !!s);
}
