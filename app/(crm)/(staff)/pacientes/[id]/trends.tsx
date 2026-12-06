import { formatDay } from "../../../_lib/patient-page";
import type { painChart, painSeries, planView } from "../../../_lib/patient-trends";

// Plan en casa (C-5) and Dolor (C-6) on the patient page. Server components, no JavaScript: the
// chart is plain SVG with native tooltips and a table view.
// Design: docs/superpowers/specs/2026-12-05-crm-plan-pain-design.md

// Palette checked with the dataviz validator (CVD ΔE 26.6, normal ΔE 35.2). The orange is under
// 3:1 contrast on white, so the data is also in the table ("Ver datos").
const SESSION = "#257de0";
const PATIENT = "#f47230";

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 rounded-xl border border-dashed border-neutral-300 px-4 py-5 text-sm text-neutral-600">{children}</p>;
}

export function PlanSection({ plan }: { plan: ReturnType<typeof planView> }) {
  return (
    <section aria-labelledby="plan" className="min-w-0">
      <h2 id="plan" className="text-lg font-semibold tracking-tight">
        Plan en casa
      </h2>
      {plan.current ? (
        <div className="mt-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-neutral-500">{plan.current.title}</p>
          <ul className="mt-2 space-y-1 text-sm text-neutral-900">
            {plan.current.lines.map((l, i) => (
              <li key={i} className="[overflow-wrap:anywhere]">
                <span aria-hidden>{l.icon}</span> {l.text}
              </li>
            ))}
          </ul>
          {plan.current.adherence.length > 0 && (
            <dl className="mt-3 space-y-1.5 border-t border-neutral-100 pt-3 text-sm">
              {plan.current.adherence.map((a) => (
                <div key={a.label}>
                  <dt className="inline font-medium text-neutral-700">{a.label}: </dt>
                  <dd className="inline text-neutral-900">{a.text}</dd>
                  {a.detail && <dd className="text-xs text-neutral-500">{a.detail}</dd>}
                </div>
              ))}
            </dl>
          )}
          <PastPlans past={plan.past} />
        </div>
      ) : (
        <>
          <Empty>{plan.empty}</Empty>
          {plan.past.length > 0 && (
            <div className="mt-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <PastPlans past={plan.past} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PastPlans({ past }: { past: ReturnType<typeof planView>["past"] }) {
  if (!past.length) return null;
  return (
    <details className="group mt-3 first:mt-0">
      <summary className="cursor-pointer text-sm font-medium text-teal-700 hover:text-teal-900">Planes anteriores ({past.length})</summary>
      <div className="mt-2 space-y-3">
        {past.map((p, i) => (
          <div key={i}>
            <p className="text-xs text-neutral-500">{p.title}</p>
            <ul className="mt-0.5 space-y-0.5 text-sm text-neutral-800">
              {p.lines.map((l, j) => (
                <li key={j}>
                  <span aria-hidden>{l.icon}</span> {l.text}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

export function PainSection({ series, chart }: { series: ReturnType<typeof painSeries>; chart: ReturnType<typeof painChart> }) {
  const rows = [
    ...series.session.map((p) => ({ ...p, source: "Sesión" })),
    ...series.patient.map((p) => ({ ...p, source: "Registro del paciente" })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const { plot } = chart;
  return (
    <section aria-labelledby="dolor" className="min-w-0">
      <h2 id="dolor" className="text-lg font-semibold tracking-tight">
        Dolor
      </h2>
      {!series.summary ? (
        <Empty>Aún no hay datos de dolor. Aparecen con las notas confirmadas y los registros del paciente.</Empty>
      ) : (
        <div className="mt-2 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-neutral-800">{series.summary}</p>
          {/* Legend: shape and color together, so color is never alone. */}
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
            {series.session.length > 0 && (
              <li className="flex items-center gap-1.5">
                <svg width="20" height="10" aria-hidden>
                  <line x1="0" y1="5" x2="20" y2="5" stroke={SESSION} strokeWidth="2" />
                  <circle cx="10" cy="5" r="4" fill={SESSION} stroke="#fff" strokeWidth="2" />
                </svg>
                Sesión (terapeuta)
              </li>
            )}
            {series.patient.length > 0 && (
              <li className="flex items-center gap-1.5">
                <svg width="12" height="12" aria-hidden>
                  <rect x="1" y="1" width="10" height="10" rx="1.5" fill={PATIENT} stroke="#fff" strokeWidth="2" />
                </svg>
                Registro del paciente (el más alto del día)
              </li>
            )}
          </ul>
          <svg viewBox={`0 0 ${plot.x1 + 12} ${plot.y0 + 24}`} className="mt-2 h-auto w-full" role="img" aria-label={`Dolor de 0 a 10 en el tiempo. ${series.summary}`}>
            {chart.yTicks.map((t) => (
              <g key={t.label}>
                <line x1={plot.x0} x2={plot.x1} y1={t.y} y2={t.y} stroke="#e5e5e5" strokeWidth="1" />
                <text x={plot.x0 - 6} y={t.y} dy="0.35em" textAnchor="end" fontSize="12" fill="#737373">
                  {t.label}
                </text>
              </g>
            ))}
            {chart.xTicks.map((t, i) => (
              <text
                key={t.label}
                x={t.x}
                y={plot.y0 + 16}
                textAnchor={i === 0 ? "start" : i === chart.xTicks.length - 1 ? "end" : "middle"}
                fontSize="12"
                fill="#737373"
              >
                {t.label}
              </text>
            ))}
            {chart.session.length > 1 && <path d={chart.sessionPath} fill="none" stroke={SESSION} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
            {chart.patient.map((m, i) => (
              <rect key={`p${i}`} x={m.x - 4} y={m.y - 4} width="8" height="8" rx="1.5" fill={PATIENT} stroke="#fff" strokeWidth="2">
                <title>{m.title}</title>
              </rect>
            ))}
            {chart.session.map((m, i) => (
              <circle key={`s${i}`} cx={m.x} cy={m.y} r="4.5" fill={SESSION} stroke="#fff" strokeWidth="2">
                <title>{m.title}</title>
              </circle>
            ))}
          </svg>
          <details className="mt-2">
            <summary className="cursor-pointer text-sm font-medium text-teal-700 hover:text-teal-900">Ver datos</summary>
            <table className="mt-2 w-full text-left text-sm">
              <thead className="text-xs text-neutral-500">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-medium">Fecha</th>
                  <th scope="col" className="py-1 pr-3 font-medium">Dolor</th>
                  <th scope="col" className="py-1 font-medium">Fuente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td className="whitespace-nowrap py-1 pr-3">{formatDay(r.date)}</td>
                    <td className="py-1 pr-3">{r.value}/10</td>
                    <td className="py-1 text-neutral-700">{r.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      )}
    </section>
  );
}
