import "server-only";
import OpenAI from "openai";
import { requireEnv } from "@/lib/env";
import { finishParsed, hasControlChars } from "./clean";

let client: OpenAI | null = null;

export function openai(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY"), timeout: 45_000, maxRetries: 1 }); // stay inside the 60 s webhook limit
  return client;
}

/**
 * `chat.completions.parse` that never hands back garbled text (control characters where accents
 * should be, seen in the pilot rehearsal). `retry` (extractions, which are saved into a locked
 * record): ask once more, with a short timeout to stay inside the 60 s webhook, and fail if it is
 * still garbled (the flow keeps its state, so the therapist sends it again). Without it (text only
 * shown), the characters are stripped.
 */
export async function parseChecked<P extends Parameters<OpenAI["chat"]["completions"]["parse"]>[0]>(
  params: P,
  options?: Parameters<OpenAI["chat"]["completions"]["parse"]>[1],
  retry = false,
) {
  let completion = await openai().chat.completions.parse(params, options);
  if (retry && hasControlChars(completion.choices[0]?.message.parsed)) {
    console.warn("[ai] garbled output, asking again");
    completion = await openai().chat.completions.parse(params, { ...options, timeout: 20_000, maxRetries: 0 });
  }
  const message = completion.choices[0]?.message;
  if (message && hasControlChars(message.parsed)) {
    console.warn("[ai] garbled output", retry ? "after a retry" : "stripped");
    message.parsed = finishParsed(message.parsed, retry);
  }
  return completion;
}
