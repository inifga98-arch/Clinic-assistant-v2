# CRM: patient page and timeline (C-3, C-4) — design

Marina, 5 Dec 2026. PRD C-3 (header) and C-4 (timeline); what the agents write is in
`docs/handoff/marina.md` (read it first). C-5 plan panel, C-6 pain chart, C-7 PDF and C-8 addenda
build on this page later.

## Why

The list (C-2) has no page to open. A therapist preparing a session, or a coordinator answering a
call, needs one place with who the patient is, the initial evaluation, and everything recorded
since: the therapist's confirmed notes and the patient's own logs, newest first.

Done when, from the list, staff open a patient and see the header, the newest confirmed initial
evaluation, and a timeline of confirmed notes (with any addenda) and patient logs, on a phone too.

## What the user sees

`/pacientes/<id>` (from a link on each row of the list):

```
← Pacientes
Ana López                                   [Activo | Baja el 3 dic 2026: Cumplió objetivos] [Práctica]
Lumbalgia mecánica                           (diagnosis, else "Motivo: …")
Terapeuta: Luis Báez · WhatsApp: +52 55 1234 5678 · Correo: …
Nacimiento: 12/03/1985 (41 años) · Sexo: Femenino · Médico que refiere: …
Primera visita: 1 oct 2026 · Última visita: 28 nov 2026
Contacto de emergencia: … · Recordatorios: diario a las 8:00 / no activados / aviso de privacidad pendiente

Valoración inicial (newest confirmed)       Miembro inferior · 2 oct 2026 · Luis Báez · Foto (2 hojas)
  Diagnóstico: …  (always visible)
  [Ver valoración completa] → the paper form's sections, same labels as WhatsApp

Historial (newest first)
  28 nov 2026, 10:30 · Nota de sesión · Luis Báez · Dolor 4/10      [details: S, O, A, P, Falta, Adenda]
  27 nov 2026 · Ejercicios: 2 de 3 hechos · dolor 3/10 · "me costó la sentadilla"
  26 nov 2026, 19:05 · Actividad: caminar 30 min · dolor 5/10 en rodilla ⚠️ Señal de alarma
```

- The newest note opens by default; the others are collapsed (`<details>`), so a long history stays
  scannable. Notes show "Falta: …" for gaps, and addenda under the note with date and author.
- Exercise logs are grouped per day (one row per day, items listed inside); activity logs are one
  row each, a red flag marked "⚠️ Señal de alarma".
- Empty states: "Sin valoración inicial. El terapeuta puede agregarla desde WhatsApp (🩺)." and
  "Aún no hay notas ni registros. Las notas confirmadas por WhatsApp aparecen aquí."
- "Niega" is shown as written; empty fields are left out (never "Niega" for empty).
- A patient of another clinic, a bad id or a missing one: "No encontramos a este paciente." with
  "Ir a Pacientes" (no error page, no hint whether it exists elsewhere).

## Rules

- Read as the logged-in user (`crmClient()`): RLS limits every table to the clinic. No service role.
- Clinical rows only with `status = 'confirmed'` (sessions, initial evaluations); drafts and
  `draft` / `source_transcript` columns are never selected.
- Dates and times in clinic time (`America/Mexico_City`).
- Read only: nothing on this page writes.

## Approaches

**Timeline building (picked: pure function over the rows).** The page reads sessions, addenda,
exercise logs (with the plan item name) and activity logs, and `buildTimeline` in
`_lib/patient-page.ts` merges and sorts them; checked by `scripts/check-crm.mts`. *Alternative: a
database view;* a migration for Iñigo for no gain at this size.

**Evaluation layout (picked: CRM sections mirroring the WhatsApp review).** `formatEvaluationReview`
returns chat text with options and markup, so the page gets `evaluationSections(e)` with the same
section names, labels and order (Ficha → … → Plan de tratamiento). *Alternative: render the chat
text;* keeps WhatsApp markup and calls to action that make no sense on a page.

**Volume (picked: everything, with a cap).** Notes are few per patient; logs can be daily. Reads cap
at 999 rows per table (one more is asked for, and Supabase returns at most 1,000), newest first, with a notice if reached; exercise logs are cut at a whole day. Addenda are read with an inner join on confirmed notes. Questions and reports the patient agent logs in `activity_logs` show as 💬/⚠️ with their own name, not as "Actividad". Another therapist's practice patient is not found, as in the list.

## Files

| File | What |
| --- | --- |
| `app/(crm)/_lib/patient-page.ts` | pure: header lines, evaluation sections, timeline |
| `app/(crm)/(staff)/pacientes/[id]/page.tsx` (+ components) | the page |
| `app/(crm)/(staff)/pacientes/patient-rows.tsx` | name links to the page |
| `scripts/check-crm.mts` | checks |

No shared files, no migration.

## Testing

- Test first in `check-crm.mts`: header lines (diagnosis vs motivo, age, discharged, reminders),
  evaluation sections (order, Niega kept, empty left out, unreadable), timeline (merge order, notes
  only confirmed, exercise logs per day, red flags, addenda under their note, clinic time zone).
- Laptop: the demo patient Ana López and test patients with notes and evaluations; another
  clinic's id; phone width. Gate and a fresh review.

## Not in this PR

C-5 plan panel, C-6 pain chart, C-7 PDF, C-8 adding addenda, C-9/C-10.
