# CRM: Pendientes, what each patient is missing (design)

Marina, 5 Dec 2026. Onboarding screen 3 of 3 from
`docs/superpowers/specs/2026-11-29-clinic-onboarding-design.md` ("3. Pendientes" and "Answers to the
builder check" there are the source; this doc settles what they leave open). Builds on the patient
list (C-2), Equipo and Importar pacientes.

## Why

After an import the clinic has 150 patients nobody has heard from. The coordinator needs one place
to see the clinic converge (imported → welcomed → consented → first evaluation → notes), who is
stuck where, and to fix the two things the CRM can fix: who the patient's therapist is, and sending
the welcome. Done when an admin can see, for every active patient, which of the five items is
missing, filter by one, and reassign or welcome a selection in one step.

## Who sees it

Admins only (`is_admin`), like Equipo. The staff nav becomes "Pacientes · Pendientes · Equipo" for
admins. A non-admin who opens it gets Equipo's "Esta página es solo para quien administra el
equipo." + "Ir a Pacientes". Every action checks `requireAdmin()` again on the server.

## What the user sees (`/pacientes/pendientes`)

```
Pendientes
Lo que le falta a cada paciente activo para usar Bitácora.

[Buscar por nombre o teléfono]  [Todo el equipo ▾]  [Buscar]

Ver:  Todos · Sin terapeuta 3 · Sin teléfono 0 · Sin aviso de privacidad 120 · Sin valoración 140 · Sin nota 145
      (each is a link that filters to it; the current one is marked; "Todos" clears it)

142 con pendientes de 150 activos                                          Ver todos los activos
[☐ Seleccionar los 142]
☐  Nombre            Terapeuta    Teléfono   Aviso   Valoración   Nota
☐  Lucía Prueba      Ana Torres   ✓          —       —            —
☐  Pedro Sintético   Sin asignar  ✓          ✓       —            —
```

- ✓ / — always with text for screen readers ("Sí" / "Falta"); on phones each patient is a card
  with "Falta: aviso, valoración, nota".
- Default: active patients with at least one item missing; "Ver todos los activos" shows everyone
  (complete ones get "✓ Completo"). Name links to the patient page.
- Sort: missing most first, then last visit newest first, then name.
- With an item filter the count names it: "120 sin aviso de privacidad de 150 activos".
- Touch targets are 44 px (checkboxes sit in a 44 px label; chips are 44 px tall on phones).
- Empty states: no active patients → "Aún no hay pacientes activos." + Importar pacientes;
  nothing missing → "✅ Ningún paciente tiene pendientes." ; a filter with no match → clear link.

## The five items (exact definitions)

| Column | Done when |
| --- | --- |
| Terapeuta | `assigned_therapist_id` is an active therapist (a person out of the team or a coordinator counts as missing) |
| Teléfono | `phone` set |
| Aviso | `consent_at` set (privacy notice accepted) |
| Valoración | an `initial_evaluations` row with `status = 'confirmed'` |
| Nota | a `sessions` row with `status = 'confirmed'` |

Only `status = 'active'` patients, never practice patients (`DEMO_REASON`: they are each
therapist's own demo and are never reassigned or welcomed).

One read as the logged-in user (RLS: their clinic):
`patients.select("…, consent_at, sessions(count), initial_evaluations(count)")` with
`sessions.status = confirmed` and `initial_evaluations.status = confirmed` on the embedded rows, so
counts only include confirmed rows and no clinical content is read (checked against the database: a
patient with only a draft note counts 0). Practice patients are left out in the query. Above 1,000
rows the page keeps the ones it is for: patients with no visit yet (just imported) first, then the
most recent visits, with a notice.

## Bulk actions (on the selected rows; a bar sticks to the bottom while any are selected)

**Reasignar a…** (active therapists only, by name) → button "Pasar 8 pacientes a Ana Torres".
- The form sends each selected patient with the therapist the page showed for it. The server
  (service role, after `requireAdmin`) updates only rows of the admin's clinic that are still
  active, not practice, and still assigned to that therapist (compare-and-set, as Flow F and
  Equipo do), grouped by expected therapist. Rows already with the receiver are left alone.
- Result: "✅ 8 pacientes pasaron a Ana Torres." plus, when it applies, "1 ya era de Ana Torres." and
  "2 ya habían cambiado de terapeuta: revisa la lista." The list reloads and the selection clears.
  If nothing could move (every row changed meanwhile) it is shown in amber and the selection stays,
  now with each row's current therapist, to try again. All already with the receiver: "✅ Los 2 ya
  eran de Ana Torres."
- The result appears above the list in an always-present `role="status"` region, and focus moves
  there (the bar the button was in closes).
- No WhatsApp message to anyone (the 24 h window; Equipo's hand-over doesn't message either). The
  new therapist sees the patients in their WhatsApp pickers from their next message.
- Writes `patients.assigned_therapist_id` only. Up to 1,000 per click (the page's cap).

**Enviar bienvenida** (only for selected patients without the privacy notice and with a phone).
- Disabled with "Falta aprobar la plantilla de bienvenida." while `TWILIO_TEMPLATE_WELCOME` is
  unset (it is today).
- Otherwise a confirm step: "Se enviará la bienvenida de la clínica (con el aviso de privacidad) a
  12 pacientes por WhatsApp. Cada uno decide si acepta." [Sí, enviar] [Cancelar]. Up to 50 per
  click, 5 Twilio calls at a time; the page sets `maxDuration = 60`.
- Never twice in a row: a patient whose phone was sent this template in the last 30 days (outbound
  `messages` log "[template <sid>] …") is skipped as "ya la recibió". This covers someone who said
  no (they keep `consent_at` empty) and a retry after a lost answer.
- The server calls Cherub's `sendWelcomeTemplate(patientId)` (only ever the approved template) for
  each patient it re-checks (same clinic, active, not practice, no consent, not welcomed recently). Result counts by
  outcome: "✅ Enviada a 11. 1 ya había aceptado." Twilio errors count as "No se pudo enviar a 1:
  intenta más tarde." and the rest go on.

## Pure logic (`app/(crm)/_lib/pending-logic.ts`, checked in `scripts/check-crm.mts`)

`pendingParams(raw, activeTherapistIds)`, `pendingHref(params)`, `missingItems(patient, staffById)`,
`buildPendingView({patients, staff, params, truncated})` (rows, counts per item, count line, empty
state), `parseSelection(raw)`, `reassignPlan(selection, receiverId, therapistIds)` (groups,
already-with-receiver, invalid), `reassignText(...)`, `reassignButton`, `recentlyWelcomed(sent, sid)`,
`welcomeSummary(outcomes)`, `welcomeButton`.

## Approaches considered

- **Its own page under Pacientes (picked).** The list stays simple for therapists on phones; the
  coordinator's work screen gets columns and selection. Reuses the list's search and filter.
- A "Pendientes" tab inside `/pacientes`. Mixes checkboxes and five extra columns into the
  everyday list, and the list's code is already the busiest in the CRM.
- Per-patient "what's missing" on the patient page only. No bulk view, which is the point.

## Not in this PR

Showing on the page who was already welcomed (it would need the service role to render; the action
checks it instead), reminding therapists about missing evaluations, exporting the list.

## Tell Iñigo and Cherub

- Reassignment writes `patients.assigned_therapist_id` from the CRM with the Flow F
  compare-and-set rule.
- "Enviar bienvenida" calls `sendWelcomeTemplate` from a server action; until
  `TWILIO_TEMPLATE_WELCOME` is set in Vercel the button stays disabled.
