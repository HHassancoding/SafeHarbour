import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronDown, ClipboardCheck, ClipboardList, LayoutDashboard, Map, Search, Waves } from 'lucide-react';
import '@fontsource-variable/dm-sans';
import { APPLICANT_ID, FIELD_OFFICER_ID, REVIEWER_ID, applicantProfiles } from './services';
import { IncidentMap, type MapIncident } from './ui/incident-map';
import { Message, Modal } from './ui/primitives';
import { workspace } from './ui/workspace-model';
import './safeharbor.css';

type Role = 'reviewer' | 'applicant' | 'field';
type WorkspaceView = { value: string; label: string; role: Role; actorId: string };

const ApplicantWorkspace = lazy(() => import('./applicant').then((module) => ({ default: module.ApplicantWorkspace })));
const StaffWorkspace = lazy(() => import('./staff').then((module) => ({ default: module.StaffWorkspace })));

const nav = {
  reviewer: [{ path: '/', text: 'Flood map', icon: Map }, { path: '/review', text: 'Review applications', icon: ClipboardList }, { path: '/dashboard', text: 'Dashboard', icon: LayoutDashboard }],
  applicant: [{ path: '/', text: 'Flood map', icon: Map }, { path: '/track', text: 'Track my application', icon: Search }],
  field: [{ path: '/visits', text: 'Site visits', icon: ClipboardCheck }],
};

const staffViews: WorkspaceView[] = [
  { value: 'reviewer', label: 'Reviewer 01', role: 'reviewer', actorId: REVIEWER_ID },
  { value: 'field', label: 'Field Officer 01', role: 'field', actorId: FIELD_OFFICER_ID },
];
const applicantViews: WorkspaceView[] = [
  { value: 'applicant', label: 'Guest applicant', role: 'applicant', actorId: APPLICANT_ID },
  ...applicantProfiles.map(({ id, name }): WorkspaceView => ({ value: id, label: name, role: 'applicant', actorId: id })),
];
const views = [...staffViews, ...applicantViews];

const readPath = () => window.location.hash.slice(1) || '/';

function readView(): WorkspaceView {
  try {
    const saved = sessionStorage.getItem('safeharbor-role');
    return views.find((view) => view.value === saved) ?? staffViews[0];
  } catch {
    return staffViews[0];
  }
}

