"use client";

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { liveApi } from '@/lib/simulation/live-api';
import type { Simulation } from '@/lib/simulation/types';
import { useLiveRead } from '@/lib/simulation/use-live-read';
import { FactoryMap } from './factory-map';
import { IncidentCenter } from './incident-center';
import { ObservationDetail } from './observation-detail';

function selection(sessionId: string) {
  const query = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  if (query.get('session') !== sessionId) return {};
  const machine = query.get('machine');
  return { machine: machine && /^M[1-3]$/.test(machine) ? machine : undefined,
    incident: query.get('incident') ?? undefined };
}

export function FactoryObservation({ session, scope, busy, setRunning, onReload, onPrepare }: {
  session: Simulation;
  scope: string;
  busy: boolean;
  setRunning: (running: boolean) => void;
  onReload: () => void;
  onPrepare: () => void;
}) {
  const observation = useLiveRead(`${scope}:${session.revision}`,
    signal => liveApi.observation(session.id, session.revision, signal));
  const [selected, setSelected] = useState(() => selection(session.id));

  useEffect(() => {
    const update = () => setSelected(selection(session.id));
    update();
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, [session.id]);

  useEffect(() => {
    if (observation.error) setRunning(false);
  }, [observation.error, setRunning]);

  function inspect(machine?: string, incident?: string) {
    setRunning(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('inspect');
    url.searchParams.delete('technician');
    if (machine) url.searchParams.set('machine', machine);
    else url.searchParams.delete('machine');
    if (incident) url.searchParams.set('incident', incident);
    else url.searchParams.delete('incident');
    window.history.replaceState(null, '', url);
    setSelected(selection(session.id));
  }

  const data = observation.data;
  return <>
    {observation.loading && <section className="sim-panel" role="status">Loading factory and incidents at revision {session.revision}…</section>}
    {observation.error !== undefined && <div role="alert" className="sim-error">
      {observation.message}
      <button onClick={observation.retry}>Retry observation</button>
      <button onClick={onReload}>Reload synchronized state</button>
    </div>}
    {data && <div className="live-monitor-grid">
      <section className="sim-panel sim-factory-panel">
        <div className="sim-panel-heading">
          <div><h2>{data.context?.factory.name ?? 'Factory state'}</h2><p>Tick {data.tick} · revision {data.revision}</p></div>
          <Link href={`/simulation?session=${encodeURIComponent(session.id)}`}>Open factory floor</Link>
        </div>
        <div className="live-map-scroll"><FactoryMap observation={data} onInspect={inspect}/></div>
      </section>
      <IncidentCenter scope={scope} incidents={data.incidents} onInspect={incident => inspect(incident.machineId, incident.incidentId)}/>
    </div>}
    {data && (selected.machine || selected.incident) && <ObservationDetail
      session={session} machine={selected.machine} incident={selected.incident} incidents={data.incidents}
      onInspectIncident={incident => inspect(incident.machineId, incident.incidentId)}
      onClose={() => inspect()} canPrepare={!busy && session.status === 'RUNNING'} onPrepare={onPrepare}
    />}
  </>;
}
