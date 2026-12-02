"use client";
import { useState } from "react";
import type { SCSession, SCPair } from "@/lib/sc-matchppo/types";
import type { SCApiError } from "@/lib/sc-matchppo/client";
import {
  pairErrors,
  queryPairs,
  samePairs,
  writePairs,
} from "@/lib/sc-matchppo/view";
export function SCAssignmentEditor({
  session,
  disabled,
  error,
  onSubmit,
  onPreview,
  stale,
  onAcknowledge,
  actor,
}: {
  session: SCSession;
  disabled: boolean;
  error?: SCApiError;
  onSubmit: (pairs: SCPair[], reason: string) => Promise<unknown>;
  onPreview: (pairs: SCPair[], hours: number) => Promise<unknown>;
  stale: boolean;
  onAcknowledge: () => void;
  actor: string;
}) {
  const proposal = session.pendingProposal!;
  const storage = `aims-sc-draft:${actor}:${session.sessionId}:${proposal.proposalId}`;
  const [pairs, setPairs] = useState<SCPair[]>(() => queryPairs(proposal));
  const [reason, setReason] = useState(() => {
    try {
      return (
        sessionStorage.getItem(storage) ??
        "Reviewed the server-provided matching."
      );
    } catch {
      return "Reviewed the server-provided matching.";
    }
  });
  const [confirm, setConfirm] = useState(false),
    [hours, setHours] = useState("8");
  const errors = pairErrors(pairs, proposal),
    valid = !errors.length && Boolean(reason.trim()) && reason.length <= 1000;
  function change(technicianId: string, machineId: string) {
    const next = [
      ...pairs.filter((p) => p.technicianId !== technicianId),
      ...(machineId ? [{ technicianId, machineId }] : []),
    ];
    setPairs(next);
    writePairs(proposal, next);
    setConfirm(false);
  }
  const selected = pairs.map((p) =>
    proposal.options.find(
      (o) => o.technicianId === p.technicianId && o.machineId === p.machineId,
    ),
  );
  return (
    <div className="sc-assignment-editor">
      <p className="sim-inline-note">
        Hour {session.hour} · revision {session.revision} ·{" "}
        {session.observation.remainingShiftHours} h remaining in the current
        shift
      </p>
      <h3>
        {confirm ? "Confirm selected matching" : "Review PM/CM assignments"}
      </h3>
      <div className="sim-table-scroll">
        <table className="sim-metrics-table">
          <thead>
            <tr>
              <th>Technician</th>
              <th>Machine</th>
              <th>Service</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {selected.length ? (
              selected.map((a, i) => (
                <tr key={pairs[i].technicianId}>
                  <td>{pairs[i].technicianId}</td>
                  <td>{pairs[i].machineId}</td>
                  <td>{a?.kind ?? "Not provided"}</td>
                  <td>{a?.durationHours ?? "Not provided"} h</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4}>
                  WAIT · no new assignment. Existing jobs continue.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!confirm && (
        <div className="sc-assignment-fields">
          {session.observation.technicians.map((t) => (
            <label className="sim-field" key={t.id}>
              {t.id} assignment
              <select
                aria-label={`${t.id} assignment`}
                value={
                  pairs.find((p) => p.technicianId === t.id)?.machineId ?? ""
                }
                disabled={disabled}
                onChange={(e) => change(t.id, e.target.value)}
              >
                <option value="">No new assignment</option>
                {proposal.options
                  .filter((o) => o.technicianId === t.id)
                  .map((o) => (
                    <option
                      key={o.machineId}
                      value={o.machineId}
                      disabled={
                        !o.allowed ||
                        pairs.some(
                          (p) =>
                            p.machineId === o.machineId &&
                            p.technicianId !== t.id,
                        )
                      }
                    >
                      {o.machineId} · {o.kind} · {o.durationHours} h
                      {o.allowed
                        ? ""
                        : ` · ${o.reasons.join(", ").replaceAll("_", " ")}`}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <label className="sim-field">
        Decision reason
        <textarea
          required
          maxLength={1000}
          value={reason}
          disabled={disabled || confirm}
          onChange={(e) => {
            setReason(e.target.value);
            try {
              sessionStorage.setItem(storage, e.target.value);
            } catch {}
          }}
        />
      </label>
      {!!errors.length && (
        <ul role="alert" className="sim-error">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      {error && (
        <div role="alert" className="sim-error">
          <p>{error.message}</p>
          {!!Object.keys(error.violations).length && (
            <ul>
              {Object.entries(error.violations).map(([code, count]) => (
                <li key={code}>
                  {code.replaceAll("_", " ")}: {count}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {stale && (
        <div className="sim-inline-note" role="status">
          The authoritative state was refreshed. Review this proposal before
          another command.
          <button
            className="sim-button"
            onClick={() => {
              setConfirm(false);
              onAcknowledge();
            }}
          >
            Review refreshed proposal
          </button>
        </div>
      )}
      {confirm ? (
        <div className="sc-confirmation">
          <p>
            {samePairs(pairs, proposal.assignments)
              ? "Approve the original recommendation"
              : "Apply the selected alternative"}{" "}
            at hour {session.hour}. This advances one simulation hour after
            server validation.
          </p>
          <button
            className="research-primary"
            disabled={disabled || !valid}
            onClick={() => void onSubmit(pairs, reason.trim())}
          >
            Confirm dispatch
          </button>
          <button
            className="sim-button"
            disabled={disabled}
            onClick={() => setConfirm(false)}
          >
            Back to editing
          </button>
        </div>
      ) : (
        <div className="sc-actions">
          <button
            className="research-primary"
            disabled={disabled || !valid}
            onClick={() => setConfirm(true)}
          >
            {samePairs(pairs, proposal.assignments)
              ? "Approve matching"
              : "Review alternative matching"}
          </button>
          <button
            className="sim-button"
            disabled={disabled}
            onClick={() => {
              setPairs([]);
              writePairs(proposal, []);
            }}
          >
            Select WAIT
          </button>
          <button
            className="sim-button"
            disabled={disabled}
            onClick={() => {
              const next = proposal.assignments.map(
                ({ technicianId, machineId }) => ({ technicianId, machineId }),
              );
              setPairs(next);
              writePairs(proposal, next);
            }}
          >
            Reset to recommendation
          </button>
        </div>
      )}
      {!confirm && (
        <section className="sc-preview-controls">
          <label className="sim-field">
            What-if window (hours)
            <input
              type="number"
              min={1}
              max={16}
              value={hours}
              disabled={disabled}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>
          <button
            className="sim-button"
            disabled={
              disabled ||
              errors.length > 0 ||
              !/^\d+$/.test(hours) ||
              Number(hours) < 1 ||
              Number(hours) > 16
            }
            onClick={() => void onPreview(pairs, Number(hours))}
          >
            Preview What-if
          </button>
          <p className="sim-footnote">
            Preview keeps the source session unchanged. Applying a matching
            requires a separate confirmation.
          </p>
        </section>
      )}
      <details className="sim-compatibility">
        <summary>All server eligibility constraints</summary>
        <div className="sim-table-scroll">
          <table className="sim-metrics-table">
            <thead>
              <tr>
                <th>Technician</th>
                <th>Machine</th>
                <th>PM/CM</th>
                <th>Duration</th>
                <th>Eligibility</th>
              </tr>
            </thead>
            <tbody>
              {proposal.options.map((o) => (
                <tr key={`${o.technicianId}:${o.machineId}`}>
                  <td>{o.technicianId}</td>
                  <td>{o.machineId}</td>
                  <td>{o.kind}</td>
                  <td>{o.durationHours} h</td>
                  <td>
                    {o.allowed
                      ? "Eligible"
                      : o.reasons.join(", ").replaceAll("_", " ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
