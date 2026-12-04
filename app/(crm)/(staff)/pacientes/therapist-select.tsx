"use client";

import { useState } from "react";
import type { TherapistOption } from "../../_lib/patient-list";

/**
 * Applies the filter as soon as a therapist is picked (the form's button still works without JS).
 * Controlled and never re-mounted, so focus stays here while the results reload: a keyboard user
 * can arrow through the options one by one. Follows the address when a link changes the filter.
 */
export function TherapistSelect({ options }: { options: TherapistOption[] }) {
  const selected = options.find((o) => o.selected)?.value ?? options[0]?.value ?? "";
  const [value, setValue] = useState(selected);
  const [shown, setShown] = useState(selected);
  if (selected !== shown) {
    setShown(selected);
    setValue(selected);
  }
  return (
    <select
      id="terapeuta"
      name="terapeuta"
      value={value}
      onChange={(e) => {
        setValue(e.currentTarget.value);
        e.currentTarget.form?.requestSubmit();
      }}
      className="block w-full min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base shadow-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 sm:w-64 sm:flex-none sm:text-sm"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
