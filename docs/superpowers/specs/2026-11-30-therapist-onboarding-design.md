# Onboarding a real therapist (design)

Iñigo, 30 Nov 2026: "what about actually onboarding a therapist?" A real therapist is lined up
at the same clinic (Clínica Bosques). Approved: "Same clinic, build all four pieces".

## Why

Today a therapist exists only if someone inserts a row by SQL; their first "hola" gets the bare
menu with no idea of what Bitácora does or that a voice note is enough; and the first thing they
try is on a real patient. The CRM's Equipo screen (Marina) will replace the script later.

## The four pieces

1. **`npm run add-therapist -- --name "…" --phone "55 …" [--cedula …] [--email …]`**
   - Phone normalized (`normalizePhone`) and refused if it already belongs to a therapist or a
     patient (`phoneVariants`, as the router matches). Email lowercased, refused if taken.
   - Clinic: Terapeuta Simulador's clinic (Clínica Bosques) unless `--clinic-id`.
   - Inserts an active `therapist` (not admin) and creates their practice patient (piece 3).
   - Prints what to send them: the sandbox *join* step and the guide (piece 4).
2. **First-contact welcome.** The first message a therapist ever sends (one inbound message on
   record for their number) gets a short tour before anything else: what the assistant does,
   "mándame una nota de voz como se la contarías a un colega", three examples, and the practice
   patient's name. Then their message is handled as usual (the menu for "hola", the front door for
   a voice note). Sent once; nothing stored for it.
3. **Practice patient** "Paciente Demo <first name>", assigned to the therapist, synthetic, no
   phone (so nothing is ever sent to them):
   - a confirmed initial evaluation and a confirmed note 5 days ago with a home plan;
   - exercise logs since (a skipped day, a comment), one activity log and one red flag;
   - `intake_reason = "Paciente de práctica"`.
   Removing it is a normal **Dar de baja** (confirmed notes can't be deleted), which also teaches
   that flow.
4. **Guide** `docs/onboarding/guia-terapeuta.md`, Spanish, one page: join the sandbox, save the
   number, the first message, what to try with the practice patient, how voice notes work, what
   the patient receives, who to ask. Written to send as is.

## Not in this version

Admin role or CRM screens (Marina); bulk patient import; templates (Cherub).

## Calls (Claude's)

- "First contact" = exactly one inbound message stored for the number, so it needs no migration;
  a therapist re-added with an old number of theirs won't see it again.
- The practice patient is created by the script, not by the welcome, so the webhook stays fast.
