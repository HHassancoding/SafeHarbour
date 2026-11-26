import { useCallback, useState } from 'react';
import { BadgeCheck, CreditCard, Inbox, ShieldCheck, WalletCards } from 'lucide-react';
import { api, dateTime, errorMessage, gbp, useResource, type Actor, type Wallet } from './api';
import { Badge, BreakdownList, LoadError, Loading, Notice } from './components';

export function RecipientWallet({ actor }: { actor: Actor }) {
  const load = useCallback((signal: AbortSignal) => api<Wallet>(actor, `/recipients/${actor.id}/wallet`, { signal }), [actor]);
  const { state, reload, replace } = useResource(load);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function confirm(paymentId: string) {
    setBusy(paymentId);
    setError('');
    try {
      await api(actor, `/payments/${paymentId}/receipt`, { method: 'POST' });
      const detail = await api<Wallet>(actor, `/recipients/${actor.id}/wallet`);
      replace(detail);
      setMessage(`Receipt confirmed for ${paymentId}. Your wallet balance is unchanged.`);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return <>
    <header className="page-head"><div><h1>Recipient wallet</h1><p>View your household award and acknowledge receipt.</p></div></header>
    <div className="wallet-demo"><span className="stat-icon indigo"><ShieldCheck size={20} aria-hidden="true" /></span><div><strong>Simulated funds</strong><p>This demonstration uses fictional GBP-denominated value.</p></div></div>
    {state.status === 'loading' && <Loading text="Loading recipient wallet…" />}
    {state.status === 'error' && <LoadError message={state.message} retry={reload} />}
    {message && <Notice tone="green">{message}</Notice>}
    {error && <Notice tone="red">{error}</Notice>}
    {state.status === 'loaded' && <div className="wallet-grid">
      <section className="wallet-balance" aria-labelledby="wallet-balance-heading">
        <div className="wallet-balance-top"><span className="wallet-emblem"><WalletCards size={23} aria-hidden="true" /></span><span>{state.data.householdReference}</span></div>
        <h2 id="wallet-balance-heading">Available balance</h2><strong>{gbp(state.data.balancePence)}</strong><p>Simulated GBP</p>
      </section>
      <section className="panel wallet-awards">
        <div className="panel-heading"><div className="with-icon"><span className="stat-icon indigo"><CreditCard size={18} aria-hidden="true" /></span><div><h2>Household award</h2><p>Payment and receipt details</p></div></div></div>
        {state.data.awards.length === 0 ? <div className="page-state"><Inbox size={26} aria-hidden="true" /><div><strong>No award yet</strong><p>Approved support will appear here.</p></div></div>
          : state.data.awards.map((award) => <div className="panel-body wallet-award" key={award.awardReference}>
            <div className="wallet-award-title"><div><h3>{award.programmeName}</h3><p>{award.awardReference}</p></div>
              <Badge tone={award.receiptStatus === 'CONFIRMED' ? 'green' : 'blue'}>{award.receiptStatus === 'CONFIRMED' ? 'Receipt confirmed' : award.status === 'PAID' ? 'Awaiting confirmation' : 'Waiting for payment'}</Badge></div>
            <BreakdownList breakdown={award.breakdown} totalLabel="Your award" />
            {award.paymentReference && <dl className="case-context wallet-payment-data"><div><dt>Payment reference</dt><dd>{award.paymentReference}</dd></div><div><dt>Issued</dt><dd>{award.issuedAt && <time dateTime={award.issuedAt}>{dateTime(award.issuedAt)}</time>}</dd></div>
              {award.confirmedAt && <div><dt>Confirmed</dt><dd><time dateTime={award.confirmedAt}>{dateTime(award.confirmedAt)}</time></dd></div>}</dl>}
            {award.receiptStatus === 'AWAITING_CONFIRMATION' && award.paymentReference && <div className="wallet-receipt-action"><p className="muted">Acknowledge that your simulated payment arrived.</p><button className="button primary" disabled={Boolean(busy)} onClick={() => award.paymentReference && void confirm(award.paymentReference)}><BadgeCheck size={18} aria-hidden="true" /> {busy ? 'Confirming…' : 'Confirm receipt'}</button></div>}
          </div>)}
      </section>
    </div>}
  </>;
}
