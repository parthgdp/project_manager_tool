import { useMemo, useState } from "react";
import { compareCosts, PRICES_CHECKED_ON, PRODUCT_NAME, type CostLine } from "@crewline/shared";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function Calculator() {
  const [editors, setEditors] = useState(30);
  const [viewers, setViewers] = useState(10);
  const result = useMemo(() => compareCosts({ editors, viewers }), [editors, viewers]);

  const rows: CostLine[] = [result.ours, ...result.others].sort(
    (a, b) => (a.monthly ?? Infinity) - (b.monthly ?? Infinity),
  );
  const max = Math.max(...rows.map((r) => r.monthly ?? 0), 1);
  const ours = result.ours.monthly;
  const priciest = result.others.reduce((a, b) => ((b.monthly ?? 0) > (a.monthly ?? 0) ? b : a));
  const yearlySaving = ours !== null && priciest.monthly !== null ? (priciest.monthly - ours) * 12 : null;

  return (
    <div className="card grid gap-8 p-5 sm:p-8 lg:grid-cols-[320px_1fr]">
      <div className="space-y-6">
        <Slider
          label="People who create and edit work"
          value={editors}
          min={1}
          max={150}
          onChange={setEditors}
        />
        <Slider
          label="People who only need to view"
          hint="e.g. leadership, sales, finance"
          value={viewers}
          min={0}
          max={150}
          onChange={setViewers}
        />
        {yearlySaving !== null && yearlySaving > 0 && (
          <div className="rounded-xl bg-indigo-50 p-4 dark:bg-indigo-950/60">
            <div className="text-sm text-indigo-900 dark:text-indigo-200">You'd save up to</div>
            <div className="text-3xl font-bold text-indigo-700 dark:text-indigo-300">{money(yearlySaving)}/year</div>
            <div className="text-xs text-indigo-900/70 dark:text-indigo-200/70">compared with {priciest.vendor} {priciest.plan}</div>
          </div>
        )}
      </div>

      <div>
        <div className="mb-3 flex items-baseline justify-between text-xs text-slate-500">
          <span>Monthly cost, billed annually</span>
          <span>Entry paid plan of each tool</span>
        </div>
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.vendor}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span className={r.isUs ? "font-semibold text-indigo-700 dark:text-indigo-300" : "font-medium"}>
                  {r.vendor} <span className="font-normal text-slate-500">{r.plan}</span>
                </span>
                <span className={`tabular-nums ${r.isUs ? "font-bold text-indigo-700 dark:text-indigo-300" : "font-semibold"}`}>
                  {r.monthly === null ? "Contact us" : money(r.monthly)}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${r.isUs ? "bg-indigo-600" : "bg-slate-400 dark:bg-slate-500"}`}
                  style={{ width: `${Math.max(2, ((r.monthly ?? 0) / max) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">{r.basis}</p>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-xs leading-relaxed text-slate-500">
          Prices from each vendor's public pricing page, checked {PRICES_CHECKED_ON}, US dollars, billed annually.
          Plans differ in features, so this compares price, not everything else. Sources:{" "}
          {result.others.map((o, i) => (
            <span key={o.vendor}>
              <a className="underline hover:text-slate-700 dark:hover:text-slate-300" href={o.source} target="_blank" rel="noreferrer">
                {o.vendor}
              </a>
              {i < result.others.length - 1 ? ", " : "."}
            </span>
          ))}{" "}
          {PRODUCT_NAME} prices are planned launch prices.
        </p>
      </div>
    </div>
  );
}

function Slider(props: { label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const id = props.label.replace(/\W+/g, "-").toLowerCase();
  return (
    <div>
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-sm font-medium">
        <span>{props.label}</span>
        <input
          aria-label={`${props.label} (number)`}
          type="number"
          min={props.min}
          max={props.max}
          value={props.value}
          onChange={(e) => props.onChange(Math.min(props.max, Math.max(props.min, Number(e.target.value) || props.min)))}
          className="w-16 rounded-md border border-slate-300 bg-transparent px-2 py-0.5 text-right tabular-nums dark:border-slate-700"
        />
      </label>
      {props.hint && <p className="text-xs text-slate-500">{props.hint}</p>}
      <input
        id={id}
        type="range"
        min={props.min}
        max={props.max}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="mt-2 w-full accent-indigo-600"
      />
    </div>
  );
}
