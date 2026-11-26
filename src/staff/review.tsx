import { useState, type FormEvent } from 'react';
import { Banknote, Check, ChevronRight, CircleAlert, ClipboardCheck, History, ShieldCheck, X } from 'lucide-react';
import { approveAndPay, formatGBP, getApplication, getDashboard, getIncident, getTimeline, REVIEWER_ID, resolveFlag, reviewApplication, reviewChecks, SITUATIONS,
  type ApplicationView, type OverlapFlag, type PaymentResult } from '../services';
import { Message, Modal } from '../ui/primitives';
import { actorLabel, ApplicationHeading, damageLabels, dateLabel, GrantItems, linkLabels, yesNo, Timeline } from './shared';

type ReviewAction = 'pay' | 'NEEDS_INFO' | 'REJECTED' | 'flag';
type FlagDecision = Parameters<typeof resolveFlag>[2];

const decisions: Record<FlagDecision, string> = {
  DISTINCT_HOUSEHOLDS: 'Distinct households',
  LINKED_DUPLICATE: 'Duplicate, link to original',
  MORE_INFORMATION: 'More information needed',
};

const actionTitle: Record<ReviewAction, string> = {
  pay: 'Confirm simulated payment',
  NEEDS_INFO: 'Request more information',
  REJECTED: 'Reject application',
  flag: 'Resolve flag',
};

