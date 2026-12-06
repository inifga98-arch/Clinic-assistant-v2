# CRM plan panel and pain chart (C-5, C-6)

Status: design, 5 Dec 2026. Owner: Person 2 (CRM). Builds on the patient page
(`2026-12-05-crm-patient-page-design.md`). Spec: `docs/prd.md` C-5 ("current plan panel with
adherence this week, e.g. 4/5 days") and C-6 ("pain trend chart, NPRS over time, sessions and
patient logs"); `docs/handoff/marina.md` §4.

## What and why

A therapist opening a patient wants, at a glance: what the patient is supposed to do at home, did
they do it, and is the pain going down. Today that takes reading the whole timeline. Two panels at
the top of the patient page, under the header, answer it.

## Plan en casa (C-5)

```
Plan en casa · desde 20 nov 2026
  🏋️ Sentadilla en pared 3×10, diario
  🏋️ Puente de glúteo 3×12, 3×/semana · lun, mié, vie
  🚶 Correr 20 min, 3×/semana
Esta semana: hizo sus ejercicios 3 de 4 días      (3 completos · 1 sin respuesta)
Semana pasada: 5 de 7 días                         (4 completos · 1 parcial · 2 sin respuesta)
▸ Planes anteriores (2)        20 nov – 3 dic 2026 · lines…
```

- Lines come from `describePlanItem` (lib/agents/therapist/note-draft.ts), the same words the
  patient sees on WhatsApp, in `position` order, with the days when the plan names them.
- Adherence reuses `exerciseSummary` (lib/agents/therapist/prep-logic.ts) to classify each day
  (completo, parcial, sin hacer, sin respuesta), as the prep brief and handoff do. A day counts
  only when at least one of the active plan's exercises is due that weekday, read as the daily
  check-in reads it (`days_of_week` null = every day, an empty list = never). The prep brief and
  handoff count every calendar day, so for a "lun, mié, vie" plan they can show more "sin
  respuesta" days than the CRM; raised with Person 1 (their files). Weeks start Monday (clinic
  time zone). This week runs to yesterday, plus today once the patient has logged it (today's
  check-in is usually still to come); last week is Monday to Sunday. Both start at the plan's
  first day, which counts only if the new plan was logged that day (the check-in may have logged
  the old plan's items before the session).
- Earlier plans (superseded, or ended at discharge) sit in a collapsed list with their dates.
- Empty states: no plan → "Sin plan en casa. El terapeuta lo deja al confirmar una nota por
  WhatsApp."; a plan without exercises → no adherence line; no due days yet this week → "Esta
  semana: todavía no hay días que contar" (last week still shows on a Monday).

## Dolor (C-6)

Approaches: a chart library (recharts etc., a new dependency in the shared package.json, client
JavaScript) or **an SVG drawn on the server (picked)**: two series and a fixed 0–10 scale need no
library; it renders without JavaScript, prints, and stays inside the CRM folder.

- One axis, NPRS 0–10, time on x from the first to the last point (at least a week).
- Two series, two shapes (so color is never alone): **Sesión** (pain the therapist recorded,
  `sessions.pain_nprs`, confirmed): blue line with round markers. **Registro del paciente**
  (the highest pain the patient reported that day in exercise or activity logs): orange square
  markers, no line. A red-flag report's pain is left out: safety.ts guesses it from the
  message text, and guessed numbers never reach the record. On a session's day the square sits
  6px to the right so both markers show. Palette checked with the dataviz validator: CVD ΔE 26.6, normal ΔE 35.2;
  the orange is under 3:1 contrast, so a table view is required ("Ver datos").
- Legend above the plot, recessive 1px gridlines at 0, 5, 10, up to five date ticks. Each
  marker has a native tooltip (`<title>`: "4/10 · 13 nov 2026 · registro del paciente").
- A one-line summary for screen readers and a quick read: "En sesión: de 6/10 (2 oct) a 3/10
  (20 nov). Último registro del paciente: 2/10 (5 dic)."
- Empty state: "Aún no hay datos de dolor. Aparecen con las notas confirmadas y los registros del
  paciente."

## Pure logic (app/(crm)/_lib/patient-trends.ts, checked in scripts/check-crm.mts)

`planView(plans, today, exerciseLogs)` → current plan lines, adherence texts, earlier plans.
`painSeries(...)` → points per series; `painChart(series, size)` → ticks, paths, markers, summary.

## Not in this PR

Changing the plan from the CRM, adherence per exercise, chart zoom or ranges, C-8.
