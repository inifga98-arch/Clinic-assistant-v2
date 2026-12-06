# CRM (Person 2)

Pages for clinic staff: login (C-1), patient list (C-2), patient page with timeline (C-3, C-4),
PDF export (C-7). See `docs/prd.md` → "CRM" and
`docs/superpowers/specs/2026-12-03-crm-login-patient-list-design.md`; Equipo (onboarding screen 1):
`docs/superpowers/specs/2026-12-04-crm-equipo-design.md`; Importar pacientes (screen 2):
`docs/superpowers/specs/2026-12-04-crm-importar-pacientes-design.md`.

- Read data as the logged-in user with `crmClient()` (`_lib/supabase.ts`: anon key + session
  cookie), so the RLS policies in `supabase/migrations/0001_init.sql` limit staff to their own
  clinic. Do not use `lib/db/server.ts` (service role) to render CRM pages. It is used only in
  server actions: the login action's "is this an active staff email?" check, and the Equipo
  actions (`(staff)/equipo/actions.ts`), which write staff and pass on patients, and the import
  action (`(staff)/pacientes/importar/actions.ts`), which inserts patients. Staff may only
  read (`staff_read` policies), so those actions check `requireAdmin()` first, load the person by
  id and the admin's clinic, validate again with the form's function, and filter every write by
  that clinic. The addendum action (`(staff)/pacientes/[id]/actions.ts`, C-8) is the only write to
  the clinical record: therapists only, it reads the note as the logged-in user (RLS: same clinic,
  must be confirmed), validates the text again, and inserts a new
  `session_addenda` row under the id the form made at review (a retry never saves twice).
  Confirmed notes and addenda are never updated or deleted. The handoff and ask actions
  (`(staff)/pacientes/[id]/record-actions.ts`, C-9 and C-10) read the patient as the logged-in user
  first, then call Person 1's loaders (service role, confirmed rows only) and write nothing.
- Every page and server action starts with `getStaff()` (`_lib/staff.ts`): no login → `/login`,
  a login without an active staff row → `/sin-acceso`. `proxy.ts` at the root only refreshes the
  session cookie and redirects logged-out visitors; it is not the security check.
- Staff log in with a Supabase Auth magic link. A login only sees data if its email matches an
  active row in `therapists` (see `current_clinic_id()`). Reception staff are `therapists` rows
  with `role = 'coordinator'` (migration 0005): CRM only, no WhatsApp.
- Equipo pages and actions call `requireAdmin()` (`is_admin`); the header shows "Pacientes ·
  Equipo" to admins only, which is convenience, not the check.
- Pure logic lives in `_lib/*-logic.ts` / `_lib/patient-list.ts`, checked by
  `scripts/check-crm.mts` (`npm run check`).
- Local login without an email: `npm run login-link -- tu@clinica.com` prints a one-time link.
- Mobile first (C-11): therapists open this on their phones.

| Path | What |
| --- | --- |
| `/login` | email → magic link |
| `/auth/confirm` | the link lands here (`?code=` or `?token_hash=&type=`), then `/pacientes` |
| `/pacientes` | patient list: `?q=` search, `?terapeuta=todos\|sin\|<id>`, `?estado=baja` |
| `/sin-acceso` | logged in, but not an active staff member |
| `/equipo` | staff list (admins) |
| `/equipo/nuevo` | Agregar persona |
| `/equipo/<id>` | Editar, Desactivar (passing patients on), Reactivar |
| `/equipo/<id>/listo` | the message to send the person (welcome or CRM login) |
| `/pacientes/importar` | Importar pacientes (admins): .xlsx or .csv → preview → one insert |
| `/pacientes/importar/plantilla` | the CSV template (title row only) |
| `/pacientes/<id>` | patient page: header, home plan with this week's adherence, pain chart, newest confirmed evaluation, timeline (notes, addenda, patient logs); therapists add addenda to confirmed notes (C-8) and ask about the patient (C-10) |
| `/pacientes/<id>/traspaso` | handoff brief (C-9): the WhatsApp handoff on a page, built when asked, printable |
| `/pacientes/pendientes` | Pendientes (admins): what each active patient is missing, bulk Reasignar and Enviar bienvenida |
| `/pacientes/<id>/imprimir` | PDF export (C-7): confirmed notes and evaluation in a range (`?rango=semana\|mes\|todo`, `?desde=&hasta=`), signature lines; the browser saves it as PDF |