function App() {
  const [path, setPath] = useState(readPath);
  const [view, setView] = useState(readView);
  const [, setRevision] = useState(0);
  const [restart, setRestart] = useState(0);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [resetError, setResetError] = useState('');
  const { role, actorId } = view;
  const [, section, routeId] = path.split('/');
  const isApplicant = role === 'applicant';
  let incidents: MapIncident[] = [];
  let dataError: string | null = null;
  try { incidents = workspace.incidents(isApplicant); }
  catch (error) { dataError = error instanceof Error ? error.message : 'Could not load the saved data.'; }
  const dashboardId = incidents.find(({ reliefStatus }) => reliefStatus === 'OPEN')?.id;

  useEffect(() => {
    const onHash = () => setPath(readPath());
    const onPointer = () => { document.documentElement.dataset.sfInput = 'pointer'; };
    const onKey = () => { document.documentElement.dataset.sfInput = 'keyboard'; };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [path]);

  function navigate(next: string) {
    if (readPath() !== next) window.location.hash = next;
    setPath(next);
    setResetDone(false);
  }

  function selectView(value: string) {
    const next = views.find((item) => item.value === value);
    if (!next || next.value === view.value) return;
    setView(next);
    try { sessionStorage.setItem('safeharbor-role', next.value); } catch { /* The selection still works in this tab. */ }
    navigate(next.role === 'field' ? '/visits' : '/');
  }

  function reset() {
    try {
      workspace.reset();
      setResetOpen(false);
      setResetError('');
      setRestart((current) => current + 1);
      navigate(role === 'field' ? '/visits' : '/');
      setResetDone(true);
    } catch (error) {
      setResetError(error instanceof Error ? error.message : 'The starting data could not be restored.');
    }
  }

  const screen = role === 'field' ? 'visits' : role === 'reviewer' && (section === 'review' || section === 'dashboard') ? section : isApplicant && (section === 'track' || (section === 'apply' && routeId)) ? section : 'map';
  const activePath = screen === 'map' || screen === 'apply' ? '/' : `/${screen}`;

  return <div className="sf-app">
    <a className="sf-skip" href="#safeharbor-main" onClick={(event) => { event.preventDefault(); document.getElementById('safeharbor-main')?.focus(); }}>Skip to content</a>
    <header className="sf-header">
      <div className="sf-wrap">
        <a className="sf-brand" href={role === 'field' ? '#/visits' : '#/'}><span className="sf-logo"><Waves size={22} aria-hidden="true" /></span>SafeHarbor</a>
        <nav className="sf-nav" aria-label="Workspace">
          {nav[role].map(({ path, text, icon: Icon }) => <a key={path} href={`#${path}`} aria-current={path === activePath ? 'page' : undefined}><Icon size={17} aria-hidden="true" />{text}</a>)}
        </nav>
        <label className="sf-role"><span className="sf-role-caption">View as</span><span className="sf-role-control">
          <select aria-label="Workspace role" value={view.value} onChange={(event) => selectView(event.target.value)}>
            <optgroup label="Staff">{staffViews.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</optgroup>
            <optgroup label="Applicants">{applicantViews.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</optgroup>
          </select><ChevronDown size={16} aria-hidden="true" />
        </span></label>
      </div>
    </header>
    <main id="safeharbor-main" className="sf-wrap sf-main" tabIndex={-1} key={`${view.value}-${restart}`}>
      {resetDone && <div className="sf-reset-message"><Message tone="success">Starting data restored.</Message></div>}
      {dataError && <Message tone="error">{dataError}</Message>}
      {!dataError && screen === 'map' && <IncidentMap mode={isApplicant ? 'applicant' : 'reviewer'} incidents={incidents} policy={workspace.policy} navigate={navigate}
        openingBlock={workspace.openingBlock}
        onOpen={(id, budget) => { workspace.open(id, budget, actorId); setRevision((value) => value + 1); }}
        onClose={(id) => { workspace.close(id, actorId); setRevision((value) => value + 1); }} />}
      <Suspense fallback={<p className="sf-meta" role="status">Loading workspace…</p>}>
        {!dataError && (screen === 'apply' || screen === 'track') && <ApplicantWorkspace key={`${screen}-${routeId ?? ''}`} page={screen} actorId={actorId} incidentId={screen === 'apply' ? routeId : undefined} navigate={navigate} />}
        {!dataError && (screen === 'dashboard' || screen === 'review' || screen === 'visits') && <StaffWorkspace key={`${screen}-${routeId ?? ''}`} page={screen} incidentId={screen === 'dashboard' ? routeId ?? dashboardId : undefined} applicationId={screen === 'dashboard' ? undefined : routeId} navigate={navigate} />}
      </Suspense>
    </main>
    <footer className="sf-wrap sf-footer"><button type="button" className="sf-text-button" onClick={() => { setResetError(''); setResetOpen(true); }}>Reset demo data</button></footer>
    {resetOpen && <Modal title="Reset demo data?" onClose={() => setResetOpen(false)}>
      <div className="sf-dialog-body"><p>This restores the three starting incidents and clears applications, decisions and payments created in this browser.</p>{resetError && <Message tone="error">{resetError}</Message>}</div>
      <div className="sf-actions sf-dialog-actions"><button className="sf-button sf-secondary" type="button" autoFocus onClick={() => setResetOpen(false)}>Cancel</button><button className="sf-button sf-danger" type="button" onClick={reset}>Reset demo data</button></div>
    </Modal>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
