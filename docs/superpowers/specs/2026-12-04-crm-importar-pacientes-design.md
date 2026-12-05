# CRM: Importar pacientes (design)

Marina, 4 Dec 2026. Onboarding screen 2 of 3 from
`docs/superpowers/specs/2026-11-29-clinic-onboarding-design.md` (read it first: this doc settles
what it leaves open and how it is built). Builds on Equipo (`2026-12-04-crm-equipo-design.md`,
PR #23).

## Why

A clinic joining with 150 active patients can't register them one by one on WhatsApp: it would take
days, and until a patient is in Bitácora with their therapist, Prep, Handoff, reminders and red-flag
alerts do nothing for them. The coordinator has the list already, usually in Excel or exported from
the agenda software.

Done when an admin can, in one sitting:
- upload the clinic's patient list (.xlsx or .csv);
- see, before anything is saved, what will be created, what is skipped and why, and fix errors in
  the file;
- import the good rows in one step;
- and each therapist then finds their patients in the WhatsApp pickers and the CRM list.

## Who sees it

- Admins only, like Equipo. The Pacientes page shows them an "Importar pacientes" button
  (top right); others don't see it. A non-admin who opens the address gets the same notice as
  Equipo ("Esta página es solo para quien administra el equipo." + "Ir a Pacientes").
- It's a desk task, but it works on a phone too (cards instead of a table).

## What the user sees

**`/pacientes/importar`: step 1, the file**

```
Importar pacientes

Sube la lista de pacientes de la clínica en Excel (.xlsx) o CSV. Antes de guardar te mostramos
qué se va a crear. No se le manda nada a ningún paciente.

Columnas (la primera fila son los títulos; el orden no importa)
  Nombre completo*        Teléfono (WhatsApp)*        Terapeuta*  (nombre o correo, como en Equipo)
  Fecha de nacimiento     Sexo (F / M / Otro)         Correo
  Diagnóstico o motivo    Médico que refiere          Primera visita    Última visita
  Fechas como dd/mm/aaaa.

[ Descargar plantilla ]

[ Elegir archivo ]  pacientes.xlsx      [ Revisar archivo ]
Hasta 1,000 pacientes por archivo.
```

**Step 2, the preview: nothing saved yet**

```
pacientes.xlsx · 150 filas
[ Nuevos 142 ] [ Ya están en Bitácora 3 ] [ Posibles duplicados 2 ] [ Con error 3 ]

Fila  Estado              Nombre             Teléfono           Terapeuta      Detalle
 12   ❌ Error            Laura Méndez       55 1234            Ana Torres     El teléfono no es un celular de 10 dígitos.
 40   ⚠️ Posible duplicado Juan Pérez Ruiz    +52 55 … 0002      Luis Báez      Ya hay un Juan Pérez Ruiz con otro teléfono. [ ] Crear de todos modos
 57   ⚠️ Ya en Bitácora    Rosa Díaz          +52 55 … 0003      Ana Torres     Mismo teléfono que Rosa Díaz. No se cambia nada.
  …

[ Importar 142 pacientes ]   [ Subir otro archivo ]
Las filas con error no se importan. Corrígelas en tu archivo y vuelve a subirlo: las que ya
importaste aparecerán como "Ya en Bitácora".
```

- The tabs filter the rows; it opens on "Con error" when there are errors (what needs work first),
  otherwise on "Nuevos".
- "Fila" is the spreadsheet's row number (the header is row 1), so the coordinator finds it in
  Excel.
- Every detail says what's wrong and what a good value looks like.
- The button counts what will really be created: new rows plus ticked possible duplicates.

**Step 3, the result**

```
Listo: 142 pacientes importados.
Ana Torres 61 · Luis Báez 48 · Carla Ruiz 33

No les mandamos nada. Para que empiecen a usar Bitácora, pídeles que escriban *hola* al número de
la clínica: ahí aceptan el aviso de privacidad y eligen sus recordatorios.

[ Ver pacientes ]   [ Importar otro archivo ]
```

Re-uploading the same file is safe: everything already imported shows as "Ya en Bitácora".

## Row statuses

Each row gets exactly one, checked in this order:

| Status | When | On import |
| --- | --- | --- |
| ❌ Error | a required field is missing; the phone isn't a valid mobile; the phone is a staff member's, or a patient's in another clinic (never named); the phone appears earlier in the file ("Repetido: fila 12"); the therapist isn't an active therapist of this clinic (unknown, Coordinación, fuera del equipo, or two people with that name: "usa su correo"); a date that can't be read or is ambiguous; a date in the future; first visit after last visit; Sexo not F / M / Otro; a bad email | skipped |
| ⚠️ Ya en Bitácora | same phone as a patient of this clinic (active or discharged) | skipped, never overwritten; the detail shows what differs (name, therapist) so it can be fixed by hand. A discharged one says "Dado de baja: si volvió, regístralo por WhatsApp con *Nuevo paciente*" (Flow A reactivates) |
| ⚠️ Posible duplicado | same name (accents and case ignored) as an active patient of this clinic, or as another row of the file, with a different phone | created only if ticked |
| ✅ Nuevo | everything else | created |

## Values

- **Headers:** matched ignoring accents, case and extra spaces, with common synonyms ("Nombre",
  "Paciente", "Celular", "WhatsApp", "Teléfono", "Fisioterapeuta", "Doctor que refiere"…). Unknown
  columns are ignored and listed ("No usamos: Dirección, Notas"). A missing required column stops
  the file with a message naming it.
  Split names (`Nombre(s)` · `Apellido paterno` · `Apellido materno`, or `Apellidos`) are joined into
  the full name. Only the columns we use go to the browser and back, clipped (picked after review).
- **Phone:** exactly 10 national digits starting 2-9 (also written with 52 or 52 1), so a missing or
  extra digit is refused instead of becoming another valid number (`importPhone`, stricter than the
  shared `parsePatientPhone`); a foreign number needs its "+". Checked against every patient and staff
  number in all clinics with `phoneVariants`; a staff member wins over a patient with the same number.
- **Therapist:** an active `role = 'therapist'` of this clinic, by full name (accents and case
  ignored) or email.
- **Dates:** `dd/mm/aaaa` (also with `-` or `.`), `aaaa-mm-dd`, and real Excel date cells. Never
  guessed: `05/13/2024` (no month 13) is refused as "¿mes/día? Usa dd/mm/aaaa", not flipped.
  Two-digit years are refused. Birth dates more than 120 years ago are refused. Visits are stored at
  00:00 clinic time (`America/Mexico_City`), birth dates as dates.
  If a column has a date that can only be mm/dd (`05/13/2024`), its other ambiguous dates
  (`06/05/2024`) are refused too. Messages show Excel date cells as dd/mm/aaaa.
- **Sexo:** F / M / Otro (also Femenino, Mujer, Masculino, Hombre) → `female` / `male` / `other`.
- **Text fields** trimmed, empty → null. Too long is an error, not clipped (name over 120,
  diagnosis or doctor over 1,000), so nothing is cut without the coordinator seeing it.
- **Saved as:** `status = 'active'`, `consent_at` and `reminders_opt_in` empty, the clinic from the
  admin's login. Only the `patients` table is written; nothing clinical.

## Approaches

**Reading the file (picked by Marina, 5 Dec: .xlsx and .csv, parsed on the server).** Coordinators have Excel files;
asking them to "save as CSV UTF-8" is a step most will get wrong (Excel's plain CSV breaks
accents). `.xlsx` needs a library: `read-excel-file` (MIT, maintained, small; reads only). Not
`xlsx` from npm (abandoned there, known vulnerabilities) and not `exceljs` (heavy, unmaintained
since 2024). CSV is read without a library: UTF-8 (with or without BOM), falling back to
Windows-1252, separator `,` or `;` detected from the header, quoted fields. Parsing runs in the
server action, so the browser can't send rows the server didn't check. *Alternative: CSV only, no
new dependency;* simpler, but worse for the coordinator. The template is a CSV with a BOM (opens
correctly in Excel); no library is needed to write it.

**Between preview and import (picked: nothing stored).** The preview action returns the rows it
read; "Importar" sends them back and the server checks everything again from scratch (statuses from
the browser are never trusted), then inserts. No draft table, no migration, and patient data isn't
kept anywhere between the two clicks. *Alternative: an `import_batches` table* (a migration for
Iñigo, and patient data at rest that nobody asked for).

**Saving (picked: one insert).** All new rows go in one `insert([...])`: PostgREST runs it as one
statement, so it's all or nothing. If the database refuses it (someone registered one of these
phones on WhatsApp in between, unique `phone`), nothing is saved and the preview is shown again with
that row now "Ya en Bitácora". This also covers two admins importing at the same moment, so no
"one upload at a time" lock is needed. The page also posts which rows its button promised; if the
fresh check would create other rows (the team or the patients changed meanwhile), nothing is saved
and the fresh preview is shown with "Algo cambió mientras revisabas".

