"use client";

import { useState } from "react";

/** The search box. Keeps focus across searches and follows the address ("Quitar filtros" clears it). */
export function SearchInput({ q }: { q: string }) {
  const [value, setValue] = useState(q);
  const [shown, setShown] = useState(q);
  if (q !== shown) {
    setShown(q);
    setValue(q);
  }
  return (
    <input
      id="q"
      name="q"
      type="search"
      value={value}
      onChange={(e) => setValue(e.currentTarget.value)}
      placeholder="Buscar por nombre o teléfono"
      autoComplete="off"
      enterKeyHint="search"
      maxLength={100}
      className="block w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base shadow-sm outline-none placeholder:text-neutral-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 sm:flex-1 sm:text-sm"
    />
  );
}
