# CRM PDF export (C-7)

Status: design, 5 Dec 2026. Owner: Person 2 (CRM). Builds on the patient page
(`2026-12-05-crm-patient-page-design.md`). Spec: `docs/prd.md` Flow G and C-7;
`docs/handoff/marina.md` §5.

## What and why

The paper record stays the signed legal record (NOM-004): the clinic prints the confirmed notes,
the therapist signs them, and they are filed. Today that means writing notes by hand; with
Bitácora it is one click. Each note must show the patient's name, the session date and time,
the therapist's full name and cédula, the SOAP note and a signature line. The initial
evaluation (when confirmed) comes before the notes, in the paper form's order, signed the same
way. The clinic picks a range: usually the last week or month, the notes not yet filed.

## Approaches

1. **Print page + the browser's "Guardar como PDF" (picked).** A page at
   `/pacientes/<id>/imprimir` laid out for paper (print CSS: A4/Letter, no app header, each
   note kept on one page when it fits, page numbers). The button opens the print dialog, where
   "Guardar como PDF" or a printer are both one click away. Reuses the patient page's pure
   helpers and Tailwind; no new dependency (package.json is shared and needs a reviewed PR);
   accents and the clinic's fonts just work; it prints from a phone too.
2. **Server-rendered PDF file (@react-pdf/renderer, as the PRD suggests).** A true download and
   the same layout in every browser, but a new heavy dependency, its own layout language (no
   Tailwind, no reuse of the page's markup), font files for accents, and no emoji. Worth it if
   the clinic needs to email PDFs without opening a browser; nothing says so yet.
3. **Both.** Not now.

Picked 1: the clinic's job is "print, sign, file", which the browser does well, and it ships
tonight without touching shared files. If a file download is needed later, approach 2 can render
from the same pure helpers.

## The page

```
[← Volver al paciente]                                    (hidden when printing)
Rango: (•) Última semana ( ) Último mes ( ) Todo ( ) Fechas: [desde] [hasta]  [Ver]
[🖨️ Imprimir o guardar PDF]   En el cuadro de impresión elige «Guardar como PDF».

Clínica Bosques · Expediente de fisioterapia
Ana López · Nac. 03/03/1991 (35 años) · Síndrome patelofemoral
Notas del 28 nov al 5 dic 2026 · Impreso el 5 dic 2026, 23:10

Valoración inicial · 24 nov 2026 · Miembro inferior          (only if in the range)
  sections as on the patient page, all open
  Terapeuta: Luis Báez · Cédula profesional: 1234567
  Firma: ______________________

Nota de sesión · Ana López · 28 nov 2026, 10:30              (one block per note)
  Terapeuta: Luis Báez · Cédula profesional: 1234567
  Dolor 4/10 · S / O / A / P · Falta: … (if any)
  Adenda · 29 nov 2026, 9:00 · Ana Torres · Cédula …: text · Firma: ____
  Firma: ______________________

Adendas a notas anteriores (addenda written in the range to notes before it)
```

- Range: `?rango=semana|mes|todo` or `?desde=aaaa-mm-dd&hasta=aaaa-mm-dd` (clinic dates,
  America/Mexico_City). Default: the last week (7 days including today). "Último mes" is 30 days.
  Reversed dates are swapped; a bad date falls back to the default with a note. The form is a GET
  form: no JavaScript except the print button.
- A note is in the range by its session time, or by its confirm time when the session was
  before the range (marked "Confirmada el …"), so a weekly print never misses a note confirmed
  late. An evaluation by its form date or its confirm date (a misread form date never hides it). Addenda are printed under their note; an addendum written in the range to an older note
  is printed in its own section, so a correction made after the note was filed still reaches
  paper.
- Only confirmed notes and evaluations (status = 'confirmed'), read as the logged-in user (RLS).
  Patient logs (exercises, activities) are not part of the clinical record and are left out.
- A therapist without a cédula prints "Cédula profesional: sin registrar", and the controls say so
  before printing ("… no tiene cédula profesional registrada.", with a link to Equipo for admins).
- Each note, addendum and evaluation carries the patient's name; signatures stay with their text.
- Dates outside 1900–2100 fall back with a note. Page numbers use @page margin boxes (Chrome,
  Edge); Safari prints without them.
- Empty range: "No hay notas confirmadas en este rango." and the range form stays usable.
- Same not-found rules as the patient page (bad id, another clinic, another therapist's practice
  patient). Cap 999 notes per print with a notice.
- The patient page gets a "🖨️ Imprimir / PDF" link next to the title.

## Pure logic (app/(crm)/_lib/print-record.ts, checked in scripts/check-crm.mts)

- `printRange(params, today)` → `{ from, to, label, preset, warning }` (dates) with defaults,
  swap and bad-date fallback; `rangeBounds` → UTC instants for the queries.
- `buildPrintRecord({ patient, evaluations, sessions, addenda, staff, range, printedAt })` →
  title lines, evaluations in range (via `evaluationView`), notes (oldest first, as filed),
  late addenda, and the signature identity ("Terapeuta: … · Cédula profesional: …") of each.

## Not in this PR

Server-generated PDF files, emailing, batch printing for several patients, marking notes as
"printed". C-5, C-6, C-8.
