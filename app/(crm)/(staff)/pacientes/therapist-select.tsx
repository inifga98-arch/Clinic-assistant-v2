"use client";

import type { TherapistOption } from "../../_lib/patient-list";

/** Applies the filter as soon as a therapist is picked (the form's button still works without JS). */
export function TherapistSelect({ options }: { options: TherapistOption[] }) {
  const selected = options.find((o) => o.selected)?.value;
  return (
    <select
      key={selected /* re-mount when a link (e.g. "Quitar filtros") changes the filter */}
      id="terapeuta"
      name="terapeuta"
      defaultValue={selected}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className="block w-full min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base shadow-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 sm:w-64 sm:text-sm"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