export function ReviewForm({ application, navigate }: { application: ApplicationView; navigate: (path: string) => void }) {
  const [record, setRecord] = useState(application);
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [payment, setPayment] = useState<PaymentResult | null>(null);
  const checks = reviewChecks(record.id, REVIEWER_ID);
  const ruleFailure = checks.find((check) => !check.passed);
  const programme = getDashboard(record.incidentId, REVIEWER_ID);
  const incident = programme.incident;
  const verification = record.verification;
  const canDecide = !record.payment && record.status !== 'REJECTED';
  const canApprove = canDecide && (record.status === 'SITE_VERIFIED' || record.status === 'APPROVED') && !ruleFailure;
  const blocked = ruleFailure?.detail ?? 'A completed site verification is required before payment.';

  function pay() {
    const result = approveAndPay(record.id, REVIEWER_ID);
    setRecord(result.application);
    setPayment(result);
    setNotice('');
  }

  function repeatPayment() {
    setError('');
    try { pay(); } catch (error) { setError(error instanceof Error ? error.message : 'The payment attempt could not be checked.'); }
  }

  function submit(decision: ReviewAction, reason: string, flagDecision: FlagDecision | '') {
    if (decision === 'pay') {
      pay();
    } else if (decision === 'flag') {
      if (!flagDecision) return;
      const result = resolveFlag(record.id, REVIEWER_ID, flagDecision, reason);
      setRecord(result);
      setNotice(flagDecision === 'MORE_INFORMATION' ? 'Note saved. The application remains flagged.' : 'Overlap decision recorded.');
    } else {
      setRecord(reviewApplication(record.id, REVIEWER_ID, decision, reason));
      setNotice(decision === 'REJECTED' ? 'Application declined. The applicant can see the reason.' : 'Information requested. The applicant can see the reason.');
    }
    setAction(null);
    setError('');
  }

  return <div className="sf-staff sf-grid">
    <ApplicationHeading application={record} queue="review" />
    {notice && <Message tone="success">{notice}</Message>}
    {error && <Message tone="error">{error}</Message>}
    {payment?.alreadyIssued && <Message>This household has already received support for this incident. No additional payment was made. Existing payment: <strong>{payment.payment.id}</strong>.</Message>}
    {record.receipt?.status === 'PROBLEM_REPORTED' && <section className="staff-receipt-problem" aria-labelledby="staff-receipt-problem-heading">
      <CircleAlert size={20} aria-hidden="true" /><div><h2 id="staff-receipt-problem-heading">Receipt problem</h2><p>{record.receipt.note}</p></div>
    </section>}
    {record.reason && <Message tone={record.status === 'REJECTED' ? 'error' : 'info'}><strong>{record.status === 'REJECTED' ? 'Reason for decision' : 'Latest message'}.</strong> {record.reason}</Message>}
    <div className="staff-review-layout">
      <div className="sf-grid">
        {record.flag && <section className="sf-panel staff-flag" aria-labelledby="staff-flag-heading">
          <div className="staff-section-heading"><h2 id="staff-flag-heading" className="staff-icon-title"><CircleAlert size={20} aria-hidden="true" /> Possible claim overlap</h2>
            <span className={`sf-badge ${record.flag.status === 'UNRESOLVED' ? 'sf-badge-alert' : 'sf-badge-success'}`}>{record.flag.status === 'UNRESOLVED' ? 'Needs review' : record.flag.status === 'DUPLICATE' ? 'Linked to original' : 'Resolved'}</span></div>
          <p>{record.flag.reason}</p>
          <RelatedClaims flag={record.flag} />
          {record.flag.decisionNote && <p className="sf-meta">Review note · {record.flag.decisionNote}</p>}
          {record.flag.status === 'UNRESOLVED' && canDecide && <button type="button" className="sf-button sf-secondary" onClick={() => setAction('flag')}>Resolve flag</button>}
        </section>}
        <FactsComparison application={record} />
        <section className="sf-panel staff-check-panel" aria-labelledby="staff-review-checks">
          <div className="staff-section-heading"><h2 id="staff-review-checks" className="staff-icon-title"><ShieldCheck size={20} aria-hidden="true" /> Application checks</h2>
            {checks.length > 0 && <span className={`sf-badge ${record.status === 'REJECTED' ? 'sf-badge-error' : ruleFailure ? 'sf-badge-alert' : 'sf-badge-success'}`}>{record.status === 'REJECTED' ? 'Application closed' : ruleFailure ? 'Checks outstanding' : 'All checks passed'}</span>}</div>
          <ul className="staff-checks">{checks.map((check) => <li key={check.id}>
            <span className={`staff-check-icon ${check.passed ? 'pass' : 'fail'}`}>{check.passed ? <Check size={15} aria-hidden="true" /> : <X size={15} aria-hidden="true" />}</span>
            <div><strong>{check.label}</strong>{check.detail && <p className="sf-meta">{check.detail}</p>}</div>
            <span className="staff-check-state">{check.passed ? 'Pass' : 'Needs action'}</span>
          </li>)}</ul>
        </section>
      </div>
      <section className="sf-panel staff-award" aria-labelledby="staff-award-heading">
        <div><h2 id="staff-award-heading" className="staff-icon-title"><Banknote size={21} aria-hidden="true" /> {record.payment ? 'Payment issued' : 'Verified support'}</h2></div>
        {verification && <div className="staff-award-amount" data-staff-verified-amount>{formatGBP(verification.verifiedAmountPence)}</div>}
        {verification ? <GrantItems grant={verification.breakdown} /> : <p className="sf-meta">The field officer’s findings determine the verified amount.</p>}
        {record.payment && <div className="staff-payment-result">
          <strong>{record.payment.id}</strong>
          <p className="sf-meta">Issued <time dateTime={record.payment.issuedAt}>{dateLabel(record.payment.issuedAt)}</time></p>
          {payment && <dl className="staff-payment-balances">
            <BalanceChange label="Programme balance" before={payment.programmeBeforePence} after={payment.programmeAfterPence} />
            <BalanceChange label="Applicant wallet" before={payment.walletBeforePence} after={payment.walletAfterPence} />
          </dl>}
          <button type="button" className="sf-button sf-secondary" onClick={repeatPayment}>Repeat payment attempt</button>
        </div>}
        {canDecide && <>
          {!canApprove && <p className="sf-meta" id="staff-payment-blocked">{blocked}</p>}
          <div className="staff-review-actions">
            <button type="button" className="sf-button sf-primary" disabled={!canApprove} aria-describedby={!canApprove ? 'staff-payment-blocked' : undefined} onClick={() => setAction('pay')}>Approve and pay</button>
            <div className="sf-actions"><button type="button" className="sf-button sf-secondary" onClick={() => setAction('NEEDS_INFO')}>Request more info</button>
              <button type="button" className="sf-button sf-secondary staff-reject" onClick={() => setAction('REJECTED')}>Reject</button></div>
          </div>
        </>}
        <button className="sf-text-button staff-dashboard-link" type="button" onClick={() => navigate(`/dashboard/${record.incidentId}`)}>View dashboard</button>
      </section>
    </div>
    <section className="sf-panel staff-case-timeline"><h2 className="staff-icon-title"><History size={20} aria-hidden="true" /> Application timeline</h2>
      <Timeline events={getTimeline(record.incidentId, REVIEWER_ID, record.id)} applications={[record]} />
    </section>
    {action && <ReviewDialog key={action} action={action} application={record} postcodePrefix={incident.postcodePrefix} balance={programme.remainingPence}
      onClose={() => setAction(null)} onSubmit={submit} />}
  </div>;
}

