import { redirect } from "next/navigation";

// The site's front door is the CRM: the patient list, or /login for visitors without a session.
export default function Home() {
  redirect("/pacientes");
}
