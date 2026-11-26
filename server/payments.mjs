import { AppError } from './domain.mjs';
import { audit, transact } from './db.mjs';
import { loadCase, requireEligibility } from './cases.mjs';

function paymentInfo(db, awardId) {
  return db.prepare(`
    SELECT p.id, p.amount_pence AS amountPence, p.issued_at AS issuedAt, r.status AS receiptStatus,
      r.recorded_at AS confirmedAt FROM payments p JOIN receipts r ON r.payment_id = p.id WHERE p.award_id = ?
  `).get(awardId);
}

export function issuePayment(db, awardId, actor) {
  let caseId;
  try {
    return transact(db, () => {
      const target = db.prepare('SELECT case_id FROM awards WHERE id = ?').get(awardId);
      if (!target) throw new AppError(404, 'AWARD_NOT_FOUND', 'The award could not be found.');
      caseId = target.case_id;

      const existing = paymentInfo(db, awardId);
      if (existing) return { payment: existing, alreadyIssued: true };

      const detail = loadCase(db, caseId);
      const { award, row, assessment, evaluation } = detail;
      if (award.status === 'INVALIDATED') {
        throw new AppError(409, 'APPROVAL_OUTDATED', 'The assessment changed. Verify, evaluate and approve the current version before payment.', caseId);
      }
      if (award.status !== 'APPROVED') {
        throw new AppError(409, 'APPROVAL_REQUIRED', 'Approve this award before issuing its payment.', caseId);
      }
      requireEligibility(detail);
      const snapshot = JSON.parse(award.approval_snapshot ?? 'null');
      if (!snapshot || award.assessment_version !== assessment.version || award.policy_version !== evaluation.policyVersion
        || snapshot.assessment.version !== assessment.version || snapshot.policy.version !== evaluation.policyVersion
        || !award.approved_by || award.approved_by === assessment.verifiedBy
        || snapshot.recommendation.totalPence !== award.amount_pence || evaluation.recommendation?.totalPence !== award.amount_pence) {
        throw new AppError(409, 'APPROVAL_OUTDATED', 'The approval no longer matches the verified assessment and policy.', caseId);
      }

      const amount = award.amount_pence;
      const debit = db.prepare('UPDATE wallets SET balance_pence = balance_pence - ? WHERE id = ? AND balance_pence >= ?')
        .run(amount, row.programme_wallet_id, amount);
      if (debit.changes !== 1) {
        throw new AppError(409, 'INSUFFICIENT_PROGRAMME_FUNDS', 'The remaining programme balance cannot cover this award.', caseId);
      }

      const paymentId = `PAY-${awardId.slice(3)}`;
      const issuedAt = new Date().toISOString();
      db.prepare('INSERT INTO payments VALUES (?, ?, ?, ?, ?, ?)')
        .run(paymentId, awardId, amount, row.programme_wallet_id, row.recipient_wallet_id, issuedAt);
      const entry = db.prepare('INSERT INTO ledger_entries VALUES (?, ?, ?, ?)');
      entry.run(paymentId, row.programme_wallet_id, 'DEBIT', amount);
      entry.run(paymentId, row.recipient_wallet_id, 'CREDIT', amount);
      db.prepare('UPDATE wallets SET balance_pence = balance_pence + ? WHERE id = ?').run(amount, row.recipient_wallet_id);
      db.prepare('INSERT INTO receipts (payment_id, recipient_actor_id, status) VALUES (?, ?, ?)')
        .run(paymentId, row.recipient_actor_id, 'AWAITING_CONFIRMATION');
      db.prepare('UPDATE awards SET status = ? WHERE id = ?').run('PAID', awardId);
      audit(db, caseId, actor.id, 'PAYMENT_ISSUED', { paymentReference: paymentId, awardReference: awardId, amountPence: amount, currency: 'GBP' }, issuedAt);
      return { payment: paymentInfo(db, awardId), alreadyIssued: false };
    });
  } catch (error) {
    if (caseId && error instanceof AppError) {
      // The payment transaction has rolled back. Record the attempt without touching the ledger.
      audit(db, caseId, actor.id, 'PAYMENT_BLOCKED', { awardReference: awardId, code: error.code, reason: error.message });
    }
    throw error;
  }
}

export function recipientWallet(db, actor, recipientId) {
  if (actor.id !== recipientId) throw new AppError(404, 'WALLET_NOT_FOUND', 'This wallet could not be found.');
  const wallet = db.prepare(`
    SELECT h.reference AS householdReference, w.balance_pence AS balancePence, w.currency
    FROM households h JOIN wallets w ON w.id = h.wallet_id WHERE h.recipient_actor_id = ?
  `).get(actor.id);
  if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'This wallet could not be found.');

  const awards = db.prepare(`
    SELECT a.id AS awardReference, a.amount_pence AS amountPence, a.breakdown, a.status,
      programme.name AS programmeName, p.id AS paymentReference, p.issued_at AS issuedAt,
      r.status AS receiptStatus, r.recorded_at AS confirmedAt
    FROM households h JOIN cases c ON c.household_id = h.id JOIN programmes programme ON programme.id = c.programme_id
    JOIN awards a ON a.case_id = c.id LEFT JOIN payments p ON p.award_id = a.id AND p.destination_wallet_id = h.wallet_id
    LEFT JOIN receipts r ON r.payment_id = p.id AND r.recipient_actor_id = h.recipient_actor_id
    WHERE h.recipient_actor_id = ? AND a.status IN ('APPROVED', 'PAID') ORDER BY a.approved_at DESC
  `).all(actor.id);
  return { ...wallet, awards: awards.map((award) => ({ ...award, breakdown: JSON.parse(award.breakdown) })) };
}

export function confirmReceipt(db, paymentId, actor) {
  return transact(db, () => {
    const receipt = db.prepare(`
      SELECT r.status, r.recorded_at AS confirmedAt, c.id AS caseId FROM receipts r
      JOIN payments p ON p.id = r.payment_id JOIN awards a ON a.id = p.award_id JOIN cases c ON c.id = a.case_id
      JOIN households h ON h.id = c.household_id AND h.wallet_id = p.destination_wallet_id
      WHERE r.payment_id = ? AND r.recipient_actor_id = ? AND h.recipient_actor_id = ?
    `).get(paymentId, actor.id, actor.id);
    if (!receipt) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'This payment could not be found.');
    if (receipt.status === 'CONFIRMED') return { paymentReference: paymentId, status: receipt.status, confirmedAt: receipt.confirmedAt, alreadyConfirmed: true };

    const confirmedAt = new Date().toISOString();
    db.prepare('UPDATE receipts SET status = ?, recorded_at = ? WHERE payment_id = ?').run('CONFIRMED', confirmedAt, paymentId);
    audit(db, receipt.caseId, actor.id, 'RECEIPT_CONFIRMED', { paymentReference: paymentId }, confirmedAt);
    return { paymentReference: paymentId, status: 'CONFIRMED', confirmedAt, alreadyConfirmed: false };
  });
}
