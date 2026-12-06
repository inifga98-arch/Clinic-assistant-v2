import Link from "next/link";
import { logout } from "../_lib/auth-actions";
import { getStaff } from "../_lib/staff";
import { StaffNav } from "./staff-nav";

/** Header for logged-in pages. Pages call getStaff() themselves too (layouts don't re-run on navigation). */
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { viewer, clinicName } = await getStaff();
  return (
    <>
      <header className="sticky top-0 z-10 border-b print:hidden border-neutral-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <Link href="/pacientes" className="flex min-w-0 items-baseline gap-2">
            <span className="font-semibold tracking-tight text-teal-800">Bitácora</span>
            <span aria-hidden className="text-neutral-300">·</span>
            <span className="truncate text-sm text-neutral-600">{clinicName}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden max-w-56 truncate text-sm text-neutral-700 sm:inline">{viewer.fullName}</span>
            <form action={logout}>
              <button
                type="submit"
                className="rounded-md px-2 py-1.5 text-sm font-medium text-teal-700 hover:bg-teal-50 hover:text-teal-900"
              >
                Cerrar sesión
              </button>
            </form>
          </div>
        </div>
        {viewer.isAdmin && <StaffNav />}
      </header>
      {children}
    </>
  );
}
