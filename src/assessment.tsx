import { useState } from 'react';
import { ClipboardCheck, FileText, FlaskConical, ScanText } from 'lucide-react';
import { api, dateTime, errorMessage, type Actor, type CaseDetail, type ExtractionMode, type Fields } from './api';
import { Badge, Notice } from './components';

const definitions = [
  { key: 'adults', label: 'Adults', input: 'count' },
  { key: 'dependentChildren', label: 'Dependent children', input: 'count' },
  { key: 'floodImpact', label: 'Relevant flood impact', input: 'check' },
  { key: 'displaced', label: 'Temporary displacement', input: 'check' },
  { key: 'propertyConnection', label: 'Household connection to property', input: 'check' },
  { key: 'previousAssistance', label: 'Previous assistance', input: 'check' },
  { key: 'reportedNeeds', label: 'Reported needs', input: 'text' },
] as const;

export function AssessmentForm({ actor, record, onUpdate }: { actor: Actor; record: CaseDetail; onUpdate: (detail: CaseDetail, message: string) => void }) {
  const { assessment } = record;
  const [notes, setNotes] = useState(assessment.sourceNotes);
  const [fields, setFields] = useState<Fields>(assessment.reviewedFields);
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const isPaid = Boolean(record.payment);
  const isVerified = record.assessmentStatus === 'VERIFIED';
  const editable = actor.role === 'field' && !isPaid;
  const notesChanged = notes !== assessment.sourceNotes;
  const changed = notesChanged || definitions.some(({ key }) => fields[key] !== assessment.reviewedFields[key]);
  const proposals = notesChanged ? null : assessment.extractedFields;
  const requiredComplete = Boolean(notes.trim()) && fields.adults !== null && fields.dependentChildren !== null
    && fields.adults + fields.dependentChildren > 0 && fields.floodImpact !== null && fields.displaced !== null && fields.propertyConnection !== null;

  async function run(action: 'save' | 'verify' | ExtractionMode) {
    setError('');
    setBusy(action);
    const base = { sourceNotes: notes, expectedVersion: assessment.version };
    try {
      if (action === 'offline' || action === 'sample') {
        const detail = await api<CaseDetail>(actor, `/cases/${record.id}/extract`, { method: 'POST', body: { ...base, mode: action } });
        onUpdate(detail, 'Information extracted. Compare each proposed value with the field notes.');
      } else {
        const verify = action === 'verify';
        const detail = await api<CaseDetail>(actor, `/cases/${record.id}/${verify ? 'verify' : 'assessment'}`, {
          method: verify ? 'POST' : 'PUT', body: { ...base, fields, attested },
        });
        onUpdate(detail, verify ? 'Assessment verified. Switch to Approver 01 to evaluate the award.' : 'Assessment changes saved.');
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  function changeField(key: keyof Fields, value: Fields[keyof Fields]) {
    setFields((current) => ({ ...current, [key]: value }));
    setAttested(false);
  }

  return <div className="case-view">
    {record.clarificationNote && <Notice tone="amber" title="Clarification requested">{record.clarificationNote}</Notice>}
    {isPaid && <Notice title="Assessment locked">The assessment is read-only after its simulated payment is issued.</Notice>}
    {editable && isVerified && changed && <Notice tone="amber" title="Assessment was previously verified">Reverify any changes. A revised assessment invalidates an unpaid approval.</Notice>}
    {error && <Notice tone="red">{error}</Notice>}
    <div className="assessment-grid">
      <section className="panel">
        <div className="panel-heading"><div className="with-icon"><span className="stat-icon indigo"><FileText size={18} aria-hidden="true" /></span><div><h2>Field notes</h2><p>Original visit record</p></div></div></div>
        <div className="panel-body notes-body">
          <label className="form-field"><span>Assessment notes</span><textarea className="notes-textarea" maxLength={12000} value={notes} onChange={(event) => { setNotes(event.target.value); setAttested(false); }} readOnly={!editable || Boolean(busy)} placeholder="Paste your household visit notes here. Use synthetic details in this demo." /></label>
          {editable && !notes.trim() && record.sampleNotes && <button className="text-button" type="button" disabled={Boolean(busy)} onClick={() => { setNotes(record.sampleNotes ?? ''); setAttested(false); }}><FlaskConical size={16} aria-hidden="true" /> Load demo notes</button>}
          {editable && <div className="notes-actions">
            <button className="button secondary" type="button" disabled={!notes.trim() || Boolean(busy)} onClick={() => void run('offline')}><ScanText size={17} aria-hidden="true" /> {busy === 'offline' ? 'Extracting…' : 'Extract information'}</button>
            {record.sampleNotes && notes.trim() === record.sampleNotes && <button className="text-button" type="button" disabled={Boolean(busy)} onClick={() => void run('sample')}>{busy === 'sample' ? 'Loading…' : 'Load sample extraction'}</button>}
          </div>}
          {editable && <p className="field-help">Offline extraction suggests values from the notes. You can also enter and verify the fields manually.</p>}
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div className="with-icon"><span className="stat-icon blue"><ClipboardCheck size={18} aria-hidden="true" /></span><div><h2>Assessment fields</h2><p>Compare the recorded values with their source.</p></div></div>
          {proposals && <Badge tone="blue">{assessment.extractionMode === 'sample' ? 'Sample extraction' : 'Offline extraction'}</Badge>}</div>
        <div className="panel-body">
          <dl className="case-context">
            <div><dt>Household</dt><dd>{record.householdReference}</dd></div>
            <div><dt>Incident</dt><dd>{record.incidentId}</dd></div>
            <div><dt>Synthetic address</dt><dd>{record.addressReference}</dd></div>
          </dl>
          {notesChanged && assessment.extractedFields && <p className="field-help changed-notes">Source notes changed. Extract again for updated quotes or review the values manually.</p>}
          <div className="fields-grid">
            {definitions.map(({ key, label, input }) => {
              const proposal = proposals?.[key];
              const value = fields[key];
              const provenance = value === null ? 'Unknown' : !proposal || proposal.value === null ? 'Staff entry' : proposal.value === value ? 'From notes' : 'Staff corrected';
              const disabled = !editable || Boolean(busy);
              return <div className={`assessment-field ${input === 'text' ? 'field-wide' : ''}`} key={key}>
                <label className="form-field" htmlFor={`case-${key}`}><span className="field-heading"><span>{label}</span><small className={`provenance ${provenance === 'Staff corrected' ? 'corrected' : ''}`}>{provenance}</small></span>
                  {input === 'count' && <input id={`case-${key}`} type="number" min={0} max={99} step={1} value={value === null ? '' : String(value)} readOnly={disabled} placeholder="Unknown" onChange={(event) => changeField(key, Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null)} />}
                  {input === 'check' && <select id={`case-${key}`} disabled={disabled} value={value === null ? 'unknown' : value ? 'yes' : 'no'} onChange={(event) => changeField(key, event.target.value === 'unknown' ? null : event.target.value === 'yes')}><option value="unknown">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select>}
                  {input === 'text' && <textarea id={`case-${key}`} value={typeof value === 'string' ? value : ''} readOnly={disabled} maxLength={1000} placeholder="Unknown" rows={2} onChange={(event) => changeField(key, event.target.value || null)} />}
                </label>
                {proposal?.evidence && <blockquote>“{proposal.evidence}”</blockquote>}
              </div>;
            })}
          </div>
        </div>
      </section>
    </div>
    <section className="panel verification-panel" aria-labelledby="verification-title">
      <div><h2 id="verification-title">Staff verification</h2>
        {isVerified && assessment.verifiedAt && <p className="muted">Verified by {assessment.verifierName} · <time dateTime={assessment.verifiedAt}>{dateTime(assessment.verifiedAt)}</time></p>}
        {editable && (!isVerified || changed) && <>
          <label className="check-label"><input type="checkbox" checked={attested} disabled={Boolean(busy)} onChange={(event) => setAttested(event.target.checked)} /><span>I reviewed the source notes and checked the household details.</span></label>
          {!requiredComplete && <p className="field-help">Verification requires notes, household counts, flood impact, displacement and property connection.</p>}
        </>}
        {!editable && !isVerified && <p className="muted">Field Staff 01 can review and verify this assessment.</p>}
      </div>
      {editable && <div className="verification-actions">
        <button className="button secondary" disabled={!changed || Boolean(busy)} onClick={() => void run('save')}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
        <button className="button primary" disabled={!attested || !requiredComplete || (isVerified && !changed) || Boolean(busy)} onClick={() => void run('verify')}><ClipboardCheck size={17} aria-hidden="true" /> {busy === 'verify' ? 'Verifying…' : 'Verify assessment'}</button>
      </div>}
    </section>
  </div>;
}
