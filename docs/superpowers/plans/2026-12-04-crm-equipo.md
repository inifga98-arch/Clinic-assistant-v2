# CRM Equipo (staff screen): implementation plan

**Goal:** an admin adds, edits, deactivates (passing patients on) and reactivates clinic staff from
the CRM; a therapist added there gets the WhatsApp welcome with a practice patient.

**Spec:** `docs/superpowers/specs/2026-12-04-crm-equipo-design.md` (and the onboarding spec it
builds on).

**Architecture:** pure rules in `app/(crm)/_lib/staff-logic.ts` (checked by
`scripts/check-crm.mts`); `requireAdmin()` on top of `getStaff()`; server actions in
`equipo/actions.ts` that re-check admin and clinic, then write with `db()`; pages read as the
logged-in user.

## Global constraints

- Every action: `requireAdmin()`, target loaded by id + the admin's `clinic_id`, input validated
  again server-side, writes limited to that clinic.
- Phone uniqueness across all staff and patients (`phoneVariants`); email uniqueness across all
  staff, lower case; the database's unique constraints are the last line (23505 → the same
  friendly message).
- No deletes, no messages sent. es-MX without gendered words.
- Pure files without runtime `@/` imports or `server-only`.
- Test data: synthetic "Persona Prueba Equipo …", +52 55 0000 98xx. Never edit a teammate's row.

## Review focus

- Can a non-admin, or an admin of another clinic, change anything by posting to an action?
- Last admin and self rules hold through every path (edit admin flag, role change, deactivate).
- Deactivation leaves no active patient with an inactive therapist, even when a patient is
  registered at the same moment; a retry after a failure finishes the job.
- A coordinator never ends up with a phone or patients.

### Task 1: rules, test first — `_lib/staff-logic.ts`, `scripts/check-crm.mts`

**Produces:**
- `validateStaffInput(raw)` → `{ ok, value }` or per-field errors: name (two words), role, email
  (`loginEmail`), phone (therapists: `parsePatientPhone`; coordinators: none), cédula (trimmed,
  optional), admin.
- `adminCount`, `canRemoveAdmin`, `canDeactivate` (not self, not the last admin),
  `canChangeRole` (therapist → coordinator only with 0 active patients).
- `receiverOptions(staff, leaving)`: active therapists other than the one leaving.
- `listoText({ name, role, clinicNumber, sandboxJoin, demoName, siteUrl })`.
- `roleLabel`, `staffRowsView(staff, activeCounts, viewerId)`: sort, badges, "Fuera del equipo".

- [ ] Checks first (fail), then implement until `npm run check` passes.

### Task 2: admin door — `_lib/staff.ts`, `(staff)/layout.tsx`

- [ ] `clinicId` in `StaffContext`; `requireAdmin()` returns the context or `null` (the page shows
  "Esta página es solo para quien administra el equipo." + "Ir a Pacientes").
- [ ] Header nav "Pacientes · Equipo" for admins (current page marked).

### Task 3: list — `equipo/page.tsx`

- [ ] Staff through RLS plus active non-practice patient counts per therapist; table from `md`,
  cards below; "Fuera del equipo (N)" folded (`<details>`); "+ Agregar persona".

### Task 4: add — `equipo/nuevo/page.tsx`, `staff-form.tsx`, `actions.ts`

- [ ] Form with `useActionState`, per-field errors, the phone and cédula fields only for
  Terapeuta.
- [ ] `addStaff`: validate, duplicates (with the "fuera del equipo → Reactivar" case), insert,
  `createDemoPatient` for therapists (failure → saved, with a warning), redirect to the Listo page.
- [ ] Listo page with "Copiar mensaje"; `TWILIO_SANDBOX_JOIN` line only when set (`.env.example`).

### Task 5: edit, deactivate, reactivate — `equipo/[id]/page.tsx`, `actions.ts`

- [ ] `updateStaff`: rules from Task 1; phone change warning; role change clears the phone;
  editing your own email logs you out after saving.
- [ ] `deactivateStaff`: pass active non-practice patients to the chosen receiver, discharge the
  practice patient (`discharge_patient`), `active = false`, count again and pass late arrivals;
  safe to repeat.
- [ ] `reactivateStaff`: refuse if the phone or email is now someone else's.
- [ ] `app/(crm)/README.md`: the service role also writes in Equipo actions.

### Task 6: verify

- [ ] typecheck (0 `error TS`), lint, check, build.
- [ ] Laptop as admin: add a therapist → simulator `--as "+52 55 0000 9801" "hola"` gets the
  welcome; add a coordinator → `login-link` works; edit phone → old number unknown; deactivate
  with patients → moved, practice patient discharged, login refused, number unknown; reactivate;
  duplicates; non-admin; phone width.
- [ ] Fresh review of the branch; fix findings test first. PR, green check, merge, check the live
  site.
