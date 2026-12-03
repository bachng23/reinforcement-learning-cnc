"use client";
import { useEffect, useState } from "react";
import { contextError, errorState, scApi, type SCApiError } from "./client";
import type { SCSession, SCEvent, SCMachineHistory } from "./types";
export function useSCRead<T>(
  scope: string | undefined,
  read: (signal: AbortSignal) => Promise<T>,
  delay = 0,
) {
  const [attempt, setAttempt] = useState(0),
    [state, setState] = useState<{
      scope: string;
      data?: T;
      error?: SCApiError;
    }>();
  useEffect(() => {
    if (!scope) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void read(abort.signal)
        .then((data) => {
          if (!abort.signal.aborted) setState({ scope, data });
        })
        .catch((e) => {
          if (!abort.signal.aborted) setState({ scope, error: errorState(e) });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // Callers supply the complete actor/session/revision/filter scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, attempt, delay]);
  const visible = state?.scope === scope ? state : undefined;
  return {
    data: visible?.data,
    error: visible?.error,
    loading: Boolean(scope && !visible),
    retry: () => {
      setState(undefined);
      setAttempt((n) => n + 1);
    },
  };
}
export async function allEvents(session: SCSession, signal: AbortSignal) {
  const events: SCEvent[] = [],
    ids = new Map<string, SCEvent>(),
    cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await scApi.events(session, cursor, signal);
    for (const event of page.items) {
      const previous = ids.get(event.id);
      if (previous) {
        if (JSON.stringify(previous) !== JSON.stringify(event))
          throw contextError();
        continue;
      }
      if (event.sequence <= (events.at(-1)?.sequence ?? 0))
        throw contextError();
      ids.set(event.id, event);
      events.push(event);
    }
    cursor = page.nextCursor;
    if (cursor) {
      if (cursors.has(cursor)) throw contextError();
      cursors.add(cursor);
    }
  } while (cursor && !signal.aborted);
  return events;
}
export async function allMachineHistory(
  session: SCSession,
  machineId: string,
  signal: AbortSignal,
) {
  const rows: SCMachineHistory["items"] = [],
    seen = new Set<number>(),
    cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await scApi.history(session, machineId, cursor, signal);
    for (const row of page.items) {
      if (seen.has(row.hour)) {
        if (
          JSON.stringify(rows.find((h) => h.hour === row.hour)) !==
          JSON.stringify(row)
        )
          throw contextError();
        continue;
      }
      if (row.hour < (rows.at(-1)?.hour ?? -1)) throw contextError();
      seen.add(row.hour);
      rows.push(row);
    }
    cursor = page.nextCursor;
    if (cursor) {
      if (cursors.has(cursor)) throw contextError();
      cursors.add(cursor);
    }
  } while (cursor && !signal.aborted);
  return rows;
}
