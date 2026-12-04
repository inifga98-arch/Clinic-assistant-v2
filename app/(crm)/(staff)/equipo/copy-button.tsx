"use client";

import { useState } from "react";

/** Copies the message; says so for a moment. Without clipboard access the text can still be selected. */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
    setTimeout(() => setCopied(null), 2500);
  }
  return (
    <>
      <button
        type="button"
        onClick={copy}
        className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
      >
        {copied === "yes" ? "Copiado ✓" : "Copiar mensaje"}
      </button>
      <span role="status" className="sr-only">
        {copied === "yes" ? "Mensaje copiado" : ""}
      </span>
      {copied === "no" && <span className="text-sm text-neutral-600">No se pudo copiar: selecciona el texto y cópialo.</span>}
    </>
  );
}
