import type { evaluationView, Line, TimelineEntry } from "../../../_lib/patient-page";
import { AddendumForm } from "./addendum-form";

/** What a therapist needs to add an addendum (C-8); null for coordinators. */
export type AddendumContext = { patientId: string; signer: string } | null;

// The patient page's two sections. Server components: collapsing uses <details>, no JavaScript.

function Lines({ lines }: { lines: Line[] }) {
  return (
    <dl className="space-y-1 text-sm">
      {lines.map((l, i) => (
        <div key={`${l.label}-${i}`} className="sm:flex sm:gap-2">
          <dt className="shrink-0 font-medium text-neutral-600">{l.label}:</dt>
          <dd className="min-w-0 whitespace-pre-line text-neutral-900 [overflow-wrap:anywhere]">{l.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EvaluationSection({ evaluation }: { evaluation: ReturnType<typeof evaluationView> | null }) {
  return (
    <section aria-labelledby="valoracion" className="mt-8">
      <h2 id="valoracion" className="text-lg font-semibold tracking-tight">
        Valoración inicial
      </h2>
      {!evaluation ? (
        <p className="mt-2 rounded-xl border border-dashed border-neutral-300 px-4 py-5 text-sm text-neutral-600">
          Sin valoración inicial. El terapeuta puede agregarla desde WhatsApp (🩺).
        </p>
      ) : (
        <div className="mt-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          {evaluation.meta && <p className="text-sm text-neutral-500">{evaluation.meta}</p>}
          {evaluation.summary.length > 0 && (
            <div className="mt-2">
              <Lines lines={evaluation.summary} />
            </div>
          )}
          {evaluation.unreadable && <p className="mt-2 text-sm text-amber-800">⚠️ {evaluation.unreadable}</p>}
          {evaluation.sections.length > 0 && (
            <details className="group mt-3">
              <summary className="cursor-pointer text-sm font-medium text-teal-700 hover:text-teal-900">
                <span className="group-open:hidden">Ver valoración completa</span>
                <span className="hidden group-open:inline">Ocultar valoración completa</span>
              </summary>
              <div className="mt-3 space-y-4">
                {evaluation.sections.map((s) => (
                  <div key={s.title}>
                    <h3 className="text-sm font-semibold text-neutral-900">{s.title}</h3>
                    <div className="mt-1">
                      <Lines lines={s.lines} />
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

export function Timeline({ entries, addendum }: { entries: TimelineEntry[]; addendum: AddendumContext }) {
  const firstNote = entries.find((e) => e.kind === "note")?.key;
  return (
    <section aria-labelledby="historial" className="mt-8">
      <h2 id="historial" className="text-lg font-semibold tracking-tight">
        Historial
      </h2>
      {entries.length === 0 ? (
        <p className="mt-2 rounded-xl border border-dashed border-neutral-300 px-4 py-5 text-sm text-neutral-600">
          Aún no hay notas ni registros. Las notas confirmadas por WhatsApp aparecen aquí.
        </p>
      ) : (
        <ol className="mt-2 space-y-2">
          {entries.map((e) => (
            <li key={e.key} className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              {e.kind === "note" ? <Note entry={e} open={e.key === firstNote} addendum={addendum} /> : e.kind === "exercises" ? <ExerciseDay entry={e} /> : <Activity entry={e} />}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Meta({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-neutral-500">{children}</p>;
}

function Note({ entry, open, addendum }: { entry: Extract<TimelineEntry, { kind: "note" }>; open: boolean; addendum: AddendumContext }) {
  return (
    <details open={open} className="group">
      {/* A summary holds phrasing content only, so spans styled as blocks rather than <p>. */}
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="block text-xs text-neutral-500">{entry.when}</span>
        <span className="mt-0.5 block font-medium text-neutral-900">
          📝 Nota de sesión · {entry.therapist}
          {entry.pain && <span className="font-normal text-neutral-600"> · {entry.pain}</span>}
        </span>
        <span className="mt-1 inline-block text-sm text-teal-700 hover:text-teal-900">
          <span className="group-open:hidden">Ver nota</span>
          <span className="hidden group-open:inline">Ocultar nota</span>
        </span>
      </summary>
      <div className="mt-3 space-y-2">
        {entry.sections.length > 0 ? <Lines lines={entry.sections} /> : <p className="text-sm text-neutral-500">La nota no tiene texto.</p>}
        {entry.missing && <p className="text-sm text-amber-800">{entry.missing}</p>}
        {entry.addenda.map((a, i) => (
          <div key={i} className="rounded-lg border-l-4 border-teal-600 bg-teal-50 px-3 py-2 text-sm">
            <p className="text-xs text-neutral-600">
              Adenda · {a.when} · {a.therapist}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-neutral-900 [overflow-wrap:anywhere]">{a.text}</p>
          </div>
        ))}
        {addendum && <AddendumForm sessionId={entry.sessionId} patientId={addendum.patientId} noteWhen={entry.when} signer={addendum.signer} />}
      </div>
    </details>
  );
}

function ExerciseDay({ entry }: { entry: Extract<TimelineEntry, { kind: "exercises" }> }) {
  return (
    <div>
      <Meta>{entry.when} · registro del paciente</Meta>
      <p className="mt-0.5 font-medium text-neutral-900">
        🏋️ {entry.title}
        {entry.pain && <span className="font-normal text-neutral-600"> · {entry.pain}</span>}
      </p>
      <ul className="mt-2 space-y-0.5 text-sm text-neutral-800">
        {entry.items.map((it, i) => (
          <li key={i}>
            {it.done ? "✅" : "❌"} {it.name}
            {it.detail && <span className="text-neutral-600"> · {it.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Activity({ entry }: { entry: Extract<TimelineEntry, { kind: "activity" }> }) {
  return (
    <div>
      <Meta>{entry.when} · registro del paciente</Meta>
      <p className="mt-0.5 font-medium text-neutral-900">
        {entry.icon} {entry.title}
      </p>
      {entry.pain && <p className="mt-1 text-sm text-neutral-700">{entry.pain}</p>}
      {entry.comment && <p className="mt-1 text-sm text-neutral-700">{entry.comment}</p>}
      {entry.redFlag && <p className="mt-1 text-sm font-medium text-red-700">⚠️ Señal de alarma</p>}
    </div>
  );
}
