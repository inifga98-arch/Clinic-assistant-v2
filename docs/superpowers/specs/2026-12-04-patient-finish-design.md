# Patient agent: finishing the workstream (design)

Cherub, 4 Dec 2026. Covers everything left on the patient side after the 24 Nov handoff, checked
against `main` at `d3f1c33`: `docs/handoff/cherub.md` §2, §3 and §5, the rehearsal findings
assigned to Cherub (6, 10 and 11, plus 2 with Iñigo), and the open PRD items P-7, P-9 and the
reminder schedule. Approved by Cherub ("go") before building.

## What already existed (not rebuilt)

P-1 consent (`welcome.ts`), P-3/P-4 check-ins (`checkin.ts`), P-5 activity logs with voice
(`activity.ts`), P-6 red flags and P-8 opt-out (`signals.ts`, `safety.ts`), and the P-2 scheduler
code (`reminders.ts`, `app/api/cron/reminders`). These are extended in place.

## Pieces

| # | What | Files | Pri |
| --- | --- | --- | --- |
| W1 | The patient completes their own details after consent (handoff §3) | `details.ts`, `details-logic.ts`, hook in `welcome.ts`, migration `0004` | P0 |
| W2 | Conversation-design pass: icons, voice echo with ✏️ Corregir, examples, next step after every save, photos deleted | `patient-format.ts`, `index.ts`, `welcome.ts`, `checkin.ts`, `activity.ts` | P0 |
| W3 | "Se me durmió la mano" is numbness (finding 6) | `signals.ts` | P0 |
| W4 | Discharged patients are offered to resume instead of the logging menu (finding 10) | `forward.ts`, `index.ts` | P0 |
| W5 | One generic therapist notice, template outside the 24 h window (handoff §5) | `notify.ts`, `notify-logic.ts`, `safety.ts` | P0 |
| W6 | `sendWelcomeTemplate(patientId)` for the CRM (handoff §5) | `welcome.ts` | P0 |
| W7 | P-7: treatment questions are forwarded, never answered | `forward.ts`, `patient-format.ts` | P1 |
| W8 | `sendPlanToPatient(patientId)` after a confirmed note (finding 2) | `plan.ts` | P1 |
| W9 | `npm run reminders -- --phone` (finding 11) and a 15-minute schedule | `reminders.ts`, `scripts/run-reminders.ts`, `.github/workflows/reminders.yml` | P1 |
| W10 | P-9: pause after two unanswered reminders, tell the therapist once | `reminders.ts`, `notify-logic.ts` | P2 |
| W11 | `scripts/check-patient.mts` in `npm run check` | | P0 |

## Decisions

- **Details (W1).** Exactly as the handoff spec: asked once (`details_asked_at` is claimed with
  `where details_asked_at is null` before the first question), only empty fields, one question per
  message, "omitir" skips, each answer saved at once with `where <column> is null` so a filled
  field is never overwritten. Two answers sent at once: if the asked field was already saved by
  the other message, the answer is read as the next empty field; an answer that fits a different
  empty field (an email while the date is asked) is saved there and the asked question repeated.
  A missing contact phone is asked once. If migration 0004 has not been run the flow is skipped
  and the welcome still ends normally.
- **Voice confirm (W2).** Only logs that came from a voice note get "🎙️ Esto entendí" and
  ✅ Guardar / ✏️ Corregir; typed logs save as before. A correction is re-parsed by rules
  (`applyActivityCorrection`) and changes only the field it names; no second model call. Only a
  whole-message "sí" confirms. A red flag never waits: it saves and escalates at once, including
  one written during the review.
- **Next step (W2).** After a saved log the options stay open for one reply (state `next`). A
  number is read against the list that was sent (`context.after`); anything else is handled as a
  new message, so the patient is never stuck.
- **Model down.** The rules fallback now also names the activity and catches "sin dolor".
- **Notices (W5).** `notifyTherapist(therapist, text)` reads the therapist's last incoming message
  from `messages`. Inside 24 h (5 min margin): free text. Outside: `TWILIO_TEMPLATE_NOTICE`
  ("Bitácora: {{1}}") with the text on one line. No template set: free text and a warning in the
  log. Never throws.
- **Discharged (W4).** Red flags and "parar" still work. A reported activity is still logged (as
  the baja design wants). Anything else gets "¿Quieres retomarlo?"; on yes, the last therapist is
  notified and an `activity_logs` row "Quiere retomar su tratamiento" shows it in the timeline.
- **Questions (W7).** Rules only: a treatment word plus a question start or "?", and no past-tense
  report ("corrí… ¿es normal?" is an activity log). When unsure, the menu. Logged as
  "Pregunta del paciente" in `activity_logs`, like red-flag reports.
- **Plan message (W8).** Free text inside the patient's 24 h window, `TWILIO_TEMPLATE_PLAN`
  outside, otherwise "outside_window" (nothing sent). Never throws, so Flow B's confirm can't fail.
- **Schedule (W9).** GitHub Actions every 15 minutes with the repo secret `CRON_SECRET`; skips
  green when the secret is missing. Vercel Hobby cron can't run more than daily.
- **Pause (W10).** No migration: a `reminders` row with `template_name = 'reminders_paused'` and
  `status = 'cancelled'` marks the pause; any message from the patient after it ends the pause.

## Testing

`npm run check` (check-patient: 90+ cases), typecheck, lint, build. The flows were also run end to
end offline (real router and agent, in-memory database) for: welcome → details with an invalid
date, a skip and a missing phone; check-in → next step → activity; numbness; a question; a
photo; a discharged patient resuming; the welcome template; the plan message; a reminder pause
notified once. Still to do on a laptop with `.env.local`: the migration, the simulator script in
`docs/handoff/cherub.md`, and voice notes with real transcription.

## For the other workstreams

- **Iñigo:** `notifyTherapist` (from `lib/agents/patient/notify`) for Flow F's "pasó a cargo de"
  notice; `sendPlanToPatient(patientId)` after a confirm that created a plan. Prep and handoff will
  now see `activity_logs` rows "Pregunta del paciente" and "Quiere retomar su tratamiento".
- **Marina:** four new patient columns to show (emergency contact name, relationship, phone;
  `details_asked_at` only to tell "not asked yet" from "skipped"); `sendWelcomeTemplate(patientId)`
  for the import screen, returning `sent | no_template | no_phone | already_consented |
  discharged | not_found`.
