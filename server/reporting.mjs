import { AppError } from './domain.mjs';

export function incidents(db) {
  return db.prepare(`
    SELECT i.id, i.name, i.location_label AS locationLabel, i.description, i.source_type AS sourceLabel,
      p.id AS programmeId, p.name AS programmeName, p.active AS active, p.policy_version AS policyVersion
    FROM incidents i JOIN programmes p ON p.incident_id = i.id ORDER BY i.id
  `).all().map((incident) => ({ ...incident, active: Boolean(incident.active) }));
}

export function dashboard(db, programmeId) {
  const incident = incidents(db).find((item) => item.programmeId === programmeId);
  if (!incident) throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'This programme could not be found.');

  const totals = db.prepare(`
    WITH programme_awards AS (
      SELECT a.* FROM awards a JOIN cases c ON c.id = a.case_id WHERE c.programme_id = ?
    ), programme_payments AS (
      SELECT p.amount_pence, r.status AS receipt_status FROM payments p JOIN programme_awards a ON a.id = p.award_id
      JOIN receipts r ON r.payment_id = p.id
    )
    SELECT (SELECT initial_funding_pence FROM programmes WHERE id = ?) AS initialFundingPence,
      COALESCE((SELECT SUM(amount_pence) FROM programme_awards WHERE status IN ('APPROVED','PAID')), 0) AS approvedPence,
      COALESCE((SELECT SUM(amount_pence) FROM programme_payments), 0) AS issuedPence,
      COALESCE((SELECT SUM(amount_pence) FROM programme_payments WHERE receipt_status = 'CONFIRMED'), 0) AS confirmedPence
  `).get(programmeId, programmeId);

  const cases = db.prepare(`
    SELECT c.id, h.reference AS householdReference, h.address_key AS addressReference,
      c.assessment_status AS assessmentStatus, c.clarification_note AS clarificationNote,
      EXISTS(SELECT 1 FROM review_flags f WHERE f.case_id = c.id AND f.status = 'OPEN') AS reviewHold,
      EXISTS(SELECT 1 FROM review_flags f WHERE f.case_id = c.id AND f.decision = 'LINKED_DUPLICATE') AS linkedDuplicate,
      CASE WHEN a.status = 'INVALIDATED' THEN NULL ELSE a.amount_pence END AS awardPence,
      a.status AS awardStatus, p.id AS paymentReference, p.issued_at AS issuedAt,
      r.status AS receiptStatus, r.recorded_at AS confirmedAt
    FROM cases c JOIN households h ON h.id = c.household_id LEFT JOIN awards a ON a.case_id = c.id
    LEFT JOIN payments p ON p.award_id = a.id LEFT JOIN receipts r ON r.payment_id = p.id
    WHERE c.programme_id = ? ORDER BY c.id
  `).all(programmeId).map((record) => ({ ...record, reviewHold: Boolean(record.reviewHold), linkedDuplicate: Boolean(record.linkedDuplicate) }));

  const recentEvents = db.prepare(`
    SELECT e.id, e.case_id AS caseReference, e.event_type AS type, e.details, e.created_at AS createdAt,
      actor.display_name AS actorName FROM audit_events e JOIN actors actor ON actor.id = e.actor_id
      JOIN cases c ON c.id = e.case_id WHERE c.programme_id = ? ORDER BY e.id DESC LIMIT 10
  `).all(programmeId).map((event) => ({ ...event, details: JSON.parse(event.details) }));

  return {
    incident,
    totals: { ...totals, remainingPence: totals.initialFundingPence - totals.issuedPence },
    cases,
    recentEvents,
    casesNeedingReview: cases.filter((record) => record.reviewHold || record.assessmentStatus !== 'VERIFIED').length,
  };
}
