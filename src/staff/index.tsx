import { useState } from 'react';
import { ClipboardList, FileText } from 'lucide-react';
import { FIELD_OFFICER_ID, REVIEWER_ID, formatGBP, getApplication, getDashboard, getTimeline, listApplications, listIncidents, type ApplicationView } from '../services';
import { Message, PageHeading } from '../ui/primitives';
import { ApplicationStatus, dateLabel, IncidentFilter, Timeline } from './shared';
import { VisitForm } from './visit';
import { ReviewForm } from './review';
import './staff.css';

type StaffPage = 'visits' | 'review' | 'dashboard';
type WorkspaceProps = { page: StaffPage; incidentId?: string; applicationId?: string; navigate: (path: string) => void };

export function StaffWorkspace(props: WorkspaceProps) {
  if (props.page === 'dashboard') return <Dashboard {...props} />;

  const field = props.page === 'visits';
  const actorId = field ? FIELD_OFFICER_ID : REVIEWER_ID;
  if (props.applicationId) {
    try {
      const application = getApplication(props.applicationId, actorId);
      return field ? <VisitForm key={application.id} application={application} navigate={props.navigate} />
        : <ReviewForm key={application.id} application={application} navigate={props.navigate} />;
    } catch (error) {
      return <><PageHeading title="Application unavailable" action={<a href={`#/${props.page}`}>Back to queue</a>} />
        <Message tone="error">{error instanceof Error ? error.message : 'This application could not be opened.'}</Message></>;
    }
  }

  return <ApplicationQueue key={props.page} {...props} />;
}

const reviewTabs = [
  { id: 'ready', label: 'Ready for review', matches: (application: ApplicationView) => application.status === 'SITE_VERIFIED' },
  { id: 'flagged', label: 'Flagged', matches: (application: ApplicationView) => application.status !== 'REJECTED' && application.flag?.status === 'UNRESOLVED' },
  { id: 'attention', label: 'Needs attention', matches: (application: ApplicationView) => application.receipt?.status === 'PROBLEM_REPORTED' },
  { id: 'all', label: 'All', matches: () => true },
] as const;

function ApplicationQueue({ page, incidentId }: WorkspaceProps) {
  const field = page === 'visits';
  const [incident, setIncident] = useState(incidentId ?? '');
  const [tab, setTab] = useState<typeof reviewTabs[number]['id']>('ready');
  const incidents = listIncidents();
  const applications = listApplications(field ? FIELD_OFFICER_ID : REVIEWER_ID, incident || undefined);
  const selectedTab = reviewTabs.find((item) => item.id === tab) ?? reviewTabs[0];
  const records = field ? applications : applications.filter(selectedTab.matches);

  return <div className="sf-staff">
    <PageHeading title={field ? 'Site visits' : 'Review applications'} action={<IncidentFilter incidents={incidents} value={incident} onChange={setIncident} />}>
      {field ? 'Applications awaiting a site visit, oldest first.' : 'Check verified facts, review overlaps and issue simulated support.'}
    </PageHeading>
    {!field && <div className="staff-filters" role="group" aria-label="Application filters">
      {reviewTabs.map(({ id, label, matches }) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
        {label} <span>{applications.filter(matches).length}</span>
      </button>)}
    </div>}
    <section className="sf-panel staff-register" aria-label={field ? 'Site visit queue' : 'Application queue'}>
      {records.length > 0 ? <ApplicationTable applications={records} incidents={incidents} field={field} />
        : <div className="staff-empty"><ClipboardList size={26} aria-hidden="true" />
          <div><h2>{field ? 'No visits waiting' : selectedTab.id === 'ready' ? 'No applications ready for review' : 'No applications in this queue'}</h2>
            <p className="sf-meta">{field ? 'New applications will appear here when they need a site visit.' : 'Choose another filter to see other applications.'}</p></div>
        </div>}
    </section>
  </div>;
}

