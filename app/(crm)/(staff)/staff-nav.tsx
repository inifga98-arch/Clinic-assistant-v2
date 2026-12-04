"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/pacientes", label: "Pacientes" },
  { href: "/equipo", label: "Equipo" },
];

/** Admins' sections, under the header. The current one is marked (and announced by screen readers). */
export function StaffNav() {
  const path = usePathname();
  return (
    <nav aria-label="Secciones" className="mx-auto flex max-w-6xl gap-1 px-4">
      {LINKS.map((l) => {
        const current = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={current ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              current
                ? "border-teal-700 text-teal-800"
                : "border-transparent text-neutral-600 hover:border-neutral-300 hover:text-neutral-900"
            }`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
