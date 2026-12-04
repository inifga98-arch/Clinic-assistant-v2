# CRM: login and patient list (design)

Marina, 3 Dec 2026. PRD: C-1 (login), C-2 (patient list), part of C-11 (mobile). Nothing built
yet.

**Order.** The most recent direction is `docs/handoff/marina.md` §7 (29 Nov): start with the
clinic onboarding screens (Equipo, Importar pacientes, Pendientes), ahead of the older order in
`docs/team-guide.md` (23 Nov: patient page and PDF right after the list). Those screens need this
PR first: they are for logged-in admins only (C-1), and Pendientes is the patient list (C-2) with
a filter (`docs/superpowers/specs/2026-11-29-clinic-onboarding-design.md` §3). So: this PR, then
Equipo, Importar pacientes and Pendientes, then the patient page (C-3, C-4) and PDF (C-7).

## Why

Every CRM screen (patient page, PDF export, the onboarding screens) needs a logged-in staff
member and a way to find a patient. Today the CRM is a placeholder page. This is the smallest
piece that lets staff log in and see their clinic's patients.

Done when: a staff member types their email, clicks the link in the email, lands on the patient
list of their clinic, can search by name, filter by therapist and switch to discharged patients,
and logs out. It works on a phone.

## What the user sees

**`/login`**

```
Bitácora
Expediente clínico de tu clínica

Correo electrónico
[ tu@clinica.com          ]
[ Enviar enlace de acceso ]
```

After sending, whatever the email: "Si tu correo está registrado en la clínica, te llegó un
enlace para entrar. Ábrelo en este mismo navegador." The same message for every email, so the
page never reveals who works at the clinic.

**`/pacientes`** (where the link lands; values below are illustrative)

```
Bitácora · Clínica Bosques                    Marina Fyrigou · Cerrar sesión

Pacientes
[ Buscar por nombre o teléfono ]  [ Tú (Marina Fyrigou Koulouri) ▾ ]  [ Buscar ]
( Activos | Dados de baja )                                    2 pacientes

Nombre             Teléfono            Correo         Terapeuta       Primera visita  Última visita
Ana López          +52 55 0000 1001    —              Iñigo Fernández 12 nov 2026     28 nov 2026
Laura Méndez Ruiz  +52 55 0000 9102    —              T. Simulador    —               2 dic 2026
  Motivo: rodilla derecha
…
```

- Columns from C-2: name, phone, email, assigned therapist, first visit, last visit.
- Under the name: the diagnosis, or "Motivo: …" (`intake_reason`) when there is no diagnosis
  yet (`docs/handoff/marina.md` §2).
- Sorted by last visit, newest first; patients never seen go last.
- Phone with `displayPhone` (`lib/agents/therapist/intake-logic.ts`). Missing values show "—".
- Dates in clinic time (America/Mexico_City), "28 nov 2026".
- A practice patient ("Demo Práctica …") shows a "Práctica" label.
- "Dados de baja" adds the discharge date and reason (`discharged_at`, `discharge_reason`).
- Phone width: one card per patient (name, diagnosis or motivo, therapist, last visit, phone)
  instead of the table.
- Rows are not links yet: the patient page (C-3, C-4) comes after the onboarding screens.

