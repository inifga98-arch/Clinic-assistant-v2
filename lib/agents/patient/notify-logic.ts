// Pure rules for messages Bitácora starts (therapist notices, the plan message, reminder
// pauses). Owner: Person 3. No DB or "@/" imports, so scripts/check-patient.mts can test it.

/** WhatsApp's customer-service window: free text only within 24 h of the person's last message. */
export const WINDOW_MS = 24 * 60 * 60 * 1000;

/** True when `lastInboundAt` (their last message to us) opens the 24 h window at `now`. */
export function withinWindow(lastInboundAt: Date | string | null, now = new Date()): boolean {
  if (!lastInboundAt) return false;
  const t = new Date(lastInboundAt).getTime();
  return Number.isFinite(t) && now.getTime() - t < WINDOW_MS - 5 * 60 * 1000; // 5 min margin
}

export type Channel = "text" | "template" | "text_risky";

/**
 * How to reach someone: free text inside the window; the approved template outside it; and,
 * with no template configured, free text anyway (it only arrives if the window is open,
 * which we may not know about, e.g. a message sent from the Sandbox before we logged it).
 */
export function chooseChannel(inWindow: boolean, templateSid: string | null | undefined): Channel {
  if (inWindow) return "text";
  return templateSid ? "template" : "text_risky";
}

/**
 * A template variable can't hold line breaks, tabs or more than four spaces in a row
 * (Twilio error 21656 / Meta rule), and is capped at 1024 characters.
 */
export function flattenForTemplate(text: string, max = 900): string {
  const flat = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" · ")
    .replace(/[\t ]+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// ---------------------------------------------------------------- P-9 reminder pause

export interface ReminderRow {
  template_name: string;
  status: "scheduled" | "sent" | "answered" | "failed" | "cancelled";
  due_at: string;
}

export const PAUSE_MARKER = "reminders_paused";
export const MISSES_BEFORE_PAUSE = 2;

export type PauseDecision = "send" | "pause_and_notify" | "paused";

/**
 * P-9. `recent` is the patient's reminder rows, newest first, before today's.
 * - Paused (a pause marker newer than their last message to us): skip silently.
 * - The last MISSES_BEFORE_PAUSE exercise reminders were sent and never answered, and the
 *   patient hasn't written since the first of them: pause, and tell the therapist once.
 * - Otherwise send. Any message from the patient ends a pause.
 */
export function reminderPauseDecision(recent: ReminderRow[], lastInboundAt: Date | string | null): PauseDecision {
  const inbound = lastInboundAt ? new Date(lastInboundAt).getTime() : 0;
  const marker = recent.find((r) => r.template_name === PAUSE_MARKER);
  if (marker && new Date(marker.due_at).getTime() > inbound) return "paused";

  const reminders = recent.filter((r) => r.template_name !== PAUSE_MARKER && r.status !== "cancelled" && r.status !== "scheduled");
  const last = reminders.slice(0, MISSES_BEFORE_PAUSE);
  if (last.length < MISSES_BEFORE_PAUSE) return "send";
  if (!last.every((r) => r.status === "sent")) return "send";
  const oldest = new Date(last[last.length - 1].due_at).getTime();
  if (inbound > oldest) return "send"; // they wrote after a reminder, just didn't check in
  if (marker && new Date(marker.due_at).getTime() > oldest) return "paused";
  return "pause_and_notify";
}
