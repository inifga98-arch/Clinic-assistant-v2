import "server-only";
import OpenAI from "openai";
import { requireEnv } from "@/lib/env";
import { hasControlChars, stripControlChars } from "./clean";

let client: OpenAI | null = null;

export function openai(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY"), timeout: 45_000, maxRetries: 1 }); // stay inside the 60 s webhook limit
  return client;
}

/**
 * `chat.completions.parse` that never hands back garbled text (control characters where accents
 * should be, seen in the pilot rehearsal). `retry`: ask once more (extractions, which are saved
 * into the record); without it, or if the retry is garbled too, the characters are stripped.
 */
export async function parseChecked<P extends Parameters<OpenAI["chat"]["completions"]["parse"]>[0]>(
  params: P,
  options?: Parameters<OpenAI["chat"]["completions"]["parse"]>[1],
  retry = false,
) {
  let completion = await openai().chat.completions.parse(params, options);
  const garbled = () => hasControlChars(completion.choices[0]?.message.parsed);
  if (garbled() && retry) {
    console.warn("[ai] garbled output, asking again");
    completion = await openai().chat.completions.parse(params, options);
  }
  if (garbled()) {
    console.warn("[ai] garbled output, stripping control characters");
    const message = completion.choices[0].message;
    message.parsed = stripControlChars(message.parsed);
  }
  return completion;
}
