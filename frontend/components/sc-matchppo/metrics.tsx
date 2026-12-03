import type { SCMetrics, SCSession } from "@/lib/sc-matchppo/types";
import { number, percentage } from "@/lib/sc-matchppo/view";
export function SCMetricsPanel({
  metrics,
  startHour,
  endHour,
  title = "Factory performance",
}: {
  metrics: SCMetrics;
  startHour: number;
  endHour: number;
  title?: string;
}) {
  return (
    <section className="sim-panel sc-metrics" aria-label={title}>
      <div className="sim-panel-heading">
        <div>
          <h2>{title}</h2>
          <p>
            Server metrics · hours {startHour}–{endHour} · {metrics.hours} hours
            in this window
          </p>
        </div>
      </div>
      <dl className="sc-kpis">
        <div>
          <dt>Availability</dt>
          <dd>{percentage(metrics.availability)}</dd>
        </div>
        <div>
          <dt>Line shutdown</dt>
          <dd>{number(metrics.lineShutdownHours)} h</dd>
        </div>
        <div>
          <dt>Machine downtime</dt>
          <dd>{number(metrics.machineDowntimeHours)} h</dd>
        </div>
        <div>
          <dt>PM / CM starts</dt>
          <dd>
            {metrics.pmStarts} / {metrics.cmStarts}
          </dd>
        </div>
        <div>
          <dt>Simulation cost</dt>
          <dd>{number(metrics.costs.total, 2)}</dd>
        </div>
      </dl>
      <details className="sim-compatibility">
        <summary>Cost breakdown (simulation cost units)</summary>
        <dl className="sc-costs">
          {Object.entries(metrics.costs).map(([label, value]) => (
            <div key={label}>
              <dt>{label.replace(/([A-Z])/g, " $1")}</dt>
              <dd>{number(value, 2)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
export function SCWorkforce({ session }: { session: SCSession }) {
  return (
    <section className="sim-panel">
      <div className="sim-panel-heading">
        <h2>Technician commitments</h2>
        <span>
          {session.observation.remainingShiftHours} h remaining in shift
        </span>
      </div>
      <div className="sc-workers">
        {session.observation.technicians.map((t) => {
          const job = session.observation.activeJobs.find(
            (j) => j.technicianId === t.id,
          );
          return (
            <article key={t.id}>
              <h3>{t.id}</h3>
              <p>
                {job
                  ? `${job.kind} on ${job.machineId}`
                  : t.onDuty
                    ? "Ready for assignment"
                    : "Off shift"}
              </p>
              <p>
                {job
                  ? `Until hour ${job.endHour} · ${job.endHour - session.hour} h remaining`
                  : `${t.busyHours} occupied hours reported`}
              </p>
              {job?.incidentId && <small>Incident {job.incidentId}</small>}
            </article>
          );
        })}
      </div>
      <p className="sim-footnote">
        WAIT starts no new job. Jobs already running continue until their
        server-reported completion.
      </p>
    </section>
  );
}
