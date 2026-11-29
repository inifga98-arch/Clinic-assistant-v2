import { z } from "zod";

// Flow F (handoff): what the model returns. Statements cite the numbered entries of the patient's
// record; code drops any that cite nothing real or carry a number not in the cited entries, and
// renders the sources itself. Open questions are the model's opinion, always labelled.

const Statement = z.object({
  text: z.string(),
  sources: z.array(z.number().int()),
});

export const HandoffSchema = z.object({
  timeline: z.array(Statement),
  worked: z.array(Statement),
  precautions: z.array(Statement),
  openQuestions: z.array(z.string()),
});
export type HandoffAi = z.infer<typeof HandoffSchema>;
