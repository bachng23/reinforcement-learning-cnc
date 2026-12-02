"use client";
import { useState } from "react";
import type {
  SCAnalysis,
  SCSession,
  SCPair,
  SCMetrics,
} from "@/lib/sc-matchppo/types";
import { number, percentage } from "@/lib/sc-matchppo/view";
import { SCMetricsPanel } from "./metrics";
type Metric = "cost" | "downtime" | "availability";
export function SCAnalysisView({
  session,
  kind,
  analysis,
  busy,
  disabled,
  onRun,
  onApply,
}: {
  session: SCSession;
  kind: "COMPARE" | "WHAT_IF";
  analysis?: SCAnalysis;
  busy: boolean;
  disabled: boolean;
  onRun: (hours: number) => void;
  onApply: (pairs: SCPair[]) => void;
}) {
  const [hours, setHours] = useState(kind === "COMPARE" ? "96" : "8"),
    [selected, setSelected] = useState(() => {
      if (typeof window === "undefined") return 0;
      return Number(
        new URLSearchParams(window.location.search).get("analysisHour") ?? 0,
      );
    });
  const [metric, setMetric] = useState<Metric>(() => {
    if (typeof window === "undefined") return "cost";
    const q = new URLSearchParams(window.location.search).get("metric");
    return q === "downtime" || q === "availability" ? q : "cost";
  });
  const current =
    analysis?.sourceRevision === session.revision &&
    analysis.sessionId === session.sessionId;
  const labels =
    kind === "COMPARE"
      ? ["SC-MatchPPO", "Dynamic Priority"]
      : ["Original recommendation", "Alternative matching"];
  const maxHours = kind === "COMPARE" ? 96 : 16,
    valid =
      /^\d+$/.test(hours) && Number(hours) >= 1 && Number(hours) <= maxHours;
  function changeHour(value: number) {
    setSelected(value);
    const url = new URL(window.location.href);
    url.searchParams.set("analysisHour", String(value));
    window.history.replaceState(null, "", url);
  }
  function changeMetric(value: Metric) {
    setMetric(value);
    const url = new URL(window.location.href);
    url.searchParams.set("metric", value);
    window.history.replaceState(null, "", url);
  }
  if (!analysis)
    return (
      <section className="sim-panel">
        <div className="sim-panel-heading">
          <h2>
            {kind === "COMPARE"
              ? "Paired controller comparison"
              : "Decision What-if"}
          </h2>
        </div>
        <p>
          Results run only after an explicit request. The source session stays
          unchanged.
        </p>
        {kind === "COMPARE" ? (
          <>
            <label className="sim-field">
              Comparison hours
              <input
                type="number"
                min={1}
                max={96}
                value={hours}
                disabled={busy}
                onChange={(e) => setHours(e.target.value)}
              />
            </label>
            <button
              className="research-primary"
              disabled={busy || disabled || !valid}
              onClick={() => onRun(Number(hours))}
            >
              {busy ? "Requesting comparison…" : "Run comparison"}
            </button>
          </>
        ) : (
          <p>
            Open the current REVIEW proposal, select an alternative matching and
            choose Preview What-if.
          </p>
        )}
      </section>
    );
  const from = analysis.startHour,
    to = analysis.endHour,
    at = Math.min(Math.max(selected, from), Math.max(from, to - 1));
  return (
    <div className="sc-analysis">
      <section className="sim-panel">
        <div className="sim-panel-heading">
          <div>
            <h2>
              {kind === "COMPARE"
                ? "SC-MatchPPO and Dynamic Priority"
                : "Original and alternative decision"}
            </h2>
            <p>
              Hours {from}–{to} · seed {analysis.seed} · {analysis.preset} ·
              source revision {analysis.sourceRevision}
            </p>
          </div>
        </div>
        <details>
          <summary>Result provenance</summary>
          <dl className="sc-provenance">
            <div>
              <dt>Analysis</dt>
              <dd>{analysis.analysisId}</dd>
            </div>
            <div>
              <dt>Session</dt>
              <dd>{analysis.sessionId}</dd>
            </div>
            <div>
              <dt>Release</dt>
              <dd>{analysis.releaseId}</dd>
            </div>
            <div>
              <dt>Window</dt>
              <dd>
                {from}–{to} h, requested {analysis.requestedHours} h
              </dd>
            </div>
          </dl>
        </details>
        {!current && (
          <p className="sim-inline-note" role="status">
            This result belongs to an earlier revision. It remains historical
            evidence. Review the current proposal before any dispatch.
          </p>
        )}
        <div className="sc-actions">
          <label className="sim-field">
            Window hours
            <input
              type="number"
              min={1}
              max={maxHours}
              value={hours}
              disabled={busy}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>
          {kind === "COMPARE" && (
            <button
              className="sim-button"
              disabled={busy || disabled || !valid}
              onClick={() => onRun(Number(hours))}
            >
              Run new comparison
            </button>
          )}
          {kind === "WHAT_IF" && (
            <button
              className="research-primary"
              disabled={
                busy || disabled || !current || session.status !== "REVIEW"
              }
              onClick={() =>
                onApply(analysis.baseline.steps[0]?.assignments ?? [])
              }
            >
              Review previewed matching for dispatch
            </button>
          )}
        </div>
        <p className="sim-footnote">
          Window metrics below come directly from the API. Displayed differences
          are {labels[0]} minus {labels[1]}.
        </p>
        <div className="sim-table-scroll">
          <table className="sim-metrics-table">
            <thead>
              <tr>
                <th>Window measure</th>
                <th>{labels[0]}</th>
                <th>{labels[1]}</th>
                <th>Difference</th>
              </tr>
            </thead>
            <tbody>
              {deltaRows(
                analysis.primary.windowMetrics,
                analysis.baseline.windowMetrics,
              ).map((row) => (
                <tr key={row.name}>
                  <th>{row.name}</th>
                  <td>{row.primary}</td>
                  <td>{row.baseline}</td>
                  <td data-improvement={row.improvement}>{row.delta}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="sim-panel">
        <div className="sim-panel-heading">
          <h2>Paired hourly results</h2>
          <label className="sim-field">
            Chart measure
            <select
              value={metric}
              onChange={(e) => changeMetric(e.target.value as Metric)}
            >
              <option value="cost">Simulation cost per hour</option>
              <option value="downtime">Machine downtime per hour</option>
              <option value="availability">Availability per hour</option>
            </select>
          </label>
        </div>
        <SCComparisonChart
          analysis={analysis}
          metric={metric}
          labels={labels}
        />
        <label className="sim-field">
          Inspect hour {at}
          <input
            type="range"
            aria-label="Inspect comparison hour"
            min={from}
            max={Math.max(from, to - 1)}
            value={at}
            onChange={(e) => changeHour(Number(e.target.value))}
          />
        </label>
        <div className="sc-analysis-lanes">
          {[analysis.primary, analysis.baseline].map((lane, i) => {
            const step = lane.steps.find((s) => s.hour === at);
            return (
              <article key={i}>
                <h3>
                  {labels[i]} · hour {at}
                </h3>
                {step ? (
                  <>
                    <p>
                      {step.assignments.length
                        ? step.assignments
                            .map(
                              (a) =>
                                `${a.technicianId} → ${a.machineId} (${a.kind}, ${a.durationHours} h)`,
                            )
                            .join("; ")
                        : "WAIT · existing commitments continue"}
                    </p>
                    <p>
                      Cost {number(step.metrics.costs.total, 2)} · downtime{" "}
                      {step.metrics.machineDowntimeHours} h · availability{" "}
                      {percentage(step.metrics.availability)}
                    </p>
                    <ul>
                      {step.events.map((e) => (
                        <li key={e.id}>
                          Hour {e.hour} · {e.type.replaceAll("_", " ")} ·{" "}
                          {e.machineId ?? e.lineId}
                          {e.jobId ? ` · ${e.jobId}` : ""}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>No result provided at this hour.</p>
                )}
              </article>
            );
          })}
        </div>
      </section>
      <div className="sc-analysis-lanes">
        {[analysis.primary, analysis.baseline].map((lane, i) => (
          <SCMetricsPanel
            key={i}
            metrics={lane.windowMetrics}
            startHour={from}
            endHour={to}
            title={labels[i]}
          />
        ))}
      </div>
    </div>
  );
}
function deltaRows(a: SCMetrics, b: SCMetrics) {
  return [
    {
      name: "Simulation cost units",
      primary: number(a.costs.total, 2),
      baseline: number(b.costs.total, 2),
      delta: number(a.costs.total - b.costs.total, 2),
      improvement: a.costs.total < b.costs.total,
    },
    {
      name: "Machine downtime (hours)",
      primary: number(a.machineDowntimeHours),
      baseline: number(b.machineDowntimeHours),
      delta: number(a.machineDowntimeHours - b.machineDowntimeHours),
      improvement: a.machineDowntimeHours < b.machineDowntimeHours,
    },
    {
      name: "Line shutdown (hours)",
      primary: number(a.lineShutdownHours),
      baseline: number(b.lineShutdownHours),
      delta: number(a.lineShutdownHours - b.lineShutdownHours),
      improvement: a.lineShutdownHours < b.lineShutdownHours,
    },
    {
      name: "Availability",
      primary: percentage(a.availability),
      baseline: percentage(b.availability),
      delta:
        a.availability === null || b.availability === null
          ? "Not provided"
          : `${number((a.availability - b.availability) * 100, 2)} pp`,
      improvement:
        a.availability !== null &&
        b.availability !== null &&
        a.availability > b.availability,
    },
  ];
}
function SCComparisonChart({
  analysis,
  metric,
  labels,
}: {
  analysis: SCAnalysis;
  metric: Metric;
  labels: string[];
}) {
  const value = (m: SCMetrics) =>
    metric === "cost"
      ? m.costs.total
      : metric === "downtime"
        ? m.machineDowntimeHours
        : m.availability;
  const lanes = [analysis.primary, analysis.baseline],
    values = lanes
      .flatMap((l) => l.steps.map((s) => value(s.metrics)))
      .filter((v): v is number => v !== null);
  if (!values.length)
    return <p role="status">No values returned for this measure.</p>;
  const min = Math.min(0, ...values),
    max = Math.max(...values),
    x = (h: number) =>
      55 +
      ((h - analysis.startHour) /
        Math.max(1, analysis.endHour - analysis.startHour)) *
        790,
    y = (v: number) => 220 - ((v - min) / Math.max(1e-9, max - min)) * 195;
  const loss = [
    ...new Set(
      lanes.flatMap((l) =>
        l.steps.flatMap((s) =>
          s.events.filter((e) => e.type === "SENSOR_LOST").map((e) => e.hour),
        ),
      ),
    ),
  ];
  return (
    <figure className="sc-comparison-chart">
      <figcaption>
        {metric === "cost"
          ? "Simulation cost units"
          : metric === "downtime"
            ? "Machine hours"
            : "Availability fraction"}{" "}
        · {labels.join(" / ")}
      </figcaption>
      {analysis.kind === "WHAT_IF" && <p className="sim-footnote">Branch point: hour {analysis.sourceHour}. Each plotted point describes the interval starting at that hour.</p>}
      <svg
        viewBox="0 0 900 260"
        role="img"
        aria-label="Paired backend results on the same simulation-hour axis"
      >
        <path
          d="M55 25V220H845"
          stroke="currentColor"
          opacity=".25"
          fill="none"
        />
        <text x="3" y="28">
          {number(max, 2)}
        </text>
        <text x="3" y="220">
          {number(min, 2)}
        </text>
        {lanes.map((lane, i) => {
          const segments: string[][] = [];
          let points: string[] = [];
          for (const step of lane.steps) {
            const v = value(step.metrics);
            if (v === null) {
              if (points.length) segments.push(points);
              points = [];
            } else points.push(`${x(step.hour)},${y(v)}`);
          }
          if (points.length) segments.push(points);
          return (
            <g key={i}>
              {segments.map((pts, j) => (
                <polyline
                  key={j}
                  points={pts.join(" ")}
                  fill="none"
                  stroke={i ? "#8758a4" : "#266df0"}
                  strokeWidth="2.5"
                  strokeDasharray={i ? "7 4" : undefined}
                />
              ))}
            </g>
          );
        })}
        {loss.map((h) => (
          <g key={h}>
            <path
              d={`M${x(h)} 25V220`}
              stroke="#b17d15"
              strokeDasharray="4 4"
            />
            <text x={x(h)} y="15" textAnchor="middle">
              Signal loss h{h}
            </text>
          </g>
        ))}
        <text x="55" y="248">
          Hour {analysis.startHour}
        </text>
        <text x="845" y="248" textAnchor="end">
          Hour {analysis.endHour}
        </text>
      </svg>
    </figure>
  );
}
