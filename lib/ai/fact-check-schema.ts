import { z } from "zod";

// Fact check: for each numbered statement, whether its evidence (the record entries it cites)
// says it. Code drops the unsupported ones (lib/agents/therapist/fact-check-logic.ts).

export const FactCheckSchema = z.object({
  verdicts: z.array(z.object({ index: z.number().int(), supported: z.boolean() })),
});
export type FactCheck = z.infer<typeof FactCheckSchema>;
