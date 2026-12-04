# CRM: Equipo, the staff screen (design)

Marina, 4 Dec 2026. Onboarding screen 1 of 3 from
`docs/superpowers/specs/2026-11-29-clinic-onboarding-design.md` (read it first: this doc settles
what it leaves open and how it is built). Builds on the login and patient list
(`2026-12-03-crm-login-patient-list-design.md`, PR #21). Nothing built yet; code starts once #21 is
merged and Marina (or a test admin) has `is_admin`.

## Why

Today a therapist exists only if Iñigo runs `npm run add-therapist`, and a coordinator only by
hand in SQL. A clinic's admin must be able to add, change and remove their own staff, so a clinic
can start without us. It is also the first CRM screen that writes.

Done when an admin can:
- add a therapist, who then writes *hola* on WhatsApp and gets the welcome tour with their own
  practice patient;
- add a coordinator, who can log in to the CRM;
- edit anyone's details;
- deactivate someone who leaves, passing their patients to another therapist in the same step;
- reactivate someone who comes back.

## Who sees it

- Only staff with `is_admin`. The header shows "Pacientes · Equipo" to them; others see only
  "Pacientes". A non-admin who opens `/equipo` gets "Esta página es solo para quien administra
  el equipo." + "Ir a Pacientes" (no dead end, no error).
- Every action checks again on the server (admin, same clinic); hiding the link is only
  convenience.

## What the user sees

**`/equipo`** (values illustrative)

```
Equipo                                                         [ + Agregar persona ]

Nombre                 Rol            Teléfono           Correo            Cédula    Pacientes activos
Ana Torres  Admin      Terapeuta      +52 55 0000 1201   ana@clinica.mx    1234567   12  →
Carla Ruiz  Admin · Tú Coordinación   —                  carla@clinica.mx  —         —
Luis Báez              Terapeuta      +52 55 0000 1202   luis@clinica.mx   —         0

Fuera del equipo (1) ▸
```

- Sorted by name; people who left are folded under "Fuera del equipo (N)".
- "Pacientes activos" excludes practice patients and links to `/pacientes?terapeuta=<id>`.
- Labels avoid gendered words: "Coordinación", "Terapeuta", "Fuera del equipo", "Persona".
- Phone width: one card per person (name, role, badges, phone, patients).
- Each row opens `/equipo/<id>`.

**`/equipo/nuevo` — Agregar persona**

| Field | Rule |
| --- | --- |
| Nombre completo* | first and last name (`validateTherapist`'s rule) |
| Rol* | Terapeuta (default) / Coordinación |
| Correo* | the CRM login; the same strict format as `/login`, stored lower case |
| Teléfono (WhatsApp)* | therapists only (the field hides for Coordinación); a valid Mexican mobile, stored `+521…` |
| Cédula profesional | therapists only, optional |
| Puede administrar el equipo | checkbox, off by default |

Refused with a message next to the field, nothing saved:
- the phone is anyone's (any clinic, staff or patient: the router tells who writes by phone):
  "Ese número ya es de *Luis Báez*. Un número es una sola persona.";
- the phone belongs to someone who left: "Ese número es de *Luis Báez* (fuera del equipo).
  Reactívalo en vez de agregarlo otra vez." with a link;
- the email is taken (any clinic, any case): "Ese correo ya es de *Luis Báez*.".

After saving, a "Listo" page says what happens next:
- Therapist: "Dile a *Ana* que guarde el número de Bitácora (+52 …) y le escriba *hola*. Ahí
  empieza su recorrido, con un paciente de práctica: *Demo Práctica AT*." The text comes with a
  "Copiar mensaje" button, ready to paste into the admin's own WhatsApp. While the clinic uses the
  Twilio Sandbox, it adds "Antes, manda *join <code>*" (`TWILIO_SANDBOX_JOIN`; the line disappears
  when it is unset).
- Coordinator: "*Carla* ya puede entrar en <site>/login con su correo."
- We send nothing ourselves: they haven't written to us yet (WhatsApp's 24 h rule).

**`/equipo/<id>` — Editar**

The same fields, filled in, plus:
- Changing a phone: "Su WhatsApp anterior deja de funcionar con Bitácora."
- Terapeuta → Coordinación: only without active patients (coordinators are never assigned
  patients), and it removes the phone (the database requires it): "Dejará de usar Bitácora por
  WhatsApp."
- Coordinación → Terapeuta: needs a phone.
- Changing your own email: "Tendrás que entrar otra vez con el correo nuevo." Saving logs you out.
- Removing admin: refused for the clinic's last admin.

**Desactivar** (on the same page, for someone in the team)

```
Desactivar a Ana Torres
Tiene 12 pacientes activos. Pásalos a: [ Luis Báez ▾ ]
Ana dejará de entrar al CRM y Bitácora ya no reconocerá su WhatsApp.
[ Desactivar y pasar 12 pacientes ]
```

- With active patients, choosing who receives them is required: the list offers active therapists
  other than this person.
- Their practice patient is discharged, not passed on ("Paciente de práctica").
- Refused for yourself and for the clinic's last admin.
- Afterwards: "Listo. Avísale a *Luis* que ahora tiene 12 pacientes más."

**Reactivar** (for someone fuera del equipo): one button; refused if their phone or email has
been given to someone else meanwhile (the message says to whom and suggests editing first).

## Approaches

**How the screen writes (picked: server actions with the service role, after an admin check).**
The database lets staff only read (`staff_read` policies). Every Equipo action:
1. calls `getStaff()` and refuses unless `is_admin`;
2. loads the target person by id *and* the admin's `clinic_id` (a tampered id from another clinic
   finds nothing);
