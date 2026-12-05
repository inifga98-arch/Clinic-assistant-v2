# CRM Importar pacientes: implementation plan

**Goal:** an admin uploads the clinic's patient list (.xlsx or .csv), sees a preview with one
status per row, and imports the good rows in one all-or-nothing step. No message is sent.

**Spec:** `docs/superpowers/specs/2026-12-04-crm-importar-pacientes-design.md` (and the onboarding
spec it builds on).

**Architecture:** pure parsing and row rules in `app/(crm)/_lib/import-logic.ts` (checked by
`scripts/check-crm.mts`); the server action reads the file (`read-excel-file` for .xlsx, our own
CSV reader), looks up phones, names and therapists, and runs the pure checks; the browser only shows
the result and sends the raw rows back; `runImport` checks everything again and inserts once.

## Global constraints

- Every action: `requireAdmin()`; the clinic comes from the login; writes only to `patients`, with
  the service role, filtered by that clinic.
- Statuses from the browser are never trusted: `runImport` rebuilds them from the raw cells.
- Phone checks across all clinics, staff and patients (`phoneVariants`); another clinic's people
  are never named.
- Never guess phones, dates or therapists. No message is sent. The file is never stored.
- Pure files without runtime `@/` imports or `server-only`. es-MX without gendered words.
- Test data: synthetic "Paciente Importado …", +52 55 0000 97xx, therapists from the Terapeuta
  Simulador rows; discharged afterwards.

## Review focus

- Can a non-admin, or an admin of another clinic, import into a clinic by posting to an action?
- Can tampered rows from the browser create something the preview would have refused?
- Is the insert really all or nothing, and does a phone registered in between bring the preview
  back instead of a crash?
- Any guessed date (dd/mm vs mm/dd, two-digit years) or wrong time zone?
- CSV edge cases: accents from Excel's plain CSV, `;` separators, quoted line breaks.

### Task 1: rules, test first — `_lib/import-logic.ts`, `scripts/check-crm.mts`

**Produces:**
- `decodeCsv(bytes)` → text (UTF-8 with or without BOM, else Windows-1252); `parseCsv(text)` → rows
  of cells (`,` or `;` from the header, quotes, CRLF, line breaks inside quotes).
- `mapHeaders(headerRow)` → column map, unknown columns, missing required columns (accents, case,
  synonyms).
- `parsePhone`, `parseDate(cell, { now, kind })` (dd/mm/aaaa, `-` `.`, aaaa-mm-dd, Excel `Date`
  cells; refuses ambiguous, two-digit years, future, >120 years for birth), `parseSex`,
  `parseEmail`, `matchTherapist(text, staff)`.
- `checkRows({ rows, columns, staff, owners, clinicPatients, clinicId, now })` → one status per row
  (error / existing / possible duplicate / new) with the detail text and the insert values.
- `importCounts`, `importButtonText`, `resultText(perTherapist)`.

- [ ] Checks first (fail), then implement until `npm run check` passes.

### Task 2: dependency and reading the file — `package.json`, `importar/read-file.ts`

- [ ] `npm install read-excel-file` (pin the version); confirm its Node API on the installed version
  (cells: strings, numbers, `Date`).
- [ ] `readUpload(file)` (server-only): size ≤ 1 MB, `.xlsx` or `.csv` by content and name, first
  sheet, ≤ 1,000 data rows, cells to plain values; friendly errors ("El archivo no se pudo leer:
  guárdalo de nuevo como .xlsx").

### Task 3: actions — `importar/actions.ts`

- [ ] `previewImport(prev, formData)`: `requireAdmin`, `readUpload`, lookups (clinic therapists;
  patients and staff with any of the file's phones, in batches of `phoneVariants`; active patient
  names of the clinic), `checkRows`; returns the raw rows + statuses (no ids of other clinics).
- [ ] `runImport(prev, formData)`: `requireAdmin`, raw rows + ticked row numbers from the form, the
  same lookups and `checkRows` again, one `insert([...])` of new + ticked duplicates; 23505 → the
  fresh preview with "Algo cambió mientras revisabas: revisa de nuevo"; success → result.
- [ ] Errors inside → a message on the page, not the error screen (the Equipo `run` pattern).

### Task 4: pages — `pacientes/importar/page.tsx`, components, template, button

- [ ] Step 1 (columns, template link, file input, "Revisar archivo"; size checked in the browser
  too), step 2 (count tabs, table from `md`, cards below, "Crear de todos modos" ticks, "Importar N
  pacientes", "Subir otro archivo"), step 3 (counts per therapist, the *hola* note, "Ver pacientes").
- [ ] `plantilla/route.ts`: CSV with BOM and the header row.
- [ ] Pacientes page: "Importar pacientes" for admins; non-admins get the Equipo notice on the page.
- [ ] `app/(crm)/README.md`: the route; the service role also writes in the import action.

### Task 5: verify

- [ ] typecheck (0 `error TS`), lint, check, build.
- [ ] Laptop as admin: a CSV (plain Excel CSV with accents, `;`) and an `.xlsx` with every kind of
  row → statuses and details right; import → the list and `npm run simulate -- --as "terapeuta
  simulador"` pickers show them; re-upload → all "Ya en Bitácora"; a simulated message from an
  imported number gets the privacy welcome; non-admin; phone width. Discharge the test patients.
- [ ] Fresh review of the branch; fix findings test first. PR, green check, merge, check the live
  site.
