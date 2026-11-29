# Flow F: patient handoff (design)

Approved by Iñigo on 29 Nov 2026 (approach B, "B, go ahead"; design "Approved!"). PRD: Flow F, T-11 (P1). Builds on
"ask about a patient" (`2026-11-26-ask-patient-design.md`), whose record loader and guards it reuses.

## Why

When a therapist is overbooked and a patient moves, the new therapist today has to find the old
one and ask. Flow F replaces that ~20-minute hallway catch-up with a ~3-minute read on WhatsApp,
and lets the new therapist take the patient. A handoff happens once per patient, so completeness
beats brevity: the brief is several messages, not one.

## Goals, non-goals, anti-goals

- Goals: pick any active patient of the clinic; get the full onboarding (diagnosis and referral,
  session timeline, what has worked, current plan, adherence pattern, precautions, open
  questions); optionally become the assigned therapist; then ask questions about the record.
- Non-goals: the CRM page (C-9, Marina); handing off many patients at once; the previous therapist
  approving the move; changing reminders (they don't depend on the therapist).
- Anti-goals: any fact in the brief that isn't in the record; an opinion that reads as a record
  fact; a reassignment the therapist didn't confirm; a brief that loses its last section to
  WhatsApp's 1,600-character limit.

## Approaches

- A. One tight message, 💬 for depth. Short, but "fuller" ends up thin.
- **B. Two or three messages by section (picked).** Complete; a handoff is read once, carefully.
- C. A summary plus a "ver más" button. An extra tap for the part that matters most.

## What the therapist sees

Menu → `🔄 Traspaso de paciente`:

```
🔄 ¿Qué paciente recibes? Escribe o di el nombre.
```

The name is searched across the whole clinic's active patients (the patient is usually someone
else's, so the "your recent patients" list doesn't apply). Same matching as Flow E: one hit opens
the brief, several get "¿Cuál de ellos?" with a numbered list, none gets "No encontré…". A voice
note is transcribed (20 s, no retry). Photos are deleted and reported, as in Flow E.

Then three messages (each ≤ 1,600 characters; code clips each at 1,400 between sentences):

```
🔄 *Traspaso · Laura Méndez Ruiz*
Dx: condromalacia rotuliana derecha · Médico: Dr. Ruiz · 34 años
A cargo de: Terapeuta Simulador · 6 sesiones (3 nov – 20 nov) · última: 20 nov

📖 *Evolución:*
• Inició con dolor 6/10 y flexión 95°. (valoración 3 nov)
• La flexión llegó a 115°. (nota 20 nov)
✅ *Lo que ha funcionado:*
• Terapia manual y fortalecimiento de cuádriceps redujeron el dolor a 3/10. (nota 20 nov)
```

```
📋 *Plan actual (desde 20 nov):*
1. Sentadilla en pared 3×10, diario
2. Elevación de pierna recta 3×12, diario
3. Correr, 3×/semana

📊 *Cumplimiento:*
• semana del 16 nov: 3 de 4 días · semana del 23 nov: 4 de 6 días
• Lo que más se salta: Sentadilla en pared (2 veces) · «sentadilla en pared me costó mucho»
🏃 *Actividad:* correr 25 min, dolor 5/10 en frente de la rodilla desde el minuto 20 (28 nov)
```

```
⚠️ *Precauciones:*
• ⚠️ 28 nov: correr 10 min, dolor 8/10 en rodilla — alerta
• Evitar impacto hasta recuperar fuerza. (valoración 3 nov)

💡 *Preguntas abiertas (sugerencia de la IA, no es del expediente):*
• ¿Tolera ya correr más de 20 minutos sin dolor?
• ¿Revaloró la fuerza de cuádriceps desde el 20 nov?
```

Then, if the patient isn't already theirs:

```
¿Quieres que *Laura Méndez Ruiz* quede a tu cargo? Ahora la atiende Terapeuta Simulador.
1. ✅ Sí, a mi cargo
2. 👀 No, solo consultar
```

Yes → "Listo, *Laura Méndez Ruiz* ahora está a tu cargo. Le envié un aviso a Terapeuta Simulador." and the
previous therapist gets: "🔄 *Laura Méndez Ruiz* pasó a cargo de <nombre>." If that message can't be
sent (outside their 24 h WhatsApp window, same limit as the T-12 alert), the new therapist is told
"No pude avisarle a <nombre>; coméntaselo." The patient's red-flag alerts now go to the new
therapist. If the patient had no therapist, the question says "Ahora no tiene terapeuta asignado"
and nobody is notified. If it's already theirs, the question is skipped.

Either way it ends with the next step, which reuses the ask conversation:

