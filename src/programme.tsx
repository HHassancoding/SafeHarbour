import { useCallback, useState, type FormEvent } from 'react';
import {
  BadgeCheck, Banknote, CircleAlert, ClipboardList, House, Landmark, MapPin, Plus, Search, Send, WalletCards,
} from 'lucide-react';
import { api, ApiError, errorMessage, gbp, useResource, type Actor, type CaseDetail, type CaseSummary, type Dashboard, type Incident, type Totals } from './api';
import { Activity, AssessmentBadge, Badge, Dialog, LoadError, Loading, Notice } from './components';
import incidentImage from './assets/alderbrook-flood.webp';

export type ProgrammePage = 'overview' | 'cases' | 'accountability';

async function loadProgramme(actor: Actor, signal: AbortSignal) {
  const incidents = await api<Incident[]>(actor, '/incidents', { signal });
  if (incidents.length === 0) return null;
  const incident = incidents.find((item) => item.active) ?? incidents[0];
  return api<Dashboard>(actor, `/programmes/${incident.programmeId}/dashboard`, { signal });
}

const pageTitles = {
  overview: { title: 'Incident overview', detail: 'Manage household support across the active flood response.' },
  cases: { title: 'Household cases', detail: 'Open an assessment, check its progress or find a case that needs review.' },
  accountability: { title: 'Accountability', detail: 'Track award decisions, issued payments and recipient confirmations.' },
} as const;

export function ProgrammeWorkspace({ actor, page }: { actor: Actor; page: ProgrammePage }) {
  const load = useCallback((signal: AbortSignal) => loadProgramme(actor, signal), [actor]);
  const { state, reload } = useResource(load);
  const [adding, setAdding] = useState(false);
  const data = state.status === 'loaded' ? state.data : null;
  const { title, detail } = pageTitles[page];

  return <>
    <header className="page-head">
      <div><h1>{title}</h1><p>{detail}</p></div>
      {data && page !== 'accountability' && actor.role === 'field' &&
        <button className="button primary" onClick={() => setAdding(true)}><Plus size={18} aria-hidden="true" /> Add assessment</button>}
    </header>
    {state.status === 'loading' && <Loading />}
    {state.status === 'error' && <LoadError message={state.message} retry={reload} />}
    {state.status === 'loaded' && !data && <div className="panel page-state"><p>No relief incident is available.</p></div>}
    {data && page === 'overview' && <>
      <IncidentBanner incident={data.incident} />
      <Funding totals={data.totals} />
      <CaseRegister records={data.cases} actor={actor} heading="Household cases" />
    </>}
    {data && page === 'cases' && <CaseRegister records={data.cases} actor={actor} heading="Case register" />}
    {data && page === 'accountability' && <>
      <Funding totals={data.totals} />
      <p className="report-note">Recipient-confirmed value is included in issued payments.</p>
      <div className="account-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Cases needing review</h2><p>{data.casesNeedingReview} {data.casesNeedingReview === 1 ? 'case needs' : 'cases need'} action</p></div></div>
          <div className="attention-list">
            {data.cases.filter((record) => record.reviewHold || record.assessmentStatus !== 'VERIFIED').map((record) => <div className="attention-row" key={record.id}>
              <span className="stat-icon amber"><CircleAlert size={18} aria-hidden="true" /></span>
              <div><a className="text-link" href={caseLink(record, actor)}>{record.id} · {record.householdReference}</a>
                <p>{record.reviewHold ? 'Potential overlap needs a decision' : record.clarificationNote ?? 'Assessment needs staff verification'}</p></div>
            </div>)}
            {data.casesNeedingReview === 0 && <p className="muted empty-inline">All assessments have been reviewed.</p>}
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Recent case activity</h2><p>Decisions, payments and receipt references</p></div></div>
          <Activity events={data.recentEvents} programme />
        </section>
      </div>
    </>}
    {adding && data && <AddAssessmentDialog actor={actor} data={data} onClose={() => setAdding(false)} />}
  </>;
}

