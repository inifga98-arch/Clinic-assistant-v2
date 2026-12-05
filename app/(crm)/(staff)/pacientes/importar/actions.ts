"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { clinicToday } from "@/lib/agents/patient/time";
import { parsePatientPhone } from "@/lib/agents/therapist/intake-logic";
import { db } from "@/lib/db/server";
import { phoneVariants } from "@/lib/whatsapp/phone";
import {
  checkRows,
  mapHeaders,
  resultSummary,
  tableError,
  type CheckedRow,
  type ColumnMap,
  type ImportStaff,
  type PhoneOwner,
  type RawRow,
} from "../../../_lib/import-logic";
import { requireAdmin, type StaffContext } from "../../../_lib/staff";
import { readUpload } from "./read-file";

// Importar pacientes. One action, three steps (file → preview → done), so the page keeps one state:
// 1. "preview": read the file, look up every phone and name, give each row a status. Nothing saved.
// 2. "import": the rows come back from the page and are checked again from scratch (statuses from
//    the browser are never trusted); new rows and ticked possible duplicates go in ONE insert, so
//    it's all or nothing. If anything changed meanwhile, the fresh preview is shown instead.
// Admins only (requireAdmin on every call); writes only `patients`, with the service role, in the
// admin's clinic. No message is sent and the file is never stored.
// Design: docs/superpowers/specs/2026-12-04-crm-importar-pacientes-design.md

/** A checked row as the page shows it (what would be saved stays on the server). */
export type ImportRow = Omit<CheckedRow, "insert">;

export type ImportState =
  | null
  | { step: "file"; error: string; attempt: number }
  | {
      step: "preview";
      fileName: string;
      header: string[];
      rows: RawRow[];
      checked: ImportRow[];
      /** Columns of the file we don't use. */
      unknown: string[];
      /** "Algo cambió mientras revisabas…" after an import that found something different. */
      notice?: string;
      attempt: number;
    }
  | { step: "done"; title: string; perTherapist: string; attempt: number };

const NOT_ADMIN = "Solo quien administra el equipo puede importar pacientes.";
const FAILED = "No pudimos revisar el archivo. Intenta de nuevo.";
const IMPORT_FAILED = "No pudimos importar. No se guardó nada: intenta de nuevo.";
const CHANGED = "Algo cambió mientras revisabas (alguien registró a un paciente o cambió el equipo). No se guardó nada: revisa la lista de nuevo.";
/** Phones per `.in()` lookup: each has 2 spellings, and the list goes in the request URL. */
const BATCH = 100;

export async function importStep(prev: ImportState, formData: FormData): Promise<ImportState> {
  const attempt = (prev?.attempt ?? 0) + 1;
  const intent = formData.get("intent");
  if (intent === "reset") return null;

  const admin = await requireAdmin();
  if (!admin) return { step: "file", error: NOT_ADMIN, attempt };

  try {
    return intent === "import" ? await runImport(admin, formData, attempt) : await previewImport(admin, formData, attempt);
  } catch (err) {
    unstable_rethrow(err);
    console.error(`[importar] ${intent === "import" ? "import" : "preview"} failed`, err);
    if (intent === "import" && prev?.step === "preview") return { ...prev, notice: IMPORT_FAILED, attempt };
    return { step: "file", error: FAILED, attempt };
  }
}

async function previewImport(admin: StaffContext, formData: FormData, attempt: number): Promise<ImportState> {
  const upload = await readUpload(formData.get("file"));
  if (!upload.ok) return { step: "file", error: upload.error, attempt };
  const { checked } = await check(admin, upload.header, upload.rows);
  return preview(upload, checked, attempt);
}

async function runImport(admin: StaffContext, formData: FormData, attempt: number): Promise<ImportState> {
  const sent = sentRows(formData.get("rows"));
  if (!sent || tableError(sent)) return { step: "file", error: "Vuelve a subir el archivo.", attempt };
  const fileName = String(formData.get("fileName") ?? "").slice(0, 120);
  const ticked = new Set(formData.getAll("crear").map(Number));
  /** The rows the button promised: if the fresh check would create others, show it first. */
  const promised = String(formData.get("promised") ?? "");

  const { checked } = await check(admin, sent.header, sent.rows);
  const chosen = checked.filter((r) => r.insert && (r.status === "new" || (r.status === "duplicate" && ticked.has(r.row))));
  if (chosen.length === 0 || rowList(chosen) !== promised) {
    return preview({ fileName, ...sent }, checked, attempt, CHANGED);
  }

  const { error } = await db()
    .from("patients")
    .insert(chosen.map((r) => ({ ...r.insert, clinic_id: admin.clinicId, status: "active" })));
  if (error?.code === "23505") {
    // A phone registered between the check and the insert: nothing was saved.
    const fresh = await check(admin, sent.header, sent.rows);
    return preview({ fileName, ...sent }, fresh.checked, attempt, CHANGED);
  }
  if (error) throw new Error(`Importar: insert failed (${error.code})`);

  revalidatePath("/pacientes");
  return { step: "done", ...resultSummary(chosen), attempt };
}

