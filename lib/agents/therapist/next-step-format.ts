// What the therapist is offered after saving something (pure). The likely next step for the
// same patient, the main menu, and a way out. No runtime "@/" imports so the checks can test it.

import type { Option } from "../../whatsapp/options";
import { BAJA_OPTION } from "./baja-format";

export type NextStepKind = "after_eval" | "after_note" | "after_later" | "after_prep" | "after_handoff" | "after_baja";

const MENU: Option = { id: "menu", title: "Menú principal", icon: "🏠" };
const DONE: Option = { id: "done", title: "Es todo", icon: "✅" };

export const NEXT_OPTIONS: Record<NextStepKind, Option[]> = {
  // An initial evaluation is usually the first visit: the session note comes next.
  after_eval: [{ id: "note_same", title: "Nota de esta sesión", icon: "📝" }, MENU, DONE],
  // The last session is the natural moment to discharge.
  after_note: [{ id: "note_other", title: "Nota de otro paciente", icon: "📝" }, BAJA_OPTION, MENU, DONE],
  after_later: [{ id: "note_any", title: "Nota de sesión", icon: "📝" }, MENU, DONE],
  // After a session brief: dig into the record, or the session happens and then its note.
  after_prep: [
    { id: "ask", title: "Preguntar sobre su historial", icon: "💬" },
    { id: "note_same", title: "Nota de esta sesión", icon: "📝" },
    { id: "prep_other", title: "Preparar otra", icon: "📋" },
    BAJA_OPTION,
    MENU,
    DONE,
  ],
  // After a handoff brief: dig into the record, the session itself, or the next patient to take over.
  after_handoff: [
    { id: "ask", title: "Preguntar sobre su historial", icon: "💬" },
    { id: "note_same", title: "Nota de esta sesión", icon: "📝" },
    { id: "handoff_other", title: "Otro traspaso", icon: "🔄" },
    BAJA_OPTION,
    MENU,
    DONE,
  ],
  after_baja: [{ id: "baja_other", title: "Dar de baja a otro", icon: "🏁" }, MENU, DONE],
};

export const DONE_TEXT = "Listo. Aquí estoy cuando me necesites.";

/** One message: what was just done, then the question. */
export function nextStepText(kind: NextStepKind, lead: string, patientName: string | null): string {
  const question = (kind === "after_eval" || kind === "after_prep" || kind === "after_handoff") && patientName ? `¿Algo más con *${patientName}*?` : "¿Algo más?";
  return `${lead}\n\n${question}`;
}
