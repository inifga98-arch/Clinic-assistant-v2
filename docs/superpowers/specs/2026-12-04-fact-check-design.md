# Fact check: confirm every record statement against its source (design)

Iñigo, 4 Dec 2026: "let's do the fact check", after the pilot rehearsal found statements the
guards can't catch ("rodilla **izquierda**" when the record doesn't say the side; "no había
pérdida de fuerza" before the negation rule).

## Why

The guards check numbers, dates, negations and advice words. Any other wrong word passes: a side,
a body part, a treatment, a cause. A therapist reading a brief before a session trusts it.

## How

- After the existing guards, **one extra AI call** checks every statement that is presented as a
  record fact against the text of the entries it cites: supported only if the evidence says it
  (paraphrase allowed); anything it adds (side, body part, value, cause, time) makes it
  unsupported. Statements that fail are dropped, like any other guard drop.
- Where: answers to questions (record statements), the handoff brief (evolución, lo que ha
  funcionado, precauciones) and the prep brief's last-session line (evidence: the last note).
  Not opinions (💡 suggestions, open questions, "sugerencia para hoy"), which are labelled already.
- One call per answer or brief, all statements at once: `gpt-4.1`, 10 s, no retry (prep: 8 s).
- **If the check fails or times out**, the statements that passed the code guards are kept (as
  before this change) and it is logged. Claude's call: availability over strictness, since the
  code guards still apply; revisit if the logs show frequent timeouts.

## Constraints

Pure parts (evidence from cited labels, keeping confirmed items) in `fact-check-logic.ts`, checked
in `scripts/check-fact-check.mts`. Webhook budget: transcription 20 s + answer 25 s + check 10 s.
