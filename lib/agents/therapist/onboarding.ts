import "server-only";
import type { TherapistContext } from "@/lib/agents/types";
import { db } from "@/lib/db/server";
import { sendText } from "@/lib/whatsapp/send";
import { phoneVariants } from "@/lib/whatsapp/phone";
import { DEMO_REASON, welcomeText } from "./onboarding-format";

// The first message a therapist sends after being registered gets a short tour (onboarding piece
// 2), then their message is handled as usual. "First" = the earliest inbound message stored for
// their number since the therapist row was created: messages from before registration don't count,
// and of a quick burst only the earliest gets it. Nothing extra is saved. Never blocks the message.

/** True when the tour was sent (the menu then skips its own greeting). */
export async function welcomeIfFirstContact(ctx: TherapistContext): Promise<boolean> {
  const { therapist, message } = ctx;
  try {
    const { data: first, error } = await db()
      .from("messages")
      .select("twilio_sid")
      .in("phone", phoneVariants(message.phone))
      .eq("direction", "in")
      .gte("created_at", therapist.created_at)
      .order("created_at", { ascending: true })
      .limit(1);
    if (error || first?.[0]?.twilio_sid !== message.sid) return false;
    const [{ data: clinic }, { data: demo }] = await Promise.all([
      db().from("clinics").select("name").eq("id", therapist.clinic_id).maybeSingle(),
      db()
        .from("patients")
        .select("full_name")
        .eq("assigned_therapist_id", therapist.id)
        .eq("intake_reason", DEMO_REASON)
        .eq("status", "active")
        .limit(1),
    ]);
    const firstName = therapist.full_name.split(" ")[0];
    await sendText(message.phone, welcomeText(firstName, (clinic?.name as string | undefined) ?? "la clínica", (demo?.[0]?.full_name as string | undefined) ?? null));
    return true;
  } catch (err) {
    console.error("[onboarding] welcome failed", therapist.id, err);
    return false;
  }
}