3. validates the input again with the same pure function the form uses;
4. writes with `db()` (service role), limited to that clinic.
This is what the onboarding spec planned. The alternative, write policies in RLS, needs a
migration from Person 1 and per-column rules (an admin may change `role`, a normal user may not),
which is harder to get right than one server check. Pages still *read* as the logged-in user; the
service role only writes, in actions. `app/(crm)/README.md` will say so.

**New therapist's practice patient (picked: same as the script).** Reuse `createDemoPatient`
(`lib/agents/therapist/demo-patient.ts`), so a therapist added from the CRM gets exactly the
first contact Iñigo designed. If it fails, the person stays saved and the Listo page says
"No pudimos crear su paciente de práctica" (Iñigo can add it with `--demo-only`).

**Deactivating someone with patients (picked: reassign in the same step).** The onboarding spec
blocks it and points to Pendientes, which doesn't exist yet; blocking alone would leave the admin
stuck, and the spec's anti-goal is a deactivated therapist whose patients nobody watches. Order of
writes: pass the active non-practice patients to the chosen therapist, discharge the practice
patient (`discharge_patient`), set `active = false`, then count again and pass any patient that
arrived in between (a Flow A registration at the same moment). Each step is safe to repeat, so a
failure halfway can be retried with the same button. An atomic database function would be cleaner;
it's a possible later migration for Iñigo, not needed to start.