**Who opens it and what they need first** (Marina's calls, 3 Dec):
- **A therapist** (often on a phone, between sessions) starts on *their own* patients: the
  filter reads "Tú (name)" and one tap shows "Todo el equipo". Picking a therapist applies at once;
  the search box and filter stay on screen (and keep keyboard focus) while only the results reload.
- **A coordinator or admin** (at a desk) starts on all patients, including "Sin asignar".
- Search also takes phone digits ("5512", "+52 55 1234"), for when a patient calls the front desk.
- The phone is a tap-to-call link; the count of patients shown sits above the list.
- Look: white, gray text, one teal accent; large tap targets.
- Wording avoids gendered words ("Todo el equipo", "No hay pacientes que coincidan"), as the agents do.

**Empty states**

| When | Text |
| --- | --- |
| No patients in the clinic | "Aún no hay pacientes. Se registran desde WhatsApp con *Nuevo paciente*." |
| Search matches nothing | "No hay pacientes que coincidan con «…»." + "Quitar filtros" |
| A therapist filter matches nothing | "No hay pacientes con estos filtros." + "Quitar filtros" |
| Todo el equipo, Activos: none active, some discharged | "No hay pacientes activos." + "Ver dados de baja" |
| Todo el equipo, Dados de baja: none | "No hay pacientes dados de baja." |
| A therapist's own view, nobody assigned | "Aún no tienes pacientes a tu cargo." (or "No tienes pacientes dados de baja.") + "Ver los de todo el equipo" |
| Logged in, but the email has no active staff row | `/sin-acceso`: "Tu correo no tiene acceso a Bitácora. Pide a la clínica que te dé de alta." + "Cerrar sesión" |
| The database can't be reached | "No pudimos cargar la página." + "Intentar de nuevo" |
| Expired, reused or other-browser link | back on `/login`: "El enlace ya no es válido: caducó, ya se usó o se abrió en otro navegador. Pide uno nuevo y ábrelo en este mismo navegador." |

## Approaches

**Login**

1. **Supabase magic link, PKCE, session cookie through `@supabase/ssr` (picked).** It is what
   C-1, `app/(crm)/README.md` and the database already assume (`current_clinic_id()` reads the
   email from the login). No passwords to store.
2. Email and password. More to build (reset, rules), and the PRD asks for a magic link.
3. A code by WhatsApp. Coordinators have no WhatsApp in Bitácora (migration 0005), so it can't be
   the only way in.

**Which link format.** Supabase's default email sends a PKCE link: it only works in the browser
that asked for it, which fails when a phone's mail app opens links in its own browser. The
`token_hash` format works in any browser but needs the email template changed in the Supabase
dashboard. `/auth/confirm` accepts both, so login works today and gets better once the template
is changed (`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`; ask Iñigo).
For local testing without emails, `npm run login-link -- <email>` prints a `token_hash` link for
an active staff email (service role, laptop only, nothing sent).

**Who gets a link (picked: check first).** Before asking Supabase to send the email, server code
checks that the email belongs to an active staff row (service-role read of `therapists`, one
row, never sent to the browser). Unknown emails get the same message but no email. Reasons:
Supabase's free plan sends only a few auth emails per hour for the whole project, so a stranger
typing emails could block everyone's login; and it avoids creating Supabase Auth users for people
who will never see anything. The alternative (send to anyone, RLS shows them nothing) is simpler
but leaves both problems.
- The typed email must match a strict character set: `ilike` treats `*` (PostgREST), `%` and `_`
  as wildcards, so "*@clinica.mx" would otherwise pass the check.
- A Supabase rate limit (e.g. the same person pressing twice within a minute) shows "sent": only
  staff emails ever reach Supabase, so a different answer would reveal them. Every answer takes
  at least 1.2 s for the same reason (staff emails wait for Supabase).
- Not closed by code: anyone can call Supabase's public `/otp` endpoint directly and spend the
  email quota. Sign-ups need a confirmed email (`mailer_autoconfirm` is off), so that gives no
  access. A CAPTCHA or a custom email sender in the dashboard would close it (Iñigo).

**Patient list: filter in code or in the database (picked: in code).** The page loads the clinic's
patients once (RLS limits it to the clinic) and a pure function searches, filters and sorts.
- Search ignores accents and case ("lucia" finds "Lucía"); Postgres `ilike` doesn't.
- The practice-patient rule (`hiddenFrom`) is already code.
- The logic is testable in `npm run check`.
- A clinic has tens to a few hundred patients (the onboarding design plans for ~150), so loading
  them all is fine. Cap: 1,000 rows; above that, show a notice. Moving filtering to the database
  is a later change if a clinic ever outgrows it.

**Search and filters live in the address:** `/pacientes?q=ana&terapeuta=<id>&estado=baja`. A plain
form with GET: the back button works, a filtered view can be bookmarked or shared, and it works
before JavaScript loads. Values the code doesn't recognise are ignored (default view).

## Rules

- **Read as the logged-in user.** Pages use the anon key and the session cookie, so RLS limits
  staff to their clinic. Never `lib/db/server.ts` to render a page (`CLAUDE.md`). The only
  service-role use is the email check above, in the login server action.
- **Check the session where the data is read,** not only at the door: a `getStaff()` function
  (Next.js "data access layer") validates the login with Supabase and loads the staff row; every
  page and action calls it. `proxy.ts` only refreshes the cookie and sends logged-out visitors to
  `/login` (Next.js docs: proxy checks are optimistic, not the security boundary).
- **Who sees which patients:** everyone in the clinic sees every patient, filterable by therapist
  (PRD, "Clinic reviews the record": "see all patients, filterable by therapist").
- **Practice patients** follow the agents' rule (`hiddenFrom` in
  `lib/agents/therapist/onboarding-format.ts`): another therapist's practice patient is hidden;
  your own shows with the "Práctica" label. Coordinators don't own practice patients, so they see
  none. Other synthetic test patients (Lucía Prueba Uno, Laura Méndez Ruiz, …) are ordinary rows
  and show.
- **Active / discharged:** "Activos" (`status = 'active'`) by default; "Dados de baja" shows
  `status = 'discharged'` (`docs/handoff/marina.md` §6b, discharge design).
