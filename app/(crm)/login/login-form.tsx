"use client";

import { useActionState, useState } from "react";
import { sendLoginLink, type LoginState } from "./actions";

const IDLE: LoginState = { status: "idle" };

/** The email form, then the "check your email" message. "Usar otro correo" starts over. */
export function LoginForm() {
  const [attempt, setAttempt] = useState(0);
  return <Form key={attempt} onRestart={() => setAttempt((n) => n + 1)} />;
}

function Form({ onRestart }: { onRestart: () => void }) {
  const [state, action, pending] = useActionState(sendLoginLink, IDLE);

  if (state.status === "sent") {
    return (
      <div role="status" className="space-y-4">
        <p className="text-base leading-relaxed">
          Si <strong className="break-all">{state.email}</strong> está registrado en la clínica, te llegó un enlace
          para entrar.
        </p>
        <p className="text-sm leading-relaxed text-neutral-600">
          Ábrelo en este mismo navegador. Si no lo ves en unos minutos, revisa la carpeta de spam.
        </p>
        <button
          type="button"
          onClick={onRestart}
          className="text-sm font-medium text-teal-700 underline underline-offset-4 hover:text-teal-900"
        >
          Usar otro correo
        </button>
      </div>
    );
  }

  const error = state.status === "error" ? state : null;
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="email" className="block text-sm font-medium text-neutral-800">
          Correo electrónico
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={error?.email ?? ""}
          placeholder="tu@clinica.com"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "email-error" : undefined}
          className="block w-full rounded-lg border border-neutral-300 bg-white px-3 py-3 text-base shadow-sm outline-none placeholder:text-neutral-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30"
        />
        {error && (
          <p id="email-error" role="alert" className="text-sm text-red-700">
            {error.message}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-teal-700 px-4 py-3 text-base font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60"
      >
        {pending ? "Enviando…" : "Enviar enlace de acceso"}
      </button>
    </form>
  );
}
