# Voice front door Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** an unprompted voice note or long text goes straight into the right flow and patient; a session note becomes one card and one tap.

**Architecture:** pure gate and routing (`front-door-logic.ts`), one AI classifier (`lib/ai/front-door.ts` + schema), the router step (`front-door.ts`) called from `index.ts` where the menu is shown today, and small "start with this" entry points in the flows.

**Spec:** `docs/superpowers/specs/2026-11-30-voice-front-door-design.md`

## Global Constraints

- Nothing is saved before each flow's own confirmation. The patient's name is on every card.
- The therapist's message is never lost: on any failure it stays in a draft or the reply says to resend.
- Transcribe once (20 s), then the flows get the message as text (body = transcript, no audio).
- Classifier: 8 s, no retry; failure or `unclear` → the menu (session note if a patient is named).
- 25 s budget before the SOAP extraction; past it, the note is saved and the reply asks for *Listo*.

## Review Focus

- "hola", "ok", "1", a photo alone → the menu, no AI call.
- Two patients with the same first name → "¿Cuál de ellos?", message kept.
- A name that matches nobody → the flow's picker with the message kept.
- An open unconfirmed note of the same patient → the new note is added to it, then processed.
- A question ("¿cómo va Laura con la sentadilla?") → answered, not filed as a note.

### Task 1: Gate, routing, classifier — `front-door-logic.ts`, `lib/ai/front-door-schema.ts`, `lib/ai/front-door.ts`

**Produces:** `usesFrontDoor({ body, hasAudio, hasImage }): boolean` (voice, or text of 6+ words that isn't small talk); `FrontDoorSchema` `{ intent, patient_name }`; `classifyMessage(text): Promise<FrontDoor>` (8 s, no retry); `routeOf(intent, matchCount): "note" | "prep" | "question" | "handoff" | "baja" | "evaluation" | "new_patient" | "which" | "picker" | "menu"`.
- [ ] `scripts/check-front-door.mts` first (fail), then implement, pass, add to `npm run check`.

### Task 2: Router step and flow entry points — `front-door.ts`, `index.ts`, `session-note.ts`, `prep.ts`, `handoff.ts`

- `startSessionNoteWith(ctx, patient, note, startedAt)`: same patient's open draft → append; else a new draft; then process (card) within budget, else the "Anotado… *Listo*" reply.
- Export `sendPrep`, `sendHandoff`; question → `startAsk` with the text; baja → `startBajaFor`; evaluation → `startEvaluationFor`; new patient → Flow A's details step with the text.
- Several matches → Flow B's disambiguate with the note pending (session note) or a short "¿Cuál de ellos?" for the others; none → the flow's picker (session note keeps the note).
- [ ] Gate; simulate with voice and text for each route. Commit.

### Task 3: Review and ship
- [ ] Fresh review, fixes test-first, docs (README), PR.
