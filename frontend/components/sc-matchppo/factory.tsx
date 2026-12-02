"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ErrorBoundary } from "@/components/error-boundary";
import type { SCSession } from "@/lib/sc-matchppo/types";
import {
  groupedMachines,
  hour,
  machineLabels,
  sensorLabels,
} from "@/lib/sc-matchppo/view";
import { sceneLayout } from "@/lib/sc-matchppo/scene-layout";
const Scene = dynamic(() => import("./factory-scene"), {
  ssr: false,
  loading: () => <p role="status">Loading AIMS 3D scene…</p>,
});

export function SCFactory({
  session,
  mode,
  lineId,
  machineId,
  playing,
  onMachine,
  onLine,
  onMode,
}: {
  session: SCSession;
  mode: "2d" | "3d";
  lineId: string;
  machineId?: string;
  playing: boolean;
  onMachine: (id: string) => void;
  onLine: (id: string) => void;
  onMode: (mode: "2d" | "3d") => void;
}) {
  const lines = groupedMachines(session),
    line = lines.find((l) => l.id === lineId) ?? lines[0];
  const selected = machineId
    ? line.machines.findIndex((m) => m.id === machineId)
    : -1;
  const [failed, setFailed] = useState(false),
    [ready, setReady] = useState(false),
    [reset, setReset] = useState(0),
    [technician, setTechnician] = useState<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode !== "3d") return;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      setFailed(true);
      return;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    setReady(true);
  }, [mode]);
  const unavailable = useCallback(() => setFailed(true), []);
  const topology = JSON.stringify(line.machines.map((m) => [m.id, m.position]));
  // Equipment topology is immutable within a session. Do not reset the camera on every hour.
  const layout = useMemo(
    () => sceneLayout(session, line.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.sessionId, line.id, topology],
  );
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const stations = line.machines.map((m) => ({
    id: m.id,
    status:
      machineLabels[m.status] === "Operating"
        ? ("Working" as const)
        : m.status === "FAILED"
          ? ("Breakdown" as const)
          : ("In service" as const),
  }));
  const workers = session.observation.technicians.map((t) => {
    const job = session.observation.activeJobs.find(
      (j) => j.technicianId === t.id,
    );
    return {
      id: t.id,
      label: job
        ? `Servicing ${job.machineId}`
        : t.onDuty
          ? "Available"
          : "Off shift",
      machine:
        job && line.machines.some((m) => m.id === job.machineId)
          ? line.machines.findIndex((m) => m.id === job.machineId)
          : null,
      justDispatched: Boolean(job?.startHour === session.hour),
      availability: job ? ("BUSY" as const) : ("AVAILABLE" as const),
    };
  });
  return (
    <section className="sim-panel sc-factory" aria-label="Factory topology">
      <div className="sim-panel-heading">
        <div>
          <h2>
            {mode === "3d"
              ? `${line.id} · six stations`
              : "Factory topology · 24 machines"}
          </h2>
          <p>
            API topology and position order. AIMS equipment models are
            illustrative.
          </p>
        </div>
        <div role="group" aria-label="Factory view">
          <button
            className="sim-button"
            aria-pressed={mode === "2d"}
            onClick={() => onMode("2d")}
          >
            2D
          </button>
          <button
            className="sim-button"
            aria-pressed={mode === "3d"}
            onClick={() => {
              setFailed(false);
              onMode("3d");
            }}
          >
            3D
          </button>
        </div>
      </div>
      {mode === "3d" && !failed ? (
        <>
          <label className="sim-field sc-line-select">
            Production line
            <select
              value={line.id}
              onChange={(e) => {
                setTechnician(null);
                onLine(e.target.value);
              }}
            >
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id} · {l.machines.map((m) => m.id).join(", ")}
                </option>
              ))}
            </select>
          </label>
          <div
            ref={stage}
            className="sc-scene"
            aria-label={`3D line ${line.id}`}
          >
            {ready && (
              <ErrorBoundary
                fallback={<SceneFailure onUnavailable={unavailable} />}
              >
                <Scene
                  key={`${session.sessionId}:${line.id}`}
                  layout={layout}
                  stations={stations}
                  technicians={workers}
                  selected={selected < 0 ? null : selected}
                  selectedTechnician={technician}
                  moving={playing && !reducedMotion}
                  reset={reset}
                  onSelect={(index) => onMachine(line.machines[index].id)}
                  onSelectTechnician={setTechnician}
                  onUnavailable={unavailable}
                />
              </ErrorBoundary>
            )}
            <div className="sc-scene-tools">
              <button
                className="sim-button"
                onClick={() => setReset((n) => n + 1)}
              >
                Reset camera
              </button>
              <button
                className="sim-button"
                onClick={() => {
                  if (document.fullscreenElement)
                    void document.exitFullscreen();
                  else
                    void stage.current
                      ?.requestFullscreen()
                      .catch(() => setFailed(true));
                }}
              >
                Full screen
              </button>
            </div>
          </div>
          <div
            className="sc-station-picker"
            aria-label="Stations in selected line"
          >
            {line.machines.map((m) => (
              <button
                className="sim-button"
                key={m.id}
                aria-pressed={m.id === machineId}
                onClick={() => onMachine(m.id)}
              >
                {m.id} · {machineLabels[m.status]}
              </button>
            ))}
          </div>
          {technician !== null && (
            <p className="sim-inline-note">
              {workers[technician].id} · {workers[technician].label} ·{" "}
              {hour(
                session,
                session.observation.technicians[technician].busyHours,
              )}{" "}
              occupied
            </p>
          )}
        </>
      ) : (
        <>
          {failed && (
            <div role="status" className="sim-inline-note">
              3D/WebGL is unavailable. The full 2D factory remains usable.
              <button className="sim-button" onClick={() => onMode("2d")}>
                Return to 2D
              </button>
            </div>
          )}
          <div className="sc-lines">
            {lines.map((row) => (
              <section
                className="sc-line"
                key={row.id}
                aria-label={`Line ${row.id}`}
              >
                <header>
                  <button
                    className="sc-line-link"
                    onClick={() => onLine(row.id)}
                  >
                    {row.id}
                  </button>
                  <span>
                    {row.shutdown ? "Line stopped" : "Line operating"} ·{" "}
                    {row.unavailableMachines} unavailable machines
                  </span>
                </header>
                <ol className="sc-machine-grid">
                  {row.machines.map((m) => {
                    const job = session.observation.activeJobs.find(
                        (j) => j.machineId === m.id,
                      ),
                      proposed = session.pendingProposal?.assignments.find(
                        (a) => a.machineId === m.id,
                      );
                    return (
                      <li key={m.id}>
                        <button
                          className="sc-machine"
                          data-status={m.status}
                          aria-label={`Inspect machine ${m.id}`}
                          aria-pressed={m.id === machineId}
                          onClick={() => onMachine(m.id)}
                        >
                          <strong>
                            {m.id}
                            <small>Position {m.position}</small>
                          </strong>
                          <span>{machineLabels[m.status]}</span>
                          <span data-sensor={m.sensorStatus}>
                            {sensorLabels[m.sensorStatus]}
                          </span>
                          <small>
                            {job
                              ? `${job.technicianId} · ${job.kind} · ${hour(session, job.endHour - session.hour)} left`
                              : proposed
                                ? `${proposed.technicianId} · ${proposed.kind} proposed`
                                : "No current job"}
                          </small>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
function SceneFailure({ onUnavailable }: { onUnavailable: () => void }) {
  useEffect(onUnavailable, [onUnavailable]);
  return <p role="status">Returning to the 2D factory…</p>;
}