function BalanceChange({ label, before, after }: { label: string; before: number; after: number }) {
  return <div><dt>{label}</dt><dd>{formatGBP(before)} <ChevronRight size={15} aria-hidden="true" /><span className="sf-sr-only">to</span> {formatGBP(after)}</dd></div>;
}

function FactsComparison({ application }: { application: ApplicationView }) {
  const verification = application.verification;
  const comparison = [
    { label: 'Adults', declared: application.adultsDeclared, verified: verification?.adultsVerified, changed: Boolean(verification && application.adultsDeclared !== verification.adultsVerified) },
    { label: 'Dependent children', declared: application.childrenDeclared, verified: verification?.childrenVerified, changed: Boolean(verification && application.childrenDeclared !== verification.childrenVerified) },
    { label: 'Temporarily displaced', declared: yesNo(application.displacedDeclared), verified: verification ? yesNo(verification.displacedVerified) : undefined,
      changed: Boolean(verification && application.displacedDeclared !== verification.displacedVerified) },
    { label: 'Link to the address', declared: application.livesAtAddress ? 'Usually lives at the address' : application.linkNote || 'Does not normally live at the address',
      verified: verification ? linkLabels[verification.linkConfirmed] : undefined, changed: Boolean(verification && application.livesAtAddress !== (verification.linkConfirmed === 'YES')) },
    { label: 'Impact', declared: SITUATIONS.filter((item) => application.situationFlags.includes(item.id)).map((item) => item.label).join('. '),
      verified: verification ? `${damageLabels[verification.damageLevel]} damage` : undefined },
  ];
  return <section className="sf-panel staff-facts-panel" aria-labelledby="staff-facts-heading">
    <div className="staff-section-heading"><div><h2 className="staff-icon-title" id="staff-facts-heading"><ClipboardCheck size={20} aria-hidden="true" /> Application and site findings</h2>
      {verification ? <p className="sf-meta">Site visit by {actorLabel(verification.verifiedBy)} · <time dateTime={verification.verifiedAt}>{dateLabel(verification.verifiedAt)}</time></p>
        : <p className="sf-meta">Site verification is pending.</p>}</div></div>
    <table className="staff-comparison"><thead><tr><th scope="col">Fact</th><th scope="col">Applicant declared</th><th scope="col">Field Officer verified</th></tr></thead>
      <tbody>{comparison.map((row) => <tr key={row.label} className={row.changed ? 'staff-fact-changed' : undefined}>
        <th scope="row">{row.label}</th><td>{row.declared}</td><td>{row.verified ?? <span className="sf-meta">Pending</span>}{row.changed && <span className="sf-badge sf-badge-alert">Changed</span>}</td>
      </tr>)}</tbody></table>
    {(application.notes || verification?.notes) && <dl className="staff-comparison-notes">
      {application.notes && <div><dt>Applicant notes</dt><dd>{application.notes}</dd></div>}
      {verification?.notes && <div><dt>Field notes</dt><dd>{verification.notes}</dd></div>}
    </dl>}
  </section>;
}

