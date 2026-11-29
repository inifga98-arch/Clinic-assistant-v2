# Clinic onboarding in the CRM (design, for Marina)

Asked for by Iñigo on 29 Nov 2026: "we need a flow to register a new therapist, and their
patients… the flow works for steady state, but what happens at onboarding". Setup is done by the
clinic's coordinator at a computer, so it lives in the CRM (Marina). Iñigo's side is the
migration in this PR (`0005_staff_roles.sql`) and the agent changes listed at the end.

## Why

Every agent flow assumes the clinic is already in the database. Today a therapist exists only if
someone inserts a row by hand in SQL, and patients arrive one by one through Flow A (a WhatsApp
registration). A clinic joining with 4 therapists and 150 active patients can't start: nobody can
add the therapists, and registering 150 patients by voice would take days. Until a patient is in
the database with the right therapist, Prep, Handoff, reminders and red-flag alerts do nothing
for them.

Success: in one sitting (≈ 30 minutes) a coordinator adds the clinic's therapists, uploads the
patient list, fixes what the upload flags, and each therapist can write *hola* on WhatsApp and see
their own patients in the pickers the same day.

## Goals, non-goals, anti-goals

- Goals: add, edit and deactivate staff; bulk-load existing patients with their therapist; see
  what each patient is missing; reassign patients in bulk when a therapist leaves.
- Non-goals: importing past clinical history (sessions, plans, notes): therapists backfill the
  initial evaluation with Flow A's form photo; scheduling; multi-location clinics; self-signup.
- Anti-goals:
  - an upload that overwrites an existing patient's data;
  - a patient messaged by the system before the clinic decides to send the privacy notice;
  - a coordinator who appears as a therapist in WhatsApp pickers or gets the therapist menu;
  - a deactivated therapist who keeps patients nobody is watching (their red-flag alerts would go
    nowhere).

## Who is who (migration `0005_staff_roles.sql`)

`therapists` holds every clinic staff member (the CRM login already matches an active row by
email, `current_clinic_id()`). Two additive columns:

| Column | Values | Meaning |
| --- | --- | --- |
| `role` | `therapist` (default), `coordinator` | a coordinator uses the CRM only: no phone (enforced by a check constraint), never assigned patients, never in pickers |
| `is_admin` | boolean, default false | may use the onboarding screens below; a therapist can be an admin (a clinic owner who also treats) |

The first admin of a clinic is set by Iñigo in SQL. Admins make other admins in the CRM.

## Screens (CRM, admin only)

### 1. Equipo (staff list)

Table: name, role, phone, email, cédula, active patients, last WhatsApp message, active.

**Agregar persona:** nombre completo*, rol*, correo* (CRM login), and for therapists: teléfono
(WhatsApp)* and cédula profesional.
- Phone is normalized with `normalizePhone` (`lib/whatsapp/phone.ts`) and checked against every
  therapist and patient number: one number is one person (the router decides who is writing by
  phone).
- Save, then show what to tell the person: "Pídele que escriba *hola* por WhatsApp a
  +52 … (número de la clínica)" with a `https://wa.me/<number>?text=hola` link to copy. We don't
  send a message: they haven't written to us yet, and WhatsApp only allows free text within 24 h
  of their last message.
- A coordinator gets the magic-link login only (C-1).

**Editar:** name, phone, email, cédula, role, admin. Changing a therapist's phone shows "Su
WhatsApp anterior deja de funcionar con Bitácora".

**Desactivar:** blocked while the person has active patients: "Tiene 23 pacientes activos.
Reasígnalos primero." with a link to screen 3 filtered to them. Deactivated people can't log in
(`current_clinic_id()` already requires `active`) and the router no longer recognises their phone.
An admin can't deactivate themselves or remove the clinic's last admin.

### 2. Importar pacientes

1. **Download the template** (`.xlsx` and `.csv`, first row is the header, es-MX column names):

   | Columna | Required | Goes to |
   | --- | --- | --- |
   | Nombre completo | yes | `full_name` |
   | Teléfono (WhatsApp) | yes | `phone` (normalized) |
   | Terapeuta | yes | `assigned_therapist_id`, matched by full name or email among active therapists |
   | Fecha de nacimiento | no | `dob` (dd/mm/aaaa) |
   | Sexo | no | `sex` (F / M / Otro) |
   | Diagnóstico o motivo | no | `diagnosis` |
   | Médico que refiere | no | `referring_doctor` |
   | Primera visita | no | `first_visit_at` (dd/mm/aaaa, 00:00 clinic time) |
   | Última visita | no | `last_visit_at` (same; the WhatsApp pickers sort by it) |

2. **Upload → preview, nothing saved yet.** Every row gets one status:
   - ✅ new: will be created.
   - ⚠️ already in Bitácora (same phone in this clinic): skipped, never overwritten. Shows what
     differs so the coordinator can fix it by hand.
   - ⚠️ possible duplicate (same name, different phone): created only if the coordinator ticks it.
   - ❌ error, with the reason: missing required field, phone that isn't a valid Mexican mobile,
     phone of a therapist or of another clinic's patient, unknown therapist, unreadable date, date
     in the future.
   Counts on top ("142 nuevos · 5 ya existen · 3 con error"); errors can be fixed in the file and
   uploaded again.