function IncidentBanner({ incident }: { incident: Incident }) {
  return <section className="incident-hero" aria-labelledby="incident-name">
    <img className="incident-image" src={incidentImage} alt="" />
    <div className="incident-content">
      <div className="incident-tags"><span className={`incident-active ${incident.active ? '' : 'incident-inactive'}`}><span className="status-dot" />{incident.active ? 'Active incident' : 'Closed incident'}</span>
        <span className="incident-id">{incident.id}</span></div>
      <h2 id="incident-name">{incident.name}</h2>
      <p>{incident.description}</p>
      <div className="incident-programme"><MapPin size={15} aria-hidden="true" /><span>{incident.programmeName}</span><span className="incident-divider" /><span>{incident.policyVersion}</span></div>
    </div>
    <span className="incident-source">{incident.sourceLabel} · AI-generated image</span>
  </section>;
}

const fundingMetrics = [
  { key: 'initialFundingPence', label: 'Initial funding', icon: Landmark, tone: 'indigo' },
  { key: 'approvedPence', label: 'Approved awards', icon: ClipboardList, tone: 'blue' },
  { key: 'issuedPence', label: 'Issued value', icon: Send, tone: 'cyan' },
  { key: 'confirmedPence', label: 'Recipient confirmed', icon: BadgeCheck, tone: 'green' },
  { key: 'remainingPence', label: 'Available balance', icon: WalletCards, tone: 'indigo' },
] as const;

function Funding({ totals }: { totals: Totals }) {
  return <section className="funding" aria-labelledby="funding-heading">
    <div className="section-heading"><h2 id="funding-heading">Programme funding</h2><span><Banknote size={16} aria-hidden="true" /> Simulated GBP</span></div>
    <div className="stats">
      {fundingMetrics.map(({ key, label, icon: Icon, tone }) => <div className={`stat-card ${key === 'remainingPence' ? 'stat-highlight' : ''}`} key={key}>
        <span className={`stat-icon ${tone}`}><Icon size={17} strokeWidth={1.9} aria-hidden="true" /></span>
        <div><p>{label}</p><strong>{gbp(totals[key])}</strong></div>
      </div>)}
    </div>
  </section>;
}

const filters: { id: string; label: string; matches: (row: CaseSummary) => boolean }[] = [
  { id: 'all', label: 'All cases', matches: () => true },
  { id: 'verification', label: 'Needs verification', matches: (row) => row.assessmentStatus !== 'VERIFIED' },
  { id: 'approval', label: 'For approval', matches: (row) => row.assessmentStatus === 'VERIFIED' && !row.reviewHold && !row.linkedDuplicate && row.awardStatus !== 'PAID' && row.awardStatus !== 'APPROVED' },
  { id: 'hold', label: 'On hold', matches: (row) => row.reviewHold || row.linkedDuplicate },
];

function caseLink(record: CaseSummary, actor: Actor) {
  return `#/cases/${record.id}/${actor.role === 'approver' ? 'review' : 'assessment'}`;
}

