// Importar pacientes (pure): read CSV text, map the header row, parse values without guessing,
// and give each row one status. No runtime "@/" imports and no "server-only", so
// scripts/check-crm.mts can test it.
// Design: docs/superpowers/specs/2026-12-04-crm-importar-pacientes-design.md

import { clinicTimeToUtc } from "../../../lib/agents/patient/time";
import { displayPhone, parsePatientPhone } from "../../../lib/agents/therapist/intake-logic";
import { normalizePhone } from "../../../lib/whatsapp/phone";
import { loginEmail } from "./login-logic";
import { normalize } from "./patient-list";

export const IMPORT_PATH = "/pacientes/importar";
export const MAX_ROWS = 1000;
export const MAX_BYTES = 1024 * 1024;
const MAX_NAME = 120;
const MAX_TEXT = 1000;

// ---------------------------------------------------------------- the file

/** What the upload is, from its first bytes (a renamed file isn't trusted), else its name. */
export function fileKind(name: string, bytes: Uint8Array): "xlsx" | "xls" | "csv" | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x50, 0x4b, 0x03, 0x04)) return "xlsx";
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return "xls";
  return /\.(csv|txt)$/i.test(name.trim()) ? "csv" : null;
}

/**
 * The total unzipped size a zip declares, read from its central directory before unzipping, so a
 * small file that would unzip to gigabytes is refused first. null when it isn't a readable zip.
 */
export function zipUncompressedSize(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last 22 bytes, plus a comment of up to 64 KB.
  for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 22 - 0xffff); end--) {
    if (view.getUint32(end, true) !== 0x06054b50) continue;
    const entries = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    let total = 0;
    for (let i = 0; i < entries; i++) {
      if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
      const size = view.getUint32(at + 24, true);
      if (size === 0xffffffff) return Infinity;
      total += size;
      at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return total;
  }
  return null;
}

/** "1,001" as written in Mexico. */
function count(n: number): string {
  return n.toLocaleString("en-US");
}

function quotedList(items: string[]): string {
  const q = items.map((i) => `«${i}»`);
  return q.length > 1 ? `${q.slice(0, -1).join(", ")} y ${q[q.length - 1]}` : q[0];
}

/** Why a whole file can't be checked row by row, or null. */
export function tableError(table: { header: string[]; rows: RawRow[] }): string | null {
  const { columns, missing } = mapHeaders(table.header);
  if (missing.length) {
    const what = missing.length === 1 ? `Falta la columna ${quotedList(missing)}` : `Faltan las columnas ${quotedList(missing)}`;
    return `${what}. La primera fila deben ser los títulos: descarga la plantilla para ver cómo.`;
  }
  for (const [i, title] of table.header.entries()) {
    const key = headerKey(title);
    const field = (Object.keys(SYNONYMS) as Field[]).find((f) => SYNONYMS[f].includes(key));
    if (field && columns[field] !== i) return `La columna «${title.trim()}» repite «${FIELD_LABELS[field]}»: deja solo una.`;
  }
  if (!table.rows.length) return "El archivo no tiene pacientes debajo de los títulos.";
  if (table.rows.length > MAX_ROWS) {
    return `El archivo tiene ${count(table.rows.length)} pacientes: el máximo es ${count(MAX_ROWS)} por archivo. Divídelo en dos.`;
  }
  return null;
}

// ---------------------------------------------------------------- CSV

/**
 * Bytes of a CSV file → text. Excel writes UTF-8 with a BOM ("CSV UTF-8"), Windows-1252 ("CSV",
 * the default on many computers: accents would break if read as UTF-8) or UTF-16 ("Texto Unicode").
 */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The separator used in the first line: tab, ";" (Excel in Spanish) or ",". */
function separatorOf(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const count = (ch: string) => firstLine.split(ch).length - 1;
  if (count("\t") > 0) return "\t";
  return count(";") > count(",") ? ";" : ",";
}

