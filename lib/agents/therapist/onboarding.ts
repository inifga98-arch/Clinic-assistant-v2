import "server-only";
import type { TherapistContext } from "@/lib/agents/types";
import { db } from "@/lib/db/server";
import { sendText } from "@/lib/whatsapp/send";
import { phoneVariants } from "@/lib/whatsapp/phone";
import { demoName, welcomeText } from "./onboarding-format";

// The first message a therapist ever sends gets a short tour (onboarding piece 2), then their
// message is handled as usual. "First" = the only inbound message stored for their number (the
// router stores it before routing), so nothing extra is saved. Never blocks the message.

/** True when the tour was sent (the menu then skips its own greeting). */
export async function welcomeIfFirstContact(ctx: TherapistContext): Promise<boolean> {
  const { therapist, message } = ctx;
  try {
    const { count, error } = await db()
      .from("messages")
      .select("id", { count: "exact", head: true })
      .in("phone", phoneVariants(message.phone))
      .eq("direction", "in");
    if (error || count !== 1) return false;
    const [{ data: clinic }, { data: demo }] = await Promise.all([
      db().from("clinics").select("name").eq("id", therapist.clinic_id).maybeSingle(),
      db()
        .from("patients")
        .select("full_name")
        .eq("assigned_therapist_id", therapist.id)
        .eq("full_name", demoName(therapist.full_name))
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
