"use client";
import { useId } from "react";
import { ReviewDialog } from "@/components/research/review-dialog";
import { allMachineHistory, useSCRead } from "@/lib/sc-matchppo/use-read";
import type {
  SCSession,
  SCEvent,
  SCMachineHistory,
} from "@/lib/sc-matchppo/types";
import {
  machineLabels,
  sensorLabels,
  eventLabels,
  number,
} from "@/lib/sc-matchppo/view";

export function SCMachineDrawer({
  session,
  actor,
  machineId,
  incidentId,
  jobId,
  events,
  onClose,
  onReview,
}: {
  session: SCSession;
  actor: string;
  machineId: string;
  incidentId?: string;
  jobId?: string;
  events?: SCEvent[];
  onClose: () => void;
  onReview: () => void;
}) {
  const title = useId(),
    machine = session.observation.machines.find((m) => m.id === machineId);
  const history = useSCRead(
    `${actor}:${session.sessionId}:${session.revision}:${machineId}`,
    (signal) => allMachineHistory(session, machineId, signal),
    120,
  );
  if (!machine)
    return (
      <ReviewDialog labelledBy={title} busy={false} onClose={onClose}>
        <h2 id={title}>Machine unavailable</h2>
        <p>This machine is not part of the selected session.</p>
        <button className="sim-button" onClick={onClose}>
          Close machine
        </button>
      </ReviewDialog>
    );
  const jobs = session.observation.activeJobs.filter(
      (j) => j.machineId === machineId,
    ),
    linked = events?.filter((e) => e.machineId === machineId);
  return (
    <ReviewDialog labelledBy={title} busy={false} onClose={onClose}>
      <div className="sc-dialog sc-machine-detail">
        <header>
          <div>
            <h2 id={title}>
              {machine.id} · {machine.lineId} / position {machine.position}
            </h2>
            <p>
              {machineLabels[machine.status]} ·{" "}
              {sensorLabels[machine.sensorStatus]} · hour {session.hour}
            </p>
          </div>
          <button className="sim-button" onClick={onClose}>
            Close machine
          </button>
        </header>
        {(incidentId ?? machine.incidentId) && (
          <p className="sim-inline-note">
            Incident {incidentId ?? machine.incidentId}
          </p>
        )}
        <dl className="sc-detail-values">
          <div>
            <dt>Machine age</dt>
            <dd>{machine.ageHours} h</dd>
          </div>
          <div>
            <dt>Sensor channel 1</dt>
            <dd>{number(machine.sensor?.[0], 3)}</dd>
          </div>
          <div>
            <dt>Sensor channel 2</dt>
            <dd>{number(machine.sensor?.[1], 3)}</dd>
          </div>
        </dl>
        <h3>Current work</h3>
        {jobs.length ? (
          jobs.map((job) => (
            <article
              className="sc-job"
              key={job.id}
              data-selected={job.id === jobId}
            >
              <strong>
                {job.technicianId} · {job.kind} · {job.machineId}
              </strong>
              <p>
                Hours {job.startHour}–{job.endHour} ·{" "}
                {job.endHour - session.hour} h remaining
              </p>
              <small>
                Job {job.id}
                {job.incidentId ? ` · incident ${job.incidentId}` : ""}
              </small>
            </article>
          ))
        ) : (
          <p>No repair is running on this machine at this revision.</p>
        )}
        <h3>Sensor history</h3>
        <p className="sim-footnote">
          Raw API channels. Units and forecasts are not supplied. Null or
          missing hours remain gaps.
        </p>
        {history.loading && <p role="status">Reading machine history…</p>}
        {history.error && (
          <div className="sim-error" role="alert">
            {history.error.message}
            <button className="sim-button" onClick={history.retry}>
              Retry machine history
            </button>
          </div>
        )}
        {history.data && (
          <>
            {history.data.length ? (
              <>
                <SCSensorChart rows={history.data} channel={0} />
                <SCSensorChart rows={history.data} channel={1} />
                <details>
                  <summary>
                    Accessible sensor samples ({history.data.length})
                  </summary>
                  <div className="sim-table-scroll">
                    <table className="sim-metrics-table">
                      <thead>
                        <tr>
                          <th>Hour</th>
                          <th>Sensor status</th>
                          <th>Channel 1</th>
                          <th>Channel 2</th>
                          <th>Job / event references</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.data.map((h) => (
                          <tr key={h.hour}>
                            <th>{h.hour}</th>
                            <td>{sensorLabels[h.machine.sensorStatus]}</td>
                            <td>{number(h.machine.sensor?.[0], 3)}</td>
                            <td>{number(h.machine.sensor?.[1], 3)}</td>
                            <td>
                              {h.activeJobs
                                .map((j) => j.id)
                                .concat(h.eventIds)
                                .join(", ") || "None"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            ) : (
              <p role="status">No history returned for this machine.</p>
            )}
          </>
        )}
        <h3>Machine activity and work links</h3>
        <ol className="sc-machine-events">
          {linked?.map((e) => (
            <li
              key={e.id}
              data-selected={e.incidentId === incidentId || e.jobId === jobId}
            >
              <time>Hour {e.hour}</time>
              <strong>{eventLabels[e.type]}</strong>
              <small>
                {e.technicianId} {e.jobId ? `· Job ${e.jobId}` : ""}{" "}
                {e.incidentId ? `· Incident ${e.incidentId}` : ""}
              </small>
            </li>
          ))}
        </ol>
        {linked?.length === 0 && <p>No events recorded for this machine.</p>}
        {session.pendingProposal && (
          <button className="research-primary" onClick={onReview}>
            Review current assignments
          </button>
        )}
      </div>
    </ReviewDialog>
  );
}
export function sensorSegments(
  rows: SCMachineHistory["items"],
  channel: 0 | 1,
) {
  const segments: { hour: number; value: number }[][] = [];
  let current: { hour: number; value: number }[] = [];
  for (const row of rows) {
    const value = row.machine.sensor?.[channel];
    if (
      value === undefined ||
      value === null ||
      (current.length && row.hour !== current.at(-1)!.hour + 1)
    ) {
      if (current.length) segments.push(current);
      current = [];
    }
    if (typeof value === "number") current.push({ hour: row.hour, value });
  }
  if (current.length) segments.push(current);
  return segments;
}
export function SCSensorChart({
  rows,
  channel,
}: {
  rows: SCMachineHistory["items"];
  channel: 0 | 1;
}) {
  const segments = sensorSegments(rows, channel),
    values = segments.flat().map((p) => p.value),
    min = values.length ? Math.min(...values) : 0,
    max = values.length ? Math.max(...values) : 1,
    start = rows[0]?.hour ?? 0,
    end = rows.at(-1)?.hour ?? start;
  if (!values.length)
    return (
      <p role="status">
        Sensor channel {channel + 1}: no readings provided in this window.
      </p>
    );
  const x = (h: number) => 44 + ((h - start) / Math.max(1, end - start)) * 680,
    y = (v: number) => 130 - ((v - min) / Math.max(1e-9, max - min)) * 110;
  return (
    <figure className="sc-sensor-chart">
      <figcaption>
        Sensor channel {channel + 1} · hours {start}–{end} · API units
      </figcaption>
      <svg
        viewBox="0 0 750 160"
        role="img"
        aria-label={`Sensor channel ${channel + 1}, gaps at null or missing hours`}
      >
        <path
          d="M44 15V130H724"
          fill="none"
          stroke="currentColor"
          opacity=".25"
        />
        <text x="4" y="22">
          {number(max, 2)}
        </text>
        <text x="4" y="130">
          {number(min, 2)}
        </text>
        {segments.map((points, i) => (
          <g key={i} data-series-segment={i}>
            <polyline
              points={points.map((p) => `${x(p.hour)},${y(p.value)}`).join(" ")}
              fill="none"
              stroke="#266df0"
              strokeWidth="2"
            />
            {points.map((p) => (
              <circle
                key={p.hour}
                cx={x(p.hour)}
                cy={y(p.value)}
                r="2.5"
                fill="#266df0"
              >
                <title>
                  Hour {p.hour}: {p.value}
                </title>
              </circle>
            ))}
          </g>
        ))}
        <text x="44" y="153">
          Hour {start}
        </text>
        <text x="724" y="153" textAnchor="end">
          Hour {end}
        </text>
      </svg>
    </figure>
  );
}
