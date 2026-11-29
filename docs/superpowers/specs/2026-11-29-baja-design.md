# Dar de baja: discharge a patient (design)

Iñigo, 29 Nov 2026: approach A, "close the case" ("A, go ahead"); design approved ("perfect!") with two
changes: the wording is **"Dar de baja"** (not "alta"), and the option also appears inside the
conversation about a patient (see "Entry points"). The discharge report (informe de
alta) is left for later, with the orthopedist summary (T-13); the reason is stored so it can build
on this.

## Why

Nothing in the product ends a treatment. A patient who finished keeps an open plan, today's
reminders still go out, and the patient side keeps asking for check-ins. The therapist has no way
to say "this one is done", so the system looks broken to the patient exactly when treatment went
well.

## What exists

- `patients.status` allows `discharged`; reminders (`reminders.ts`) and every therapist picker
  already read `status = 'active'` only.
- Flow A already reactivates a discharged patient who comes back.
- Not touched: the patient agent (Cherub). A discharged patient who writes can still log an
  activity, and a red flag still alerts their therapist, which is what we want.

## What the therapist sees

Menu gains `6. 🏁 Dar de baja`.

```
🏁 ¿A quién damos de baja? Elige un número o escribe o di el nombre.
1. Laura Méndez Ruiz
…
```

Same picker as Flow E (their recent patients, then a typed or spoken name searched across the
clinic, "¿Cuál de ellos?" when several match). Then:

```
¿Por qué termina el tratamiento de *Laura Méndez Ruiz*?
1. ✅ Cumplió objetivos
2. 🚪 Dejó de venir
3. ↪️ Referencia a otro especialista
4. ✏️ Otro motivo
```

"Otro motivo" asks for one line (text or voice). Then the confirmation card:

```
🏁 *Baja de Laura Méndez Ruiz*
Motivo: Cumplió objetivos
A cargo de: Terapeuta Simulador · última nota: 20 nov
Se cierra su plan (desde 20 nov) y deja de recibir recordatorios.

Mensaje para Laura:
«Hola, Laura. Terminaste tu tratamiento en <clínica>. Ya no te enviaré recordatorios. Si vuelves
a tener molestias, escríbenos aquí.»

1. ✅ Dar de baja y avisarle
2. 🔕 Dar de baja sin avisarle
3. ❌ Cancelar
```

- "Dejó de venir" uses a neutral message ("Cerramos tu plan por ahora… si quieres retomar,
  escríbenos aquí.") with no congratulation.
- Without a phone or without consent (privacy notice not accepted), there is no message and
  option 1 is not shown.
- An already discharged patient: "Ya habíamos dado de baja a *X* (20 nov)." and the next step.

On confirm: "Listo, dimos de baja a *Laura Méndez Ruiz*." plus "Le envié el mensaje." / "No pude
enviarle el mensaje." (same honest wording as Flow F: only a synchronous failure is detected), then:

```
¿Algo más?
1. 🏁 Dar de baja a otro
2. 🏠 Menú principal
3. ✅ Es todo
```

## Entry points

- The menu (`6. 🏁 Dar de baja`), which starts at the picker.
- Inside the conversation about a patient, where the patient is already known, so it starts at
  the reason:
  - after the prep brief (`after_prep`) and after the handoff (`after_handoff`), before 🏠 Menú;
  - while asking about the record (the 💬 options: 📝 Nota de esta sesión, 🏁 Dar de baja, 🏠 Menú);
  - after a confirmed session note (`after_note`), since the last session is the natural moment.
- Wording avoids gender agreement ("dimos de baja a *X*"), since the patient's sex is often unknown.

## How it works

- **One atomic write** in a database function `discharge_patient(patient, reason)` (migration
  `0006_discharge.sql`), only if the patient is still active:
  - `patients.status = 'discharged'`, `discharged_at = now()`, `discharge_reason = reason`;
  - the active plan gets `status = 'ended'`, `end_date = today` (clinic date);
  - scheduled reminders for the patient become `cancelled`.

  It returns whether it discharged, so a double tap or a parallel discharge says "Ya habíamos dado de baja…".
- **Migration 0006** (additive): `patients.discharged_at timestamptz`, `patients.discharge_reason
  text`; `plans.status` also allows `ended`; the function. Applied in the Supabase SQL editor
  **before merging**, since the new code calls it.
- The reason is stored as a fixed label ("Cumplió objetivos", "Dejó de venir", "Referencia a otro
  especialista") or the therapist's own line, clipped to 200 characters.
- Flow A's reactivation stays as is: `status` back to `active`; `discharged_at` keeps the last
  discharge as history. The ended plan stays ended (the next note creates a new plan).
- The patient message is plain text, best effort (WhatsApp's 24 h rule applies until Cherub's
  templates exist); failure never undoes the discharge.
- State: flow `baja`, steps `pick_patient`, `disambiguate`, `reason`, `other_reason`, `confirm`;
  then the next-step state `after_baja`. "menu"/"cancelar" work everywhere.
- Pure parts (card, messages, reason matching) in `baja-format.ts`, checked by
  `scripts/check-baja.mts` in `npm run check`.

## Not in this version

The discharge report and its message to the patient or orthopedist; discharging several patients
at once (the CRM can do that later); a CRM "Dados de baja" view (Marina: the columns are there).
