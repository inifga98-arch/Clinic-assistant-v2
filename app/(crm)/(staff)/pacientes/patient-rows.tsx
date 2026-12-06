import Link from "next/link";
import type { ListRow } from "../../_lib/patient-list";

// Each name opens the patient page (C-3, C-4).

function PracticeBadge() {
  return (
    <span className="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-medium text-amber-900">
      Práctica
    </span>
  );
}

function Phone({ row }: { row: ListRow }) {
  if (!row.phone || !row.phoneHref) return <span className="text-neutral-400">—</span>;
  return (
    <a href={row.phoneHref} className="whitespace-nowrap text-teal-700 hover:text-teal-900 hover:underline">
      {row.phone}
    </a>
  );
}

/** An email that may wrap only after the "@" (never mid-word); a very long one scrolls the table. */
function Email({ email }: { email: string }) {
  const at = email.indexOf("@");
  if (at < 0) return <>{email}</>;
  return (
    <>
      {email.slice(0, at + 1)}
      <wbr />
      {email.slice(at + 1)}
    </>
  );
}

const Discharge = ({ row }: { row: ListRow }) => (
  <>
    <span className="whitespace-nowrap">{row.dischargedOn}</span>
    {row.dischargeReason && <span className="block text-xs text-neutral-500">{row.dischargeReason}</span>}
  </>
);

/** From `md` up: one row per patient. */
export function PatientTable({ rows, discharged }: { rows: ListRow[]; discharged: boolean }) {
  const th = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-neutral-500";
  const td = "px-3 py-3 align-top text-sm";
  return (
    <div className="mt-2 hidden overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm md:block">
      <table className="w-full">
        <thead className="border-b border-neutral-200 bg-neutral-50">
          <tr>
            <th scope="col" className={th}>Nombre</th>
            <th scope="col" className={th}>Teléfono</th>
            <th scope="col" className={th}>Correo</th>
            <th scope="col" className={th}>Terapeuta</th>
            {!discharged && <th scope="col" className={th}>Primera visita</th>}
            <th scope="col" className={th}>Última visita</th>
            {discharged && <th scope="col" className={th}>Baja</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-neutral-50">
              <td className={td}>
                <Link href={`/pacientes/${r.id}`} className="font-medium text-teal-800 hover:text-teal-950 hover:underline">
                  {r.name}
                </Link>
                {r.practice && <PracticeBadge />}
                {r.subtitle && <span className="mt-0.5 block text-xs text-neutral-500">{r.subtitle}</span>}
              </td>
              <td className={td}>
                <Phone row={r} />
              </td>
              <td className={`${td} text-neutral-700`}>
                {r.email ? <Email email={r.email} /> : <span className="text-neutral-400">—</span>}
              </td>
              <td className={`${td} text-neutral-700`}>{r.therapist}</td>
              {!discharged && <td className={`${td} whitespace-nowrap text-neutral-700`}>{r.firstVisit}</td>}
              <td className={`${td} whitespace-nowrap text-neutral-700`}>{r.lastVisit}</td>
              {discharged && (
                <td className={`${td} text-neutral-700`}>
                  <Discharge row={r} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Below `md` (phones): one card per patient with what a therapist needs at a glance. */
export function PatientCards({ rows, discharged }: { rows: ListRow[]; discharged: boolean }) {
  return (
    <ul className="mt-2 space-y-2 md:hidden">
      {rows.map((r) => (
        <li key={r.id} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="font-medium">
            <Link href={`/pacientes/${r.id}`} className="text-teal-800 hover:text-teal-950 hover:underline">
              {r.name}
            </Link>
            {r.practice && <PracticeBadge />}
          </p>
          {r.subtitle && <p className="mt-0.5 text-sm text-neutral-500">{r.subtitle}</p>}
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-neutral-500">Terapeuta</dt>
            <dd className="text-neutral-800">{r.therapist}</dd>
            <dt className="text-neutral-500">Última visita</dt>
            <dd className="text-neutral-800">{r.lastVisit}</dd>
            {discharged && (
              <>
                <dt className="text-neutral-500">Baja</dt>
                <dd className="text-neutral-800">
                  <Discharge row={r} />
                </dd>
              </>
            )}
            <dt className="text-neutral-500">Teléfono</dt>
            <dd>
              <Phone row={r} />
            </dd>
            {r.email && (
              <>
                <dt className="text-neutral-500">Correo</dt>
                <dd className="min-w-0 text-neutral-800 [overflow-wrap:anywhere]">{r.email}</dd>
              </>
            )}
          </dl>
        </li>
      ))}
    </ul>
  );
}
