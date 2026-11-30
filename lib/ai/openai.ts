import "server-only";
import OpenAI from "openai";
import { requireEnv } from "@/lib/env";
import { findControlChar, finishParsed, hasControlChars } from "./clean";

let client: OpenAI | null = null;

/** Extra tries for garbled extractions, and the time they may take together (of the 60 s webhook). */
const RETRIES = 2;
const RETRY_BUDGET_MS = 30_000;

export function openai(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY"), timeout: 45_000, maxRetries: 1 }); // stay inside the 60 s webhook limit
  return client;
}

/**
 * `chat.completions.parse` that never hands back garbled text (control characters where accents
 * should be; gpt-4.1 does it in roughly 1 of 6 SOAP extractions, on the "ó" of a movement name).
 * `retry` (extractions, which are saved into a locked record): ask again, up to twice, while the
 * whole call stays under 30 s of the 60 s webhook, and fail if it is still garbled (the flow keeps
 * its state, so the therapist sends it again). Without it (text only shown), the characters are
 * stripped.
 */
export async function parseChecked<P extends Parameters<OpenAI["chat"]["completions"]["parse"]>[0]>(
  params: P,
  options?: Parameters<OpenAI["chat"]["completions"]["parse"]>[1],
  retry = false,
) {
  const started = Date.now();
  let completion = await openai().chat.completions.parse(params, options);
  for (let attempt = 0; retry && attempt < RETRIES && hasControlChars(completion.choices[0]?.message.parsed); attempt++) {
    const left = Math.min(RETRY_BUDGET_MS, options?.timeout ?? RETRY_BUDGET_MS) - (Date.now() - started);
    if (left < 5_000) break;
    console.warn("[ai] garbled output, asking again", findControlChar(completion.choices[0]?.message.parsed));
    completion = await openai().chat.completions.parse(params, { ...options, timeout: Math.min(20_000, left), maxRetries: 0 });
  }
  const message = completion.choices[0]?.message;
  if (message && hasControlChars(message.parsed)) {
    console.warn("[ai] garbled output", retry ? "after a retry" : "stripped", findControlChar(message.parsed));
    message.parsed = finishParsed(message.parsed, retry);
  }
  return completion;
}
