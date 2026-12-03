"use client";
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipForward, RotateCcw, ArrowRight, Activity, Maximize, Minimize, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { researchRequest } from '@/lib/research-api/client';
import type { Simulation, Matching, SimulationRecord, Lane } from '@/lib/simulation/types';
import { policyNames, simulationTime } from '@/lib/simulation/clock';
import { hasNewFailure, incidentNotifications } from '@/lib/simulation/presentation';
import { MachineDetail } from './machine-detail';
import { FactoryObservation } from './factory-observation';
import { FactoryPreview } from './factory-preview';
import { FleetView } from './fleet-view';
import { FactoryDashboard } from './factory-dashboard';
import { factoryLayouts, getFactoryLayout, type LayoutId } from '@/lib/simulation/factory-layouts';
import { ComparisonView } from './comparison-view';
import { DecisionView } from './decision-view';
import { SimulationActivity } from './simulation-activity';
import { SituationButtons, SituationPanels, type OpenSituation } from './situation-panels';
import { sendSituationCommand, situationLayout, validateSituationSession, SituationDataError, type SituationExecutor } from '@/lib/simulation/situations';
import { useSessionIncidents, type IncidentRead } from '@/lib/simulation/use-session-incidents';
import { InjectedIncidents } from './injected-incidents';
import {useTechnicianAvailability} from '@/lib/simulation/use-technician-availability';
import {sendTechnicianCommand,embeddedTechnicians,TechnicianContextError,TechnicianRecoveryError,type TechnicianExecutor} from '@/lib/simulation/technicians';
import {useWorkspaceUser} from '@/lib/workspace-user';
import {TechnicianDetails} from './technician-details';
import {TechnicianActivity} from './technician-activity';

export type DemoView = 'overview' | 'decision' | 'agents' | 'compare' | 'dashboard';
const labels: Record<DemoView,string> = {overview:'Simulation',dashboard:'Factory dashboard',decision:'Decision Center',agents:'Decision activity',compare:'Compare controllers'};
const descriptions: Record<DemoView, string> = {
  dashboard: 'Understand reliability, maintenance and operating cost.',
  overview: 'Monitor machine health and technician assignments.',
  decision: 'Review and confirm maintenance assignments.',
  agents: 'Review the history of maintenance decisions.',
  compare: 'Compare costs and downtime for the same scenario.',
};
const scenarioNames: Record<string, string> = {
  base: 'Two specialist technicians',
  generalist: 'Three technicians',
};
const routes: Record<DemoView,string> = {overview:'/simulation',dashboard:'/dashboard',decision:'/decisions',agents:'/agents',compare:'/what-if'};
const factoryViewKey = 'mcc-demo-factory-view';
const stationKey = (sessionId: string) => `mcc-demo-station:${sessionId}`;