/** RFC 4180 CSV → rows of cells: quoted fields, "" escapes, line breaks inside quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const sep = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === "\r" && text[i + 1] === "\n") {
        // A line break inside a cell, as Windows writes it: keep one "\n".
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * One spreadsheet cell as text. Excel date cells (read as UTC midnight) become aaaa-mm-dd; whole
 * numbers (phones typed as numbers) become their digits.
 */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  if (typeof value === "number") return Number.isInteger(value) ? value.toFixed(0) : String(value);
  return String(value).trim();
}

/** A spreadsheet row: its number in the file (the header is row 1) and its cells as text. */
export type RawRow = { row: number; cells: string[] };

/** Header + data rows; blank rows are skipped but numbering stays the spreadsheet's. */
export function toTable(cells: unknown[][]): { header: string[]; rows: RawRow[] } {
  const [head = [], ...rest] = cells;
  const rows: RawRow[] = [];
  rest.forEach((r, i) => {
    const texts = r.map(cellText);
    if (texts.some((t) => t !== "")) rows.push({ row: i + 2, cells: texts });
  });
  return { header: head.map(cellText), rows };
}

// ---------------------------------------------------------------- headers

export type Field =
  | "full_name"
  | "paternal"
  | "maternal"
  | "phone"
  | "therapist"
  | "dob"
  | "sex"
  | "email"
  | "diagnosis"
  | "referring_doctor"
  | "first_visit"
  | "last_visit";

export type ColumnMap = Partial<Record<Field, number>>;

/** Column titles (also the labels for a missing column). */
export const FIELD_LABELS: Record<Field, string> = {
  full_name: "Nombre completo",
  // Lists often split the name (Nombre(s) · Apellido paterno · Apellido materno): joined on import.
  paternal: "Apellido paterno",
  maternal: "Apellido materno",
  phone: "Teléfono (WhatsApp)",
  therapist: "Terapeuta",
  dob: "Fecha de nacimiento",
  sex: "Sexo",
  email: "Correo",
  diagnosis: "Diagnóstico o motivo",
  referring_doctor: "Médico que refiere",
  first_visit: "Primera visita",
  last_visit: "Última visita",
};

/** The template: one name column, the fields in order. */
export const TEMPLATE_HEADER: string[] = (Object.keys(FIELD_LABELS) as Field[])
  .filter((f) => f !== "paternal" && f !== "maternal")
  .map((f) => FIELD_LABELS[f]);

const REQUIRED: Field[] = ["full_name", "phone", "therapist"];

const SYNONYMS: Record<Field, string[]> = {
  full_name: ["nombre completo", "nombre", "nombres", "paciente", "nombre del paciente", "nombre y apellido", "nombre y apellidos"],
  paternal: ["apellido paterno", "primer apellido", "apellido", "apellidos"],
  maternal: ["apellido materno", "segundo apellido"],
  phone: ["telefono", "whatsapp", "celular", "movil", "tel", "telefono celular", "numero de telefono"],
  therapist: ["terapeuta", "fisioterapeuta", "fisio", "terapeuta asignado", "terapeuta a cargo"],
  dob: ["fecha de nacimiento", "nacimiento", "fecha nacimiento"],
  sex: ["sexo", "genero"],
  email: ["correo", "correo electronico", "email", "e mail", "mail"],
  diagnosis: ["diagnostico o motivo", "diagnostico", "motivo", "motivo de consulta"],
  referring_doctor: ["medico que refiere", "doctor que refiere", "medico", "referido por", "medico tratante"],
  first_visit: ["primera visita", "primera cita", "fecha de primera visita", "fecha de ingreso"],
  last_visit: ["ultima visita", "ultima cita", "fecha de ultima visita"],
};

/** "TELEFONO (WhatsApp)*" → "telefono": no accents, case, asterisks, parentheses or punctuation. */
function headerKey(title: string): string {
  return normalize(title.replace(/\(.*?\)/g, " ").replace(/[*:._\-]/g, " "));
}