```
¿Algo más con *Laura Méndez Ruiz*?
1. 💬 Preguntar sobre su historial
2. 📝 Nota de esta sesión
3. 🔄 Otro traspaso
4. 🏠 Menú principal
5. ✅ Es todo
```

As after the prep brief, a question typed or spoken here starts the 💬 conversation directly.
Iñigo (approval): follow-up questions must be available as soon as the overview is given, as in
Flow E. So a question typed or spoken while the reassign question is open also starts the 💬
conversation (the patient stays with their current therapist; nothing is written), answering it
right away. Inside the conversation, "📝 Nota de esta sesión" and "🏠 Menú" work as after the prep brief.

## How it works

- **Facts by code:** the header (diagnosis or reason, doctor, age from DOB, assigned therapist's
  name, count and date range of confirmed notes, last note date), the current plan's lines (as
  Flow E), weekly adherence for the last 4 weeks (from `weeklyAdherence`), the most-skipped
  exercises and patient comments, the newest activity lines, and every red-flag log (newest 3)
  at the top of Precauciones. No plan → "Sin plan activo."; no notes → "Sin notas confirmadas."
- **Writing by the model (one call, 25 s, no retry):** from the numbered record (`buildRecord`),
  it returns `timeline`, `worked` and `precautions` as statements with source entry numbers
  (max 5, 3, 3), and `openQuestions` (max 3) as opinions. Same prompt rules as "ask": absolute
  dates, values copied as written, no source in the text.
- **Guards:** statements go through `groundedStatements` (valid sources, at most 3 count, numbers
  and dates must be in the cited entries, advice phrased as fact dropped); code renders the
  sources from the entry labels. Open questions go through `groundedOpinion` and are always under
  the 💡 label. If the call fails or times out, the brief still goes out with the code facts and
  a line "No pude redactar la evolución; usa 💬 para preguntar."
- **Reassign:** confirm step; on yes, update `patients.assigned_therapist_id` only (no migration,
  no other field). Notification is best effort and never undoes the reassignment.
- **State:** flow `handoff`, steps `pick_patient`, `disambiguate`, `confirm_reassign`; then the
  shared next-step state `after_handoff` (new `NextStepKind`), whose 💬 and typed questions go to
  `startAsk`. "menu"/"cancelar" work everywhere.

## Constraints

- Confirmed rows only; synthetic data only; test with Terapeuta Simulador (`+5215500009999`).
- No schema change. Webhook budget 60 s: transcription 20 s + AI 25 s + sends.
- Pure parts (formatting, guards, sections) without runtime `@/` imports so a `scripts/check-*.mts`
  can test them; added to `npm run check`.
- A second test therapist is needed to exercise reassign + notify without touching teammates:
  the seed script creates "Terapeuta Simulador 2" on a test number (`+5215500009998`) if missing.

## Calls made after the builder check (Claude's, for Iñigo to check)

- **"Solo consultar" keeps 📝 Nota de esta sesión.** Flow B already lets any therapist note any
  clinic patient (covering a colleague's session is real); the note is signed by whoever writes it.
- **"Couldn't notify" means the send threw.** Twilio can accept an out-of-window message and fail
  it later; we don't see that. So the new therapist reads "No pude avisarle" only on a synchronous
  failure, and otherwise "Le envié un aviso a <nombre>" (not "le avisé"), which claims only the send.
- **Reassign is compare-and-set.** The confirm step stores the therapist shown in the question;
  the update is `… where id = patient and assigned_therapist_id is <shown>` (or `is null`). If it
  changed meanwhile, nothing is written and the question is asked again with the current owner.
  The notified therapist is the one actually replaced.
- **Header counts don't depend on the 25-note cap:** a separate count/min/max query on confirmed
  notes. Red flags get their own query (newest 3, any age, with their dates), so an old alert
  isn't lost past the 60-log cap. `loadRecord` itself is unchanged.
- **Precauciones:** code shows the red-flag lines first; the model is told alerts are already
  shown and to write only other precautions (contraindications, comorbidities, evaluation
  warnings). No age cutoff: each alert shows its date.
- **Test therapist:** a new `scripts/seed-handoff.ts` (`npm run seed-handoff`) creates "Terapeuta
  Simulador 2" (`+5215500009998`, no email, same clinic) if missing and assigns a test patient
  (default Laura) to Terapeuta Simulador, so simulating as Simulador 2 exercises reassign. The
  simulator prints the notification instead of sending it.
- **Sends are best effort in order:** if one of the three messages fails, it's logged and the rest
  still go; the reassign question always follows.

## Left to the builder

- Whether the Flow E picker code is shared or the handoff gets its own small picker.
- Exact clipping order when a message runs long (drop the oldest timeline lines first).
- File split (`handoff.ts`, `handoff-format.ts`, `lib/ai/handoff-brief.ts`, schema file).
