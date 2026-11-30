# Pilot rehearsal: one patient, start to finish (29 Nov 2026)

One synthetic patient, **Mateo Ensayo Ruiz** (+52 1 55 0000 9150, right-shoulder tendinopathy), taken
through the whole product in the simulator against the production database, as Terapeuta
Simulador, then Terapeuta Simulador 2. Everything ran on the code live at `c60706f`.

**Verdict: the journey works end to end, but not yet for a real patient.** Every step ran and
saved correctly. There are three blockers before a real patient: the WhatsApp sender and
templates, the patient never hearing about their plan, and two ways the AI can still state
something the record doesn't say.

## The journey

| # | Step | Who | Result |
| --- | --- | --- | --- |
| 1 | Register Mateo by text | therapist | ✅ card, saved, welcome sent |
| 2 | Evaluation from a form photo that belonged to another patient | therapist | ✅ warned "El formato es de Laura Méndez Ruiz"; discarded |
| 3 | Evaluation by dictation | therapist | ⚠️ saved, but the first read came back garbled (finding 4) |
| 4 | Welcome: consent, reminders, "8 de la noche" | patient | ✅ |
| 5 | Session note with a 3-exercise home plan | therapist | ✅ (minor wording, finding 12) |
| 6 | "Hice mis ejercicios" → pain and comment | patient | ✅ saved |
| 7 | "Salí a nadar 30 minutos… 4 de 10 desde el minuto 15" | patient | ✅ parsed exactly |
| 8 | Red flag: fall, can't lift the arm, hand numb | patient | ✅ alert reached the therapist; ⚠️ numbness not detected (finding 6) |
| 9 | Reminders | system | ⏭️ not run (finding 11) |
| 10 | Prep brief | therapist | ⚠️ stray "P…." line; one invented phrase (findings 5, 7) |
| 11 | Question about the fall | therapist | ⚠️ one false statement, one advice as fact (finding 7) |
| 12 | Handoff to Simulador 2, take him | therapist 2 | ✅; ⚠️ "Ahora **la** atiende" for a man (finding 8) |
| 13 | Dar de baja, "Dejó de venir", tell him | therapist 2 | ✅ neutral goodbye sent; no warning about today's alert (finding 9) |
| 14 | Mateo writes after the baja | patient | ⚠️ still offered "Mis ejercicios de hoy" (finding 10) |

## Findings, by priority

### Blockers for a real patient

1. **WhatsApp sender and templates (Cherub, Iñigo).** The welcome tells the therapist "solo le
   llega si antes mandó *join east-people*": we're on the Twilio sandbox. Real patients need:
   - the registered sender;
   - the welcome and reminder templates;
   - the generic therapist-notice template, without which a red-flag alert outside the therapist's 24 h window is lost.
2. **The patient never hears about their plan (Iñigo + Cherub).** When the note is confirmed, the
   therapist reads "Su próximo recordatorio es mañana a las 8:00 pm", but Mateo gets nothing. He
   learns his exercises only from the next reminder, a day later, and only if reminders are on.
   Proposal: on confirm, send the patient "Tu plan en casa:" with the exercises. This is
   business-initiated, so it needs a template outside the 24 h window. Most patients just left the
   clinic, so they're usually inside it.
3. **The AI can still state things the record doesn't say (Iñigo).** The guards check numbers,
   dates and some advice words, not claims without numbers. Seen today:
   - Ask: "No había pérdida de fuerza ni sensibilidad antes del accidente". This is false: the
     note says supraespinoso 4/5.
   - Ask: "Recomienda revisar fuerza, movilidad…" shown as a record fact. The advice filter
     knows "se recomienda" but not "recomienda".
   - Prep: "Plan: fortalecer y liberar". Those words are nowhere in the note.
   - Handoff precautions: "Evitar nadar hasta nueva valoración" is advice with a record source.

   Fix direction: tighten the prompts (only facts written in the cited entry, no negatives
   unless written), widen the advice filter, and treat "precauciones" as opinion, under 💡,
   unless quoted.

### Bugs (Iñigo unless noted)

4. **Garbled extraction, intermittent.** The dictated evaluation came back with control
   characters instead of accented letters and "°": "flexin", "D 140⏎do", "tendinopata".
   - Three re-runs of the same text were clean, so it's a rare model glitch.
   - A correction fixed the values but not the movement names. A second correction aimed at the
     names fixed them.
   - A therapist in a hurry could confirm the garbled text into a locked record.
   - Fix: reject or retry any AI output with control characters, in every extraction.
5. **Stray "P…." line in the prep brief and broken precautions in the handoff.** The patient side
   now saves the alert comment on two lines (summary, then «Paciente: …»). The brief clips the
   first 100 characters without joining the lines. Fix: collapse whitespace when showing logs.
6. **Numbness not detected as a red flag (Cherub).** "Se me durmió la mano" is numbness, a P-6
   sign, but only "caída" was detected. The patient still got the right advice because the fall
   triggered it. Add "se me durmió / dormida / hormigueo / adormecimiento".
7. See finding 3.
8. **Gendered wording in the handoff question.** "Ahora **la** atiende Terapeuta Simulador" for
   Mateo. Fix: "Ahora está con Terapeuta Simulador."

### Product gaps

9. **Baja with an open alert.** Simulador 2 discharged Mateo a few minutes after he reported a fall
   and a numb hand, and nothing warned them. Proposal: the baja card shows "⚠️ Alerta del 29 nov:
   …" and asks again.
10. **A discharged patient is still offered logging (Cherub).** After the baja, "hola" shows "Mis
    ejercicios de hoy / Una actividad", and "hice mis ejercicios" says "Hoy no tienes ejercicios".
    The goodbye says "escríbenos aquí" to restart, but nothing forwards that to the clinic (P-7).
    Proposal: for a discharged patient, the patient agent forwards the message to their last
    therapist ("Mateo quiere retomar").
11. **Reminders can't be rehearsed safely.** `npm run reminders -- --dry` still schedules and marks
    reminders for every patient in the shared database. Proposal (Cherub): a `--phone` filter, so
    one patient's reminder can be tested.
12. Small:
    - The note's S line repeats "dificultad para dormir del lado derecho".
    - "2 minutos" became "120 s".
    - Discarding an evaluation ends with no next step.
    - The evaluation review takes three long messages.

## Who does what

| Owner | Items |
| --- | --- |
| Iñigo (therapist agent) | 3, 4, 5, 8, 9, plan message on confirm (2, with Cherub's template) |
| Cherub (patient agent) | 1 (templates, sender), 6, 10, 11 |
| Marina (CRM) | nothing new; the "Pendientes" screen would have shown Mateo's alert and discharge |

## Data left behind

Mateo Ensayo Ruiz stays in the database as rehearsal data:
- discharged, with a confirmed evaluation, one confirmed note and an ended plan;
- his logs, including a red flag;
- assigned to Terapeuta Simulador 2.

He's a synthetic test number (`+5215500009150`), so it's safe to keep for demos, or to reactivate with *Nuevo paciente*.
