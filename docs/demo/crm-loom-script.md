# Loom demo script: the Bitácora CRM (Marina, ~4 min)

For the appendix link. Record on the deployed site (or `npm run dev`), logged in as yourself.
Synthetic data only, which is all the shared database has. Nothing below writes to the record
except where marked; for those steps, stop at the review step.

## Before you record

- Open loom.com (or the Loom Chrome extension), choose "Screen + Camera" or "Screen only", and
  record one Chrome tab. Window around 1280 px wide; zoom 110% so text reads on video.
- Tabs ready: `/pacientes`, Laura Méndez Ruiz's page, `/pacientes/pendientes`, `/equipo`.
- Optional: press "Preparar resumen de traspaso" once before recording, so you know it takes
  ~15 s (talk over it).
- Have your phone ready for one shot of the same patient on mobile (or use Chrome's device toolbar).

## Script

**0:00 What it is (15 s)**
"Bitácora records each physio session from a WhatsApp voice note. This is the clinic's side: a
searchable record they can hand over and print. Everything here is the confirmed record only:
nothing a therapist hasn't approved shows up."

**0:15 Patient list (30 s)** `/pacientes`
- Type "laura" in search, then clear it. Change "Terapeuta" to show a colleague's patients and
  "Sin asignar".
- Click the "Dados de baja" tab: discharged patients, with date and reason.
- "A therapist starts on their own patients; reception sees everyone."

**0:45 Patient page (75 s)** open Laura Méndez Ruiz
- Header: diagnosis, referring doctor, therapist, status.
- Plan panel: "this week she did 2 of 7 days", per exercise.
- Pain chart: sessions and the patient's own logs on one line; "Ver datos" shows the table.
- Timeline: confirmed notes, expand a SOAP note; patient logs in between; the addendum under the
  20 nov note.
- "＋ Agregar adenda" → type a sentence → "Revisar" → show "Una vez agregada no se puede editar
  ni borrar." → **press "Corregir", then "Cancelar". Don't save** (addenda are permanent).

**2:00 Ask about the patient (30 s)** same page, "💬 Pregunta sobre este paciente"
- Ask "¿Cómo ha evolucionado el dolor de rodilla?" → each statement cites its source.
- Ask "¿Qué medicamentos toma?" → "No lo encuentro en el expediente." "It never invents."

**2:30 Handoff page (30 s)** "🔄 Traspaso" → "Preparar resumen de traspaso"
- While it loads: "For a colleague who sees her for the first time."
- Scroll the three cards: evolution with sources, plan and adherence, precautions; the open
  questions are labelled as the AI's suggestion.

**3:00 PDF (20 s)** back → "🖨️ Imprimir / PDF"
- Pick "Último mes"; show the cédula and signature line on each note; Ctrl+P → "Guardar como PDF"
  (cancel the dialog).

**3:20 Clinic onboarding (40 s)** (admins)
- `/equipo`: the team, active patients per person; open someone → the message to send them.
- "Importar pacientes": download the template; "a coordinator uploads the clinic's Excel, sees a
  preview with errors flagged, and nothing is saved until they confirm." **Don't press
  "Importar".**
- `/pacientes/pendientes`: "what each patient is missing to use Bitácora": click "Sin aviso de
  privacidad"; select two patients → the bar shows "Pasar 2 pacientes a…" and "Enviar bienvenida"
  (disabled until WhatsApp approves the template). **Don't press "Pasar".**

**4:00 Close (10 s)**
"Mobile-first, read-only except addenda, and everything comes from the confirmed record." (Show
the patient page on the phone for two seconds.)

## After recording

Trim the start and end in Loom, set the link to "Anyone with the link can view", copy it, and
send it to the teammate collecting the appendix links.