function ApplicationTable({ applications, incidents, field = false }: { applications: ApplicationView[]; incidents: ReturnType<typeof listIncidents>; field?: boolean }) {
  return <div className="staff-table-scroll" tabIndex={0} role="region" aria-label="Scrollable applications table">
    <table className="staff-table">
      <thead><tr><th scope="col">Application</th><th scope="col">Incident</th><th scope="col">{field ? 'Household' : 'Status'}</th>
        <th scope="col">{field ? 'Estimate' : 'Support'}</th><th scope="col">{field ? 'Submitted' : 'Review or receipt'}</th></tr></thead>
      <tbody>{applications.map((application) => {
        const incident = incidents.find((item) => item.id === application.incidentId);
        return <tr key={application.id}>
          <th scope="row"><a href={`#/${field ? 'visits' : 'review'}/${application.id}`}>{application.reference}</a>
            <small>{field ? `${application.addressLine1}, ${application.postcode}` : application.fullName}</small></th>
          <td>{incident?.name ?? application.incidentId}</td>
          <td>{field ? <span>{application.adultsDeclared} {application.adultsDeclared === 1 ? 'adult' : 'adults'}, {application.childrenDeclared} {application.childrenDeclared === 1 ? 'child' : 'children'}</span>
            : <ApplicationStatus status={application.status} />}</td>
          <td className="staff-table-number">{formatGBP(application.payment?.amountPence ?? application.verification?.verifiedAmountPence ?? application.estimatePence)}
            {!field && <small>{application.payment ? 'Issued' : application.verification ? 'Verified' : 'Estimated'}</small>}</td>
          <td>{field ? <time dateTime={application.createdAt}>{dateLabel(application.createdAt)}</time>
            : application.receipt?.status === 'PROBLEM_REPORTED' ? <span className="sf-badge sf-badge-warning">Receipt problem</span>
              : application.flag?.status === 'UNRESOLVED' ? <span className="sf-badge sf-badge-alert">Possible overlap</span>
                : application.receipt?.status === 'CONFIRMED' ? <span className="sf-badge sf-badge-success">Confirmed</span>
                  : application.receipt?.status === 'AWAITING' ? <span className="sf-badge">Awaiting receipt</span> : <span className="sf-meta">None</span>}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function Dashboard({ incidentId, navigate }: WorkspaceProps) {
  const incidents = listIncidents();
  const active = incidentId ?? incidents.find((item) => item.programmeId)?.id ?? incidents[0]?.id;
  if (!active || !incidents.some((item) => item.id === active)) return <><PageHeading title="Programme dashboard" /><Message tone="error">Choose an incident from the map to view its dashboard.</Message></>;
  const dashboard = getDashboard(active, REVIEWER_ID);
  const { incident, applications, programme } = dashboard;
  const totals = [
    { label: 'Applications', value: dashboard.applicationCount },
    { label: 'Awaiting site visit', value: dashboard.awaitingVisitCount },
    { label: 'Site verified', value: dashboard.siteVerifiedCount },
    { label: 'Flagged', value: dashboard.flaggedCount },
    { label: 'Approved or paid', value: dashboard.approvedPaidCount, detail: formatGBP(dashboard.approvedPaidPence) },
    { label: 'Payment issued', value: formatGBP(dashboard.issuedPence) },
    { label: 'Receipt confirmed', value: formatGBP(dashboard.confirmedPence), detail: `${dashboard.confirmedCount} ${dashboard.confirmedCount === 1 ? 'receipt' : 'receipts'}` },
  ];

  return <div className="sf-staff staff-dashboard">
    <PageHeading title="Programme dashboard" action={<IncidentFilter incidents={incidents} value={active} onChange={(value) => navigate(`/dashboard/${value}`)} all={false} />}>
      {incident.name} · {programme?.name ?? 'No active programme'}
    </PageHeading>
    {programme && <section className="staff-funding" aria-label="Simulated programme funding">
      <div><h2>Remaining budget</h2><strong>{formatGBP(dashboard.remainingPence)}</strong></div>
      <div><p>Programme allocation</p><strong>{formatGBP(dashboard.budgetPence)}</strong><small>Simulated GBP</small></div>
    </section>}
    <section className="sf-panel staff-overview" aria-labelledby="staff-dashboard-totals">
      <h2 id="staff-dashboard-totals">Application totals</h2>
      <dl className="staff-totals">{totals.map(({ label, value, detail }) => <div key={label}>
        <dt>{label}</dt><dd>{value}{detail && <small>{detail}</small>}</dd>
      </div>)}</dl>
      <p className="sf-meta">Confirmed support is included in the issued total.</p>
    </section>
    <section className="sf-panel staff-register" aria-labelledby="staff-dashboard-applications">
      <h2 id="staff-dashboard-applications" className="staff-register-title">Applications</h2>
      {applications.length > 0 ? <ApplicationTable applications={applications} incidents={incidents} />
        : <p className="staff-table-empty sf-meta">No applications have been submitted for this incident.</p>}
    </section>
    <section className="sf-panel"><h2 className="staff-icon-title"><FileText size={19} aria-hidden="true" /> Programme timeline</h2>
      <Timeline events={getTimeline(active, REVIEWER_ID)} applications={applications} />
    </section>
  </div>;
}
