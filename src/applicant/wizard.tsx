import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, CircleCheck } from 'lucide-react';
import { GRANT_POLICY, SITUATIONS, estimateApplication, formatGBP as money, saveDraft, ServiceError, submitApplication, validateDraftStep, type ApplicationDraft, type ApplicationView, type Incident } from '../services';
import { Message, PageHeading } from '../ui/primitives';
import { Estimate, ProgressTracker } from './summary';

const steps = ['Check your address', 'What happened?', 'Your household', 'Your link to the address', 'Your details', 'Review and submit'];
const stepDescriptions = [
  'Check whether your address is in the area covered by this relief response.',
  'Tell us how flooding affected your household.',
  'Count the adults and dependent children in your household.',
  'A field officer will check your connection to the property.',
  '',
  'Check your answers before sending the application.',
];

type Navigate = (path: string) => void;
type DraftField = Exclude<keyof ApplicationDraft, 'step'>;
type Errors = Record<string, string>;

function inputId(field: DraftField) { return `sf-apply-${field}`; }

export function ApplicationWizard({ actorId, incident, initialDraft, navigate }: { actorId: string; incident: Incident; initialDraft: ApplicationDraft; navigate: Navigate }) {
  const [draft, setDraft] = useState(initialDraft);
  const [step, setStep] = useState(Math.max(1, Math.min(6, initialDraft.step ?? 1)));
  const [editing, setEditing] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [warning, setWarning] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState<ApplicationView | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);
  const previousStep = useRef(step);

  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    heading.current?.focus();
  }, [step]);

  useEffect(() => { if (submitted) confirmation.current?.focus(); }, [submitted]);

  function persist(next: ApplicationDraft) {
    setDraft(next);
    try {
      saveDraft(incident.id, actorId, next);
      setWarning('');
    } catch {
      setWarning('Draft progress could not be saved in this browser. Keep this tab open to continue.');
    }
  }

  function change<K extends DraftField>(field: K, value: ApplicationDraft[K]) {
    persist({ ...draft, [field]: value, step });
    if (errors[field]) setErrors((previous) => { const next = { ...previous }; delete next[field]; return next; });
    setSubmitError('');
  }

  function move(nextStep: number, edit = false) {
    setStep(nextStep);
    setEditing(edit);
    setErrors({});
    setSubmitError('');
    persist({ ...draft, step: nextStep });
  }

  function continueApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let nextErrors: Errors;
    try { nextErrors = validateDraftStep(incident.id, draft, step); }
    catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'This application could not be checked. Try again.');
      return;
    }
    setErrors(nextErrors);
    setSubmitError('');
    const invalidFields = Object.keys(nextErrors);
    if (invalidFields.length) {
      const field = document.getElementById(`sf-apply-${invalidFields[0]}`);
      (field?.matches('input, textarea') ? field : field?.querySelector<HTMLElement>('input'))?.focus();
      return;
    }
    if (step < 6) {
      move(editing ? 6 : step + 1);
      return;
    }
    try {
      setSubmitted(submitApplication(incident.id, actorId, draft));
    } catch (error) {
      if (error instanceof ServiceError && error.fields) setErrors(error.fields);
      else setSubmitError(error instanceof Error ? error.message : 'The application could not be submitted. Try again.');
    }
  }

  if (submitted) return <div className="sf-applicant" tabIndex={-1} ref={confirmation}><Confirmation application={submitted} incident={incident} navigate={navigate} /></div>;

  const unplacedErrors = step === 6 ? Object.values(errors) : [];
  return <div className="sf-applicant">
    <PageHeading title="Apply for support">{incident.name}</PageHeading>
    <div className="sf-app-wizard-layout">
      <section className="sf-panel sf-app-wizard" aria-labelledby="sf-app-step-heading">
        <div className="sf-app-progress">
          <div><span>Step {step} of {steps.length}</span>{step > 1 && !warning && <span className="sf-app-draft-saved"><Check size={15} aria-hidden="true" /> Draft saved</span>}</div>
          <div className="sf-app-progress-track" role="progressbar" aria-label="Application steps" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={step} aria-valuetext={`Step ${step} of ${steps.length}`}><div style={{ transform: `scaleX(${step / steps.length})` }} /></div>
        </div>
        <form noValidate onSubmit={continueApplication}>
          <div key={step} className="sf-app-step-body sf-app-stack">
            <div><h2 id="sf-app-step-heading" tabIndex={-1} ref={heading}>{steps[step - 1]}</h2>{stepDescriptions[step - 1] && <p className="sf-meta">{stepDescriptions[step - 1]}</p>}</div>
            {warning && <Message tone="error">{warning}</Message>}
            {submitError && <Message tone="error">{submitError}</Message>}
            {unplacedErrors.length > 0 && <Message tone="error"><p>Check these details before submitting.</p><ul className="sf-app-error-list">{unplacedErrors.map((message) => <li key={message}>{message}</li>)}</ul></Message>}
            <StepFields step={step} incident={incident} draft={draft} errors={errors} change={change} edit={(next) => move(next, true)} />
          </div>
          <div className="sf-app-step-actions">
            <button className="sf-button sf-secondary" type="button" onClick={() => step === 1 && !editing ? navigate('/') : move(editing ? 6 : step - 1)}>{step === 1 && !editing ? 'Back to flood map' : 'Back'}</button>
            <button className="sf-button sf-primary" type="submit">{step === 6 ? 'Submit application' : editing ? 'Save and review' : 'Continue'}</button>
          </div>
        </form>
      </section>
      <aside className="sf-app-step-list" aria-label="Application steps">
        <h2>Application steps</h2>
        <ol>{steps.map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined} data-complete={index + 1 < step || editing && step !== index + 1 && index < steps.length - 1}>
          <span aria-hidden="true">{(index + 1 < step || editing && step !== index + 1 && index < steps.length - 1) ? <Check size={15} strokeWidth={2.6} /> : index + 1}</span>{label}
        </li>)}</ol>
      </aside>
    </div>
  </div>;
}

