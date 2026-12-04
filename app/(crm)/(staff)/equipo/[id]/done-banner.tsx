"use client";

import { useEffect, useState } from "react";

/**
 * The "Cambios guardados" / "Listo" note after an action redirected here with ?hecho=…. It drops
 * the query from the address once shown (a refresh doesn't repeat it) and hides on the next form
 * submit, so an old note never sits next to a new error.
 */
export function DoneBanner({ text, warn }: { text: string; warn?: boolean }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    const hide = () => setShown(false);
    document.addEventListener("submit", hide);
    return () => document.removeEventListener("submit", hide);
  }, []);
  if (!shown) return null;
  return (
    <p
      role="status"
      className={`mt-4 rounded-lg border px-4 py-3 text-sm ${warn ? "border-amber-200 bg-amber-50 text-amber-900" : "border-teal-200 bg-teal-50 text-teal-900"}`}
    >
      {text}
    </p>
  );
}
