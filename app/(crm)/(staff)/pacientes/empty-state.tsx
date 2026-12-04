import Link from "next/link";
import type { EmptyState as Empty } from "../../_lib/patient-list";

const linkClass =
  "mt-4 inline-block rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-teal-700 hover:bg-neutral-50 hover:text-teal-900";

/** Every empty list says why and, when there is one, the next step. Wording avoids gendered words. */
export function EmptyState({ empty }: { empty: Empty }) {
  return (
    <div className="mt-6 rounded-xl border border-dashed border-neutral-300 bg-white px-6 py-12 text-center">
      {empty.kind === "clinic" && (
        <p className="text-neutral-700">
          Aún no hay pacientes. Se registran desde WhatsApp con <strong>Nuevo paciente</strong>.
        </p>
      )}
      {empty.kind === "mine" && (
        <>
          <p className="text-neutral-700">
            {empty.discharged ? "No tienes pacientes dados de baja." : "Aún no tienes pacientes a tu cargo."}
          </p>
          <Link href={empty.allHref} scroll={false} className={linkClass}>
            Ver los de todo el equipo
          </Link>
        </>
      )}
      {empty.kind === "discharged" && <p className="text-neutral-700">No hay pacientes dados de baja.</p>}
      {empty.kind === "no-active" && (
        <>
          <p className="text-neutral-700">No hay pacientes activos.</p>
          <Link href={empty.dischargedHref} scroll={false} className={linkClass}>
            Ver dados de baja
          </Link>
        </>
      )}
      {empty.kind === "match" && (
        <>
          <p className="text-neutral-700">
            {empty.q ? <>No hay pacientes que coincidan con «{empty.q}».</> : "No hay pacientes con estos filtros."}
          </p>
          <Link href={empty.clearHref} scroll={false} className={linkClass}>
            Quitar filtros
          </Link>
        </>
      )}
    </div>
  );
}
