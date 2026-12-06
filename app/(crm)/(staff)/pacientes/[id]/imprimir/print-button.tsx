"use client";

/** Opens the browser's print dialog, where "Guardar como PDF" or a printer is one click away. */
export function PrintButton({ disabled }: { disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      disabled={disabled}
      className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-neutral-300"
    >
      🖨️ Imprimir o guardar PDF
    </button>
  );
}
