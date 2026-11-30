import { z } from "zod";

// Voice front door: what an unprompted message from a therapist is for, and the patient named.
// Code matches the name against the clinic's patients and starts the flow; nothing is saved here.

export const INTENTS = ["session_note", "new_patient", "evaluation", "prep", "question", "handoff", "baja", "unclear"] as const;
export type Intent = (typeof INTENTS)[number];

export const FrontDoorSchema = z.object({
  intent: z.enum(INTENTS),
  patient_name: z.string().nullable(),
  /** For a session note: does it carry clinical content, or only asks to start one? */
  has_clinical_content: z.boolean(),
});
export type FrontDoor = z.infer<typeof FrontDoorSchema>;
