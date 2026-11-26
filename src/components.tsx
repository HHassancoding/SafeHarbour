import { useEffect, useRef, type ReactNode } from 'react';
import { Check, CircleAlert, CircleCheck, Info, LoaderCircle, X } from 'lucide-react';
import { dateTime, decisionLabels, gbp, type AssessmentStatus, type AuditEvent, type Breakdown, type Decision } from './api';

type Tone = 'neutral' | 'blue' | 'green' | 'amber' | 'red';

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

const assessments: Record<AssessmentStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  EXTRACTED: { label: 'Needs verification', tone: 'blue' },
  VERIFIED: { label: 'Verified', tone: 'green' },
  NEEDS_CLARIFICATION: { label: 'Needs clarification', tone: 'amber' },
};

export function AssessmentBadge({ status }: { status: AssessmentStatus }) {
  return <Badge tone={assessments[status].tone}>{assessments[status].label}</Badge>;
}

export function Notice({ tone = 'blue', title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  const Icon = tone === 'green' ? CircleCheck : tone === 'red' || tone === 'amber' ? CircleAlert : Info;
  return <div className={`notice notice-${tone}`} role={tone === 'red' ? 'alert' : 'status'}>
    <Icon size={19} aria-hidden="true" />
    <div>{title && <strong>{title}</strong>}{children && <div className="notice-text">{children}</div>}</div>
  </div>;
}

export function Loading({ text = 'Loading workspace…' }: { text?: string }) {
  return <div className="panel page-state" role="status"><LoaderCircle className="spin" size={22} aria-hidden="true" /><p>{text}</p></div>;
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="panel page-state" role="alert">
    <CircleAlert size={25} aria-hidden="true" /><p>{message}</p><button className="button secondary" onClick={retry}>Try again</button>
  </div>;
}

export function Dialog({ title, children, onClose, locked = false }: { title: string; children: ReactNode; onClose: () => void; locked?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  return <dialog ref={dialog} className="modal" aria-labelledby="dialog-title" onCancel={(event) => {
    event.preventDefault();
    if (!locked) onClose();
  }}>
    <div className="modal-head">
      <h2 id="dialog-title">{title}</h2>
      <button className="icon-button" aria-label="Close dialog" onClick={onClose} disabled={locked}><X size={20} aria-hidden="true" /></button>
    </div>
    {children}
  </dialog>;
}

export function BreakdownList({ breakdown, totalLabel }: { breakdown: Breakdown; totalLabel: string }) {
  return <dl className="breakdown">
    {breakdown.items.map((item) => <div key={item.key}><dt>{item.label}</dt><dd>{gbp(item.amountPence)}</dd></div>)}
    <div className="breakdown-total"><dt>{totalLabel}</dt><dd>{gbp(breakdown.totalPence)}</dd></div>
  </dl>;
}

const eventNames: Record<string, string> = {
  CASE_CREATED: 'Assessment case opened',
  FIELDS_EXTRACTED: 'Information extracted',
  ASSESSMENT_SAVED: 'Assessment saved',
  ASSESSMENT_VERIFIED: 'Assessment verified',
  REVIEW_HOLD_ADDED: 'Potential overlap flagged',
  OVERLAP_REVIEW_DECIDED: 'Overlap decision recorded',
  CLARIFICATION_REQUESTED: 'Clarification requested',
  ELIGIBILITY_EVALUATED: 'Eligibility evaluated',
  AWARD_APPROVED: 'Award approved',
  AWARD_INVALIDATED: 'Award invalidated',
  PAYMENT_ISSUED: 'Simulated payment issued',
  PAYMENT_BLOCKED: 'Payment attempt blocked',
  RECEIPT_CONFIRMED: 'Receipt confirmed',
};

function eventDetail(event: AuditEvent) {
  const d = event.details;
  const amount = typeof d.amountPence === 'number' ? gbp(d.amountPence) : null;
  switch (event.type) {
    case 'CASE_CREATED': return `Household ${d.householdReference}`;
    case 'FIELDS_EXTRACTED': return `${d.mode === 'sample' ? 'Sample extraction' : 'Offline rules'} · Assessment v${d.assessmentVersion}`;
    case 'REVIEW_HOLD_ADDED': return `Matches ${d.matchedCaseReference} at ${d.matchedAddress}`;
    case 'OVERLAP_REVIEW_DECIDED': return `${decisionLabels[d.decision as Decision]} for ${d.matchedCaseReference}. ${d.note}`;
    case 'ELIGIBILITY_EVALUATED': return `${d.policyVersion} · ${d.eligible ? `${amount} recommended` : 'Checks outstanding'}`;
    case 'AWARD_APPROVED': return `${d.awardReference} · ${amount} · ${d.policyVersion} · Assessment v${d.assessmentVersion}`;
    case 'PAYMENT_ISSUED': return `${d.paymentReference} · ${amount} simulated GBP`;
    case 'RECEIPT_CONFIRMED': return String(d.paymentReference);
    default: return String(d.note ?? d.reason ?? (d.assessmentVersion ? `Assessment v${d.assessmentVersion}` : ''));
  }
}

export function Activity({ events, programme = false }: { events: AuditEvent[]; programme?: boolean }) {
  if (events.length === 0) return <p className="muted empty-inline">No activity recorded yet.</p>;
  return <ol className="timeline">
    {events.map((event) => <li key={event.id}>
      <span className={`timeline-mark ${['PAYMENT_ISSUED', 'RECEIPT_CONFIRMED', 'AWARD_APPROVED'].includes(event.type) ? 'positive' : ''}`}><Check size={13} aria-hidden="true" /></span>
      <div className="timeline-content">
        <strong>{eventNames[event.type] ?? event.type}</strong>
        {programme && <a className="text-link timeline-case" href={`#/cases/${event.caseReference}/history`}>{event.caseReference}</a>}
        <p>{eventDetail(event)}</p>
        <small>{event.actorName}<span aria-hidden="true"> · </span><time dateTime={event.createdAt}>{dateTime(event.createdAt)}</time></small>
      </div>
    </li>)}
  </ol>;
}
