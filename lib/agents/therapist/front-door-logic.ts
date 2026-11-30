// Voice front door (pure): when an unprompted message skips the menu, and where it goes.
// Design: docs/superpowers/specs/2026-11-30-voice-front-door-design.md.
// No runtime "@/" imports so scripts/check-front-door.mts can test it.

import type { Intent } from "../../ai/front-door-schema";
import { isSmallTalk } from "./ask-format";

const MIN_WORDS = 6;

/** A voice note, or a text long enough to be a note or a request. Greetings and replies keep the menu. */
export function usesFrontDoor(m: { body: string; hasAudio: boolean; hasImage: boolean }): boolean {
  if (m.hasAudio) return true;
  const text = m.body.trim();
  if (!text || isSmallTalk(text)) return false;
  return text.split(/\s+/).length >= MIN_WORDS;
}

export type Route =
  | "note" | "prep" | "question" | "handoff" | "baja" | "evaluation" | "new_patient" | "which" | "picker" | "ask_patient" | "menu";

/** Where the message goes, given what it's for and how many patients its name matched. */
export function routeOf(intent: Intent, matches: number): Route {
  if (intent === "unclear") return "menu";
  if (intent === "new_patient") return "new_patient";
  if (matches > 1) return "which";
  if (matches === 0) return intent === "session_note" ? "picker" : "ask_patient"; // keep the request, ask who
  if (intent === "session_note") return "note";
  return intent;
}
