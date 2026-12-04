// Run the reminder scheduler once from a terminal (the cron endpoint does the same).
//
//   npm run reminders -- --dry                        print instead of sending
//   npm run reminders -- --dry --now 2026-11-24T19:05  pretend it's that clinic time
//   npm run reminders -- --dry --phone "+52 55 0000 9101"  only this patient (safe on the shared DB)
//
// Without --dry, reminders go out through Twilio for real. Uses the shared Supabase database.

import { runReminders } from "@/lib/agents/patient/reminders";
import { db } from "@/lib/db/server";
import { phoneVariants } from "@/lib/whatsapp/phone";
import { setTransport } from "@/lib/whatsapp/send";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const nowArg = args[args.indexOf("--now") + 1];
const now = args.includes("--now") && nowArg ? new Date(`${nowArg.slice(0, 16)}:00-06:00`) : new Date();
const phoneArg = args.includes("--phone") ? args[args.indexOf("--phone") + 1] : null;

if (dry) {
  setTransport(async (msg) => {
    const text = msg.kind === "text" ? msg.body : `[template ${msg.contentSid}] ${JSON.stringify(msg.variables)}`;
    console.log(`\n  Bitácora → ${msg.to}:\n${text.replace(/^/gm, "    ")}`);
    return `SIM${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  });
}

async function main() {
  console.log(`Reminder run at ${now.toISOString()}${dry ? " (dry run, nothing is sent)" : ""}`);
  let only: string | undefined;
  if (phoneArg) {
    const { data, error } = await db().from("patients").select("id, full_name").in("phone", phoneVariants(phoneArg)).maybeSingle<{ id: string; full_name: string }>();
    if (error || !data) throw new Error(`No patient with phone ${phoneArg}${error ? `: ${error.message}` : ""}`);
    only = data.id;
    console.log(`Only ${data.full_name}`);
  }
  const result = await runReminders(now, { only });
  console.log(`\n${JSON.stringify(result)}`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
