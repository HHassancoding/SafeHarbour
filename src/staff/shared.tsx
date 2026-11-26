import { Banknote, CheckCircle2, FileText } from 'lucide-react';
import { APPLICANT_ID, FIELD_OFFICER_ID, REVIEWER_ID, formatGBP, getIncident, type ApplicationView, type AuditEvent, type GrantBreakdown, type Incident } from '../services';
import { PageHeading } from '../ui/primitives';

const statusLabels: Record<string, { label: string; tone?: string }> = {
  SUBMITTED: { label: 'Submitted' },
  AWAITING_VISIT: { label: 'Awaiting site visit' },
  SITE_VERIFIED: { label: 'Site verified', tone: 'success' },
  FLAGGED: { label: 'Flagged', tone: 'alert' },
  NEEDS_INFO: { label: 'Needs information', tone: 'alert' },
  NOT_VERIFIED: { label: 'Not verified', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  PAID: { label: 'Paid', tone: 'success' },
  RECEIPT_CONFIRMED: { label: 'Receipt confirmed', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'error' },
};

const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function dateLabel(date: string) { return formatter.format(new Date(date)); }

export function actorLabel(actorId: string, applicantName?: string) {
  if (actorId === FIELD_OFFICER_ID) return 'Field Officer 01';
  if (actorId === REVIEWER_ID) return 'Reviewer 01';
  if (actorId === APPLICANT_ID) return applicantName ?? 'Applicant';
  return applicantName ?? 'Demo record';
}

export function ApplicationStatus({ status }: { status: ApplicationView['status'] }) {
  const current = statusLabels[status] ?? { label: status };
  return <span className={`sf-badge${current.tone ? ` sf-badge-${current.tone}` : ''}`}>{current.label}</span>;
}

export function IncidentFilter({ incidents, value, onChange, all = true }: { incidents: Incident[]; value: string; onChange: (value: string) => void; all?: boolean }) {
  return <label className="sf-field staff-incident-filter"><span>{all ? 'Filter by incident' : 'Incident'}</span><select value={value} onChange={(event) => onChange(event.target.value)}>
    {all && <option value="">All incidents</option>}{incidents.map((incident) => <option value={incident.id} key={incident.id}>{incident.name}</option>)}
  </select></label>;
}

export function ApplicationHeading({ application, queue }: { application: ApplicationView; queue: 'visits' | 'review' }) {
  const incident = getIncident(application.incidentId);
  return <><a className="staff-back" href={`#/${queue}`}>{queue === 'visits' ? 'Back to site visits' : 'Back to review applications'}</a>
    <PageHeading title={application.reference} action={<ApplicationStatus status={application.status} />}>
      {application.fullName} · {incident.name} · {application.addressLine1}, {application.postcode}
    </PageHeading></>;
}

export function GrantItems({ grant }: { grant: GrantBreakdown }) {
  return <dl className="staff-breakdown">
    <div><dt>Base household support</dt><dd>{formatGBP(grant.basePence)}</dd></div>
    <div><dt>Dependent children</dt><dd>{formatGBP(grant.childrenPence)}</dd></div>
    <div><dt>Temporary displacement</dt><dd>{formatGBP(grant.displacementPence)}</dd></div>
    {grant.capAdjustmentPence > 0 && <div><dt>Programme cap adjustment</dt><dd>−{formatGBP(grant.capAdjustmentPence)}</dd></div>}
    <div className="staff-breakdown-total"><dt>Verified support</dt><dd>{formatGBP(grant.amountPence)}</dd></div>
  </dl>;
}

export function Timeline({ events, applications }: { events: AuditEvent[]; applications: ApplicationView[] }) {
  if (events.length === 0) return <p className="sf-meta staff-timeline-empty">No decisions have been recorded yet.</p>;
  return <ol className="staff-timeline">{events.map((event) => {
    const application = applications.find((item) => item.id === event.applicationId);
    const isPayment = event.type.includes('PAID') || event.type.includes('PAYMENT');
    const isReceipt = event.type.includes('RECEIPT');
    const Icon = isPayment ? Banknote : isReceipt ? CheckCircle2 : FileText;
    return <li key={event.id}><span className="staff-event-icon"><Icon size={15} aria-hidden="true" /></span>
      <div><strong>{event.description}</strong><p className="sf-meta">{event.actorName}{applications.length > 1 && application && <> · <a href={`#/review/${application.id}`}>{application.reference}</a></>}</p></div>
      <time className="sf-meta" dateTime={event.createdAt}>{dateLabel(event.createdAt)}</time>
    </li>;
  })}</ol>;
}

export const yesNo = (value: boolean | null) => value === null ? 'Not recorded' : value ? 'Yes' : 'No';
export const damageLabels = { NONE: 'None', PARTIAL: 'Partial', SEVERE: 'Severe' } as const;
export const linkLabels = { YES: 'Yes', NO: 'No', UNABLE: 'Unable to confirm' } as const;
