# Voice front door: act on a voice note without the menu (design)

Iñigo, 30 Nov 2026: he sent "acabo de ver a <paciente>…" plus a session note as a voice note with
no conversation open, and got the menu. "Sometimes users might want just to send a voice note and
get the response." Picked: **A, one card one tap** ("A, one card one tap, go ahead").

## Why

Today, with no flow open, every message shows the menu; the voice note isn't even transcribed. The
flows already know how to take a note sent straight away (Flow B keeps it and finds the patient's
name); what's missing is the front door deciding what an unprompted message is for.

## Goals, non-goals, anti-goals

- Goal: a voice note (or a long text) with no flow open goes straight to the right flow and
  patient with the therapist's words already loaded. For a session note: voice note → one card
  ("📝 *Laura Méndez Ruiz* · nota" with SOAP and plan) → ✅ Confirmar.
- Non-goals: saving without confirmation (option B was declined); several intents in one message;
  changing how each flow works once it starts.
- Anti-goals: a note filed under the wrong patient; a greeting or a one-word reply treated as an
  intent; losing the therapist's voice note on any path.

## Approaches

- **AI front door that routes into the existing flows (picked).** One small AI call reads the
  transcript and returns the intent and the patient's name as said; code matches the name and
  starts the flow at the right step. Every flow keeps its deterministic steps, guards and card.
- Heuristic only ("a voice note = a session note"). No AI cost, but "prepara a Laura" or
  "¿cómo va Laura?" would become notes.
- A tool-calling agent that runs flows itself. Most flexible, but it breaks the project's rule that
  the AI only extracts or writes text and code decides, and it is hard to guard.

## How it works

1. **When:** no flow open (or a next-step offer whose options don't match, which already falls
   through to "no flow"), and the message is a voice note or a text of 6+ words. Greetings, short
   texts, photos alone: the menu, as today.
2. **Transcribe** (20 s, no retry). If it fails: "No pude escuchar tu nota de voz. ¿La mandas otra
   vez?" and nothing else.
3. **Classify** (`lib/ai/front-door.ts`, gpt-4.1 structured output, 8 s, no retry):
   `{ intent: "session_note" | "new_patient" | "evaluation" | "prep" | "question" | "handoff" |
   "baja" | "unclear", patient_name: string | null }`. On failure or `unclear`: the menu, with a
   line saying the note was kept (session-note path below if a patient name is found).
4. **Patient:** code matches `patient_name` (or, if null, names in the transcript) against the
   clinic's active patients (`matchPatients`, then `namesInText`). One match → that patient.
   Several → "¿Cuál de ellos?" keeping the message. None → the flow's normal picker, message kept.
5. **Route:**
   - `session_note` → a draft for that patient with the transcript as note 1, then straight to
     processing (what *Listo* does today): the card, or Flow B's usual question first if a required
     field is missing (pain, plan). If an unconfirmed note of the **same** patient is open, the new
     note is added to it; of **another** patient, the usual "Tienes una nota sin confirmar de X"
     question, with the new note kept for after.
   - `prep` → the brief for that patient. `question` → the ask conversation with the question
     answered. `handoff` / `baja` → those flows with the patient chosen. `evaluation` → Flow A's
     evaluation for that patient, the transcript as the first dictated note. `new_patient` → Flow
     A's registration with the transcript as the details.
6. **Budget (60 s webhook):** transcription + classification usually take < 15 s. If more than 25 s
   have passed before the SOAP extraction, the note is saved to the draft and the reply is today's
   "Anotado para *Laura*… responde *Listo*" instead of the card, so nothing is lost or timed out.

## Constraints

- es-MX; the patient name is always on the card, so the one tap also confirms the patient.
- Nothing is saved before the existing confirmation steps; the front door only starts flows.
- Pure parts (when the front door applies, intent → route) testable without the network, in
  `scripts/check-front-door.mts`, added to `npm run check`.
- Test as Terapeuta Simulador with the existing audio files and new short recordings.

## Left to the builder

- How each flow exposes "start here with this text" (small entry functions next to the existing
  ones: e.g. `startSessionNoteWith(ctx, patient, note)`).
- The classifier prompt wording and examples.