export function mapHeaders(header: string[]): { columns: ColumnMap; unknown: string[]; missing: string[]; duplicated: string[] } {
  const columns: ColumnMap = {};
  const unknown: string[] = [];
  const duplicated: string[] = [];
  header.forEach((title, i) => {
    if (!title.trim()) return;
    const key = headerKey(title);
    const field = (Object.keys(SYNONYMS) as Field[]).find((f) => SYNONYMS[f].includes(key));
    if (!field) unknown.push(title);
    else if (columns[field] !== undefined) duplicated.push(title);
    else columns[field] = i;
  });
  const missing = REQUIRED.filter((f) => columns[f] === undefined).map((f) => FIELD_LABELS[f]);
  return { columns, unknown, missing, duplicated };
}

/**
 * Only the columns we use, with cells clipped: this is what goes to the browser and back, so an
 * agenda export with 100 columns (addresses, notes) doesn't travel, or overflow the request.
 * Cells keep one character over the limit, so a long value still gets its error.
 */
export function slimTable(table: { header: string[]; rows: RawRow[] }): { header: string[]; rows: RawRow[]; unknown: string[] } {
  const { columns, unknown } = mapHeaders(table.header);
  const keep = Object.values(columns).sort((a, b) => a - b);
  return {
    header: keep.map((i) => table.header[i]),
    rows: table.rows.map((r) => ({ row: r.row, cells: keep.map((i) => (r.cells[i] ?? "").slice(0, MAX_TEXT + 1)) })),
    unknown,
  };
}

// ---------------------------------------------------------------- values

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function realDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * A date as aaaa-mm-dd. dd/mm/aaaa (also "-" or "."), aaaa-mm-dd and Excel date cells. Never
 * guessed: a month over 12 is not flipped from mm/dd, two-digit years and bare numbers are refused.
 * `today` is the clinic's date (aaaa-mm-dd).
 */
export function parseDate(text: string, kind: "birth" | "visit", today: string): Parsed<string> {
  const t = text.trim();
  let value: string | null = null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/.exec(t);
  // Excel date cells arrive as aaaa-mm-dd; messages show them as the coordinator sees them.
  const shown = iso ? `${iso[3].padStart(2, "0")}/${iso[2].padStart(2, "0")}/${iso[1]}` : t;
  if (iso) value = realDate(+iso[1], +iso[2], +iso[3]);
  else if (dmy) {
    if (dmy[3].length !== 4) return { ok: false, error: `«${t}»: escribe el año con 4 dígitos.` };
    if (+dmy[2] > 12 && +dmy[1] <= 12) return { ok: false, error: `«${t}»: ¿mes y día al revés? Usa dd/mm/aaaa.` };
    value = realDate(+dmy[3], +dmy[2], +dmy[1]);
  } else return { ok: false, error: `«${t}» no es una fecha. Usa dd/mm/aaaa.` };
  if (!value) return { ok: false, error: `«${shown}» no es una fecha. Usa dd/mm/aaaa.` };
  if (value > today) return { ok: false, error: `«${shown}» es una fecha futura.` };
  if (kind === "birth" && +value.slice(0, 4) < +today.slice(0, 4) - 120) return { ok: false, error: `«${shown}»: más de 120 años.` };
  return { ok: true, value };
}

const DMY = /^(\d{1,2})[/.\-](\d{1,2})[/.\-]\d{4}$/;

/** dd/mm with a month over 12 (so written mm/dd): the example that marks a whole column. */
function monthFirst(text: string): boolean {
  const m = DMY.exec(text.trim());
  return !!m && +m[2] > 12 && +m[1] <= 12;
}

/** dd/mm that would also read as mm/dd with another meaning ("06/05/2024", not "07/07/2024"). */
function ambiguous(text: string): boolean {
  const m = DMY.exec(text.trim());
  return !!m && +m[1] <= 12 && +m[2] <= 12 && +m[1] !== +m[2];
}