- **Therapist filter** lists active staff with `role = 'therapist'`, plus "Todos" and "Sin
  asignar". A patient whose therapist was deactivated still shows that therapist's name.
- **Writes nothing** to the clinical record or to patients. This PR's only write is Supabase's
  own login session.
- **The list shows no clinical content,** so the "confirmed only" rule doesn't apply yet; it
  applies from the patient page on.
- es-MX for everything a user sees, code and comments in English.

## Files

| File | What | Owner |
| --- | --- | --- |
| `app/(crm)/login/page.tsx`, `login/actions.ts` | login form, send-link action | Marina |
| `app/(crm)/auth/confirm/route.ts` | turns the link (either format) into the session cookie, then `/pacientes` | Marina |
| `app/(crm)/sin-acceso/page.tsx` | logged in but not staff | Marina |
| `app/(crm)/(staff)/pacientes/page.tsx` (+ small components; `error.tsx` one level up) | the list | Marina |
| `app/(crm)/(staff)/layout.tsx` | header for logged-in pages: clinic, name, Cerrar sesión | Marina |
| `app/(crm)/_lib/supabase.ts` | server Supabase client from the cookie (`server-only`) | Marina |
| `app/(crm)/_lib/staff.ts` | `getStaff()`: login + staff row, cached per request (`server-only`) | Marina |
| `app/(crm)/_lib/patient-list.ts` | pure: parse the address, search, filter, sort, practice rule, date format | Marina |
| `scripts/check-crm.mts` | checks for `patient-list.ts` | Marina |
| `scripts/login-link.ts` | local login link without an email (staff emails only) | Marina |
| `app/(crm)/README.md` | coordinators answer the "reception staff" question (0005) | Marina |
| `proxy.ts` (root) | refresh the cookie; skip `/api/*` (webhook, cron) and static files | **shared** |
| `app/page.tsx` | `/` sends to `/pacientes` | **shared** |
| `package.json` | add `check-crm.mts` to `npm run check`; `login-link` script | **shared** |

The shared files are a few lines each; the PR says so and asks Iñigo and Cherub to look.
`proxy.ts` must never touch `/api/whatsapp` or `/api/cron/*`.

## Testing

- **Test first:** `scripts/check-crm.mts` for the pure logic: accent-insensitive search, therapist
  and status filters, sort with missing last visits, practice-patient rule, unknown address values,
  dates in clinic time near midnight UTC.
- **On the laptop** (`npm run dev`, http://localhost:3000): log in with your own email; see the
  clinic's patients; search "lucia"; filter by Terapeuta Simulador; "Dados de baja" shows Mateo
  Ensayo Ruiz; Cerrar sesión; `/pacientes` logged out goes to `/login`; an email not on staff gets
  the same message and no email; phone width.
- **WhatsApp still works:** `npm run simulate -- --as "terapeuta simulador" "hola"` after adding
  `proxy.ts`, and the webhook URL answers as before.
- **Gate:** `npm run typecheck` (0 `error TS`), `npm run lint`, `npm run check`, then a fresh review
  of the branch before the PR.
- **After merging:** log in on https://clinic-assistant-v2.vercel.app. Vercel preview deployments
  can't test login: their addresses aren't in Supabase's redirect list, so the link would go to the
  live site.

## Known limits

- The link must be opened in the browser where it was requested (PKCE). The sent message says so.
- Supabase's free plan sends a few auth emails per hour for the whole project.
- No pagination below 1,000 patients.
- A staff member's first email is Supabase's *Confirm signup* email (the login account is created
  then), later ones the *Magic Link* email: a template change must cover both.
- Mail scanners that open links before the person does can use up a one-time link (then: "El
  enlace ya no es válido"). If it happens in the pilot, `/auth/confirm` can ask for a tap first.
- Searching filters the 1,000 loaded rows, so above the cap some patients can't be found.

## Not in this PR

Patient page and timeline (C-3, C-4), PDF (C-7), plan and pain (C-5, C-6), addenda (C-8), the
onboarding screens (Equipo, Importar pacientes, Pendientes: they build on this list), putting real
emails in `supabase/seed.sql` (Person 1's file).

Idea for later, from the pilot rehearsal: a ⚠️ mark on patients with a recent red flag. Not in the
PRD; would fit the Pendientes screen.

## Decisions noted for the PR

- **Order:** the handoff's (the most recent direction), see the top.
- **The email check before sending a link** uses the service-role key once, in the login server
  action: server only, never in a page or a client component, it answers yes or no and nothing
  reaches the browser. The PR says so for Iñigo to see.
- **Page addresses in Spanish** (`/login`, `/pacientes`, `?terapeuta=`, `?estado=baja`): staff see
  them in the browser's address bar.
