import { useState, type FormEvent } from 'react';
import { BadgeCheck, Calculator, Check, CircleAlert, CircleMinus, ClipboardList, CreditCard, RotateCcw, Scale, ShieldAlert } from 'lucide-react';
import { api, dateTime, decisionLabels, errorMessage, gbp, type Actor, type CaseDetail, type Decision, type Payment, type ReviewFlag } from './api';
import { Badge, BreakdownList, Dialog, Notice } from './components';

type Update = (detail: CaseDetail, message: string) => void;

export function ReviewAndAward({ actor, record, onUpdate }: { actor: Actor; record: CaseDetail; onUpdate: Update }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [clarifying, setClarifying] = useState(false);
  const [reviewing, setReviewing] = useState<ReviewFlag | null>(null);
  const { assessment, award, evaluation, payment } = record;
  const canDecide = actor.role === 'approver';
  const assessed = record.assessmentStatus === 'VERIFIED';
  const onHold = evaluation.checks.some((check) => check.status === 'held');
  const currentAward = award?.status !== 'INVALIDATED' ? award : null;
  const canEvaluate = assessed && (!currentAward || (currentAward.status === 'ON_HOLD' && evaluation.eligible));
  const canApprove = currentAward?.status === 'PROPOSED' && evaluation.eligible;
  const canIssue = currentAward?.status === 'APPROVED';

  async function run(action: 'evaluate' | 'approve' | 'issue') {
    setBusy(action);
    setError('');
    try {
      if (action === 'issue' && award) {
        const result = await api<{ payment: Payment; alreadyIssued: boolean }>(actor, `/awards/${award.id}/payments`, { method: 'POST' });
        const detail = await api<CaseDetail>(actor, `/cases/${record.id}`);
        const receiptPrompt = record.hasDemoRecipient ? ' Switch to Recipient H-104 for the demo receipt.' : '';
        onUpdate(detail, result.alreadyIssued ? `Payment ${result.payment.id} was already issued. Both wallet balances are unchanged.`
          : `${gbp(result.payment.amountPence)} in simulated GBP issued as ${result.payment.id}.${receiptPrompt}`);
      } else {
        const detail = await api<CaseDetail>(actor, `/cases/${record.id}/${action}`, { method: 'POST', body: { expectedVersion: assessment.version } });
        onUpdate(detail, action === 'approve' ? 'Award approved. The assessment and policy snapshot have been saved.'
          : detail.evaluation.eligible ? 'Eligibility checks passed. The grant recommendation is ready for a decision.' : 'Evaluation recorded. Review the outstanding checks.');
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return <div className="case-view">
    {error && <Notice tone="red">{error}</Notice>}
    {record.clarificationNote && <Notice tone="amber" title="Clarification requested">{record.clarificationNote}</Notice>}
    {award?.status === 'INVALIDATED' && <Notice tone="amber" title="Award invalidated">The assessment was revised. The current version needs a new evaluation and approval.</Notice>}
    <div className="review-grid">
      <div className="review-stack">
        <section className="panel">
          <div className="panel-heading"><div className="with-icon"><span className="stat-icon indigo"><ClipboardList size={18} aria-hidden="true" /></span><div><h2>Assessment summary</h2><p>{assessed ? `Verified by ${assessment.verifierName}` : 'Field verification is required'}</p></div></div><Badge tone={assessed ? 'green' : 'neutral'}>{assessed ? 'Verified' : 'Unverified'}</Badge></div>
          <div className="panel-body">
            <dl className="review-summary">
              <div><dt>Adults</dt><dd>{assessment.reviewedFields.adults ?? 'Unknown'}</dd></div>
              <div><dt>Dependent children</dt><dd>{assessment.reviewedFields.dependentChildren ?? 'Unknown'}</dd></div>
              <div><dt>Flood impact</dt><dd>{fact(assessment.reviewedFields.floodImpact)}</dd></div>
              <div><dt>Displaced</dt><dd>{fact(assessment.reviewedFields.displaced)}</dd></div>
              <div><dt>Property connection</dt><dd>{fact(assessment.reviewedFields.propertyConnection)}</dd></div>
              <div><dt>Previous assistance</dt><dd>{fact(assessment.reviewedFields.previousAssistance)}</dd></div>
            </dl>
          </div>
        </section>
        {record.flags.length > 0 && <section className="panel overlap-panel">
          <div className="panel-heading"><div className="with-icon"><span className="stat-icon amber"><ShieldAlert size={18} aria-hidden="true" /></span><div><h2>Potential overlap</h2><p>Cases with matching synthetic address references</p></div></div></div>
          <div className="panel-body overlap-list">
            {record.flags.map((flag) => <div className="overlap-item" key={flag.id}>
              <div className="overlap-title"><a className="text-link" href={`#/cases/${flag.matchedCaseReference}/review`}>Matching case {flag.matchedCaseReference}</a>
                <Badge tone={flag.decision === 'DISTINCT_HOUSEHOLDS' ? 'green' : 'amber'}>{flag.decision === 'LINKED_DUPLICATE' ? 'Linked duplicate' : flag.status === 'OPEN' ? 'On hold' : 'Resolved'}</Badge></div>
              <p><strong>{flag.field}</strong> <span className="reference">{flag.value}</span></p>
              {flag.decision && <div className="decision-record"><strong>{decisionLabels[flag.decision]}</strong><p>{flag.decisionNote}</p><small>{flag.reviewerName}{flag.decidedAt && ` · ${dateTime(flag.decidedAt)}`}</small></div>}
              {canDecide && flag.status === 'OPEN' && <button className="button secondary" onClick={() => setReviewing(flag)}><Scale size={16} aria-hidden="true" /> Review overlap</button>}
            </div>)}
          </div>
        </section>}
        <section className="panel">
          <div className="panel-heading"><div><h2>Eligibility checklist</h2><p>{evaluation.policyVersion}</p></div><Badge tone={evaluation.eligible ? 'green' : onHold ? 'amber' : 'neutral'}>{evaluation.eligible ? 'Checks passed' : onHold ? 'On hold' : 'Checks outstanding'}</Badge></div>
          <ul className="checks">
            {evaluation.checks.map((check) => {
              const Icon = check.status === 'passed' ? Check : check.status === 'missing' ? CircleMinus : CircleAlert;
              const labels = { passed: 'Passed', missing: 'Incomplete', held: 'On hold', failed: 'Failed' };
              return <li key={check.id}><span className={`check-mark check-${check.status}`}><Icon size={17} aria-hidden="true" /></span><div><strong>{check.label}</strong><p>{check.detail}</p></div><small>{labels[check.status]}</small></li>;
            })}
          </ul>
        </section>
      </div>
      <div className="review-stack">
        <section className="panel grant-panel">
          <div className="panel-heading"><div className="with-icon"><span className="stat-icon indigo"><Calculator size={19} aria-hidden="true" /></span><div><h2>Grant recommendation</h2><p>Fictional programme policy</p></div></div></div>
          <div className="panel-body grant-body">
            {evaluation.exceptionalReview && <Notice tone="amber" title="Exceptional review required">This assessment falls outside the demo policy.</Notice>}
            {currentAward ? <>
              <div className="grant-amount"><span>{currentAward.status === 'PAID' ? 'Issued award' : currentAward.status === 'APPROVED' ? 'Approved award' : 'Recommended award'}</span><strong>{gbp(currentAward.amountPence)}</strong><span>Simulated GBP</span></div>
              <BreakdownList breakdown={currentAward.breakdown} totalLabel="Total award" />
            </> : <p className="muted">{assessed ? 'Evaluate the verified assessment to prepare an itemised award.' : 'A verified assessment is required to calculate the award.'}</p>}
            {currentAward?.approvalSnapshot && <div className="snapshot-card">
              <BadgeCheck size={18} aria-hidden="true" /><div><strong>Approval snapshot</strong><p>{currentAward.approverName} · {currentAward.approvedAt && dateTime(currentAward.approvedAt)}</p>
                <p>Assessment v{currentAward.approvalSnapshot.assessment.version} · {currentAward.approvalSnapshot.policy.version}</p></div>
            </div>}
            {payment && <div className="payment-record">
              <div><strong>Payment {payment.id}</strong><Badge tone={payment.receiptStatus === 'CONFIRMED' ? 'green' : 'blue'}>{payment.receiptStatus === 'CONFIRMED' ? 'Receipt confirmed' : record.hasDemoRecipient ? 'Awaiting receipt' : 'No demo recipient'}</Badge></div>
              <p>Issued <time dateTime={payment.issuedAt}>{dateTime(payment.issuedAt)}</time></p>
            </div>}
            {canDecide ? <div className="grant-actions">
              {canEvaluate && <button className="button primary" disabled={Boolean(busy)} onClick={() => void run('evaluate')}><Calculator size={17} aria-hidden="true" /> {busy === 'evaluate' ? 'Evaluating…' : 'Evaluate case'}</button>}
              {canApprove && <button className="button primary" disabled={Boolean(busy)} onClick={() => void run('approve')}><BadgeCheck size={17} aria-hidden="true" /> {busy === 'approve' ? 'Approving…' : 'Approve award'}</button>}
              {canIssue && <button className="button primary" disabled={Boolean(busy)} onClick={() => void run('issue')}><CreditCard size={17} aria-hidden="true" /> {busy === 'issue' ? 'Issuing…' : 'Issue payment'}</button>}
              {payment && <button className="button secondary" disabled={Boolean(busy)} onClick={() => void run('issue')}><RotateCcw size={16} aria-hidden="true" /> {busy === 'issue' ? 'Checking…' : 'Repeat payment request'}</button>}
              {!payment && <button className="button secondary" disabled={Boolean(busy)} onClick={() => setClarifying(true)}>Request clarification</button>}
            </div> : !payment && <p className="field-help">Switch to Approver 01 to evaluate, approve or issue an award.</p>}
            {onHold && !payment && <p className="field-help">Approval is blocked by the overlap review.</p>}
          </div>
        </section>
      </div>
    </div>
    {clarifying && <ClarificationDialog actor={actor} record={record} onClose={() => setClarifying(false)} onUpdate={onUpdate} />}
    {reviewing && <OverlapDialog actor={actor} record={record} flag={reviewing} onClose={() => setReviewing(null)} onUpdate={onUpdate} />}
  </div>;
}

function fact(value: boolean | null) {
  return value === null ? 'Unknown' : value ? 'Yes' : 'No';
}

function ClarificationDialog({ actor, record, onClose, onUpdate }: { actor: Actor; record: CaseDetail; onClose: () => void; onUpdate: Update }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const detail = await api<CaseDetail>(actor, `/cases/${record.id}/clarification`, { method: 'POST', body: { note, expectedVersion: record.assessment.version } });
      onUpdate(detail, 'Clarification requested. The note is visible to field staff.');
      onClose();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title="Request clarification" onClose={onClose} locked={busy}>
    <form onSubmit={submit}>
      <div className="modal-body"><label className="form-field"><span>What should field staff clarify?</span><textarea autoFocus required maxLength={1000} rows={4} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        {error && <Notice tone="red">{error}</Notice>}</div>
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy || !note.trim()}>{busy ? 'Sending…' : 'Request clarification'}</button></div>
    </form>
  </Dialog>;
}

const consequences: Record<Decision, string> = {
  DISTINCT_HOUSEHOLDS: 'Release this hold and allow the case through normal eligibility checks.',
  LINKED_DUPLICATE: 'Link this case to the original and block a separate award.',
  MORE_INFORMATION: 'Keep the hold open while more information is collected.',
};

function OverlapDialog({ actor, record, flag, onClose, onUpdate }: { actor: Actor; record: CaseDetail; flag: ReviewFlag; onClose: () => void; onUpdate: Update }) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision) return;
    setBusy(true);
    setError('');
    try {
      const detail = await api<CaseDetail>(actor, `/cases/${record.id}/overlap-review`, { method: 'POST', body: {
        flagId: flag.id, decision, note, expectedVersion: record.assessment.version,
      } });
      onUpdate(detail, decision === 'DISTINCT_HOUSEHOLDS' ? 'Decision recorded. This overlap hold was released.'
        : decision === 'LINKED_DUPLICATE' ? `Decision recorded. The case is linked to ${flag.matchedCaseReference}.` : 'Decision recorded. The overlap hold remains open.');
      onClose();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Review potential overlap" onClose={onClose} locked={busy}>
    <form onSubmit={submit}>
      <div className="modal-body">
        <p className="muted">Case <strong>{record.id}</strong> matches <strong>{flag.matchedCaseReference}</strong> at <strong>{flag.value}</strong>.</p>
        <fieldset className="decision-options"><legend>Decision</legend>
          {(Object.keys(decisionLabels) as Decision[]).map((value) => <label className={`decision-option ${decision === value ? 'selected' : ''}`} key={value}>
            <input type="radio" required name="decision" value={value} checked={decision === value} onChange={() => setDecision(value)} />
            <span><strong>{decisionLabels[value]}</strong><small>{consequences[value]}</small></span>
          </label>)}
        </fieldset>
        <label className="form-field"><span>Decision note</span><textarea required maxLength={1000} rows={3} value={note} placeholder="Record the information you used to make this decision." onChange={(event) => setNote(event.target.value)} /></label>
        {error && <Notice tone="red">{error}</Notice>}
      </div>
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={busy || !decision || !note.trim()}>{busy ? 'Saving…' : 'Save review decision'}</button></div>
    </form>
  </Dialog>;
}
