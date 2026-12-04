import "server-only";
import { db } from "@/lib/db/server";
import type { Therapist } from "@/lib/db/types";
import { normalizePhone, phoneVariants } from "@/lib/whatsapp/phone";
import { sendTemplate, sendText } from "@/lib/whatsapp/send";
import { chooseChannel, flattenForTemplate, withinWindow } from "./notify-logic";

// Messages Bitácora starts (W5). Owner: Person 3.
// WhatsApp only delivers free text inside the 24 h window after the person's last message.
// Outside it, only an approved template arrives. These helpers pick the right one.

export type NoticeResult = "text" | "template" | "failed";

/** When this phone last wrote to us (any message we logged as incoming), or null. */
export async function lastInboundAt(phone: string): Promise<Date | null> {
  const { data, error } = await db()
    .from("messages")
    .select("created_at")
    .in("phone", phoneVariants(phone))
    .eq("direction", "in")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ created_at: string }>();
  if (error) {
    console.error("[notify] could not read last inbound message", error.message);
    return null;
  }
  return data ? new Date(data.created_at) : null;
}

/**
 * One generic notice to a therapist: red-flag alerts, patient questions (P-7), "wants to
 * resume", reminder pauses (P-9), and Flow F's handover notice.
 *
 * Inside the therapist's 24 h window: `text` as written. Outside it: the approved template
 * TWILIO_TEMPLATE_NOTICE ("Bitácora: {{1}}") with the text on one line. With no template
 * configured, free text is tried anyway and the risk is logged.
 * Never throws: returns "failed" so callers can tell the patient honestly.
 */
export async function notifyTherapist(therapist: Pick<Therapist, "id" | "phone">, text: string): Promise<NoticeResult> {
  if (!therapist.phone) return "failed";
  const phone = normalizePhone(therapist.phone);
  try {
    const template = process.env.TWILIO_TEMPLATE_NOTICE;
    const channel = chooseChannel(withinWindow(await lastInboundAt(phone)), template);
    if (channel === "template") {
      await sendTemplate(phone, template!, { "1": flattenForTemplate(text) });
      return "template";
    }
    if (channel === "text_risky") {
      console.warn("[notify] therapist outside the 24 h window and TWILIO_TEMPLATE_NOTICE is not set; sending text", therapist.id);
    }
    await sendText(phone, text);
    return "text";
  } catch (err) {
    console.error("[notify] notice to therapist failed", therapist.id, err);
    return "failed";
  }
}

/** The patient's active assigned therapist, or null. Kept after a discharge (0006). */
export async function therapistOf(assignedTherapistId: string | null): Promise<Therapist | null> {
  if (!assignedTherapistId) return null;
  const { data, error } = await db()
    .from("therapists")
    .select("*")
    .eq("id", assignedTherapistId)
    .eq("active", true)
    .maybeSingle<Therapist>();
  if (error) {
    console.error("[notify] could not load therapist", assignedTherapistId, error.message);
    return null;
  }
  return data;
}
