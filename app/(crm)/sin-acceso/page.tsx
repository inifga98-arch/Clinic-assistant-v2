import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { logout } from "../_lib/auth-actions";
import { lookupStaff } from "../_lib/staff";

export const metadata: Metadata = { title: "Sin acceso · Bitácora" };

/** Logged in, but the email is not an active staff member of any clinic. */
export default async function NoAccessPage() {
  const found = await lookupStaff();
  if (found.kind === "no-session") redirect("/login");
  if (found.kind === "staff") redirect("/pacientes"); // e.g. given access since, or an old bookmark

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight text-teal-800">Bitácora</h1>
      <div className="mt-8 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
        <p className="text-base leading-relaxed">Tu correo no tiene acceso a Bitácora. Pide a la clínica que te dé de alta.</p>
        <p className="mt-2 break-all text-sm text-neutral-500">{found.email}</p>
        <form action={logout} className="mt-5">
          <button
            type="submit"
            className="w-full rounded-lg border border-neutral-300 bg-white px-4 py-3 text-base font-medium text-neutral-800 hover:bg-neutral-50"
          >
            Cerrar sesión
          </button>
        </form>
      </div>
    </main>
  );
}
