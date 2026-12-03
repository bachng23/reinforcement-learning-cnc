import { useState } from "react";
import type { SCEvent } from "@/lib/sc-matchppo/types";
import type { SCApiError } from "@/lib/sc-matchppo/client";
import { eventLabels } from "@/lib/sc-matchppo/view";
export function SCActivity({
  events,
  loading,
  error,
  retry,
  onMachine,
  type,
  onType,
}: {
  events?: SCEvent[];
  loading: boolean;
  error?: SCApiError;
  retry: () => void;
  onMachine: (id: string, incident?: string, job?: string) => void;
  type: string;
  onType: (type: string) => void;
}) {
  const [count, setCount] = useState(30);
  const filtered = events
    ?.filter((e) => !type || e.type === type)
    .slice()
    .reverse();
  return (
    <section className="sim-panel sc-activity" aria-label="Simulation activity">
      <div className="sim-panel-heading">
        <h2>Activity</h2>
        <label className="sim-field">
          Event type
          <select
            value={type}
            onChange={(e) => {
              setCount(30);
              onType(e.target.value);
            }}
          >
            <option value="">All events</option>
            {Object.entries(eventLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {loading && <p role="status">Reading events at the current revision…</p>}
      {error && (
        <div className="sim-error" role="alert">
          {error.message}
          <button className="sim-button" onClick={retry}>
            Retry events
          </button>
        </div>
      )}
      {filtered?.length === 0 && (
        <p role="status">No events match this selection.</p>
      )}
      <ol>
        {filtered?.slice(0, count).map((e) => (
          <li key={e.id} data-event={e.type}>
            <time>Hour {e.hour}</time>
            <div>
              <strong>{eventLabels[e.type]}</strong>
              <p>
                {[e.lineId, e.machineId, e.technicianId]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {e.jobId && <small>Job {e.jobId}</small>}
              {e.incidentId && <small>Incident {e.incidentId}</small>}
            </div>
            {e.machineId && (
              <button
                className="sim-button"
                onClick={() =>
                  onMachine(
                    e.machineId!,
                    e.incidentId ?? undefined,
                    e.jobId ?? undefined,
                  )
                }
              >
                Inspect {e.machineId}
              </button>
            )}
          </li>
        ))}
      </ol>
      {filtered && filtered.length > count && (
        <button className="sim-button" onClick={() => setCount((n) => n + 30)}>
          Show earlier events
        </button>
      )}
    </section>
  );
}