/**
 * The patient's WhatsApp as +521…, or null. Stricter than the shared parsePatientPhone: exactly 10
 * national digits (after 52 or 521), starting 2-9 as Mexican numbers do, so a missing or extra
 * digit is refused instead of becoming another valid number. A foreign number needs its "+".
 */
export function importPhone(text: string): string | null {
  const t = text.trim();
  const digits = t.replace(/\D/g, "");
  let national: string | null = null;
  if (digits.length === 10) national = digits;
  else if (digits.length === 12 && digits.startsWith("52")) national = digits.slice(2);
  else if (digits.length === 13 && digits.startsWith("521")) national = digits.slice(3);
  if (national) return /^[2-9]\d{9}$/.test(national) ? parsePatientPhone(national) : null;
  return t.startsWith("+") && !digits.startsWith("52") ? parsePatientPhone(t) : null;
}

/** A visit date stored as 00:00 in the clinic's time zone. */
export function visitTimestamp(date: string): string {
  return clinicTimeToUtc(date, "00:00").toISOString();
}

const SEX: Record<string, "female" | "male" | "other"> = {
  f: "female",
  fem: "female",
  femenino: "female",
  mujer: "female",
  m: "male",
  masc: "male",
  masculino: "male",
  hombre: "male",
  otro: "other",
  o: "other",
  x: "other",
  "no binario": "other",
};

export function parseSex(text: string): Parsed<"female" | "male" | "other" | null> {
  const key = normalize(text).replace(/\.$/, "");
  if (!key) return { ok: true, value: null };
  const value = SEX[key];
  return value ? { ok: true, value } : { ok: false, error: `Sexo «${text.trim()}»: escribe F, M u Otro.` };
}

export type ImportStaff = { id: string; full_name: string; role: "therapist" | "coordinator"; active: boolean; email: string | null };

/** The patient's therapist: an active therapist of the clinic, by full name or email. */
export function matchTherapist(text: string, staff: ImportStaff[]): { ok: true; id: string; name: string } | { ok: false; error: string } {
  const t = text.trim();
  const byEmail = t.includes("@");
  const key = byEmail ? t.toLowerCase() : normalize(t);
  const hits = staff.filter((s) => (byEmail ? s.email?.toLowerCase() === key : normalize(s.full_name) === key));
  const usable = hits.filter((s) => s.active && s.role === "therapist");
  if (usable.length === 1) return { ok: true, id: usable[0].id, name: usable[0].full_name };
  if (usable.length > 1) return { ok: false, error: `Hay dos personas llamadas «${t}»: usa su correo.` };
  if (hits.some((s) => s.active && s.role === "coordinator")) return { ok: false, error: `«${t}» es de Coordinación: no lleva pacientes. Escribe a quien atiende al paciente.` };
  if (hits.length) return { ok: false, error: `«${t}» está fuera del equipo. Escribe a alguien que siga en Equipo.` };
  return { ok: false, error: `No hay nadie en el equipo llamado «${t}». Escríbelo como aparece en Equipo, o usa su correo.` };
}

// ---------------------------------------------------------------- rows

/** Someone who already has a phone of the file, in any clinic (as stored). */
export type PhoneOwner =
  | { kind: "staff"; phone: string; full_name: string; clinic_id: string }
  | { kind: "patient"; phone: string; full_name: string; clinic_id: string; status: "active" | "discharged"; therapist: string | null };

export type PatientInsert = {
  full_name: string;
  phone: string;
  assigned_therapist_id: string;
  dob: string | null;
  sex: "female" | "male" | "other" | null;
  email: string | null;
  diagnosis: string | null;
  referring_doctor: string | null;
  first_visit_at: string | null;
  last_visit_at: string | null;
};

export type RowStatus = "error" | "existing" | "duplicate" | "new";

