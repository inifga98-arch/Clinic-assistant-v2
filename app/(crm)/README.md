# CRM (Person 2)

Pages for clinic staff: login (C-1), patient list (C-2), patient page with timeline (C-3, C-4),
PDF export (C-7). See `docs/prd.md` → "CRM" and
`docs/superpowers/specs/2026-12-03-crm-login-patient-list-design.md`.

- Read data as the logged-in user with `crmClient()` (`_lib/supabase.ts`: anon key + session
  cookie), so the RLS policies in `supabase/migrations/0001_init.sql` limit staff to their own
  clinic. Do not use `lib/db/server.ts` (service role) to render CRM pages. Its only CRM use is the
  login action's "is this an active staff email?" check.
- Every page and server action starts with `getStaff()` (`_lib/staff.ts`): no login → `/login`,
  a login without an active staff row → `/sin-acceso`. `proxy.ts` at the root only refreshes the
  session cookie and redirects logged-out visitors; it is not the security check.
- Staff log in with a Supabase Auth magic link. A login only sees data if its email matches an
  active row in `therapists` (see `current_clinic_id()`). Reception staff are `therapists` rows
  with `role = 'coordinator'` (migration 0005): CRM only, no WhatsApp.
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
