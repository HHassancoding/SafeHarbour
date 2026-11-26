import { Check } from 'lucide-react';
import { formatGBP as money, type ApplicationView, type GrantBreakdown } from '../services';

export function Estimate({ estimate, dependentChildren }: { estimate: GrantBreakdown; dependentChildren: number }) {
  return <section className="sf-panel sf-app-stack sf-app-estimate">
    <h2>Estimated support</h2>
    <p className="sf-app-amount">Up to {money(estimate.amountPence)}</p>
    <p className="sf-meta">A site visit determines the final amount.</p>
    <dl className="sf-app-ledger">
      <div><dt>Base household support</dt><dd>{money(estimate.basePence)}</dd></div>
      <div><dt>Dependent children ({dependentChildren})</dt><dd>{money(estimate.childrenPence)}</dd></div>
      <div><dt>Temporary displacement</dt><dd>{money(estimate.displacementPence)}</dd></div>
      {estimate.capAdjustmentPence > 0 && <div><dt>Cap adjustment</dt><dd>{money(-estimate.capAdjustmentPence)}</dd></div>}
    </dl>
  </section>;
}

const stages = ['Submitted', 'Site visit', 'Review', 'Payment'];

export function ProgressTracker({ application }: { application: ApplicationView }) {
  let stage = 1;
  if (application.status === 'SITE_VERIFIED' || application.verification) stage = 2;
  if (application.status === 'APPROVED' || application.payment) stage = 3;
  const finished = Boolean(application.payment);
  const paused = ['FLAGGED', 'NEEDS_INFO', 'NOT_VERIFIED', 'REJECTED'].includes(application.status);

  return <ol className="sf-app-tracker" aria-label="Application progress">
    {stages.map((label, index) => {
      const done = index < stage || finished;
      const current = !finished && !paused && index === stage;
      return <li key={label} data-state={done ? 'done' : current ? 'current' : 'waiting'} aria-current={current ? 'step' : undefined}>
        <span className="sf-app-stage-icon" aria-hidden="true">{done ? <Check size={15} strokeWidth={2.6} /> : index + 1}</span>
        <span>{label}{done && <span className="sf-sr-only"> complete</span>}</span>
      </li>;
    })}
  </ol>;
}
