"use server";

import { redirect } from "next/navigation";
import { crmClient } from "./supabase";

/** "Cerrar sesión": ends this browser's session only, so a phone stays logged in. */
export async function logout(): Promise<void> {
  const supabase = await crmClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