function CaseRegister({ records, actor, heading }: { records: CaseSummary[]; actor: Actor; heading: string }) {
  const [selected, setSelected] = useState('all');
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const activeFilter = filters.find((filter) => filter.id === selected) ?? filters[0];
  const filtered = records.filter(activeFilter.matches).filter((record) => `${record.id} ${record.householdReference} ${record.addressReference}`.toLowerCase().includes(needle));

  return <section className="panel case-register" aria-labelledby="case-register-heading">
    <div className="panel-heading table-heading">
      <div><h2 id="case-register-heading">{heading}</h2><p>Assessments, decisions and payment progress</p></div>
      <label className="search-box"><Search size={17} aria-hidden="true" /><span className="sr-only">Search cases</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search cases…" type="search" /></label>
    </div>
    <div className="filter-bar" aria-label="Filter cases">
      {filters.map((filter) => <button key={filter.id} type="button" className={`filter ${filter.id === selected ? 'filter-active' : ''}`} onClick={() => setSelected(filter.id)} aria-pressed={filter.id === selected}>
        {filter.label} <span>{records.filter(filter.matches).length}</span>
      </button>)}
    </div>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Household case table">
      <table>
        <thead><tr><th scope="col">Case reference</th><th scope="col">Household</th><th scope="col">Assessment</th><th scope="col">Review hold</th><th scope="col">Award</th><th scope="col">Payment</th><th scope="col">Receipt</th></tr></thead>
        <tbody>
          {filtered.map((record) => <tr key={record.id}>
            <th scope="row"><a className="case-identity" href={caseLink(record, actor)}><span className="case-icon"><House size={16} aria-hidden="true" /></span>{record.id}</a></th>
            <td>{record.householdReference}</td>
            <td><AssessmentBadge status={record.assessmentStatus} /></td>
            <td>{record.linkedDuplicate ? <Badge tone="amber">Linked duplicate</Badge> : record.reviewHold ? <Badge tone="amber">Potential overlap</Badge> : <span className="muted">Clear</span>}</td>
            <td>{record.awardPence === null ? <span className="muted" aria-label="No award">–</span> : <strong className="table-amount">{gbp(record.awardPence)}</strong>}</td>
            <td>{record.paymentReference ? <Badge tone="green">Issued</Badge> : <span className="muted">Not issued</span>}</td>
            <td>{record.receiptStatus === 'CONFIRMED' ? <Badge tone="green">Confirmed</Badge> : record.receiptStatus ? <Badge tone="blue">Awaiting receipt</Badge> : <span className="muted" aria-label="No receipt">–</span>}</td>
          </tr>)}
          {filtered.length === 0 && <tr><td colSpan={7} className="empty-cell">{records.length ? 'No cases match these filters.' : 'No assessments have been added yet.'}</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="table-footer" aria-live="polite">Showing {filtered.length} of {records.length} {records.length === 1 ? 'case' : 'cases'}</div>
  </section>;
}

function AddAssessmentDialog({ actor, data, onClose }: { actor: Actor; data: Dashboard; onClose: () => void }) {
  const [reference, setReference] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const existing = data.cases.find((record) => record.householdReference === reference.trim().toUpperCase());

  function openCase(id: string) {
    window.location.hash = `/cases/${id}/assessment`;
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (existing) return openCase(existing.id);
    setError('');
    setBusy(true);
    try {
      const record = await api<CaseDetail>(actor, '/cases', { method: 'POST', body: {
        programmeId: data.incident.programmeId, householdReference: reference, addressReference: address,
      } });
      openCase(record.id);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CASE_ALREADY_EXISTS' && error.caseReference) return openCase(error.caseReference);
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Add assessment" onClose={onClose} locked={busy}>
    <form onSubmit={submit}>
      <div className="modal-body">
        <p className="muted">Register a synthetic household in {data.incident.programmeName} or open its existing case.</p>
        <label className="form-field"><span>Household reference</span><input autoFocus required list="registered-households" placeholder="H-107" maxLength={10} value={reference} onChange={(event) => setReference(event.target.value)} /></label>
        <datalist id="registered-households">{data.cases.map((record) => <option key={record.id} value={record.householdReference} />)}</datalist>
        {existing ? <Notice title="Existing assessment">{existing.id} is registered at {existing.addressReference}.</Notice>
          : <label className="form-field"><span>Synthetic address reference</span><input required placeholder="SYN-RIVER-015" maxLength={50} value={address} onChange={(event) => setAddress(event.target.value)} /></label>}
        {error && <Notice tone="red">{error}</Notice>}
      </div>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : existing ? 'Open existing assessment' : 'Create assessment'}</button></div>
    </form>
  </Dialog>;
}
