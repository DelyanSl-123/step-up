/**
 * Single-series bar chart (one hue, so no legend). Bars have 4px rounded data
 * ends on the baseline, a 2px gap between them, a recessive grid, a hover
 * tooltip per bar, and the same numbers as a table for screen readers and print.
 */
export function BarChart({
  title, data, format = (v) => String(v), height = 180, horizontal = false,
}: {
  title: string;
  data: { label: string; value: number; note?: string }[];
  format?: (v: number) => string;
  height?: number;
  horizontal?: boolean;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const peak = data.reduce((a, d) => (d.value > a.value ? d : a), data[0] ?? { label: "", value: 0 });
  return (
    <figure className="card">
      <figcaption className="mb-4 font-bold text-plum-900">{title}</figcaption>
      {data.every((d) => d.value === 0) ? <p className="text-muted">Няма данни за периода.</p> : horizontal ? (
        <ul className="grid gap-2" aria-hidden="true">
          {data.map((d) => (
            <li key={d.label} className="group grid grid-cols-[minmax(90px,160px)_1fr_auto] items-center gap-3 text-sm" title={`${d.label}: ${format(d.value)}${d.note ? ` · ${d.note}` : ""}`}>
              <span className="truncate">{d.label}</span>
              <span className="h-4 rounded-r-[4px] bg-plum-800 transition group-hover:bg-plum-700" style={{ width: `${(d.value / max) * 100}%`, minWidth: d.value > 0 ? 2 : 0 }} />
              <span className="font-semibold tabular-nums">{format(d.value)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div aria-hidden="true">
          <div className="relative flex items-end gap-[2px] border-b border-lavender-200" style={{ height }}>
            {[0.5, 1].map((f) => <span key={f} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-lavender-100" style={{ bottom: `${f * 100}%` }} />)}
            <span className="absolute -top-5 left-0 text-xs text-muted">{format(max)}</span>
            {data.map((d) => (
              <div key={d.label} className="group relative flex h-full flex-1 items-end">
                <div className="w-full rounded-t-[4px] bg-plum-800 transition group-hover:bg-mint-700" style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value > 0 ? 2 : 0 }} />
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-[6px] bg-ink px-2 py-1 text-xs whitespace-nowrap text-white group-hover:block">
                  {d.label}: {format(d.value)}{d.note ? ` · ${d.note}` : ""}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-muted"><span>{data[0].label}</span><span>{data[data.length - 1].label}</span></div>
          <p className="mt-2 text-sm text-muted">Най-високо: <strong className="text-ink">{peak.label} – {format(peak.value)}</strong></p>
        </div>
      )}
      {data.some((d) => d.value > 0) && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-plum-800">Таблица с данните</summary>
          <table className="mt-2 w-full text-left">
            <thead><tr><th scope="col" className="py-1">Период / име</th><th scope="col" className="text-right">Стойност</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.label} className="border-t border-lavender-100"><td className="py-1">{d.label}{d.note ? ` (${d.note})` : ""}</td><td className="text-right tabular-nums">{format(d.value)}</td></tr>)}</tbody>
          </table>
        </details>
      )}
    </figure>
  );
}
