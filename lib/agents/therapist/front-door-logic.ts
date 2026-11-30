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
  | "note" | "start_note" | "prep" | "question" | "handoff" | "baja" | "evaluation" | "new_patient"
  | "which" | "picker" | "ask_patient" | "unclear";

/**
 * Where the message goes, given what it's for, how many patients its name matched and, for a
 * session note, whether it carries clinical content ("quiero hacer una nota de Laura" doesn't).
 */
export function routeOf(intent: Intent, matches: number, hasContent = true): Route {
  if (intent === "unclear") return "unclear";
  if (intent === "new_patient") return "new_patient";
  if (matches > 1) return "which";
  if (matches === 0) return intent === "session_note" ? "picker" : "ask_patient"; // keep the request, ask who
  if (intent === "session_note") return hasContent ? "note" : "start_note";
  return intent;
}

/**
 * A front-door note joins an open note only if it's the same patient and still being dictated;
 * a note already extracted (review, asking, editing) would be rebuilt and lose the therapist's
 * corrections, so the new one starts its own draft.
 */
export function addsToOpenNote(open: { patientId: string; step: string } | null, patientId: string): boolean {
  return !!open && open.patientId === patientId && open.step === "recording";
}
