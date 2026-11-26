import { useState } from 'react';
import { Calculator, ClipboardCheck } from 'lucide-react';
import { calculateVerifiedGrant, FIELD_OFFICER_ID, formatGBP, SITUATIONS, verifyApplication, type ApplicationView, type VerificationInput } from '../services';
import { Message } from '../ui/primitives';
import { ApplicationHeading, damageLabels, GrantItems, linkLabels, yesNo } from './shared';

type VisitDecision = Parameters<typeof verifyApplication>[3];

export function VisitForm({ application, navigate }: { application: ApplicationView; navigate: (path: string) => void }) {
  const [record, setRecord] = useState(application);
  const [facts, setFacts] = useState<VerificationInput>(() => ({
    damageLevel: application.verification?.damageLevel ?? 'NONE',
    linkConfirmed: application.verification?.linkConfirmed ?? 'UNABLE',
    adultsVerified: application.verification?.adultsVerified ?? application.adultsDeclared,
    childrenVerified: application.verification?.childrenVerified ?? application.childrenDeclared,
    displacedVerified: application.verification?.displacedVerified ?? application.displacedDeclared ?? false,
    notes: application.verification?.notes ?? '',
  }));
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [attempted, setAttempted] = useState(false);
  const editable = record.status === 'AWAITING_VISIT' || (record.status === 'FLAGGED' && !record.verification);
  const countsValid = Number.isInteger(facts.adultsVerified) && facts.adultsVerified >= 1 && facts.adultsVerified <= 10
    && Number.isInteger(facts.childrenVerified) && facts.childrenVerified >= 0 && facts.childrenVerified <= 10;
  const grant = countsValid ? calculateVerifiedGrant(facts) : null;
  const canVerify = countsValid && facts.damageLevel !== 'NONE' && facts.linkConfirmed === 'YES';

  function change<K extends keyof VerificationInput>(key: K, value: VerificationInput[K]) {
    setFacts((current) => ({ ...current, [key]: value }));
    if (error) setError('');
  }

  function save(decision: VisitDecision) {
    setError('');
    setAttempted(true);
    if (decision !== 'SITE_VERIFIED' && !facts.notes.trim()) {
      setError('Add a field note explaining your decision.');
      document.getElementById('staff-field-notes')?.focus();
      return;
    }
    if (!countsValid) {
      setError('Enter 1 to 10 adults and 0 to 10 dependent children.');
      return;
    }
    try {
      const result = verifyApplication(record.id, FIELD_OFFICER_ID, facts, decision);
      setRecord(result);
      setSuccess(decision === 'SITE_VERIFIED' ? 'Site visit verified and saved.' : 'Site visit decision saved. The applicant can see your note.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The site visit could not be saved.');
    }
  }

  return <div className="sf-staff sf-grid">
    <ApplicationHeading application={record} queue="visits" />
    {success && <Message tone="success">{success}</Message>}
    <div className="staff-visit-layout">
      <section className="sf-panel staff-declared" aria-labelledby="staff-declared-heading">
        <h2 id="staff-declared-heading">What the applicant said</h2>
        <dl className="staff-declared-facts">
          <div><dt>Household</dt><dd>{record.adultsDeclared} {record.adultsDeclared === 1 ? 'adult' : 'adults'}, {record.childrenDeclared} {record.childrenDeclared === 1 ? 'dependent child' : 'dependent children'}</dd></div>
          <div><dt>Currently displaced</dt><dd>{yesNo(record.displacedDeclared)}{record.displacedDeclared && record.currentLocation && <small>{record.currentLocation}</small>}</dd></div>
          <div><dt>Usually lives at the address</dt><dd>{yesNo(record.livesAtAddress)}{record.linkNote && <small>{record.linkNote}</small>}</dd></div>
          {record.notes && <div><dt>Applicant notes</dt><dd>{record.notes}</dd></div>}
        </dl>
        <h3>Reported impact</h3>
        <ul className="staff-reported-list">{SITUATIONS.filter((situation) => record.situationFlags.includes(situation.id)).map((situation) => <li key={situation.id}>{situation.label}</li>)}</ul>
      </section>
      <section className="sf-panel" aria-labelledby="staff-site-heading">
        <h2 id="staff-site-heading" className="staff-icon-title"><ClipboardCheck size={21} aria-hidden="true" /> What I found on site</h2>
        <p className="sf-meta staff-paragraph">Check the damage and address link. Correct the household details where needed.</p>
        <fieldset className="staff-site-fields" disabled={!editable}>
          <legend className="sf-sr-only">Site verification facts</legend>
          <label className="sf-field"><span>Damage confirmed</span><select value={facts.damageLevel} onChange={(event) => change('damageLevel', event.target.value as VerificationInput['damageLevel'])}>
            {Object.entries(damageLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="sf-field"><span>Link to the address confirmed</span><select value={facts.linkConfirmed} onChange={(event) => change('linkConfirmed', event.target.value as VerificationInput['linkConfirmed'])}>
            {Object.entries(linkLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="sf-field"><span>Adults</span><input type="number" min={1} max={10} required value={Number.isNaN(facts.adultsVerified) ? '' : facts.adultsVerified} onChange={(event) => change('adultsVerified', event.target.valueAsNumber)} /></label>
          <label className="sf-field"><span>Dependent children</span><input type="number" min={0} max={10} required value={Number.isNaN(facts.childrenVerified) ? '' : facts.childrenVerified} onChange={(event) => change('childrenVerified', event.target.valueAsNumber)} /></label>
          <label className="sf-field"><span>Temporary displacement confirmed</span><select value={facts.displacedVerified ? 'yes' : 'no'} onChange={(event) => change('displacedVerified', event.target.value === 'yes')}><option value="yes">Yes</option><option value="no">No</option></select></label>
          <label className="sf-field staff-notes"><span>Field notes <small className="sf-meta">Optional when verified</small></span><textarea id="staff-field-notes" rows={3} maxLength={500} value={facts.notes} onChange={(event) => change('notes', event.target.value)} /></label>
        </fieldset>
      </section>
    </div>
    <section className="sf-panel staff-visit-summary" aria-labelledby="staff-visit-summary-heading">
      <div><h2 className="staff-icon-title" id="staff-visit-summary-heading"><Calculator size={20} aria-hidden="true" /> Grant comparison</h2>
        <dl className="staff-comparison-amount" aria-live="polite">
          <div><dt>Applicant estimate</dt><dd>{formatGBP(record.estimatePence)}</dd></div>
          <div data-staff-verified-amount><dt>{record.verification ? 'Verified amount' : 'Amount from site findings'}</dt><dd>{grant ? formatGBP(grant.amountPence) : 'Unavailable'}</dd></div>
        </dl>
        {grant && grant.amountPence > 0 && <GrantItems grant={grant} />}
      </div>
      <div className="staff-visit-actions">
        {editable ? <>
          {error && <Message tone="error">{error}</Message>}
          {!canVerify && <p className="sf-meta" id="staff-verify-help">{countsValid ? 'Verification requires partial or severe damage and a confirmed link to the address.' : 'Enter 1 to 10 adults and 0 to 10 dependent children.'}</p>}
          <div className="sf-actions">
            <button type="button" className="sf-button sf-primary" disabled={!canVerify} aria-describedby={!canVerify ? 'staff-verify-help' : undefined} onClick={() => save('SITE_VERIFIED')}>Mark verified</button>
            <button type="button" className="sf-button sf-secondary" onClick={() => save('NOT_VERIFIED')}>Mark not verified</button>
            <button type="button" className="sf-button sf-secondary" onClick={() => save('NEEDS_INFO')}>Needs more information</button>
          </div>
          {!attempted && <p className="sf-meta">Add a field note when marking an application not verified or asking for information.</p>}
        </> : <button type="button" className="sf-button sf-secondary" onClick={() => navigate('/visits')}>Return to site visits</button>}
      </div>
    </section>
  </div>;
}
