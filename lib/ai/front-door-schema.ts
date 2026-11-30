import { z } from "zod";

// Voice front door: what an unprompted message from a therapist is for, and the patient named.
// Code matches the name against the clinic's patients and starts the flow; nothing is saved here.

export const INTENTS = ["session_note", "new_patient", "evaluation", "prep", "question", "handoff", "baja", "unclear"] as const;
export type Intent = (typeof INTENTS)[number];

export const FrontDoorSchema = z.object({
  intent: z.enum(INTENTS),
  patient_name: z.string().nullable(),
});
export type FrontDoor = z.infer<typeof FrontDoorSchema>;
