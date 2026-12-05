import "server-only";
import { readSheet } from "read-excel-file/node";
import {
  decodeCsv,
  fileKind,
  MAX_BYTES,
  parseCsv,
  slimTable,
  tableError,
  toTable,
  zipUncompressedSize,
  type RawRow,
} from "../../../_lib/import-logic";

// Reads the uploaded list in the server action: .xlsx with read-excel-file (first sheet), .csv
// with our own reader. The file is never stored: only the columns we use go back to the page.

/**
 * An .xlsx under 1 MB is mostly under 10 MB unzipped. This reads the sizes the zip declares, which
 * stops an accidental or naive zip bomb; a crafted file can lie about them (the library unzips by
 * streaming). Accepted: only a logged-in admin can upload, and the worst case is one failed request.
 */
const MAX_UNZIPPED = 30 * 1024 * 1024;
/** What goes to the browser and back (the import post is limited to 3 MB in next.config.ts). */
const MAX_ROUND_TRIP = 2_000_000;

export type Upload =
  | { ok: true; fileName: string; header: string[]; rows: RawRow[]; unknown: string[] }
  | { ok: false; error: string };

const UNREADABLE = "El archivo no se pudo leer: ábrelo en Excel y guárdalo de nuevo como .xlsx.";

export async function readUpload(file: FormDataEntryValue | null): Promise<Upload> {
  if (!file || typeof file === "string" || file.size === 0) return { ok: false, error: "Elige un archivo." };
  if (file.size > MAX_BYTES) return { ok: false, error: "El archivo pesa más de 1 MB. Divide la lista en dos archivos." };
  const fileName = file.name.slice(0, 120);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = fileKind(fileName, bytes);
  if (kind === "xls") {
    // Old .xls files and password-protected .xlsx look the same from outside.
    return {
      ok: false,
      error: "No pudimos abrir el archivo: es de una versión antigua de Excel (.xls) o tiene contraseña. Ábrelo en Excel, quítale la contraseña si tiene y guárdalo como .xlsx.",
    };
  }
  if (!kind) return { ok: false, error: "Sube un archivo .xlsx o .csv." };

  let cells: unknown[][];
  if (kind === "csv") {
    cells = parseCsv(decodeCsv(bytes));
  } else {
    const unzipped = zipUncompressedSize(bytes);
    if (unzipped === null || unzipped > MAX_UNZIPPED) return { ok: false, error: UNREADABLE };
    try {
      cells = await readSheet(Buffer.from(bytes), 1);
    } catch {
      // Not a real .xlsx (a .docx, a damaged file): one message for all.
      return { ok: false, error: UNREADABLE };
    }
  }

  const table = toTable(cells);
  const problem = tableError(table);
  if (problem) return { ok: false, error: problem };
  const slim = slimTable(table);
  if (JSON.stringify(slim).length > MAX_ROUND_TRIP) {
    return { ok: false, error: "El archivo tiene demasiado texto. Deja solo las columnas de la plantilla, o divide la lista en dos archivos." };
  }
  return { ok: true, fileName, ...slim };
}