export type CheckedRow = {
  row: number;
  status: RowStatus;
  name: string;
  /** Shown as +52 55 1234 5678 when readable, else as typed. */
  phone: string;
  therapist: string;
  detail: string | null;
  /** What would be saved (new and possible duplicates); null otherwise. Server only. */
  insert: PatientInsert | null;
};

/**
 * One status per row, in this order: missing name or phone, bad phone, a phone someone else has
 * (staff, another clinic, earlier in the file), already in this clinic (skipped), other field
 * errors, possible duplicate by name, new.
 */
export function checkRows(input: {
  rows: RawRow[];
  columns: ColumnMap;
  staff: ImportStaff[];
  owners: PhoneOwner[];
  /** Active patients of the clinic, for the same-name check. */
  clinicNames: { full_name: string; phone: string | null }[];
  clinicId: string;
  today: string;
}): CheckedRow[] {
  const { rows, columns, staff, clinicId, today } = input;
  // A staff member wins over a patient with the same phone (the router answers staff first).
  const owners = new Map<string, PhoneOwner>();
  for (const o of input.owners) {
    const key = normalizePhone(o.phone);
    if (!owners.has(key) || o.kind === "staff") owners.set(key, o);
  }
  const clinicNames = new Map(input.clinicNames.map((p) => [normalize(p.full_name), p]));
  const phonesSeen = new Map<string, number>();
  const namesSeen = new Map<string, { row: number; phone: string }>();
  const cell = (cells: string[], f: Field) => (columns[f] === undefined ? "" : (cells[columns[f]!] ?? "").trim());
  // A date column with a month over 12 is written mm/dd: its ambiguous dates can't be trusted.
  const monthFirstIn = new Map<Field, string>();
  for (const f of ["dob", "first_visit", "last_visit"] as Field[]) {
    const example = rows.map((r) => cell(r.cells, f)).find(monthFirst);
    if (example) monthFirstIn.set(f, example);
  }

  return rows.map(({ row, cells }): CheckedRow => {
    const get = (f: Field) => cell(cells, f);
    const name = [get("full_name"), get("paternal"), get("maternal")].filter(Boolean).join(" ").replace(/\s+/g, " ");
    const phoneText = get("phone");
    const therapistText = get("therapist");
    const phone = phoneText ? importPhone(phoneText) : null;
    const base = { row, name, phone: phone ? displayPhone(phone) : phoneText, therapist: therapistText, insert: null };
    const fail = (status: RowStatus, detail: string): CheckedRow => ({ ...base, status, detail });

    const missing = [!name && "Falta el nombre.", !phoneText && "Falta el teléfono (WhatsApp).", !therapistText && "Falta el terapeuta."].filter(Boolean);
    if (!name || !phoneText) return fail("error", missing.join(" "));
    if (!phone) {
      return fail("error", [`«${phoneText}» no es un celular: escribe 10 dígitos, por ejemplo 55 1234 5678.`, ...(missing as string[])].join(" "));
    }

    const owner = owners.get(phone);
    if (owner?.kind === "staff") {
      return fail("error", owner.clinic_id === clinicId ? `Ese teléfono es de ${owner.full_name}, del equipo.` : "Ese teléfono ya está registrado en Bitácora con otra persona.");
    }
    if (owner && owner.clinic_id !== clinicId) return fail("error", "Ese teléfono ya está registrado en Bitácora con otra persona.");
    const earlier = phonesSeen.get(phone);
    if (earlier) return fail("error", `Teléfono repetido: ya está en la fila ${earlier}.`);
    phonesSeen.set(phone, row);
    if (owner) {
      return fail(
        "existing",
        owner.status === "discharged"
          ? `Ya está en Bitácora como ${owner.full_name}, dado de baja. Si volvió, regístralo por WhatsApp con «Nuevo paciente».`
          : `Ya está en Bitácora como ${owner.full_name}, con ${owner.therapist ?? "nadie asignado"}. No se cambia nada.`,
      );
    }

    const errors: string[] = [...(missing as string[])];
    if (name.length > MAX_NAME) errors.push(`El nombre es muy largo (máximo ${MAX_NAME} letras).`);
    const therapist = therapistText ? matchTherapist(therapistText, staff) : null;
    if (therapist && !therapist.ok) errors.push(therapist.error);
    const date = (f: Field, kind: "birth" | "visit") => {
      const t = get(f);
      if (!t) return null;
      const example = monthFirstIn.get(f);
      if (example && ambiguous(t)) {
        errors.push(`«${t}»: esta columna tiene fechas en mm/dd, como «${example}». Usa dd/mm/aaaa en toda la columna.`);
        return null;
      }
      const d = parseDate(t, kind, today);
      if (!d.ok) errors.push(d.error);
      return d.ok ? d.value : null;
    };
    const dob = date("dob", "birth");
    const sex = parseSex(get("sex"));
    if (!sex.ok) errors.push(sex.error);
    const emailText = get("email");
    const email = emailText ? loginEmail(emailText) : null;
    if (emailText && !email) errors.push(`Correo «${emailText}» no válido, por ejemplo nombre@correo.com.`);
    const first = date("first_visit", "visit");
    const last = date("last_visit", "visit");
    if (first && last && first > last) errors.push("La primera visita es después de la última.");
    const text = (f: Field) => {
      const t = get(f);
      if (t.length > MAX_TEXT) errors.push(`${FIELD_LABELS[f]}: muy largo (máximo ${MAX_TEXT} letras).`);
      return t || null;
    };
    const diagnosis = text("diagnosis");
    const referring = text("referring_doctor");
    if (errors.length || !therapist?.ok) return { ...fail("error", errors.join(" ")), therapist: therapistText };

    const insert: PatientInsert = {
      full_name: name,
      phone,
      assigned_therapist_id: therapist.id,
      dob,
      sex: sex.ok ? sex.value : null,
      email,
      diagnosis,
      referring_doctor: referring,
      first_visit_at: first ? visitTimestamp(first) : null,
      last_visit_at: last ? visitTimestamp(last) : null,
    };
    const ok = { ...base, therapist: therapist.name, insert };

    const key = normalize(name);
    const sameInClinic = clinicNames.get(key);
    const sameInFile = namesSeen.get(key);
    if (!sameInFile) namesSeen.set(key, { row, phone });
    if (sameInClinic && sameInClinic.phone !== phone) {
      const other = sameInClinic.phone ? ` (${displayPhone(normalizePhone(sameInClinic.phone))})` : "";
      return { ...ok, status: "duplicate", detail: `Ya existe «${sameInClinic.full_name}» con otro teléfono${other}.` };
    }
    if (sameInFile) return { ...ok, status: "duplicate", detail: `Mismo nombre que la fila ${sameInFile.row}, con otro teléfono.` };
    return { ...ok, status: "new", detail: null };
  });
}

// ---------------------------------------------------------------- counts and texts

export function importCounts(rows: Pick<CheckedRow, "status">[]): { total: number; new: number; existing: number; duplicate: number; error: number } {
  const n = (s: RowStatus) => rows.filter((r) => r.status === s).length;
  return { total: rows.length, new: n("new"), existing: n("existing"), duplicate: n("duplicate"), error: n("error") };
}

export function importButtonText(n: number): string {
  if (n === 0) return "Nada que importar";
  return `Importar ${n} ${n === 1 ? "paciente" : "pacientes"}`;
}

/** After importing: how many, and per therapist (most first). */
export function resultSummary(created: { therapist: string }[]): { title: string; perTherapist: string } {
  const counts = new Map<string, number>();
  for (const c of created) counts.set(c.therapist, (counts.get(c.therapist) ?? 0) + 1);
  const n = created.length;
  return {
    title: `Listo: ${n} ${n === 1 ? "paciente importado" : "pacientes importados"}.`,
    perTherapist: [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([t, c]) => `${t} ${c}`).join(" · "),
  };
}
