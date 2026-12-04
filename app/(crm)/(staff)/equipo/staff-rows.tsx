import Link from "next/link";
import type { StaffListRow } from "../../_lib/staff-logic";

const dash = <span className="text-neutral-400">—</span>;

function Badges({ row }: { row: StaffListRow }) {
  return row.badges.map((b) => (
    <span
      key={b}
      className={`ml-2 inline-flex items-center rounded-full px-2 py-0.5 align-middle text-xs font-medium ${
        b === "Admin" ? "bg-teal-50 text-teal-800" : "bg-neutral-100 text-neutral-700"
      }`}
    >
      {b}
    </span>
  ));
}

/** Patients left on someone out of the team or on a coordinator: open their page to pass them on. */
function Leftover({ row }: { row: StaffListRow }) {
  if (!row.leftover) return null;
  return (
    <span className="ml-2 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-medium text-amber-900">
      {row.leftover}
    </span>
  );
}

function Patients({ row }: { row: StaffListRow }) {
  if (row.patients === null) return dash;
  if (!row.patientsHref) return <span className="text-neutral-700">{row.patients}</span>;
  return (
    <Link href={row.patientsHref} className="text-teal-700 hover:text-teal-900 hover:underline">
      {row.patients} <span className="sr-only">pacientes activos, ver la lista</span>
    </Link>
  );
}

/** An email that may wrap only after the "@". */
function Email({ email }: { email: string | null }) {
  if (!email) return dash;
  const at = email.indexOf("@");
  return (
    <>
      {email.slice(0, at + 1)}
      <wbr />
      {email.slice(at + 1)}
    </>
  );
}

/** From `md` up: one row per person; the name opens their page. */
export function StaffTable({ rows }: { rows: StaffListRow[] }) {
  const th = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-neutral-500";
  const td = "px-3 py-3 align-top text-sm";
  return (
    <div className="mt-4 hidden overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm md:block">
      <table className="w-full">
        <thead className="border-b border-neutral-200 bg-neutral-50">
          <tr>
            <th scope="col" className={th}>Nombre</th>
            <th scope="col" className={th}>Rol</th>
            <th scope="col" className={th}>Teléfono</th>
            <th scope="col" className={th}>Correo</th>
            <th scope="col" className={th}>Cédula</th>
            <th scope="col" className={`${th} text-right`}>Pacientes activos</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-neutral-50">
              <td className={td}>
                <Link href={r.href} className="font-medium text-neutral-900 hover:text-teal-800 hover:underline">
                  {r.name}
                </Link>
                <Badges row={r} />
                <Leftover row={r} />
              </td>
              <td className={`${td} whitespace-nowrap text-neutral-700`}>{r.role}</td>
              <td className={`${td} whitespace-nowrap text-neutral-700`}>{r.phone ?? dash}</td>
              <td className={`${td} text-neutral-700`}>
                <Email email={r.email} />
              </td>
              <td className={`${td} text-neutral-700`}>{r.license ?? dash}</td>
              <td className={`${td} text-right`}>
                <Patients row={r} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Below `md`: one card per person; the whole card opens their page. */
export function StaffCards({ rows }: { rows: StaffListRow[] }) {
  return (
    <ul className="mt-4 space-y-2 md:hidden">
      {rows.map((r) => (
        <li key={r.id} className="rounded-xl border border-neutral-200 bg-white shadow-sm">
          <Link href={r.href} className="block p-4 hover:bg-neutral-50">
            <p className="font-medium text-neutral-900">
              {r.name}
              <Badges row={r} />
              <Leftover row={r} />
            </p>
            <p className="mt-0.5 text-sm text-neutral-600">
              {r.role}
              {r.patients !== null && ` · ${r.patients === 1 ? "1 paciente activo" : `${r.patients} pacientes activos`}`}
            </p>
            {(r.phone || r.email) && (
              <p className="mt-2 space-y-0.5 text-sm text-neutral-800">
                {r.phone && <span className="block">{r.phone}</span>}
                {r.email && (
                  <span className="block min-w-0 break-words">
                    <Email email={r.email} />
                  </span>
                )}
              </p>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** People who left: folded, name and role only; each opens their page (to reactivate). */
export function FormerStaff({ rows }: { rows: StaffListRow[] }) {
  if (!rows.length) return null;
  return (
    <details className="group mt-8" open={rows.some((r) => r.leftover !== null)}>
      <summary className="cursor-pointer select-none text-sm font-medium text-neutral-700 hover:text-neutral-900">
        Fuera del equipo ({rows.length})
      </summary>
      <ul className="mt-3 divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-white shadow-sm">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={r.href} className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm hover:bg-neutral-50">
              <span className="font-medium text-neutral-800">
                {r.name}
                <Leftover row={r} />
              </span>
              <span className="text-neutral-500">{r.role}</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
