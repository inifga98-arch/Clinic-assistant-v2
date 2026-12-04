"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { FormState } from "./actions";

type Values = Record<string, string>;

const input =
  "block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base shadow-sm outline-none placeholder:text-neutral-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 aria-[invalid=true]:border-red-500 sm:text-sm";

function Field(props: {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: (a11y: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const { name, label, required, hint, error } = props;
  const id = `f-${name}`;
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-neutral-800">
        {label}
        {required && <span className="text-neutral-500"> (obligatorio)</span>}
      </label>
      {props.children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described })}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-neutral-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

const ROLES = [
  { value: "therapist", label: "Terapeuta", hint: "Usa Bitácora por WhatsApp y lleva pacientes." },
  { value: "coordinator", label: "Coordinación", hint: "Solo el CRM: ve a los pacientes de la clínica, no lleva pacientes." },
];

/**
 * Agregar persona and Editar. Works without JavaScript (the phone and cédula fields then stay
 * visible; the server ignores them for Coordinación). Keeps what was typed when the server refuses.
 */
export function StaffForm(props: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: Values;
  mode: "add" | "edit";
  isSelf?: boolean;
  cancelHref: string;
}) {
  const [state, action, pending] = useActionState(props.action, null);
  // A new key after each refusal re-mounts the inputs with what was typed (React clears a form
  // after its action).
  return <Fields key={state?.attempt ?? 0} {...props} state={state} formAction={action} pending={pending} />;
}

function Fields(props: {
  formAction: (formData: FormData) => void;
  state: FormState;
  pending: boolean;
  initial: Values;
  mode: "add" | "edit";
  isSelf?: boolean;
  cancelHref: string;
}) {
  const { state, pending, mode, isSelf } = props;
  const values = state?.values ?? props.initial;
  const errors = state?.errors ?? {};
  const [role, setRole] = useState(values.role === "coordinator" ? "coordinator" : "therapist");
  const therapist = role === "therapist";
  const fieldErrors = Object.keys(errors).filter((k) => k !== "form").length;

  return (
    <form action={props.formAction} noValidate className="space-y-5">
      {(errors.form || fieldErrors > 0) && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {errors.form ?? "Revisa los campos marcados."}
          {state?.reactivate && (
            <>
              {" "}
              <Link href={`/equipo/${state.reactivate.id}`} className="font-medium underline underline-offset-2">
                Ver a {state.reactivate.name}
              </Link>
            </>
          )}
        </div>
      )}

      <Field name="full_name" label="Nombre completo" required error={errors.full_name}>
        {(a) => (
          <input {...a} name="full_name" type="text" autoComplete="off" defaultValue={values.full_name ?? ""} placeholder="Nombre y apellido" className={input} />
        )}
      </Field>

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium text-neutral-800">Rol</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {ROLES.map((r) => (
            <label
              key={r.value}
              className="flex cursor-pointer gap-3 rounded-lg border border-neutral-300 bg-white p-3 shadow-sm has-[:checked]:border-teal-600 has-[:checked]:ring-2 has-[:checked]:ring-teal-600/30"
            >
              <input
                type="radio"
                name="role"
                value={r.value}
                checked={role === r.value}
                onChange={() => setRole(r.value)}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <span className="block text-sm font-medium text-neutral-900">{r.label}</span>
                <span className="block text-sm text-neutral-500">{r.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.role && <p className="text-sm text-red-700">{errors.role}</p>}
        {mode === "edit" && props.initial.role === "therapist" && role === "coordinator" && (
          <p className="text-sm text-amber-800">Dejará de usar Bitácora por WhatsApp.</p>
        )}
      </fieldset>

      {therapist && (
        <Field
          name="phone"
          label="WhatsApp"
          required
          hint={
            mode === "edit" && props.initial.phone
              ? "Si lo cambias, su WhatsApp anterior deja de funcionar con Bitácora."
              : "El número con el que escribe a Bitácora, a 10 dígitos."
          }
          error={errors.phone}
        >
          {(a) => (
            <input {...a} name="phone" type="tel" inputMode="tel" autoComplete="off" defaultValue={values.phone ?? ""} placeholder="55 1234 5678" className={input} />
          )}
        </Field>
      )}

      <Field
        name="email"
        label="Correo"
        required={!therapist}
        hint={
          isSelf
            ? "Es tu correo para entrar. Si lo cambias, tendrás que entrar otra vez con el nuevo."
            : therapist
              ? "Para entrar al CRM. Sin correo usa solo WhatsApp."
              : "Para entrar al CRM: le llega un enlace a este correo."
        }
        error={errors.email}
      >
        {(a) => (
          <input
            {...a}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={values.email ?? ""}
            placeholder="nombre@clinica.com"
            className={input}
          />
        )}
      </Field>

      {therapist && (
        <Field name="license_no" label="Cédula profesional" hint="Opcional. Sale en el expediente impreso." error={errors.license_no}>
          {(a) => (
            <input {...a} name="license_no" type="text" inputMode="numeric" autoComplete="off" defaultValue={values.license_no ?? ""} placeholder="12345678" className={`${input} sm:max-w-48`} />
          )}
        </Field>
      )}

      <div className="space-y-1.5">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            name="is_admin"
            defaultChecked={values.is_admin === "on"}
            aria-describedby="f-is_admin-hint"
            className="mt-1 size-4 accent-teal-700"
          />
          <span>
            <span className="block text-sm font-medium text-neutral-800">Puede administrar el equipo</span>
            <span id="f-is_admin-hint" className="block text-sm text-neutral-500">
              Agrega, edita y desactiva a personas del equipo.
            </span>
          </span>
        </label>
        {errors.is_admin && <p className="text-sm text-red-700">{errors.is_admin}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60"
        >
          {pending ? "Guardando…" : mode === "add" ? "Agregar persona" : "Guardar cambios"}
        </button>
        <Link href={props.cancelHref} className="rounded-lg px-3 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