**Where it lives (picked: under Pacientes).** `/pacientes/importar`, reached from a button on the
Pacientes page, not a third header tab: it's used once per clinic, and a tab would crowd the
header on a phone.

## Rules

- Server re-checks admin and clinic on every action (`requireAdmin`); writes with the service role,
  filtered by the admin's clinic, as in Equipo.
- No message is sent to anyone. Reminders need consent and opt-in, so imported patients get none
  until they accept the welcome.
- Nothing is overwritten or deleted. Existing patients are only reported.
- The file is never stored. Rows exist only in the two requests.
- Never guess a phone, a date or a therapist: refuse the row and say why.
- es-MX, no gendered words; code and comments in English.

## Files

| File | What | Owner |
| --- | --- | --- |
| `app/(crm)/_lib/import-logic.ts` | pure: CSV decode, header mapping, value parsing, row statuses, counts, result text | Marina |
| `app/(crm)/(staff)/pacientes/importar/page.tsx` (+ components) | the three steps | Marina |
| `app/(crm)/(staff)/pacientes/importar/actions.ts` | `previewImport`, `runImport` (admin check, read file, lookups, insert) | Marina |
| `app/(crm)/(staff)/pacientes/importar/plantilla/route.ts` | the CSV template | Marina |
| `app/(crm)/(staff)/pacientes/page.tsx` | "Importar pacientes" button for admins | Marina |
| `scripts/check-crm.mts` | checks for `import-logic.ts` | Marina |
| `app/(crm)/README.md` | the route and the second place the service role writes | Marina |
| `package.json` | `read-excel-file` | **shared** |

