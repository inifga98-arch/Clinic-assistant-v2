import { TEMPLATE_HEADER } from "../../../../_lib/import-logic";

// The template: only the title row, so no example patient can be imported by mistake. CSV with a
// BOM so Excel opens the accents right; commas, Excel's list separator in Mexico.
export function GET() {
  const header = TEMPLATE_HEADER.join(",");
  return new Response(`\uFEFF${header}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="plantilla-pacientes.csv"',
      "Cache-Control": "no-store",
    },
  });
}