const signalLabels = {
  APPLICANT_NAME: 'Matching full name',
  CONTACT_EMAIL: 'Matching contact email',
  PROPERTY_ADDRESS: 'Matching postcode and property number',
};

function RelatedClaims({ flag }: { flag: OverlapFlag }) {
  const matches = flag.matches?.length ? flag.matches : [{ applicationId: flag.matchedApplicationId, reference: flag.matchedReference, signals: [] }];
  return <ul className="staff-related-claims" aria-label="Related applications">{matches.map(({ applicationId, reference, signals }) =>
    <li key={applicationId}><RelatedClaim id={applicationId} reference={reference} />{signals.length > 0 && <p className="sf-meta">{signals.map((signal) => signalLabels[signal]).join(' · ')}</p>}</li>
  )}</ul>;
}

function RelatedClaim({ id, reference }: { id: string; reference: string }) {
  let details: string | undefined;
  try {
    const match = getApplication(id, REVIEWER_ID);
    details = `${getIncident(match.incidentId).name} · ${match.addressLine1}, ${match.postcode}`;
  } catch {
    // The stored reference is still useful if the details cannot be loaded.
  }
  return <div><a href={`#/review/${id}`}>Open {reference}</a>{details && <p className="sf-meta">{details}</p>}</div>;
}

function ReviewDialog({ action, application, postcodePrefix, balance, onClose, onSubmit }: {
  action: ReviewAction; application: ApplicationView; postcodePrefix: string; balance: number; onClose: () => void;
  onSubmit: (action: ReviewAction, reason: string, decision: FlagDecision | '') => void;
}) {
  const [reason, setReason] = useState('');
  const [decision, setDecision] = useState<FlagDecision | ''>('');
  const [error, setError] = useState('');
  const pay = action === 'pay';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try { onSubmit(action, reason.trim(), decision); } catch (error) { setError(error instanceof Error ? error.message : 'The decision could not be saved.'); }
  }

  return <Modal title={actionTitle[action]} onClose={onClose}><form onSubmit={submit}>
    <div className="sf-dialog-body">
      {pay ? <p>Pay <strong>{formatGBP(application.verification?.verifiedAmountPence ?? 0)}</strong> to {application.fullName}’s simulated wallet from the {postcodePrefix} programme? The current programme balance is <strong>{formatGBP(balance)}</strong>.</p>
        : <>
          {action === 'REJECTED' && <p>This closes the application and prevents payment. The applicant will see the reason you enter.</p>}
          {action === 'flag' && <><p className="sf-meta">{application.flag?.reason}</p>{(application.flag?.matches?.length ?? 0) > 1 && <p>Review all related applications before clearing the hold.</p>}<label className="sf-field"><span>Decision</span><select required value={decision} onChange={(event) => setDecision(event.target.value as FlagDecision | '')}>
            <option value="">Choose a decision</option>{Object.entries(decisions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label></>}
          <label className="sf-field"><span>{action === 'flag' ? 'Decision note' : 'Reason for the applicant'}</span><textarea required rows={4} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        </>}
      {error && <Message tone="error">{error}</Message>}
    </div>
    <div className="sf-actions sf-dialog-actions"><button type="button" className="sf-button sf-secondary" onClick={onClose}>Cancel</button>
      <button type="submit" className={`sf-button ${action === 'REJECTED' ? 'sf-danger' : 'sf-primary'}`} disabled={!pay && (!reason.trim() || (action === 'flag' && !decision))}>
        {pay ? 'Confirm payment' : action === 'flag' ? 'Save decision' : actionTitle[action]}</button></div>
  </form></Modal>;
}
