# CRM addenda (C-8)

Status: design, 5 Dec 2026. Owner: Person 2 (CRM). Spec: `docs/prd.md` C-8 ("add an addendum
to a confirmed note, no silent edits"); `docs/handoff/marina.md` §1 and §8.

## What and why

A confirmed note never changes (trigger `sessions_lock_confirmed`). When a therapist finds a
mistake or a missing fact, the correction goes in as an addendum under the note, dated and signed,
as on paper. It shows on the patient page and prints in the PDF (C-7) with its own signature line.
This is the first time the CRM writes to the clinical record, so it follows the record's rules:
show what will be saved, save only on an explicit confirm, never edit or delete afterwards.

## Who

Therapists only (`therapists.role = 'therapist'`, active, same clinic), any therapist of the
clinic, not only the note's author: on paper a colleague can add a signed addendum too. The
addendum is signed by whoever writes it (`therapist_id` = the logged-in therapist). Coordinators
see addenda but get no button: an addendum is a clinical statement that needs a cédula.

## Flow (on each confirmed note of the patient page)

```
[＋ Agregar adenda]
  Adenda a la nota del 20 nov 2026, 11:00
  [textarea]  "Escribe la corrección o el dato que faltó. Ej.: «Dolor 4/10, no 3/10.»"
  [Revisar]  [Cancelar]
→ Así quedará en el expediente:
  Adenda · hoy · Marina Fyrigou Koulouri
  «text»
  ⚠️ Una vez agregada no se puede editar ni borrar.
  [Sí, agregar adenda]  [Corregir]
→ ✅ Adenda agregada. (it appears under the note)
```

- The review step shows the exact text (spacing kept: `whitespace-pre-wrap`, also on the page and
  the print) and signer; only "Sí, agregar adenda" saves. Focus moves to that button, and back
  to "＋ Agregar adenda" after saving; the confirmation is in an always-mounted `role="status"`.
  Newest addenda show first under each note.
- Text: trimmed, up to 2,000 characters, line breaks kept (3+ blank lines collapsed).
  Empty → "Escribe la adenda."; too long → "La adenda es muy larga: máximo 2,000 caracteres."
- No AI: the therapist's own words are saved as written.

## Server action (`(staff)/pacientes/[id]/actions.ts`, the file's only export)

1. `getStaff()`; not a therapist → "Solo un terapeuta puede agregar adendas."
2. Ids must be UUIDs; the text is validated again with the form's own function.
3. Read the note as the logged-in user (RLS: same clinic): it must exist, belong to this patient
   and be `confirmed`; the patient must not be another therapist's practice patient.
4. Idempotency key (double click, another tab, a dropped connection): the form makes an
   `addendum_id` (UUID) when the therapist reaches review and sends it with every try. The insert
   uses it as the primary key, so a retry hits 23505; the action then re-reads that row and
   reports success only if note, author and text match (`sameAddendum`). Two deliberate,
   identical addenda (two reviews) are two rows. The form also disables while saving; if the
   answer never arrives it stays on review with "No pudimos confirmar si se guardó. Intenta de
   nuevo: no se guardará dos veces."
5. Insert with the service role (`lib/db/server.ts`: staff only read under RLS), then
   `revalidatePath` of the patient page.
No migration: `session_addenda` already exists and nothing changes in shared files.

## Pure logic (`app/(crm)/_lib/addendum-logic.ts`, checked in scripts/check-crm.mts)

`addendumText(raw)`, `canAddAddendum(viewer)`, `sameAddendum(saved, input)`.

## Tell Iñigo

The WhatsApp agents don't read `session_addenda` today, so the prep brief, "ask about a patient"
and the handoff don't see corrections made here. Worth adding on their side.

## Not in this PR

Addenda from WhatsApp, editing or deleting addenda (never), addenda to evaluations.