type WorkspaceHeading={title:string;simulationId?:string;workshopId:string};
export function DemoWorkspace({view='overview',initialId}: {view?:DemoView;initialId?:string}) {
  const [heading,setHeading]=useState<WorkspaceHeading>({title:labels[view],simulationId:initialId,workshopId:'machining'});
  return <AppShell {...heading}><SimulationWorkspace view={view} initialId={initialId} onHeading={setHeading}/></AppShell>;
}
function SimulationWorkspace({view,initialId,onHeading}:{view:DemoView;initialId?:string;onHeading:(heading:WorkspaceHeading)=>void}) {
  const pathname = usePathname();
  const user=useWorkspaceUser();const actor=useRef(user?.id);actor.current=user?.id;
  const acceptedActor=useRef(user?.id);
  const [layoutId, setLayoutId] = useState<LayoutId>('machining');
  const selectedLayout = getFactoryLayout(layoutId);
  const [session,setSession]=useState<Simulation>(); const current=useRef<Simulation | undefined>(undefined);
  const [busy,setBusy]=useState(false); const locked=useRef(false); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
  const [needsReviewSync, setNeedsReviewSync] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const [situationPanel,setSituationPanel]=useState<'save'|'library'|null>(null);
  const [situationNotice,setSituationNotice]=useState('');
  const [running,updateRunning]=useState(false); const playback=useRef(false);
  const setRunning=useCallback((value:boolean|((previous:boolean)=>boolean))=>{const next=typeof value==='function'?value(playback.current):value;playback.current=next;if(next)setSituationNotice('');updateRunning(next);},[]);
  const [automatic,setAutomatic]=useState(false); const [speed,setSpeed]=useState(pathname === '/overview' ? 1000 : 2000);
  const [pauseOnIncident,setPauseOnIncident]=useState(true);
  const [selectedMachine,setSelectedMachine]=useState<number|null>(null);
  const [selectedTechnician,setSelectedTechnician]=useState<number|null>(null);
  const [technicianBusy,setTechnicianBusy]=useState(false);
  const technicianTrigger=useRef<HTMLElement|null>(null);
  function inspectTechnician(index:number|null){
    if(technicianBusy)return;
    setRunning(false);setSituationNotice('');setSelectedMachine(null);setStation(null);
    const url=new URL(window.location.href);url.searchParams.delete('machine');url.searchParams.delete('inspect');
    if(current.current)try{sessionStorage.removeItem(stationKey(current.current.id));}catch{}
    if(index===null)url.searchParams.delete('technician');else url.searchParams.set('technician',String(index));window.history.replaceState(null,'',url);
    if(index!==null)technicianTrigger.current=document.activeElement as HTMLElement|null;
    setSelectedTechnician(index);
    if(index===null)requestAnimationFrame(()=>technicianTrigger.current?.focus());
  }
  const [factoryView, setFactoryView] = useState<'2d' | '3d'>('2d');
  const workspace = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [expandError, setExpandError] = useState(false);
  useEffect(() => {
    function updateFullscreen() {
      setExpanded(document.fullscreenElement === workspace.current);
    }
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () => document.removeEventListener('fullscreenchange', updateFullscreen);
  }, []);
  async function toggleFullscreen() {
    setExpandError(false);
    try {
      if (document.fullscreenElement === workspace.current) await document.exitFullscreen();
      else await workspace.current?.requestFullscreen();
    } catch {
      setExpandError(true);
    }
  }

  const [station, setStation] = useState<number | null>(null);
  useEffect(() => {
    let preferred: string | null = null;
    try { preferred = sessionStorage.getItem(factoryViewKey); } catch {}
    const restoredView = preferred === '2d' || preferred === '3d'
      ? preferred
      : window.matchMedia?.('(min-width: 1050px)').matches ? '3d' : '2d';
    setFactoryView(restoredView);
    try { sessionStorage.setItem(factoryViewKey, restoredView); } catch {}
  }, []);
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  function chooseFactoryView(nextView: '2d' | '3d') {
    setFactoryView(nextView);
    if (nextView === '3d') setPreviewUnavailable(false);
    try { sessionStorage.setItem(factoryViewKey, nextView); } catch {}
  }

  function selectStation(machine: number | null) {
    if(technicianBusy)return;
    if(machine!==null)setSelectedTechnician(null);
    setSituationNotice('');
    setStation(machine);
    const url = new URL(window.location.href);
    if(machine!==null)url.searchParams.delete('technician');
    if (machine === null) { url.searchParams.delete('machine'); url.searchParams.delete('inspect'); }
    else url.searchParams.set('machine', String(machine));
    window.history.replaceState(null, '', url);
    if (!session) return;
    try {
      if (machine === null) sessionStorage.removeItem(stationKey(session.id));
      else sessionStorage.setItem(stationKey(session.id), String(machine));
    } catch {}
  }
  const showFleet = useCallback(() => {
    setFactoryView('2d');
    setPreviewUnavailable(true);
  }, []);
  const inspectMachine = useCallback((machine: number) => {
    setSelectedTechnician(null);
    setSituationNotice('');
    setRunning(false);
    setStation(machine);
    setSelectedMachine(machine);
    const now = current.current;
    if (!now) return;
    try { sessionStorage.setItem(stationKey(now.id), String(machine)); } catch {}
    const url = new URL(window.location.href);
    url.searchParams.delete('technician');
    url.searchParams.set('machine', String(machine));
    url.searchParams.set('inspect', '1');
    window.history.replaceState(null, '', url);
  }, [setRunning]);
  function closeMachine() {
    setSelectedMachine(null);
    const url = new URL(window.location.href); url.searchParams.delete('inspect');
    window.history.replaceState(null, '', url);
  }
  const [localView, setLocalView] = useState<DemoView>(view);
  const activeView = pathname === '/overview' ? 'overview' : (Object.keys(routes) as DemoView[]).find(key => routes[key] === pathname) ?? localView;
  const showObservation = activeView === 'overview' && pathname === '/overview';
  useEffect(()=>onHeading({title:labels[activeView],simulationId:session?.id,workshopId:layoutId}),[activeView,session?.id,layoutId,onHeading]);

  const openView=useCallback((nextView: DemoView, sessionId: string, workshop=layoutId) => {
    setLocalView(nextView);
    const url = new URL(window.location.href);
    const fromObservation = showObservation || url.searchParams.get('returnTo') === 'overview';
    url.pathname = nextView === 'overview' && fromObservation ? '/overview' : routes[nextView];
    if (nextView === 'overview' && fromObservation) {
      url.searchParams.delete('returnTo');
      if (/^M[1-3]$/.test(url.searchParams.get('machine') ?? '')) url.searchParams.delete('machine');
      url.searchParams.delete('incident');
    } else if (fromObservation) {
      url.searchParams.set('returnTo', 'overview');
    }
    url.searchParams.set('session', sessionId);
    url.searchParams.set('workshop', workshop);
    window.history.replaceState(null, '', url);
  },[layoutId, showObservation]);

  const mounted=useRef(true);
  const commandAbort=useRef<AbortController | null>(null);
  const inFlight=useRef<Promise<Simulation|undefined>|null>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;commandAbort.current?.abort();};},[]);
  const [primaryPolicy, setPrimaryPolicy] = useState('S');
  const [baselineOverride, setBaselineOverride] = useState<string | null>(null);
  const baselinePolicy = baselineOverride && baselineOverride !== primaryPolicy
    ? baselineOverride
    : showObservation ? (primaryPolicy === 'F' ? 'S' : 'F') : (primaryPolicy === 'corrective' ? 'risk' : 'corrective');
  const [releases, setReleases] = useState<{arm:string;case_id:string;available:boolean}[]>([]);
  const [scenario,setScenario]=useState('base'); const [mode,setMode]=useState<'incident'|'policy'>(showObservation ? 'incident' : 'policy'); const [seed,setSeed]=useState('990000001');
  const [setup,setSetup]=useState(false); const [capabilityError,setCapabilityError]=useState('');
  const [available,setAvailable]=useState<boolean>();
  const createIdentity=useRef<{input:string;key:string} | undefined>(undefined);
  const commandIdentity=useRef<{input:string;key:string} | undefined>(undefined);
  const accept = useCallback((data:Simulation, workshop?: LayoutId)=>{
    const frozenLayout=data.branch&&data.context?.layoutId?situationLayout(data.context.layoutId):undefined;
    if(data.branch&&!frozenLayout)throw new SituationDataError();
    let layout = frozenLayout ?? getFactoryLayout(workshop ?? new URLSearchParams(window.location.search).get('workshop') ?? undefined).id;
    try {
      layout = frozenLayout ?? workshop ?? getFactoryLayout(window.localStorage.getItem(`mcc-workshop:${data.id}`) ?? new URLSearchParams(window.location.search).get('workshop') ?? undefined).id;
      window.localStorage.setItem(`mcc-workshop:${data.id}`,layout);
      window.localStorage.setItem(`mcc-workshop-session:${layout}`,data.id);
    } catch {}
    setLayoutId(layout);
    if (current.current?.id !== data.id) {
      setSelectedTechnician(null);
      let savedStation: number | null = null;
      try {
        const saved = sessionStorage.getItem(stationKey(data.id));
        if (saved !== null) savedStation = Number(saved);
      } catch {}
      const params = new URLSearchParams(window.location.search);
      const technician=params.get('technician');
      const validTechnician=params.get('session')===data.id&&technician!==null&&/^\d+$/.test(technician)&&Number(technician)<data.primary.state.jobs.length;
      if(validTechnician)setSelectedTechnician(Number(technician));
      const machine = params.get('machine');
      if (params.get('session') === data.id && machine !== null && /^\d+$/.test(machine)) savedStation = Number(machine);
      setSelectedMachine(!validTechnician&&params.get('session') === data.id && params.get('inspect') === '1' && savedStation !== null &&
        savedStation >= 0 && savedStation < data.primary.state.components.length ? savedStation : null);
      setStation(!validTechnician&&savedStation !== null && Number.isInteger(savedStation) &&
        savedStation >= 0 && savedStation < data.primary.state.components.length ? savedStation : null);
    }
    const changedSession=current.current?.id!==data.id;
    current.current=data;acceptedActor.current=actor.current;setSession(data);setError('');setNeedsReviewSync(false);
    try{sessionStorage.setItem('mcc-demo-session',data.id);}catch{}
    const url=new URL(window.location.href);if(changedSession&&url.searchParams.get('session')!==data.id){url.searchParams.delete('machine');url.searchParams.delete('inspect');url.searchParams.delete('technician');url.searchParams.delete('incident');}url.searchParams.set('session',data.id);url.searchParams.set('workshop',layout);window.history.replaceState(null,'',url);
  },[]);
  useEffect(()=>{
    const abort=new AbortController();
    setRunning(false);setSelectedTechnician(null);setSituationPanel(null);commandAbort.current?.abort();
    let stored: string | null=null;try{stored=sessionStorage.getItem('mcc-demo-session');}catch{}
    const addressId=new URLSearchParams(window.location.search).get('session');
    const id=addressId || initialId || stored;
    setLoading(true);
    if(id)researchRequest<Simulation>(`/demo/sessions/${encodeURIComponent(id)}`,{signal:abort.signal}).then(data=>{if(!abort.signal.aborted)accept(data);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    else setLoading(false);
    return()=>abort.abort();
  },[initialId,accept,readAttempt,user?.id,setRunning]);
  useEffect(()=>{
    const abort=new AbortController();
    setAvailable(undefined);
    setCapabilityError('');
    researchRequest<{learned_releases:{arm:string;case_id:string;available:boolean}[]}>('/capabilities',{signal:abort.signal}).then(c=>{if(!abort.signal.aborted){setReleases(c.learned_releases);setAvailable([primaryPolicy].filter(arm=>['S','A','F'].includes(arm)).every(arm=>c.learned_releases.some(r=>r.arm===arm&&r.case_id===scenario&&r.available)));}}).catch(e=>{if(!abort.signal.aborted){setAvailable(false);setCapabilityError(e.message);}});
    return()=>abort.abort();
  },[scenario,primaryPolicy]);
  async function create(start=false) {
    if(locked.current)return;locked.current=true;setBusy(true);setRunning(false);setError('');
    const body={case:scenario,seed,mode,primary:primaryPolicy,baseline:baselinePolicy,continuous:!showObservation};const input=JSON.stringify(body);
    if(createIdentity.current?.input!==input)createIdentity.current={input,key:crypto.randomUUID()};
    try{const data=await researchRequest<Simulation>('/demo/sessions',{body,key:createIdentity.current.key});if(!mounted.current)return;accept(data,layoutId);createIdentity.current=undefined;setSetup(false);setAutomatic(Boolean(data.continuous));setPauseOnIncident(!data.continuous);setSelectedMachine(null);setStation(null);openView('overview', data.id);setRunning(start);}
    catch(e){setError((e as Error).message);}finally{locked.current=false;setBusy(false);}
  }
  async function chooseWorkshop(workshop: LayoutId) {
    if (workshop===layoutId || locked.current) return;
    if (!session) { setLayoutId(workshop); return; }
    locked.current=true;setBusy(true);setRunning(false);setError('');
    try {
      let saved: string | null=null;
      try { saved=window.localStorage.getItem(`mcc-workshop-session:${workshop}`); } catch {}
      let data: Simulation;
      if (saved) {
        try { data=await researchRequest<Simulation>(`/demo/sessions/${encodeURIComponent(saved)}`); }
        catch(e) { if (!/not found/i.test((e as Error).message)) throw e; saved=null; }
      }
      if (!saved) data=await researchRequest<Simulation>('/demo/sessions',{body:{case:session.case_id,seed:String(990000001+factoryLayouts.findIndex(l=>l.id===workshop)*101),mode:'policy',primary:primaryPolicy,baseline:baselinePolicy,continuous:true},key:crypto.randomUUID()});
      if (!mounted.current) return;
      accept(data!,workshop);setSelectedMachine(null);setStation(null);
    } catch(e) { setError((e as Error).message); }
    finally { locked.current=false;setBusy(false); }
  }
  async function refreshSession() {
    if (!current.current || locked.current) return;
    locked.current=true;setBusy(true);setRunning(false);
    const before = current.current;
    const abort=new AbortController();commandAbort.current=abort;
    try { const next = await researchRequest<Simulation>(`/demo/sessions/${before.id}`,{signal:abort.signal}); if (!abort.signal.aborted && mounted.current && current.current?.id === before.id) accept(next); }
    catch(e) { if(mounted.current&&!abort.signal.aborted)setError((e as Error).message); }
    finally { locked.current=false;if(mounted.current)setBusy(false); }
  }
  const prepareSituation=useCallback(async(signal:AbortSignal)=>{
    setRunning(false);const id=current.current?.id;
    if(!id)throw new SituationDataError();
    await inFlight.current;
    if(signal.aborted||!mounted.current||current.current?.id!==id)throw new DOMException('Context changed','AbortError');
    if(locked.current)throw new Error('Another session operation is still running');
    locked.current=true;setBusy(true);
    try{const fresh=await researchRequest<Simulation>(`/demo/sessions/${encodeURIComponent(id)}`,{signal});
      if(signal.aborted||!mounted.current||current.current?.id!==id)throw new DOMException('Context changed','AbortError');
      if(fresh.id!==id)throw new SituationDataError();accept(fresh);return fresh;
    }finally{locked.current=false;if(mounted.current)setBusy(false);}
  },[accept,setRunning]);
  const executeSituation=useCallback<SituationExecutor>(async(operation,key,signal)=>{
    setRunning(false);const origin=current.current?.id;await inFlight.current;
    if(signal.aborted||!mounted.current||current.current?.id!==origin)throw new DOMException('Context changed','AbortError');
    if(locked.current)throw new Error('Another session operation is still running');
    if(operation.kind!=='open'&&operation.sessionId!==origin)throw new SituationDataError();
    locked.current=true;setBusy(true);
    try{
      const result=await sendSituationCommand(operation,key,signal);
      if(signal.aborted||!mounted.current||current.current?.id!==origin)throw new DOMException('Context changed','AbortError');
      if(result.kind==='open'||result.kind==='incident'){
        // A recovered receipt can contain the original response even after later commands.
        const latest=await researchRequest<typeof result.session>(`/demo/sessions/${encodeURIComponent(result.session.id)}`,{signal});
        if(signal.aborted||!mounted.current||current.current?.id!==origin)throw new DOMException('Context changed','AbortError');
        if(latest.id!==result.session.id||latest.sessionId!==latest.id||latest.revision<result.session.revision||latest.tick!==latest.primary?.state.tick)throw new SituationDataError();
        if(result.kind==='open')return {...result,session:validateSituationSession(latest,result.snapshot,false)};
        accept(latest);return {...result,session:latest};
      }
      return result;
    }finally{locked.current=false;if(mounted.current)setBusy(false);}
  },[accept,setRunning]);
  const executeTechnician=useCallback<TechnicianExecutor>(async(operation,key,signal)=>{
    setRunning(false);const origin=current.current?.id,owner=actor.current;await inFlight.current;
    if(signal.aborted||!mounted.current||current.current?.id!==origin||actor.current!==owner)throw new DOMException('Context changed','AbortError');
    if(locked.current)throw new Error('Another simulator command is running');
    if(operation.sessionId!==origin)throw new TechnicianContextError();
    locked.current=true;setBusy(true);
    try{
      const receipt=await sendTechnicianCommand(operation,key,signal);
      // Idempotent recovery may return an old receipt. Read current authoritative state.
      let latest:Simulation;
      try{latest=await researchRequest<Simulation>(`/demo/sessions/${encodeURIComponent(receipt.id)}`,{signal});}catch(e){throw new TechnicianRecoveryError(e);}
      if(signal.aborted||!mounted.current||current.current?.id!==origin||actor.current!==owner)throw new DOMException('Context changed','AbortError');
      if(latest.id!==origin||latest.revision<receipt.revision||latest.primary.state.tick<receipt.primary.state.tick||!embeddedTechnicians(latest))throw new TechnicianContextError();
      accept(latest);setSituationNotice('Workforce availability updated. Playback is paused; review assignments from the new state.');
      if(latest.pending===null&&new URL(window.location.href).pathname==='/decisions')openView('overview',latest.id);
      return latest;
    }finally{locked.current=false;if(mounted.current)setBusy(false);}
  },[accept,setRunning,openView]);
  const openedSituation:OpenSituation=(opened,snapshot)=>{
    const layout=situationLayout(snapshot.layoutId);if(!layout)return;
    setRunning(false);accept(opened,layout);setSetup(false);setStation(null);setSelectedMachine(null);setSituationPanel(null);
    openView('overview',opened.id,layout);setSituationNotice(`Opened “${snapshot.name}” as an independent session at t${opened.primary.state.tick}. Playback is paused.`);
  };
  function showSituations(mode:'save'|'library'){setRunning(false);setSituationNotice('');setSituationPanel(mode);}
  async function reviewIncidentProposal(){
    const abort=new AbortController();try{const fresh=await prepareSituation(abort.signal);if(fresh.status==='REVIEW'){setSelectedMachine(null);openView('decision',fresh.id);}}catch(e){if(mounted.current)setError((e as Error).message);}
  }
  async function performCommand(body:Record<string,unknown>) {
    const before=current.current;if(!before||locked.current||needsReviewSync)return;
    locked.current=true;setBusy(true);setError('');
    const inputBody={revision:before.revision,...body};const input=JSON.stringify(inputBody);
    if(commandIdentity.current?.input!==input)commandIdentity.current={input,key:crypto.randomUUID()};
    const abort=new AbortController();commandAbort.current=abort;
    try{
      const next=await researchRequest<Simulation>(`/demo/sessions/${before.id}/commands`,{body:inputBody,key:commandIdentity.current.key,signal:abort.signal});if(!mounted.current||abort.signal.aborted||current.current?.id!==before.id)return;accept(next);commandIdentity.current=undefined;
      if(next.status==='REVIEW'||next.status==='COMPLETE'||(pauseOnIncident&&hasNewFailure(before.primary.state.tick,next)))setRunning(false);
      return next;
    }catch(e){if(mounted.current){setRunning(false);const stale=(e as {status?:number}).status===409;setNeedsReviewSync(stale);setError(stale ? 'The simulator revision changed. Reload the session and review the current assignments before trying again.' : (e as Error).message);}}finally{locked.current=false;if(mounted.current)setBusy(false);}
  }
  function command(body:Record<string,unknown>):Promise<Simulation|undefined>{
    if(locked.current||situationPanel)return Promise.resolve(undefined);
    setSituationNotice('');
    const request=performCommand(body);inFlight.current=request;
    void request.finally(()=>{if(inFlight.current===request)inFlight.current=null;});return request;
  }
  const decide=async(action:Matching|null,reason:string)=>{
    const count=current.current?.primary.state.tick??0;
    const next=await command(action===null ? {command:'approve',reason} : {command:'override',action,reason});
    if(next){openView('overview', next.id);
      const hasFailure=hasNewFailure(count,next);
      const params=new URLSearchParams(window.location.search);
      const returnMachine=params.get('machine');
      const restore=params.get('inspect')==='1'&&returnMachine!==null&&/^\d+$/.test(returnMachine)&&Number(returnMachine)<next.primary.state.components.length;
      if(restore){setSelectedMachine(Number(returnMachine));setStation(Number(returnMachine));}
      setRunning(!restore&&next.status==='RUNNING'&&!(pauseOnIncident&&hasFailure));}
  };
  async function inspectDecision(){
    if(locked.current)return;
    const next=current.current?.status==='RUNNING'?await command({command:'advance',autoApprove:false}):current.current;
    if(next?.status==='REVIEW'){setRunning(false);setSelectedMachine(null);openView('decision', next.id);}
  }
  useEffect(()=>{
    if(!running||busy||!session||session.status!=='RUNNING')return;
    const timer=setTimeout(()=>{if(playback.current)void command({command:'advance',autoApprove:automatic});},speed);
    return()=>clearTimeout(timer);
    // A single command at a time, scheduled only after the previous response.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[running,busy,session?.revision,automatic,speed,pauseOnIncident]);
  const tick=session?.primary.state.tick ?? 0;
  const clock = simulationTime(session ?? {}, tick);
  useEffect(() => {
    const loaded=current.current;
    if (!loaded) return;
    setPrimaryPolicy(loaded.primary.controller);
    setAutomatic(Boolean(loaded.continuous));
    setPauseOnIncident(!loaded.continuous);
  }, [session?.id]);
  async function applyPolicies() {
    setRunning(false);
    const next = await command({command:'configure',primary:primaryPolicy,baseline:baselinePolicy,continuous:true});
    if (next) { setAutomatic(true); setPauseOnIncident(false); }
  }
  const policyAvailable = (policy: string) => !['S','A','F'].includes(policy) || releases.some(release => release.arm === policy && release.case_id === (setup ? scenario : session?.case_id ?? scenario) && release.available);
  const workshopField = <label className="sim-field sim-workshop-picker">Workshop
    <select aria-label="Workshop" value={layoutId} disabled={busy} onChange={e=>void chooseWorkshop(e.target.value as LayoutId)}>
      {factoryLayouts.map(layout=><option key={layout.id} value={layout.id}>{layout.name}</option>)}
    </select>
  </label>;
  const policyFields = <div className="sim-policy-fields">
    <label className="sim-field">Maintenance policy<select aria-label="Maintenance policy" value={primaryPolicy} disabled={busy} onChange={e=>setPrimaryPolicy(e.target.value)}>
      {Object.entries(policyNames).map(([key,name])=><option key={key} value={key} disabled={!policyAvailable(key)}>{name}</option>)}
    </select></label>
  </div>;
  const notifications=incidentNotifications(session?.primary.records??[]);
  const actorMatches=acceptedActor.current===user?.id;
  const incidentRead=useSessionIncidents(actorMatches?session:undefined);
  const technicianRead=useTechnicianAvailability(actorMatches?session:undefined,user?.id??'authenticated');
  const technicianPanel=session&&selectedTechnician!==null?<TechnicianDetails key={`${user?.id}:${session.id}:${selectedTechnician}`} technician={selectedTechnician} lane={session.primary} config={session.config} proposal={session.pending?.action} session={session} read={technicianRead} prepare={prepareSituation} execute={executeTechnician} onBusy={setTechnicianBusy} onClose={()=>inspectTechnician(null)} onSelectMachine={inspectMachine}/>:undefined;
  function openScenarioSetup() {
    if (!session) return;
    setRunning(false);
    setScenario(session.case_id);
    setMode(session.mode);
    setSeed(session.physical_seed);
    setSetup(true);
  }

  const showSetup = setup || (!session && !loading);
  const showFloor = activeView === 'overview' && !showObservation && factoryView === '3d' && Boolean(session) && !showSetup && !loading;
  const status = session?.status === 'REVIEW' ? 'Awaiting decision'
    : session?.status === 'COMPLETE' ? (showObservation ? 'Episode complete' : 'Complete')
    : running ? 'Running' : 'Paused';
  return <main ref={workspace} className={showFloor ? "simulation-workspace sim-floor-workspace" : "simulation-workspace"}>
    {situationPanel&&actorMatches&&<SituationPanels key={`${situationPanel}:${session?.id??'none'}`} mode={situationPanel} session={session} layoutId={layoutId} prepare={prepareSituation} execute={executeSituation} onOpened={openedSituation} onClose={()=>setSituationPanel(null)}/>}
    {situationNotice&&<p role="status" className="sim-inspection-note sim-situation-notice">{situationNotice}</p>}
    {showFloor ? <h1 className="sr-only">{labels[activeView]}</h1> : <header className="sim-page-heading">
      <div>
        <p className="research-eyebrow"><Activity size={14} aria-hidden="true" /> Factory simulation</p>
        <h1>{labels[activeView]}</h1>
        <p>{activeView === 'overview' && session && !showSetup
          ? scenarioNames[session.case_id] ?? descriptions.overview
          : descriptions[activeView]}</p>
      </div>
      {expanded && <button className="sim-button" type="button" onClick={() => void toggleFullscreen()}>
        <Minimize size={14} aria-hidden="true" /> Exit full screen
      </button>}
      {session && <button className="sim-button" disabled={busy} aria-expanded={showSetup} onClick={showSetup ? () => setSetup(false) : openScenarioSetup}>
        <RotateCcw size={14} aria-hidden="true" />{showSetup ? 'Cancel' : 'Change scenario'}
      </button>}
    </header>}
    {error && <div role="alert" className="sim-error">{error}<button disabled={busy} onClick={()=>{if(current.current)void refreshSession();else setReadAttempt(value=>value+1);}}>Reload session</button></div>}
    {showSetup && <section className="sim-panel sim-setup">
      <div className="sim-panel-heading"><h2>{session ? 'Choose a scenario for a new session' : 'Start a simulation'}</h2></div>
      <div className="sim-setup-fields">
        <label className="sim-field">Scenario
          <select value={scenario} onChange={event => setScenario(event.target.value)}>
            {Object.entries(scenarioNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="sim-field">Maintenance decisions begin
          <select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
            <option value="incident">After the first failure</option>
            <option value="policy">From the start</option>
          </select>
        </label>
      </div>
      {workshopField}
      {policyFields}
      <details className="sim-compatibility">
        <summary>Advanced settings</summary>
        <label className="sim-field">Comparison policy<select aria-label="Comparison policy" value={baselinePolicy} onChange={event=>setBaselineOverride(event.target.value)}>{Object.entries(policyNames).filter(([key])=>key!==primaryPolicy).map(([key,name])=><option key={key} value={key} disabled={!policyAvailable(key)}>{name}</option>)}</select></label>
        <label className="sim-field">Simulation seed
          <input value={seed} onChange={event => setSeed(event.target.value)} pattern="99[0-9]{7}" />
        </label>
        {!/^99\d{7}$/.test(seed) && <p className="sim-footnote">Enter a 9-digit number starting with 99.</p>}
      </details>
      {available === false && <p role="status" className="sim-error">Simulation is unavailable for this scenario. {capabilityError}</p>}
      <button className="research-primary" disabled={busy || available !== true || primaryPolicy===baselinePolicy || !policyAvailable(baselinePolicy) || !/^99\d{7}$/.test(seed)} onClick={() => void create(!showObservation)}>
        {busy ? 'Starting…' : showObservation ? 'Create simulation' : 'Start simulation'}
      </button>
    </section>}
    {loading && <p role="status">Loading simulator session…</p>}
    {activeView==='overview'&&showSetup&&<SituationButtons session={session} onSave={()=>showSituations('save')} onLibrary={()=>showSituations('library')}/>}
    {session && !showSetup && !loading && actorMatches && <>
      {activeView !== 'dashboard' && <section className={showFloor ? 'sim-control-bar sim-floor-controls' : 'sim-control-bar'} aria-label="Simulation controls">
        {showFloor && <h2 className="sim-floor-eyebrow">Simulation</h2>}
        <div className="sim-clock">
          <span className={`sim-live-dot ${session.status === 'REVIEW' ? 'needs-review' : ''}`} aria-hidden="true" />
          <time dateTime={clock.iso}><strong>{clock.time}</strong><span>{clock.date}</span></time>
          <span>{status}</span>
        </div>
        <p className="sim-clock-scale">Simulated time · {(session.step_seconds ?? 900) / 60} min / step</p>
        {workshopField}
        {policyFields}
        {(primaryPolicy !== session.primary.controller || !session.continuous) && <button className="sim-button" disabled={busy || !policyAvailable(primaryPolicy)} onClick={()=>void applyPolicies()}>{!session.continuous ? 'Enable continuous operation' : 'Apply policy'}</button>}
        <div className="sim-control-actions">
          {activeView==='overview'&&<SituationButtons session={session} onSave={()=>showSituations('save')} onLibrary={()=>showSituations('library')}/>}
          <label className="sim-auto">
            <input type="checkbox" checked={pauseOnIncident} disabled={busy}
              onChange={event => setPauseOnIncident(event.target.checked)} />
            Pause on new failure
          </label>
          <label className="sim-auto">
            <input type="checkbox" checked={automatic} disabled={busy}
              onChange={event => setAutomatic(event.target.checked)} />
            {showObservation ? 'Auto-approve future policy decisions' : 'Auto-approve decisions'}
          </label>
          {showFloor ? <div className="sim-floor-speed">
            <span>Speed</span>
            <div role="group" aria-label="Simulation speed">
              {[[2000, '1×'], [1000, '2×'], [400, '5×']].map(([delay, label]) => (
                <button key={delay} type="button" aria-pressed={speed === delay}
                  onClick={() => setSpeed(Number(delay))}>{label}</button>
              ))}
            </div>
          </div> : <select aria-label="Simulation speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
            <option value={showObservation ? 1000 : 2000}>1×</option>
            <option value={showObservation ? 500 : 1000}>2×</option>
            <option value={showObservation ? 200 : 400}>5×</option>
          </select>}
          <div className="sim-playback-buttons">
          <button className="sim-button" disabled={session.status !== 'RUNNING' || busy || technicianBusy}
            onClick={() => { setRunning(false); void command({command:'advance', autoApprove:automatic}); }}>
            <SkipForward size={14} aria-hidden="true" />Step
          </button>
          <button className="research-primary" disabled={session.status !== 'RUNNING'||busy||technicianBusy} onClick={() => setRunning(value => !value)}>
            {running ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {running ? 'Pause' : 'Run simulator'}
          </button>
          </div>
          {showFloor && <button className="sim-button sim-floor-scenario" type="button" disabled={busy}
            title={scenarioNames[session.case_id]} onClick={openScenarioSetup}>
            <RotateCcw size={14} aria-hidden="true" /> Change scenario
          </button>}
        </div>
      </section>}
      {selectedMachine!==null&&activeView==='overview'&&<MachineDetail layout={selectedLayout} session={session} clockSession={session} machine={selectedMachine} lane={session.primary} config={session.config} proposal={session.pending?.action??[]} onClose={closeMachine} onSelectMachine={inspectMachine} onReload={()=>void refreshSession()} situationActions={{prepare:prepareSituation,execute:executeSituation,onReview:()=>void reviewIncidentProposal()}} incidents={incidentRead} decisionAction={session.status!=='COMPLETE'&&session.activated?<div><p className="sim-footnote">Review uses the current simulator revision. If no proposal is ready, this may advance one simulation step.</p><button className="research-primary" disabled={busy} onClick={()=>void inspectDecision()}>View dispatch proposal<ArrowRight size={14} aria-hidden="true"/></button></div>:undefined}/>}
      {session.status === 'REVIEW' && activeView === 'overview' && factoryView === '2d' && <div className="sim-alert">
        <AlertTriangle size={18} aria-hidden="true" />
        <div><strong>Maintenance proposal ready</strong></div>
        <button className="research-primary" onClick={() => openView('decision', session.id)}>
          Review assignments<ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>}
      {activeView === 'overview' && <>
        {showObservation && <FactoryObservation key={`${user?.id}:${session.id}`} session={session}
          scope={`${user?.id}:${session.id}`} busy={busy || needsReviewSync || !user || !['ADMIN', 'ENGINEER'].includes(user.role)}
          setRunning={setRunning} onReload={() => void refreshSession()}
          onPrepare={() => void command({command:'advance', autoApprove:false})}/>}
        {!showObservation && <>
        {showFloor && <FactoryStatus lane={session.primary} workforce={technicianRead} onInspect={inspectTechnician} busy={technicianBusy}/>}
        {technicianRead.rows?.every(row=>row.availability==='ABSENT')&&session.primary.state.components.some(parts=>parts.some(part=>part.failed))&&<p role="status" className="sim-inspection-note">Repairs waiting · all technicians are absent. WAIT remains available while the server waits for eligible personnel.</p>}
        <section className={showFloor ? "sim-floor-panel" : "sim-panel sim-factory-panel"} aria-label="Factory floor">
          <div className="sim-panel-heading">
            {!showFloor && <h2>Machines and technicians</h2>}
            <div className="sim-floor-actions">
              <Link className="sim-button" href={`/overview?session=${encodeURIComponent(session.id)}`}>Factory map and incidents</Link>
              {showFloor && session.pending && <button type="button" className="research-primary" onClick={() => openView('decision', session.id)}>
                Review assignments <ArrowRight size={14} aria-hidden="true" />
              </button>}
              {showFloor && typeof document !== 'undefined' && document.fullscreenEnabled && (
                <button type="button" className="sim-button" onClick={() => void toggleFullscreen()}>
                  {expanded ? <Minimize size={14} aria-hidden="true" /> : <Maximize size={14} aria-hidden="true" />}
                  {expanded ? 'Exit full screen' : 'Full screen'}
                </button>
              )}
              <div className="sim-factory-toggle" role="group" aria-label="Factory view">
                <button type="button" className="sim-button" aria-pressed={factoryView === '2d'} onClick={() => chooseFactoryView('2d')}>2D</button>
                <button type="button" className="sim-button" aria-pressed={factoryView === '3d'}
                  onClick={() => chooseFactoryView('3d')}>3D</button>
              </div>
            </div>
          </div>
          {showFloor && expandError && <p className="sim-footnote" role="status">Full screen is unavailable in this browser.</p>}
          {previewUnavailable && <p className="sim-footnote" role="status">3D could not load. Select 3D to try again.</p>}
          {factoryView === '3d'
            ? <FactoryPreview key={`${session.id}:${layoutId}`} layout={selectedLayout} lane={session.primary} config={session.config} clockSession={session} proposal={session.pending?.action} running={running} injected={incidentRead.data?.events}
                selected={station} onSelect={selectStation} onInspect={inspectMachine} onUnavailable={showFleet} workforce={technicianRead} selectedTechnician={selectedTechnician} onSelectTechnician={inspectTechnician} technicianPanel={technicianPanel}/>
            : <FleetView clockSession={session} layout={selectedLayout} lane={session.primary} config={session.config} proposal={session.pending?.action} onInspect={inspectMachine} workforce={technicianRead} onInspectTechnician={inspectTechnician} technicianPanel={technicianPanel}/>}
          {!showFloor&&<div className="sim-workforce-toolbar" role="group" aria-label="Technician availability"><span>Technicians free: {technicianRead.rows?.filter(row=>row.availability==='AVAILABLE').length??'Updating'}</span>{session.primary.state.jobs.map((_,index)=><button className="sim-button" key={index} disabled={technicianBusy} aria-pressed={selectedTechnician===index} onClick={()=>inspectTechnician(index)}>T{index+1} · {technicianRead.rows?.[index]?.availability??'Updating'}</button>)}</div>}
        </section>
        {showFloor
          ? selectedTechnician===null&&<FactoryTimeline session={session} records={session.primary.records} selected={station} onSelect={inspectMachine} incidents={incidentRead} onInspectTechnician={inspectTechnician}/>
          : <section className="sim-panel sim-notifications" aria-label="Incident notifications"><div className="sim-panel-heading"><h2>Incident notifications</h2></div>
          <ul aria-live="polite" aria-relevant="additions">{notifications.slice(0,1).map(e=><li key={`${e.tick}-${e.type}-${e.machine}-${e.component}`}><button className={e.type==='failure'?'sim-notice-failure':'sim-notice-resolved'} onClick={()=>inspectMachine(e.machine)}>{e.type==='failure'?<AlertTriangle size={16} aria-hidden="true"/>:<CheckCircle2 size={16} aria-hidden="true"/>}<span><strong>{e.type==='failure'?`M${e.machine+1} / C${e.component+1} failure detected`:`M${e.machine+1} / C${e.component+1} corrective service completed`}</strong><small>{simulationTime(session,e.tick).time}</small></span><ArrowRight size={14} aria-hidden="true"/></button></li>)}</ul>
          {notifications.length>1&&<details className="sim-notification-history"><summary>Event history ({notifications.length-1} earlier events)</summary><ul>{notifications.slice(1).map(e=><li key={`${e.tick}-${e.type}-${e.machine}-${e.component}`}><button onClick={()=>inspectMachine(e.machine)}>{simulationTime(session,e.tick).time} · M{e.machine+1}/C{e.component+1} · {e.type==='failure'?'Failure detected':'Corrective service completed'}<ArrowRight size={13} aria-hidden="true"/></button></li>)}</ul></details>}
          {!notifications.length&&<p className="sim-footnote">No incidents recorded.</p>}
          <InjectedIncidents session={session} read={incidentRead} onInspect={inspectMachine}/>
        </section>}
        </>}
      </>}
      {activeView==='overview'&&!showFloor&&<section className="sim-panel"><TechnicianActivity session={session} onInspect={inspectTechnician}/></section>}
      {activeView === 'dashboard' && <><div className="sim-dashboard-toolbar">{workshopField}<p>{selectedLayout.description}</p><button className="sim-button" disabled={busy} onClick={()=>void refreshSession()}><RotateCcw size={14}/> Refresh data</button><button className="sim-button" onClick={()=>openView('overview',session.id)}>Open simulation <ArrowRight size={14}/></button></div><FactoryDashboard session={session} layout={selectedLayout} onSelectMachine={machine=>{selectStation(machine);openView('overview',session.id);}} /></>}
      {activeView === 'decision' && <><DecisionView session={session} busy={busy} blocked={needsReviewSync} onDecide={decide} workforce={technicianRead}/><section className="sim-panel"><h2>Workforce availability</h2>{session.primary.state.jobs.map((_,index)=><button className="sim-button" disabled={technicianBusy} key={index} onClick={()=>inspectTechnician(index)}>Inspect T{index+1}</button>)}{technicianPanel}</section></>}
      {activeView === 'agents' && <SimulationActivity session={session} incidents={incidentRead} onInspect={machine=>{inspectMachine(machine);openView('overview',session.id);}} onInspectTechnician={index=>{openView('overview',session.id);inspectTechnician(index);}}/>}
      {activeView === 'compare' && <ComparisonView layout={selectedLayout} session={session} />}
    </>}
  </main>;
}

function FactoryStatus({ lane,workforce,onInspect,busy }: { lane: Lane;workforce:import('@/lib/simulation/use-technician-availability').TechnicianRead;onInspect:(index:number)=>void;busy:boolean }) {
  const machines = lane.state.components.length;
  const servicing = lane.state.jobs.filter(job => job !== null).length;
  const stopped = lane.state.components.filter((components, machine) =>
    components.some(component => component.failed) && !lane.state.jobs.some(job => job?.machine === machine),
  ).length;

  return <aside className="sim-floor-hud" aria-label="Factory status">
    <h2 className="sim-floor-eyebrow">Factory status</h2>
    <dl>
      <div><dt>Working</dt><dd>{machines - servicing - stopped}</dd></div>
      <div><dt>Breakdown</dt><dd>{stopped}</dd></div>
      <div><dt>In service</dt><dd>{servicing}</dd></div>
      <div><dt>Technicians free</dt><dd>{workforce.rows?.filter(row=>row.availability==='AVAILABLE').length??'—'}</dd></div>
    </dl>
    <div className="sim-workforce-toolbar" role="group" aria-label="Technician availability">{lane.state.jobs.map((_,index)=><button className="sim-button" disabled={busy} key={index} onClick={()=>onInspect(index)} aria-label={`Inspect technician T${index+1}`}>T{index+1} · {workforce.rows?.[index]?.availability??'Updating'}</button>)}</div>
  </aside>;
}

function FactoryTimeline({ session, records, selected, onSelect, incidents,onInspectTechnician }: {
  session: Simulation; records: SimulationRecord[]; selected: number | null; onSelect: (machine: number) => void;
  incidents:IncidentRead;
  onInspectTechnician:(index:number)=>void;
}) {
  const events = records.flatMap(record => record.events)
    .filter(event => event.type === 'failure' || event.type === 'start' || event.type === 'completion')
    .reverse().sort((a, b) => b.tick - a.tick || Number(b.type === 'failure') - Number(a.type === 'failure'));
  const [showAll, setShowAll] = useState(false);
  return <section className="sim-panel sim-factory-timeline" aria-label="Factory timeline">
    <div className="sim-panel-heading">
      <h2>Factory timeline</h2>
      {events.length > 1 && <button type="button" className="sim-button" aria-expanded={showAll}
        onClick={() => setShowAll(value => !value)}>{showAll ? 'Hide history' : `Event history (${events.length})`}</button>}
    </div>
    {events.length ? <ol>{events.slice(0, showAll ? undefined : 1).map((event, index) => {
      const description = event.type === 'failure' ? 'Failure detected'
        : event.type === 'start' ? 'Maintenance started' : 'Maintenance completed';
      return <li key={`${event.tick}-${event.machine}-${event.component}-${event.type}-${index}`}>
        <button type="button" aria-pressed={selected === event.machine} onClick={() => onSelect(event.machine)}>
          <time className="sim-timeline-tick" dateTime={simulationTime(session,event.tick).iso} title={simulationTime(session,event.tick).date}>{simulationTime(session,event.tick).time}</time>
          <span className="sim-timeline-dot" data-event={event.type} aria-hidden="true" />
          <strong>{description}</strong>
          <span>M{event.machine + 1} / C{event.component + 1}{event.technician == null ? '' : ` · T${event.technician + 1}`}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </li>;
    })}</ol> : <p className="sim-footnote">No machine or maintenance events yet.</p>}
    <InjectedIncidents session={session} read={incidents} onInspect={onSelect}/>
    <details className="sim-compatibility"><summary>Workforce activity ({session.technicianAvailability?.events.length??0})</summary><TechnicianActivity session={session} onInspect={onInspectTechnician}/></details>
  </section>;
}
