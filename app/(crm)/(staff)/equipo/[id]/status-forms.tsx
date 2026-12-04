"use client";

import { useActionState } from "react";
import type { ActionState } from "../actions";

const danger =
  "rounded-lg bg-red-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60";

/** Desactivar (or finish passing on the patients of someone already out). */
export function DeactivateForm(props: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  patients: number;
  receivers: { id: string; full_name: string }[];
  button: string;
}) {
  const [state, action, pending] = useActionState(props.action, null);
  return (
    <form action={action} className="mt-4 space-y-4">
      {props.patients > 0 && (
        <div className="space-y-1.5">
          <label htmlFor="receiver" className="block text-sm font-medium text-neutral-800">
            {props.patients === 1 ? "Pasa su paciente a" : `Pasa sus ${props.patients} pacientes a`}
          </label>
          <select
            id="receiver"
            name="receiver"
            required
            defaultValue=""
            className="block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base shadow-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 sm:max-w-sm sm:text-sm"
          >
            <option value="" disabled>
              Elige a quién
            </option>
            {props.receivers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name}
              </option>
            ))}
          </select>
        </div>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={danger}>
        {pending ? "Un momento…" : props.button}
      </button>
    </form>
  );
}

export function ReactivateForm(props: { action: (prev: ActionState) => Promise<ActionState> }) {
  const [state, action, pending] = useActionState(props.action, null);
  return (
    <form action={action} className="mt-4 space-y-3">
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-60"
      >
        {pending ? "Un momento…" : "Reactivar"}
      </button>
    </form>
  );
}