function StepFields({ step, incident, draft, errors, change, edit }: { step: number; incident: Incident; draft: ApplicationDraft; errors: Errors; change: <K extends DraftField>(field: K, value: ApplicationDraft[K]) => void; edit: (step: number) => void }) {
  function fieldProps(field: DraftField) { return { id: inputId(field), 'aria-describedby': errors[field] ? `${inputId(field)}-error` : undefined, 'aria-invalid': errors[field] ? true : undefined, autoComplete: 'off' }; }

  if (step === 1) return <>
    <Field field="postcode" label="Postcode" errors={errors}><input {...fieldProps('postcode')} autoCapitalize="characters" maxLength={12} placeholder={`${incident.postcodePrefix} 0ZZ`} value={draft.postcode} onChange={(event) => change('postcode', event.target.value)} required /></Field>
    <Field field="addressLine1" label="Address line 1" errors={errors}><input {...fieldProps('addressLine1')} maxLength={160} placeholder="For example, 8 Riverside Road" value={draft.addressLine1} onChange={(event) => change('addressLine1', event.target.value)} required /></Field>
  </>;

  if (step === 2) return <>
    <fieldset id={inputId('situationFlags')} className="sf-app-choice-group" aria-describedby={errors.situationFlags ? `${inputId('situationFlags')}-error` : undefined}>
      <legend>Select at least one</legend>
      {SITUATIONS.map(({ id, label }) => <label className="sf-app-choice" key={id}>
        <input type="checkbox" checked={draft.situationFlags.includes(id)} onChange={(event) => change('situationFlags', event.target.checked ? [...draft.situationFlags, id] : draft.situationFlags.filter((flag) => flag !== id))} />{label}
      </label>)}
      <FieldError field="situationFlags" errors={errors} />
    </fieldset>
    <YesNo field="displacedDeclared" label="Are you currently displaced?" value={draft.displacedDeclared} errors={errors} change={(value) => change('displacedDeclared', value)} />
    {draft.displacedDeclared === true && <Field field="currentLocation" label="Where are you staying now?" errors={errors}><input {...fieldProps('currentLocation')} maxLength={160} placeholder="For example, with relatives" value={draft.currentLocation} onChange={(event) => change('currentLocation', event.target.value)} required /></Field>}
  </>;

  if (step === 3) return <div className="sf-app-fields-row">
    <Field field="adultsDeclared" label="Number of adults" errors={errors}><input {...fieldProps('adultsDeclared')} type="number" min={1} max={10} step={1} inputMode="numeric" value={draft.adultsDeclared || ''} onChange={(event) => change('adultsDeclared', Number(event.target.value))} required /></Field>
    <Field field="childrenDeclared" label="Number of dependent children" errors={errors}><input {...fieldProps('childrenDeclared')} type="number" min={0} max={10} step={1} inputMode="numeric" value={draft.childrenDeclared} onChange={(event) => change('childrenDeclared', Number(event.target.value))} required /></Field>
  </div>;

  if (step === 4) return <>
    <YesNo field="livesAtAddress" label="Do you normally live at this address?" value={draft.livesAtAddress} errors={errors} change={(value) => change('livesAtAddress', value)} />
    {draft.livesAtAddress === false && <>
      <Message>A field officer will need to confirm your link to this address.</Message>
      <Field field="linkNote" label="Explain your link to this address" errors={errors}><textarea {...fieldProps('linkNote')} rows={3} maxLength={300} value={draft.linkNote} onChange={(event) => change('linkNote', event.target.value)} required /></Field>
    </>}
  </>;

  if (step === 5) return <>
    <div className="sf-app-fields-row">
      <Field field="fullName" label="Full name" errors={errors}><input {...fieldProps('fullName')} maxLength={100} value={draft.fullName} onChange={(event) => change('fullName', event.target.value)} required /></Field>
      <Field field="email" label="Contact email" errors={errors}><input {...fieldProps('email')} type="email" maxLength={160} placeholder="name@example.com" value={draft.email} onChange={(event) => change('email', event.target.value)} required /></Field>
    </div>
    <Field field="notes" label="Anything else to tell us? (optional)" errors={errors}><textarea {...fieldProps('notes')} rows={3} maxLength={500} value={draft.notes} onChange={(event) => change('notes', event.target.value)} /><span className="sf-meta">{draft.notes.length} of 500 characters</span></Field>
    <fieldset className="sf-app-choice-group">
      <legend>Declarations</legend>
      <label className="sf-app-choice"><input {...fieldProps('truthful')} type="checkbox" checked={draft.truthful} onChange={(event) => change('truthful', event.target.checked)} required />The information is true to the best of my knowledge</label>
      <FieldError field="truthful" errors={errors} />
      <label className="sf-app-choice"><input {...fieldProps('visitConsent')} type="checkbox" checked={draft.visitConsent} onChange={(event) => change('visitConsent', event.target.checked)} required />I understand a field officer may visit and check my details.</label>
      <FieldError field="visitConsent" errors={errors} />
    </fieldset>
  </>;

  const sections = [
    { title: 'Address', content: <p>{draft.addressLine1}, {draft.postcode.toUpperCase()}</p> },
    { title: 'Flood impact', content: <><ul>{SITUATIONS.filter(({ id }) => draft.situationFlags.includes(id)).map(({ id, label }) => <li key={id}>{label}</li>)}</ul><p>{draft.displacedDeclared ? `Temporary accommodation: ${draft.currentLocation}` : 'No current displacement reported'}</p></> },
    { title: 'Household', content: <p>{draft.adultsDeclared} {draft.adultsDeclared === 1 ? 'adult' : 'adults'} and {draft.childrenDeclared} dependent {draft.childrenDeclared === 1 ? 'child' : 'children'}</p> },
    { title: 'Link to address', content: <p>{draft.livesAtAddress ? 'Normally lives at this address' : draft.linkNote}</p> },
    { title: 'Details and declarations', content: <><p>{draft.fullName} · {draft.email}</p>{draft.notes && <p>{draft.notes}</p>}<p>{draft.truthful && draft.visitConsent ? 'Both declarations accepted' : 'Declarations need review'}</p></> },
  ];
  return <>
    <dl className="sf-app-review">{sections.map(({ title, content }, index) => <div key={title}>
      <dt>{title}</dt><dd className="sf-app-review-content">{content}</dd><dd><button className="sf-text-button" type="button" aria-label={`Edit ${title.toLowerCase()}`} onClick={() => edit(index + 1)}>Edit</button></dd>
    </div>)}</dl>
    <p className="sf-meta">Estimated support up to <strong>{money(estimateApplication(draft).amountPence)}</strong>. A site visit determines the final amount.</p>
  </>;
}

