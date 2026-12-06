// Addenda (C-8), pure: what may be saved and by whom. No runtime "@/" imports and no "server-only",
// so scripts/check-crm.mts can test it. The form and the server action both use these.
// Design: docs/superpowers/specs/2026-12-05-crm-addenda-design.md

export const ADDENDUM_MAX = 2000;

/**
 * The therapist's own words, trimmed, line breaks kept (gaps of blank lines, even with spaces,
 * collapsed to one). Normalising twice changes nothing, so what was reviewed is what is saved.
 */
export function addendumText(raw: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text =
    typeof raw === "string"
      ? raw
          .replace(/\r\n?/g, "\n")
          .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n")
          .trim()
      : "";
  if (!text) return { ok: false, error: "Escribe la adenda." };
  if (text.length > ADDENDUM_MAX) return { ok: false, error: "La adenda es muy larga: máximo 2,000 caracteres." };
  return { ok: true, text };
}

/** An addendum is a signed clinical statement: therapists only (coordinators have no cédula). */
export function canAddAddendum(viewer: { role: "therapist" | "coordinator" }): boolean {
  return viewer.role === "therapist";
}

type AddendumKey = { session_id: string; therapist_id: string; text: string };

/**
 * Each submission carries its own id (made when the therapist reaches review). If that id is
 * already saved, it is the same addendum only when note, author and text match: a retry, not a
 * second addendum.
 */
export function sameAddendum(saved: AddendumKey | null, input: AddendumKey): boolean {
  return !!saved && saved.session_id === input.session_id && saved.therapist_id === input.therapist_id && saved.text === input.text;
}
