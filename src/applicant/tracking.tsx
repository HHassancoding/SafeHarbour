import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleCheck, WalletCards } from 'lucide-react';
import { formatGBP as money, getIncident, recordReceipt, trackApplication, type ApplicationView } from '../services';
import { Message, Modal, PageHeading } from '../ui/primitives';
import { Estimate, ProgressTracker } from './summary';

type Navigate = (path: string) => void;

const statusLabels: Record<ApplicationView['status'], string> = {
  AWAITING_VISIT: 'Awaiting a site visit',
  SITE_VERIFIED: 'Site visit verified',
  FLAGGED: 'Additional review needed',
  NEEDS_INFO: 'More information needed',
  NOT_VERIFIED: 'Site visit could not verify the details',
  REJECTED: 'Application declined',
  APPROVED: 'Approved for payment',
  PAID: 'Payment issued',
  RECEIPT_CONFIRMED: 'Receipt confirmed',
};

export function ApplicationTracker({ actorId, navigate }: { actorId: string; navigate: Navigate }) {
  const [reference, setReference] = useState('');
  const [surname, setSurname] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ application: ApplicationView; surname: string } | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const applicationId = result?.application.id;
  useEffect(() => { if (applicationId) resultHeading.current?.focus(); }, [applicationId]);

  function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const lookupSurname = surname.trim();
      setResult({ application: trackApplication(reference.trim(), lookupSurname, actorId), surname: lookupSurname });
      setError('');
    } catch (error) {
      setResult(null);
      setError(error instanceof Error ? error.message : 'The application could not be found. Try again.');
    }
  }

  return <div className="sf-applicant sf-app-stack sf-track-page">
    <PageHeading title="Track my application" action={<button className="sf-button sf-secondary" type="button" onClick={() => navigate('/')}>Back to flood map</button>}>
      Enter your application reference and surname to check your progress.
    </PageHeading>
    <form className="sf-panel sf-app-stack sf-track-form" onSubmit={lookup}>
      <div className="sf-app-fields-row">
        <label className="sf-field">Application reference<input autoComplete="off" autoCapitalize="characters" value={reference} onChange={(event) => { setReference(event.target.value); setResult(null); setError(''); }} placeholder="APP-1042" maxLength={25} required /></label>
        <label className="sf-field">Surname<input autoComplete="off" value={surname} onChange={(event) => { setSurname(event.target.value); setResult(null); setError(''); }} maxLength={100} required /></label>
      </div>
      {error && <Message tone="error">{error}</Message>}
      <button className="sf-button sf-primary" type="submit">Track application</button>
    </form>
    {result && <TrackedApplication key={result.application.id} application={result.application} actorId={actorId} surname={result.surname} resultHeading={resultHeading} onUpdate={(application) => setResult({ ...result, application })} />}
  </div>;
}

function TrackedApplication({ application, actorId, surname, resultHeading, onUpdate }: { application: ApplicationView; actorId: string; surname: string; resultHeading: React.Ref<HTMLHeadingElement>; onUpdate: (value: ApplicationView) => void }) {
  const [problemOpen, setProblemOpen] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const [problemNote, setProblemNote] = useState('');
  const title = getIncident(application.incidentId).name;
  const receipt = application.receipt;
  const payment = application.payment;
  const declined = application.status === 'REJECTED';
  const status = receipt?.status === 'PROBLEM_REPORTED' ? 'Receipt problem reported' : statusLabels[application.status];

  function updateReceipt(status: 'CONFIRMED' | 'PROBLEM_REPORTED') {
    try {
      onUpdate(recordReceipt(application.id, actorId, status, status === 'PROBLEM_REPORTED' ? problemNote.trim() : undefined, surname));
      setReceiptError('');
      setProblemOpen(false);
      setProblemNote('');
    } catch (error) {
      setReceiptError(error instanceof Error ? error.message : 'The receipt could not be updated. Try again.');
    }
  }

  return <div className="sf-app-confirm-layout">
    <section className="sf-panel sf-app-stack" aria-labelledby="sf-track-result-heading">
      <div className="sf-track-result-heading"><h2 id="sf-track-result-heading" ref={resultHeading} tabIndex={-1}>{application.reference}</h2><span className={`sf-badge${receipt?.status === 'CONFIRMED' ? ' sf-badge-success' : ''}`}>{status}</span></div>
      <p className="sf-meta">{title}</p>
      <ProgressTracker application={application} />
      {application.latestMessage && application.latestMessage !== application.reason && !(declined && application.reason) && <p>{application.latestMessage}</p>}
      {application.reason && <Message tone={declined ? 'error' : 'info'}>{declined && <strong>Reason for decision. </strong>}{application.reason}</Message>}
    </section>
    {payment ? <section className="sf-panel sf-app-stack sf-app-wallet" aria-labelledby="sf-app-wallet-heading">
      <div className="sf-app-wallet-title"><WalletCards aria-hidden="true" size={22} /><h2 id="sf-app-wallet-heading">Simulated wallet</h2></div>
      <div><p className="sf-meta">Wallet balance</p><p className="sf-app-amount">{money(application.walletBalancePence)}</p></div>
      <dl className="sf-app-ledger"><div><dt>Payment reference</dt><dd>{payment.id}</dd></div><div><dt>Emergency Household Support</dt><dd>{money(payment.amountPence)}</dd></div></dl>
      {receipt?.status === 'CONFIRMED' && <p className="sf-app-receipt-confirmed" role="status"><CircleCheck size={18} aria-hidden="true" /> Receipt confirmed.</p>}
      {receipt?.status === 'PROBLEM_REPORTED' && <Message><p>Problem reported. A reviewer can see your report.</p>{receipt.note && <p>{receipt.note}</p>}</Message>}
      {receipt?.status === 'AWAITING' && <>
        <p>Did you receive this support?</p>
        {receiptError && !problemOpen && <Message tone="error">{receiptError}</Message>}
        <div className="sf-actions"><button className="sf-button sf-primary" type="button" onClick={() => updateReceipt('CONFIRMED')}>Yes, I received it</button><button className="sf-button sf-secondary" type="button" onClick={() => { setReceiptError(''); setProblemOpen(true); }}>There is a problem</button></div>
      </>}
    </section> : !declined && application.status !== 'NOT_VERIFIED' && <Estimate estimate={application.estimate} dependentChildren={application.childrenDeclared} />}
    {problemOpen && <Modal title="Report a receipt problem" onClose={() => { setProblemOpen(false); setReceiptError(''); }}>
      <form className="sf-dialog-body" onSubmit={(event) => { event.preventDefault(); updateReceipt('PROBLEM_REPORTED'); }}>
        <label className="sf-field">What happened?<textarea rows={4} maxLength={500} value={problemNote} onChange={(event) => { setProblemNote(event.target.value); setReceiptError(''); }} required /></label>
        <p className="sf-meta">The reviewer will see your note.</p>
        {receiptError && <Message tone="error">{receiptError}</Message>}
        <div className="sf-actions sf-dialog-actions"><button type="button" className="sf-button sf-secondary" onClick={() => { setProblemOpen(false); setReceiptError(''); }}>Cancel</button><button type="submit" className="sf-button sf-primary" disabled={!problemNote.trim()}>Send report</button></div>
      </form>
    </Modal>}
  </div>;
}