/** "2,3,14": the rows to create, in the same form the page posts them. */
function rowList(rows: { row: number }[]): string {
  return rows
    .map((r) => r.row)
    .sort((a, b) => a - b)
    .join(",");
}

type Table = { fileName: string; header: string[]; rows: RawRow[]; unknown: string[] };

function preview({ fileName, header, rows, unknown }: Table, checked: CheckedRow[], attempt: number, notice?: string): ImportState {
  return {
    step: "preview",
    fileName,
    header,
    rows,
    checked: checked.map((r): ImportRow => ({ row: r.row, status: r.status, name: r.name, phone: r.phone, therapist: r.therapist, detail: r.detail })),
    unknown,
    notice,
    attempt,
  };
}

/** The rows the page sends back, if they have the shape the preview gave it. */
function sentRows(value: FormDataEntryValue | null): Omit<Table, "fileName"> | null {
  if (typeof value !== "string") return null;
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return null;
  }
  const strings = (a: unknown): a is string[] => Array.isArray(a) && a.length <= 100 && a.every((s) => typeof s === "string");
  if (!data || typeof data !== "object") return null;
  const { header, rows, unknown } = data as { header?: unknown; rows?: unknown; unknown?: unknown };
  if (!strings(header) || !strings(unknown) || !Array.isArray(rows)) return null;
  const ok = rows.every(
    (r) => r && typeof r === "object" && Number.isInteger((r as RawRow).row) && (r as RawRow).row >= 2 && strings((r as RawRow).cells),
  );
  return ok ? { header, rows: rows as RawRow[], unknown } : null;
}

/** Everything checkRows needs, read with the service role and filtered by the admin's clinic. */
async function check(admin: StaffContext, header: string[], rows: RawRow[]): Promise<{ checked: CheckedRow[] }> {
  const { columns } = mapHeaders(header);
  const [staff, owners, clinicNames] = await Promise.all([
    clinicStaff(admin.clinicId),
    phoneOwners(rows, columns),
    activeNames(admin.clinicId),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.full_name]));
  const withTherapist = owners.map((o) =>
    o.kind === "patient" && o.clinic_id === admin.clinicId ? { ...o, therapist: o.therapist ? (names.get(o.therapist) ?? null) : null } : o,
  );
  const checked = checkRows({
    rows,
    columns,
    staff,
    owners: withTherapist,
    clinicNames,
    clinicId: admin.clinicId,
    today: clinicToday().date,
  });
  return { checked };
}

async function clinicStaff(clinicId: string): Promise<ImportStaff[]> {
  const { data, error } = await db().from("therapists").select("id, full_name, role, active, email").eq("clinic_id", clinicId);
  if (error) throw new Error(`Importar: could not read staff (${error.code})`);
  return (data ?? []) as ImportStaff[];
}

/**
 * Staff and patients, in every clinic, who have one of the file's phones (both spellings of a
 * Mexican mobile). For patients `therapist` holds the assigned id here; check() turns it into a name
 * for this clinic's patients only. Another clinic's people are never shown: checkRows says only
 * "registrado con otra persona".
 */
async function phoneOwners(rows: RawRow[], columns: ColumnMap): Promise<PhoneOwner[]> {
  if (columns.phone === undefined) return [];
  const phones = new Set<string>();
  for (const r of rows) {
    const phone = parsePatientPhone(r.cells[columns.phone] ?? "");
    if (phone) phoneVariants(phone).forEach((v) => phones.add(v));
  }
  const all = [...phones];
  const owners: PhoneOwner[] = [];
  for (let i = 0; i < all.length; i += BATCH) {
    const batch = all.slice(i, i + BATCH);
    const [staff, patients] = await Promise.all([
      db().from("therapists").select("phone, full_name, clinic_id").in("phone", batch),
      db().from("patients").select("phone, full_name, clinic_id, status, assigned_therapist_id").in("phone", batch),
    ]);
    if (staff.error) throw new Error(`Importar: could not check staff phones (${staff.error.code})`);
    if (patients.error) throw new Error(`Importar: could not check patient phones (${patients.error.code})`);
    for (const s of staff.data ?? []) owners.push({ kind: "staff", phone: s.phone, full_name: s.full_name, clinic_id: s.clinic_id });
    for (const p of patients.data ?? []) {
      owners.push({
        kind: "patient",
        phone: p.phone,
        full_name: p.full_name,
        clinic_id: p.clinic_id,
        status: p.status,
        therapist: p.assigned_therapist_id,
      });
    }
  }
  return owners;
}

/** Active patients of the clinic, for "same name, other phone" (in pages: a request returns 1,000 at most). */
async function activeNames(clinicId: string): Promise<{ full_name: string; phone: string | null }[]> {
  const PAGE = 1000;
  const all: { full_name: string; phone: string | null }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from("patients")
      .select("full_name, phone")
      .eq("clinic_id", clinicId)
      .eq("status", "active")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Importar: could not read patients (${error.code})`);
    all.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return all;
  }
}
