# CRM: handoff page (C-9) and "Pregunta sobre este paciente" (C-10) (design)

Marina, 5 Dec 2026. Both P2 in `docs/prd.md`. Both reuse Person 1's WhatsApp flows (handoff,
`docs/handoff/marina.md` §6; ask, `docs/superpowers/specs/2026-11-26-ask-patient-design.md`)
without changing them: the CRM calls the same loaders, AI calls, grounding and fact check, and only
renders the result.

## Why

- C-9: a therapist covering a colleague's patient reads the brief at the computer or prints it,
  instead of asking in the hallway. Same content as the WhatsApp handoff, so the two never disagree.
- C-10: the same "ask about a patient" the therapist has on WhatsApp, next to the record.

## C-9: `/pacientes/<id>/traspaso` (all staff)

- Linked from the patient page header ("🔄 Traspaso", next to "🖨️ Imprimir / PDF").
- The page shows the patient's name and one button: "Preparar resumen de traspaso" ("Tarda unos
  segundos: la IA lee el expediente confirmado."). Nothing runs until it is pressed (each run is
  an AI call).
- The server action builds what `sendHandoff` sends: `loadHandoff` (facts from confirmed rows and
  the patient's logs) → `writeHandoff` → `groundHandoff` → `confirmStatements` (fact check, 15 s
  budget) → `handoffMessages`. The three parts show as three cards: who and how it has gone, what
  they do now, what to watch and what to find out. Statements keep their sources; the open
  questions keep the label "sugerencia de la IA, no es del expediente". If the AI fails the facts
  still show, with "No pude redactar la evolución…".
- WhatsApp formatting (`*bold*`, "• " bullets) is rendered as bold and lists; the WhatsApp-only
  hint "usa 💬 para preguntar" becomes "usa «Pregunta sobre este paciente» en su página".
- "🖨️ Imprimir" prints the cards (the page hides its buttons in print).
- The reassign question is not shown: reassigning is done in Pendientes or on WhatsApp.
- The AI's open questions (a clinical opinion) show to therapists only, as the ask box;
  coordinators see the record statements and facts.

## C-10: "💬 Pregunta sobre este paciente" (therapists only), on the patient page

- A box under the header: text field ("Ej.: ¿Cómo ha evolucionado el dolor?"), "Preguntar". The
  answer appears under the question, newest first, as WhatsApp would show it: "📂 Según el
  expediente:" with sources per statement, or "📂 No lo encuentro en el expediente.", and the AI
  opinion labelled "💡 Sugerencia de la IA (no es del expediente)".
- Therapists only, like addenda: the suggestion is a clinical opinion and coordinators have no
  cédula. Coordinators don't see the box.
- The server action: `loadRecord` → `buildRecord`/`recordText` → `answerFromRecord` (the last 3
  questions and answers as context, sent back by the form, trimmed and capped) →
  `groundedStatements` → `confirmStatements` (15 s budget) → `groundedSuggestion` → `formatAnswer`.
  Writes nothing. Question: required, up to 500 characters.
- Unlike WhatsApp there is no small-talk or "dale de baja" handling: the box only answers questions
  (discharge is on WhatsApp). Ungrounded lines dropped by the checks are logged, as on WhatsApp.
- The previous turns come from the form, so a therapist could forge them; record statements still
  pass the source and fact checks against the real record, so the risk is the same as typing it.
- After an answer, focus moves to it (the button is disabled while it runs).
- The patient agent rule ("never clinical advice") is about patients; this is the therapist's tool
  and matches the WhatsApp version.

## Access (both actions)

`getStaff()` (and therapist for C-10), the id is a UUID, the patient is read as the logged-in user
(RLS: same clinic) and must not be another therapist's practice patient. Only then do Person 1's
loaders read the record with the service role, by that patient's id, confirmed rows only (as on
WhatsApp). Pages never read with the service role. `maxDuration = 60` on both pages.

## Pure logic (`app/(crm)/_lib/brief-logic.ts`, checked in `scripts/check-crm.mts`)

`richLines(text)` (bold segments and bullets, as WhatsApp), `crmText(text)` (the WhatsApp-only
hint, checked against Person 1's own fallback texts), `askQuestion(raw)`, `askHistory(raw)`,
`canAsk(viewer)`, `handoffFor(ai, viewer)`, `isUuid(id)`.

## Not in this PR

Reassigning from the handoff page, voice questions in the CRM, saving answers.

## Tell Iñigo

The CRM now calls `loadHandoff`, `writeHandoff`, `groundHandoff`, `handoffMessages`, `loadRecord`,
`answerFromRecord`, `groundedStatements`, `groundedSuggestion`, `formatAnswer` and
`confirmStatements`. Changing their signatures or texts changes these pages too.