## Testing

- **Test first:** `scripts/check-crm.mts` for `import-logic.ts`:
  - CSV: BOM, Windows-1252 accents, `;` separator, quoted commas and line breaks, CRLF;
  - headers: accents, synonyms, any order, unknown columns, a missing required one;
  - phones, dates (each format, Excel cells, refused ambiguous and two-digit years, future, first
    after last), Sexo, emails;
  - therapist by name and email; Coordinación, fuera del equipo and same-name refusals;
  - every status, including repeats inside the file and possible duplicates;
  - counts, button text and the result text.
- **On the laptop** as admin, synthetic rows only (names "Paciente Importado …", phones
  +52 55 0000 97xx, the Terapeuta Simulador people as therapists):
  - a CSV and an `.xlsx` with every kind of row → the preview shows the right status and detail;
  - import → the patients appear in Pacientes under their therapist, and
    `npm run simulate -- --as "terapeuta simulador"` finds them in the picker;
  - re-upload the same file → all "Ya en Bitácora";
  - a simulated patient message from an imported number gets the privacy welcome;
  - non-admin, phone width.
  Afterwards the test patients are discharged.
- **Gate:** typecheck (0 `error TS`), lint, check, build, a fresh review of the branch.

## Known limits

- No record of who imported what (patients have no `created_by`).
- Past clinical history (notes, plans) isn't imported: non-goal of the onboarding spec.
- Rows without a phone can't be imported. WhatsApp registration (Flow A) requires one too:
  Bitácora's patient side runs on the patient's WhatsApp.
- 1,000 rows per file (a bigger clinic splits the file).
- The zip-size guard reads the sizes an .xlsx declares; a crafted file can lie (the library unzips
  by streaming). Accepted: only a logged-in admin can upload, and the worst case is one failed request.
- "Ya registrado con otra persona" tells an admin that a phone is in Bitácora somewhere (never who).
- Two rare races aren't caught by the insert: a number becoming a staff number, or a patient saved
  without the Mexican "1", between the check and the insert. The router would still find one person.
- Agenda exports with a time ("2024-05-06 10:00") are refused, not guessed.
- A password-protected .xlsx gets the ".xls o tiene contraseña" message (both look the same).

## Not in this PR

Pendientes and "Enviar bienvenida" (screen 3), importing therapists, reading a photo of a paper
list.

## For Iñigo

- OK to add `read-excel-file` (9.3.20, pinned, MIT, 0 vulnerabilities) to `package.json`?
- OK to raise `experimental.serverActions.bodySizeLimit` to 3 MB in `next.config.ts`? The default
  1 MB would refuse a file near the 1 MB cap. It applies to every server action (all check auth).
- The shared `parsePatientPhone` turns a number with a missing digit into another valid one
  ("52 1 55 1234 567" → +5211551234567) and reads "1 55 1234 5678" as a US number. The import uses its
  own stricter rule; Flow A has the same issue.
- Imported patients get `first_visit_at` / `last_visit_at` from the file, or empty. The pickers sort
  by `last_visit_at`: fine with empty ones last?
