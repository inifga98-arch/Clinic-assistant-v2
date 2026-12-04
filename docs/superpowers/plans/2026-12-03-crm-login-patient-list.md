# CRM login and patient list: implementation plan

**Goal:** staff log in with a magic link and land on their clinic's patient list: search by name
or phone, filter by therapist, switch to discharged patients, log out; works on a phone.

**Spec:** `docs/superpowers/specs/2026-12-03-crm-login-patient-list-design.md`

**Architecture:** pure list logic in `app/(crm)/_lib/patient-list.ts` (checked by
`scripts/check-crm.mts`), a cached `getStaff()` data access layer, a Supabase server client from
the cookie, one auth route (`/auth/confirm`) that accepts both link formats, a root `proxy.ts`
that only refreshes the cookie and redirects logged-out visitors.

## Global constraints

- Pages read as the logged-in user (anon key + cookie, RLS). The service role only in the login
  action (is this email active staff?) and in the local `login-link` script.
- es-MX for everything users see; code and comments in English.
- `proxy.ts` never runs on `/api/*` and fails open when Supabase env vars are missing.
- Pure files have no runtime `@/` imports and no `server-only`.
- Teal accent (`teal-700`), white background, mobile first.

## Review focus

- No page or action renders data without `getStaff()`; the service role never reaches a page.
- Unknown emails get the same message and no email; the login page never reveals who is staff.
- Another therapist's practice patient never shows; coordinators see none.
- Unknown or tampered address values fall back to the default view.
- `/api/whatsapp` and `/api/cron/*` behave exactly as before.

### Task 1: list logic, test first — `app/(crm)/_lib/patient-list.ts`, `scripts/check-crm.mts`

**Produces:**
- `parseListParams(raw, viewer, therapistIds)` → `{ q, therapist: "all" | "none" | id, discharged }`.
  Default therapist: the viewer's id for `role = 'therapist'`, `"all"` for coordinators. Unknown
  ids and values fall back to the default; `q` trimmed and clipped to 100 chars.
- `normalize(text)`: lower case, no accents, single spaces.
- `matches(patient, q)`: every word of the query is found in the name (accent and case
  insensitive) or, for words with digits, in the phone's digits.
- `formatClinicDate(ts)` → "28 nov 2026" in America/Mexico_City; null → "—".
- `buildListView({ patients, staff, viewer, params, truncated })` → rows (display-ready DTO:
  name, subtitle, practice label, phone display + tel href, email, therapist name, dates,
  discharge date and reason), `count`, therapist options (active role therapist, the viewer
  first as "Tú"), status tab hrefs, and `empty`: `clinic` | `mine` | `discharged` | `match`.
- `listHref(params, changes)` for links that keep the other filters.

- [ ] Checks first (fail): accents and case ("lucia" → "Lucía"), multi-word, phone digits,
  therapist / none / all filters, coordinator vs therapist default, status, sort (last visit desc,
  never seen last, then name), practice rule (own visible with label, others hidden, coordinator
  none), unknown address values, date near midnight UTC, subtitles (diagnosis, then "Motivo: …",
  never for practice patients), empty-state choice, deactivated therapist's name still shown,
  "Sin asignar".
- [ ] Implement until `npm run check` passes; add the script to `npm run check`.

### Task 2: session plumbing — `_lib/supabase.ts`, `_lib/staff.ts`, `proxy.ts`

- [ ] `crmClient()` (server-only): `createServerClient` with `cookies()` `getAll`/`setAll`
  (setAll in a try: Server Components can't write cookies; the proxy refreshes instead).
- [ ] `getStaff()` (server-only, React `cache`): `getClaims()`; no claims → `redirect("/login")`;
  reads the clinic's active staff and the clinic name through RLS; no matching row →
  `redirect("/sin-acceso")`. Returns `{ viewer, clinicName, staff }` (no emails or phones of
  colleagues leave the server).
- [ ] `proxy.ts`: refresh cookies (with the cache headers the library passes), redirect
  logged-out visitors on protected paths to `/login`; public: `/login`, `/auth/*`, `/sin-acceso`.
  Matcher skips `api`, `_next/static`, `_next/image`, `favicon.ico` and image files.

### Task 3: login — `login/page.tsx`, `login/actions.ts`, `login/login-form.tsx`, `auth/confirm/route.ts`, `sin-acceso/page.tsx`

- [ ] Action: validate the email (es-MX error with an example); service-role check for an
  active staff row (ilike with escaped wildcards); only then `signInWithOtp` with
  `emailRedirectTo = <request origin>/auth/confirm`. Same sent state for every valid email.
  Supabase error for a staff email → "No pudimos enviar el enlace. Intenta de nuevo en unos
  minutos."
- [ ] Form (client, `useActionState`): pending state on the button, the sent message with the
  email shown and "Usar otro correo".
- [ ] `/auth/confirm`: `code` → `exchangeCodeForSession`; `token_hash` + `type` →
  `verifyOtp`; success → `/pacientes`; failure → `/login?error=enlace`.
- [ ] Logged-in visitor on `/login` → `/pacientes`. `/sin-acceso` shows the no-access text and
  "Cerrar sesión".
- [ ] `scripts/login-link.ts` (+ `npm run login-link -- <email>`): staff only, prints a
  `http://localhost:3000/auth/confirm?token_hash=…` link without sending an email.

### Task 4: list page — `(staff)/layout.tsx`, `(staff)/pacientes/page.tsx`, components, `error.tsx`

- [ ] Header: Bitácora · clinic, the viewer's name, "Cerrar sesión" (server action).
- [ ] Page: `getStaff()`, load up to 1,000 patients through RLS, `buildListView`, render: search
  (GET form), therapist select (submits on change, button without JS), Activos / Dados de baja
  tabs, count, table from `md`, cards below, empty states, 1,000-row notice.
- [ ] Results load inside a Suspense boundary (skeleton) so the form keeps focus; `error.tsx` in Spanish with "Intentar de nuevo".
- [ ] `app/page.tsx` → `redirect("/pacientes")`; `app/(crm)/README.md` updated.

### Task 5: verify

- [ ] `npm run typecheck` (0 `error TS`), `npm run lint`, `npm run check`, `npm run build`.
- [ ] Simulator: `npm run simulate -- --as "terapeuta simulador" "hola"` answers as before; a POST
  to `/api/whatsapp` without a signature still gets the route's own answer, not a redirect.
- [ ] Browser on localhost via `login-link`: list, search "lucia", therapist filter, "Dados de
  baja", empty states, logout, logged-out redirect, phone width, unknown email on `/login`.
- [ ] Fresh review of the whole branch; fix findings test first.