function Field({ field, label, errors, children }: { field: DraftField; label: string; errors: Errors; children: React.ReactNode }) {
  return <div className="sf-field"><label htmlFor={inputId(field)}>{label}</label>{children}<FieldError field={field} errors={errors} /></div>;
}

function FieldError({ field, errors }: { field: DraftField; errors: Errors }) {
  return errors[field] ? <p className="sf-app-field-error" id={`${inputId(field)}-error`} role="alert">{errors[field]}</p> : null;
}

function YesNo({ field, label, value, errors, change }: { field: DraftField; label: string; value: boolean | null; errors: Errors; change: (value: boolean) => void }) {
  return <fieldset id={inputId(field)} className="sf-app-choice-group" aria-describedby={errors[field] ? `${inputId(field)}-error` : undefined}>
    <legend>{label}</legend>
    <div className="sf-app-radio-row">{([true, false] as const).map((answer) => <label className="sf-app-choice" key={String(answer)}>
      <input type="radio" name={field} value={String(answer)} checked={value === answer} onChange={() => change(answer)} required />{answer ? 'Yes' : 'No'}
    </label>)}</div><FieldError field={field} errors={errors} />
  </fieldset>;
}

function Confirmation({ application, incident, navigate }: { application: ApplicationView; incident: Incident; navigate: Navigate }) {
  return <>
    <PageHeading title="Application received">{incident.name}</PageHeading>
    <div className="sf-app-confirm-layout">
      <section className="sf-panel sf-app-stack">
        <div className="sf-app-confirm-ref"><CircleCheck size={25} aria-hidden="true" /><div><p className="sf-meta">Application reference</p><strong>{application.reference}</strong></div></div>
        <p>Keep this reference to track your application.</p>
        {application.status === 'FLAGGED'
          ? <Message><strong>Additional review needed.</strong> A reviewer will check your application before it can move forward.</Message>
          : <p>A field officer will visit to confirm your details.</p>}
        <ProgressTracker application={application} />
        <div className="sf-actions"><button className="sf-button sf-primary" type="button" onClick={() => navigate('/track')}>Track my application</button><button className="sf-button sf-secondary" type="button" onClick={() => navigate('/')}>Back to flood map</button></div>
      </section>
      <Estimate estimate={application.estimate} dependentChildren={application.childrenDeclared} />
      <section className="sf-panel sf-app-stack sf-app-policy">
        <h2>Grant policy</h2>
        <table><tbody>
          <tr><th scope="row">Base household support</th><td>{money(GRANT_POLICY.basePence)}</td></tr>
          <tr><th scope="row">Each dependent child</th><td>{money(GRANT_POLICY.perChildPence)}</td></tr>
          <tr><th scope="row">Verified temporary displacement</th><td>{money(GRANT_POLICY.displacementPence)}</td></tr>
          <tr><th scope="row">Maximum per household</th><td>{money(GRANT_POLICY.capPence)}</td></tr>
        </tbody></table>
      </section>
    </div>
  </>;
}