3. **Importar** creates the ✅ rows (and the ticked duplicates) in one server call, all or
   nothing, with `status = 'active'`, `consent_at` and `reminders_opt_in` empty. Then a result
   page with the same counts and a link to screen 3.

Limits: 1,000 rows per file; one upload at a time per clinic.

**No message goes to imported patients on import.** Their first contact is the privacy notice
(P-1, Cherub's welcome), and it is the clinic's call when to send it. Screen 3 has "Enviar
bienvenida" for selected patients without consent. It needs the approved welcome template
(`TWILIO_TEMPLATE_WELCOME`, Cherub): until it exists the button is disabled with "Falta aprobar la
plantilla de bienvenida". Sending reuses Cherub's code path; the CRM doesn't send WhatsApp itself.

### 3. Pendientes (what each patient is missing)

The patient list (C-2) with a "Pendientes" filter and columns that are ✓ / — per patient:
assigned therapist, phone, consent (privacy notice accepted), initial evaluation confirmed, any
confirmed note. Bulk actions on selected rows: **Reasignar a…** (an active therapist; writes
`assigned_therapist_id` only) and **Enviar bienvenida**.

This is also where the coordinator sees a day-one clinic converge: imported → welcomed →
consented → first evaluation by the therapist (Flow A form photo) → notes.

## Rules

- All writes go through server code (service role) after checking the caller is an active admin
  of the same clinic; RLS stays read-only for staff (as today).
- Every write is to `therapists` or `patients` only. Clinical tables are never touched by
  onboarding.
- Bulk reassignment uses the same compare-and-set rule as Flow F (only rows still assigned to the
  therapist shown in the selection), and reports how many changed.
- Spanish (es-MX) labels, phone shown as `+52 55 1234 5678` (`displayPhone`).
- Test only with synthetic rows: phones `+5215500009xxx`.

## Approaches considered

- **CRM screens with a spreadsheet upload (picked).** The coordinator works at a computer with
  the clinic's existing list (usually Excel or the agenda software's export).
- WhatsApp admin flow for the coordinator. Fine for one therapist, painful for 150 patients, and
  the coordinator often isn't on the clinic's WhatsApp.
- Photo of a paper patient list read by the AI (like Flow A forms). Useful later for clinics with
  no spreadsheet; error-prone for phone numbers, so it would still need this preview screen.

## Iñigo's side (agents), after the migration is applied

- Pickers and the handoff "A cargo de" only consider `role = 'therapist'`.
- The router ignores coordinators (they have no phone, by the check constraint, so nothing
  changes today).
- A therapist's first *hola* already works: the router recognises an active therapist by phone.

## Answers to the builder check (Claude's calls, for Iñigo and Marina to check)

- **Admins:** a coordinator can be an admin, and usually is: Iñigo sets the clinic's coordinator
  as the first admin in SQL. "Agregar persona" can make anyone an admin.
- **Phones:** duplicate checks (staff and import) use `phoneVariants`, since older rows may lack the
  Mexican "1"; new rows are stored with `normalizePhone`. If the database still rejects a row while
  importing (someone added the same patient meanwhile), the whole import is rolled back and the
  preview is shown again.
- **Emails:** stored lowercased (the login matches `lower(email)`); the uniqueness check compares
  lowercased. A coordinator must have an email (check constraint).
- **Coordinators are never assigned patients** and never author notes: enforced in the CRM server
  code (assignment pickers list `role = 'therapist'` only). The database doesn't enforce it.
- **"Enviar bienvenida"** calls a server function Cherub exposes, `sendWelcomeTemplate(patientId)`,
  which only ever sends the approved template (a business-initiated message to many patients can't
  be free text). The button is enabled when `TWILIO_TEMPLATE_WELCOME` is set; otherwise it shows the
  "Falta aprobar…" notice. Added to Cherub's list.
- **Pendientes definitions:** patients with `status = 'active'`; "valoración" = an
  `initial_evaluations` row with `status = 'confirmed'`; "nota" = a `sessions` row with
  `status = 'confirmed'`; "consentimiento" = `consent_at` set. The base list is C-2 in
  `docs/prd.md` (name, phone, therapist, first and last visit).
- **The wa.me number** is `clinics.whatsapp_number`; Iñigo fills it for the clinic before
  onboarding (it's the number in `TWILIO_WHATSAPP_FROM`).
- **Import values:** Sexo F / M / Otro maps to `female` / `male` / `other`; dates accept
  dd/mm/aaaa text and native Excel dates.
- **Migration order:** migrations are applied by hand in the Supabase SQL editor, so 0005 before
  Cherub's 0004 is fine.

## Left to the builder (Marina)

- Parsing library for `.xlsx` (or accept `.csv` only at first and say so on the page).
- Layout, pagination and the exact wording of row errors.
- Whether the preview is kept server-side between upload and confirm or re-sent with the confirm.