**"Last WhatsApp message" column (picked: leave out for now).** The useful question is "has the new
therapist written yet?", but `messages` is readable only with the service role, and reading it to
render a page would break the CRM rule. Ask Iñigo for a small `security definer` function (last
message time per staff member of the caller's clinic); add the column when it exists.

**Pages, not pop-ups.** `/equipo/nuevo` and `/equipo/<id>` work without JavaScript, the back button
works, and a link to a person can be shared between admins.

## Rules

- Server re-checks admin and clinic on every action; ids from the browser are never trusted.
- One number is one person across all clinics (staff and patients, `phoneVariants`); one email is
  one login across all clinics (`current_clinic_id()` picks one row per email).
- Emails stored lower case; phones through `normalizePhone`.
- A coordinator never has a phone, is never offered as a patient's therapist, never owns a practice
  patient.
- Nobody can remove the clinic's last admin or deactivate themselves.
- Nothing is deleted: people leave with `active = false` and their notes keep their name.
- No message is sent to anyone.
- es-MX, no gendered words; code and comments in English.

## Files

| File | What | Owner |
| --- | --- | --- |
| `app/(crm)/(staff)/equipo/page.tsx` (+ components) | the staff list | Marina |
| `app/(crm)/(staff)/equipo/nuevo/page.tsx`, `staff-form.tsx` | Agregar persona and the Listo page | Marina |
| `app/(crm)/(staff)/equipo/[id]/page.tsx` | Editar, Desactivar, Reactivar | Marina |
| `app/(crm)/(staff)/equipo/actions.ts` | the server actions (admin check, writes) | Marina |
| `app/(crm)/_lib/staff-logic.ts` | pure: validate input, rules (last admin, self, role change), labels, Listo text | Marina |
| `app/(crm)/_lib/staff.ts` | `clinicId` in the context, `requireAdmin()` | Marina |
| `app/(crm)/(staff)/layout.tsx` | "Pacientes · Equipo" for admins | Marina |
| `scripts/check-crm.mts` | checks for `staff-logic.ts` | Marina |
| `app/(crm)/README.md` | the service role now also writes in Equipo actions | Marina |
| `.env.example` | `TWILIO_SANDBOX_JOIN` (optional; today `scripts/add-therapist.ts` hard-codes the code) | **shared** |

The only shared change is that one line in `.env.example`. It imports Iñigo's
`createDemoPatient`, `demoName`, `hiddenFrom` and `lib/whatsapp/phone.ts` without changing them.

## Testing

- **Test first:** `scripts/check-crm.mts` for `staff-logic.ts`:
  - input rules per role (name, email format, phone, a coordinator without a phone);
  - last admin, self-deactivation, role-change rules;
  - who can receive patients;
  - the Listo text with and without the Sandbox line;
  - labels.
- **On the laptop** as a test admin, with synthetic people only ("Persona Prueba Equipo …",
  numbers +52 55 0000 98xx):
  - add a therapist, then `npm run simulate -- --as "+52 55 0000 9801" "hola"` gets the welcome
    and the practice patient;
  - add a coordinator and log in as them with `npm run login-link`;
  - edit a phone, then the simulator no longer recognises the old one;
  - deactivate with patients: they move, the practice patient is discharged, the person can't log
    in and the simulator treats their number as unknown;
  - reactivate;
  - duplicate phone and email messages;
  - a non-admin on `/equipo`;
  - phone width.
- **Gate:** typecheck (0 `error TS`), lint, check, build, a fresh review of the branch.

## Decided while building (4 Dec)

- **Email is optional for therapists** (required for coordinators and admins). The database allows it,
  and a therapist who only uses WhatsApp shouldn't be blocked from being added or edited.
- **Nobody removes their own admin**, and **the only admin can't change their own email** (a typo
  would leave nobody able to open Equipo). Both keep a clinic from locking itself out.
- **The Listo page stays reachable** from each person's page ("Ver el mensaje de bienvenida"), and
  it has an "Abrir en WhatsApp" button (wa.me with the text ready) next to "Copiar mensaje".
- **Duplicate messages never name another clinic's people** ("ya está registrado en Bitácora con
  otra persona"). They do reveal that a number or email exists somewhere in Bitácora; that is the
  point of the check.
- **Patients are counted for everyone.** Patients left on someone out of the team (a deactivation
  that failed halfway) or on a coordinator (a WhatsApp registration racing a role change) are
  flagged in the list ("Aún tiene N pacientes activos") and the person's page offers "Pasar
  pacientes".
- Saving someone as Coordinación discharges any practice patient they still have, on every save, so
  a save after a failure finishes the job. Reactivating someone doesn't make a new practice patient
  (their phone already wrote, so no welcome tour either).

## Known limits

- No history of who changed what (only `created_at`). Fine for a pilot clinic with one or two
  admins.
- Deactivation is several writes, not one transaction (see Approaches); safe to retry.
- The "last admin" rule is checked in the server, not the database: two admins removing each
  other at the same second could both succeed. A database guard (a trigger refusing zero active
  admins per clinic) is a possible migration for Iñigo.
- Nothing in the database stops an active patient being assigned to an inactive therapist or a
  coordinator (a voice note already being processed when someone is deactivated). The list flags
  it; a trigger would prevent it.
- Staff and patient phones are unique per table, not across them: an admin and a WhatsApp
  registration saving the same number at the same second could both succeed.
- An admin can't move *some* of a person's patients to one therapist and the rest to another:
  that's Pendientes (screen 3), with bulk reassignment.

## Not in this PR

Importar pacientes, Pendientes, the "last WhatsApp message" column, an atomic deactivation
function.

## For Iñigo

- Make Marina (or a test admin) `is_admin`, so this can be tested.
- Is `clinics.whatsapp_number` filled for Clínica Bosques? The Listo text shows it (fallback:
  `TWILIO_WHATSAPP_FROM`). And the Sandbox join code for `TWILIO_SANDBOX_JOIN`?
- Later: a `security definer` function for "last message per staff member", for the column.
- Later, optional: triggers for the three races in Known limits (zero admins, patients on an
  inactive therapist or coordinator, one number on a staff row and a patient).
- OK that Equipo actions write with the service role after the admin check (the onboarding spec's
  plan)?
