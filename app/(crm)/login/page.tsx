import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sessionEmail } from "../_lib/supabase";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar · Bitácora" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (await sessionEmail()) redirect("/pacientes");
  const query = await searchParams;
  const badLink = query.error === "enlace";
  const newEmail = query.aviso === "correo";

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-12">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-teal-800">Bitácora</h1>
        <p className="mt-1 text-neutral-600">Expediente clínico de tu clínica</p>
      </div>
      {badLink && (
        <p role="alert" className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          El enlace ya no es válido: caducó, ya se usó o se abrió en otro navegador. Pide uno nuevo y ábrelo en este
          mismo navegador.
        </p>
      )}
      {newEmail && (
        <p role="status" className="mb-6 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2.5 text-sm text-teal-900">
          Guardamos tu correo nuevo. Entra con él.
        </p>
      )}
      <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-6">
        <LoginForm />
      </div>
      <p className="mt-6 text-sm leading-relaxed text-neutral-500">
        Te mandamos un enlace a tu correo para entrar, sin contraseña.
      </p>
    </main>
  );
}
