import { useCallback, useState } from 'react';
import { ClipboardList, FileClock, FileText, Scale } from 'lucide-react';
import { api, useResource, type Actor, type AuditEvent, type CaseDetail } from './api';
import { Activity, AssessmentBadge, Badge, LoadError, Loading, Notice } from './components';
import { AssessmentForm } from './assessment';
import { ReviewAndAward } from './review';

export type CaseTab = 'assessment' | 'review' | 'history';

const tabs = [
  { id: 'assessment', label: 'Assessment', icon: FileText },
  { id: 'review', label: 'Review & award', icon: Scale },
  { id: 'history', label: 'Case timeline', icon: FileClock },
] as const;

export function CaseWorkspace({ actor, caseId, tab }: { actor: Actor; caseId: string; tab: CaseTab }) {
  const load = useCallback((signal: AbortSignal) => api<CaseDetail>(actor, `/cases/${caseId}`, { signal }), [actor, caseId]);
  const { state, replace, reload } = useResource(load);
  const [message, setMessage] = useState('');

  if (state.status === 'loading') return <Loading text="Loading household case…" />;
  if (state.status === 'error') return <><a className="text-link" href="#/cases">All household cases</a><LoadError message={state.message} retry={reload} /></>;
  const record = state.data;
  const openHold = record.flags.some((flag) => flag.status === 'OPEN');
  const linked = record.flags.some((flag) => flag.decision === 'LINKED_DUPLICATE');

  function update(detail: CaseDetail, notice: string) {
    replace(detail);
    setMessage(notice);
  }

  return <>
    <header className="page-head case-head">
      <div>
        <div className="record-label"><ClipboardList size={15} aria-hidden="true" /><span>Case {record.id}</span></div>
        <h1>Household {record.householdReference}</h1>
        <p>{record.programmeName} <span aria-hidden="true">·</span> {record.addressReference}</p>
      </div>
      <div className="case-header-badges"><AssessmentBadge status={record.assessmentStatus} />
        {(linked || openHold) && <Badge tone="amber">{linked ? 'Linked duplicate' : 'Review hold'}</Badge>}
        {record.payment && <Badge tone="green">Payment issued</Badge>}</div>
    </header>
    <nav className="case-tabs" aria-label="Case sections">
      {tabs.map(({ id, label, icon: Icon }) => <a key={id} className={tab === id ? 'tab-active' : ''} href={`#/cases/${record.id}/${id}`} aria-current={tab === id ? 'page' : undefined}>
        <Icon size={17} aria-hidden="true" />{label}
      </a>)}
    </nav>
    {message && <Notice tone="green">{message}</Notice>}
    {tab === 'assessment' && <AssessmentForm key={record.assessment.version} actor={actor} record={record} onUpdate={update} />}
    {tab === 'review' && <ReviewAndAward actor={actor} record={record} onUpdate={update} />}
    {tab === 'history' && <CaseHistory actor={actor} id={record.id} />}
  </>;
}

function CaseHistory({ actor, id }: { actor: Actor; id: string }) {
  const load = useCallback((signal: AbortSignal) => api<AuditEvent[]>(actor, `/cases/${id}/events`, { signal }), [actor, id]);
  const { state, reload } = useResource(load);
  if (state.status === 'loading') return <Loading text="Loading case timeline…" />;
  if (state.status === 'error') return <LoadError message={state.message} retry={reload} />;
  return <section className="panel">
    <div className="panel-heading"><div><h2>Case timeline</h2><p>Assessment revisions, decisions, payment and receipt confirmation</p></div></div>
    <Activity events={state.data} />
  </section>;
}
