import {
  AppError, EMPTY_FIELDS, POLICY, SAMPLE_NOTES, blocksAward, evaluateRules, extractFields, parseFields, parseNotes,
} from './domain.mjs';
import { audit, flagOverlaps, insertHousehold, transact } from './db.mjs';

export function loadCase(db, caseId) {
  const row = db.prepare(`
    SELECT c.*, h.reference AS household_reference, h.address_key, h.wallet_id AS recipient_wallet_id,
      h.recipient_actor_id, p.incident_id, p.name AS programme_name, p.policy_version,
      p.active AS programme_active, p.wallet_id AS programme_wallet_id
    FROM cases c JOIN households h ON h.id = c.household_id JOIN programmes p ON p.id = c.programme_id
    WHERE c.id = ?
  `).get(caseId);
  if (!row) throw new AppError(404, 'CASE_NOT_FOUND', 'This case could not be found.', caseId);

  const version = db.prepare(`
    SELECT a.*, actor.display_name AS verifier_name FROM assessments a LEFT JOIN actors actor ON actor.id = a.verified_by
    WHERE a.case_id = ? AND a.version = ?
  `).get(caseId, row.assessment_version);
  const assessment = {
    version: version.version,
    sourceNotes: version.source_notes,
    extractedFields: version.extracted_fields ? JSON.parse(version.extracted_fields) : null,
    extractionMode: version.extraction_mode,
    reviewedFields: JSON.parse(version.reviewed_fields),
    verifiedBy: version.verified_by,
    verifierName: version.verifier_name,
    verifiedAt: version.verified_at,
  };
  const flags = db.prepare(`
    SELECT f.id, f.matched_case_id AS matchedCaseReference, f.matched_field AS field, f.matched_value AS value,
      f.reason, f.status, f.decision, f.decision_note AS decisionNote, f.decided_at AS decidedAt,
      actor.display_name AS reviewerName FROM review_flags f LEFT JOIN actors actor ON actor.id = f.decided_by
      WHERE f.case_id = ? ORDER BY f.id
  `).all(caseId);
  const award = db.prepare(`
    SELECT awards.*, actor.display_name AS approver_name FROM awards LEFT JOIN actors actor ON actor.id = awards.approved_by
    WHERE case_id = ?
  `).get(caseId);
  const existingAward = db.prepare(`
    SELECT a.id FROM awards a JOIN cases c ON c.id = a.case_id WHERE c.programme_id = ? AND c.household_id = ?
      AND c.id != ? AND a.status IN ('APPROVED', 'PAID') LIMIT 1
  `).get(row.programme_id, row.household_id, caseId);
  const evaluation = evaluateRules({ row, assessment, flags, existingAwardId: existingAward?.id });
  return { row, assessment, flags, award, evaluation };
}

export function caseDetail(db, caseId) {
  const { row, assessment, flags, award, evaluation } = loadCase(db, caseId);
  const payment = award && db.prepare(`
    SELECT p.id, p.amount_pence AS amountPence, p.issued_at AS issuedAt, r.status AS receiptStatus,
      r.recorded_at AS confirmedAt FROM payments p JOIN receipts r ON r.payment_id = p.id WHERE p.award_id = ?
  `).get(award.id);
  return {
    id: row.id,
    householdReference: row.household_reference,
    addressReference: row.address_key,
    incidentId: row.incident_id,
    programmeId: row.programme_id,
    programmeName: row.programme_name,
    assessmentStatus: row.assessment_status,
    clarificationNote: row.clarification_note,
    sampleNotes: row.household_reference === 'H-104' ? SAMPLE_NOTES : null,
    hasDemoRecipient: Boolean(row.recipient_actor_id),
    assessment,
    flags,
    evaluation,
    award: award ? {
      id: award.id,
      status: award.status,
      amountPence: award.amount_pence,
      breakdown: JSON.parse(award.breakdown),
      assessmentVersion: award.assessment_version,
      policyVersion: award.policy_version,
      approvedBy: award.approved_by,
      approverName: award.approver_name,
      approvedAt: award.approved_at,
      approvalSnapshot: award.approval_snapshot ? JSON.parse(award.approval_snapshot) : null,
    } : null,
    payment: payment || null,
  };
}

export function createCase(db, actor, body) {
  const programmeId = typeof body.programmeId === 'string' ? body.programmeId : '';
  const reference = typeof body.householdReference === 'string' ? body.householdReference.trim().toUpperCase() : '';
  if (!/^H-\d{3,8}$/.test(reference)) {
    throw new AppError(422, 'INVALID_HOUSEHOLD_REFERENCE', 'Use a synthetic household reference such as H-107.');
  }

  return transact(db, () => {
    const programme = db.prepare('SELECT id FROM programmes WHERE id = ? AND active = 1').get(programmeId);
    if (!programme) throw new AppError(404, 'PROGRAMME_UNAVAILABLE', 'Select an open relief programme.');
    const existing = db.prepare('SELECT id FROM cases WHERE programme_id = ? AND household_id = ?').get(programme.id, reference);
    if (existing) throw new AppError(409, 'CASE_ALREADY_EXISTS', 'Open the existing assessment for this household.', existing.id);

    const household = db.prepare('SELECT id FROM households WHERE reference = ?').get(reference);
    if (!household) {
      const address = typeof body.addressReference === 'string'
        ? body.addressReference.trim().toUpperCase().replace(/[–—\s_]+/g, '-').replace(/-+/g, '-')
        : '';
      if (!/^SYN-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(address) || address.length > 50) {
        throw new AppError(422, 'INVALID_ADDRESS_REFERENCE', 'Use a synthetic address reference such as SYN-RIVER-015.');
      }
      insertHousehold(db, reference, address);
    }

    const id = `RF-${reference.slice(2)}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO cases VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, programme.id, reference, 'DRAFT', 1, null, now, now);
    db.prepare('INSERT INTO assessments (case_id, version, source_notes, reviewed_fields) VALUES (?, ?, ?, ?)')
      .run(id, 1, '', JSON.stringify(EMPTY_FIELDS));
    audit(db, id, actor.id, 'CASE_CREATED', { householdReference: reference }, now);
    flagOverlaps(db, id, actor.id);
    return caseDetail(db, id);
  });
}

function ensureEditable(detail) {
  if (detail.award?.status === 'PAID') {
    throw new AppError(409, 'PAID_ASSESSMENT_LOCKED', 'This assessment is read-only after its payment is issued.', detail.row.id);
  }
}

function ensureCurrent(detail, expectedVersion) {
  if (expectedVersion !== detail.assessment.version) {
    throw new AppError(409, 'ASSESSMENT_VERSION_CHANGED', 'This assessment changed. Reload the case before saving.', detail.row.id);
  }
}

function invalidateAward(db, detail, actorId, reason) {
  if (!detail.award || detail.award.status === 'INVALIDATED') return;
  db.prepare('UPDATE awards SET status = ? WHERE id = ?').run('INVALIDATED', detail.award.id);
  audit(db, detail.row.id, actorId, 'AWARD_INVALIDATED', { awardReference: detail.award.id, reason });
}

function recordAssessment(db, detail, actor, { sourceNotes, extractedFields, extractionMode, reviewedFields, status, verified = false, clarification = null, reason = 'The assessment was revised.' }) {
  const caseId = detail.row.id;
  const now = new Date().toISOString();
  const version = detail.assessment.version + 1;
  invalidateAward(db, detail, actor.id, reason);
  db.prepare('INSERT INTO assessments VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    caseId, version, sourceNotes, extractedFields ? JSON.stringify(extractedFields) : null,
    extractionMode, JSON.stringify(reviewedFields), verified ? actor.id : null, verified ? now : null,
  );
  db.prepare('UPDATE cases SET assessment_status = ?, assessment_version = ?, clarification_note = ?, updated_at = ? WHERE id = ?')
    .run(status, version, clarification, now, caseId);
  return version;
}

export function extractAssessment(db, caseId, actor, body) {
  const sourceNotes = parseNotes(body.sourceNotes);
  const mode = body.mode ?? 'offline';
  if (!['offline', 'sample'].includes(mode)) throw new AppError(422, 'EXTRACTION_MODE_UNAVAILABLE', 'Use offline extraction, the clearly labelled sample, or manual entry.', caseId);
  if (!sourceNotes.trim()) throw new AppError(422, 'ASSESSMENT_NOTES_REQUIRED', 'Add field notes before extracting information.', caseId);

  return transact(db, () => {
    const detail = loadCase(db, caseId);
    ensureEditable(detail);
    ensureCurrent(detail, body.expectedVersion);
    if (mode === 'sample' && (detail.row.household_reference !== 'H-104' || sourceNotes.trim() !== SAMPLE_NOTES)) {
      throw new AppError(422, 'SAMPLE_NOTES_REQUIRED', 'Load the H-104 demo notes to use its sample extraction.', caseId);
    }
    const extractedFields = extractFields(sourceNotes);
    const reviewedFields = Object.fromEntries(Object.entries(extractedFields).map(([key, proposal]) => [key, proposal.value]));
    const assessmentVersion = recordAssessment(db, detail, actor, {
      sourceNotes, extractedFields, reviewedFields, extractionMode: mode,
      status: detail.row.clarification_note ? 'NEEDS_CLARIFICATION' : 'EXTRACTED',
      clarification: detail.row.clarification_note,
    });
    audit(db, caseId, actor.id, 'FIELDS_EXTRACTED', { mode, assessmentVersion });
    return caseDetail(db, caseId);
  });
}

function requireVerifiable(caseId, fields, notes, attested) {
  if (!attested) throw new AppError(422, 'ATTESTATION_REQUIRED', 'Confirm that you reviewed the notes and checked the assessment.', caseId);
  if (!notes.trim()) throw new AppError(422, 'ASSESSMENT_NOTES_REQUIRED', 'Record the original assessment notes before verification.', caseId);
  if (fields.adults === null || fields.dependentChildren === null || fields.adults + fields.dependentChildren === 0
      || fields.floodImpact === null || fields.displaced === null || fields.propertyConnection === null) {
    throw new AppError(422, 'REQUIRED_INFORMATION_MISSING', 'Complete the household counts, flood impact, displacement and property connection before verification.', caseId);
  }
}

export function saveAssessment(db, caseId, actor, body, verify = false) {
  const sourceNotes = parseNotes(body.sourceNotes);
  const reviewedFields = parseFields(body.fields);
  if (verify) requireVerifiable(caseId, reviewedFields, sourceNotes, body.attested === true);

  return transact(db, () => {
    const detail = loadCase(db, caseId);
    ensureEditable(detail);
    ensureCurrent(detail, body.expectedVersion);
    const notesMatch = sourceNotes === detail.assessment.sourceNotes;
    const fieldsMatch = JSON.stringify(reviewedFields) === JSON.stringify(detail.assessment.reviewedFields);
    if (notesMatch && fieldsMatch && (!verify || detail.row.assessment_status === 'VERIFIED')) return caseDetail(db, caseId);

    const extractedFields = notesMatch ? detail.assessment.extractedFields : null;
    const extractionMode = notesMatch ? detail.assessment.extractionMode : null;
    let status = extractedFields ? 'EXTRACTED' : 'DRAFT';
    if (detail.row.clarification_note) status = 'NEEDS_CLARIFICATION';
    if (verify) status = 'VERIFIED';
    const assessmentVersion = recordAssessment(db, detail, actor, {
      sourceNotes, reviewedFields, extractedFields, extractionMode, status, verified: verify,
      clarification: verify ? null : detail.row.clarification_note,
    });
    if (!notesMatch || !fieldsMatch) audit(db, caseId, actor.id, 'ASSESSMENT_SAVED', { assessmentVersion });
    if (verify) audit(db, caseId, actor.id, 'ASSESSMENT_VERIFIED', { assessmentVersion });
    return caseDetail(db, caseId);
  });
}

export function requestClarification(db, caseId, actor, body) {
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!note || note.length > 1000) throw new AppError(422, 'CLARIFICATION_NOTE_REQUIRED', 'Explain what field staff need to clarify in up to 1,000 characters.', caseId);

  return transact(db, () => {
    const detail = loadCase(db, caseId);
    ensureEditable(detail);
    ensureCurrent(detail, body.expectedVersion);
    if (detail.row.assessment_status === 'NEEDS_CLARIFICATION' && detail.row.clarification_note === note) return caseDetail(db, caseId);
    const assessmentVersion = recordAssessment(db, detail, actor, {
      ...detail.assessment, status: 'NEEDS_CLARIFICATION', clarification: note, reason: 'The assessment was returned for clarification.',
    });
    audit(db, caseId, actor.id, 'CLARIFICATION_REQUESTED', { assessmentVersion, note });
    return caseDetail(db, caseId);
  });
}

export function decideOverlap(db, caseId, actor, body) {
  const decisions = ['DISTINCT_HOUSEHOLDS', 'LINKED_DUPLICATE', 'MORE_INFORMATION'];
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!Number.isSafeInteger(body.flagId) || !decisions.includes(body.decision) || !note || note.length > 1000) {
    throw new AppError(422, 'INVALID_REVIEW_DECISION', 'Choose a review decision and enter a note of up to 1,000 characters.', caseId);
  }

  return transact(db, () => {
    const detail = loadCase(db, caseId);
    ensureEditable(detail);
    ensureCurrent(detail, body.expectedVersion);
    const flag = detail.flags.find((item) => item.id === body.flagId);
    if (!flag) throw new AppError(404, 'REVIEW_FLAG_NOT_FOUND', 'This potential overlap could not be found.', caseId);
    if (flag.decision === body.decision && flag.decisionNote === note) return caseDetail(db, caseId);
    if (flag.status !== 'OPEN') throw new AppError(409, 'REVIEW_ALREADY_RESOLVED', 'This overlap already has a completed review decision.', caseId);

    const status = body.decision === 'MORE_INFORMATION' ? 'OPEN' : 'RESOLVED';
    const now = new Date().toISOString();
    db.prepare('UPDATE review_flags SET status = ?, decision = ?, decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ?')
      .run(status, body.decision, note, actor.id, now, flag.id);
    audit(db, caseId, actor.id, 'OVERLAP_REVIEW_DECIDED', {
      decision: body.decision, note, flagId: flag.id, matchedCaseReference: flag.matchedCaseReference,
    }, now);
    return caseDetail(db, caseId);
  });
}

export function evaluateCase(db, caseId, actor, body) {
  return transact(db, () => {
    const detail = loadCase(db, caseId);
    ensureCurrent(detail, body.expectedVersion);
    const { award, assessment, evaluation } = detail;
    if (award?.status === 'APPROVED' || award?.status === 'PAID') return caseDetail(db, caseId);

    if (evaluation.recommendation) {
      const nextStatus = evaluation.eligible ? 'PROPOSED' : 'ON_HOLD';
      if (award?.status !== nextStatus || award.assessment_version !== assessment.version || award.policy_version !== evaluation.policyVersion) {
        db.prepare(`
          INSERT INTO awards (id, case_id, amount_pence, breakdown, policy_version, assessment_version, status)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(case_id) DO UPDATE SET
            amount_pence = excluded.amount_pence, breakdown = excluded.breakdown, policy_version = excluded.policy_version,
            assessment_version = excluded.assessment_version, status = excluded.status,
            approved_by = NULL, approved_at = NULL, approval_snapshot = NULL
        `).run(`AW-${caseId.slice(3)}`, caseId, evaluation.recommendation.totalPence, JSON.stringify(evaluation.recommendation),
          evaluation.policyVersion, assessment.version, nextStatus);
      }
    }
    audit(db, caseId, actor.id, 'ELIGIBILITY_EVALUATED', {
      assessmentVersion: assessment.version,
      policyVersion: evaluation.policyVersion,
      eligible: evaluation.eligible,
      amountPence: evaluation.recommendation?.totalPence ?? null,
      outstandingChecks: evaluation.checks.filter((check) => check.status !== 'passed').map((check) => check.label),
    });
    return caseDetail(db, caseId);
  });
}

export function requireEligibility(detail) {
  const { evaluation, row } = detail;
  if (evaluation.eligible) return;
  const overlap = detail.flags.find(blocksAward);
  if (overlap?.decision === 'LINKED_DUPLICATE') {
    throw new AppError(409, 'DUPLICATE_CASE_LINKED', `Use case ${overlap.matchedCaseReference} for this household’s award.`, row.id);
  }
  if (overlap) {
    throw new AppError(409, 'DUPLICATE_REVIEW_REQUIRED', 'Resolve the potential overlap before approving or issuing an award.', row.id);
  }
  if (row.assessment_status !== 'VERIFIED') {
    throw new AppError(409, 'ASSESSMENT_NOT_VERIFIED', 'Verify the household assessment before approval.', row.id);
  }
  const blocked = evaluation.checks.find((check) => check.status !== 'passed');
  throw new AppError(409, 'ELIGIBILITY_CHECK_BLOCKED', blocked.detail, row.id);
}

export function approveAward(db, caseId, actor, body) {
  return transact(db, () => {
    const detail = loadCase(db, caseId);
    ensureCurrent(detail, body.expectedVersion);
    requireEligibility(detail);
    const { award, assessment, evaluation } = detail;
    if (assessment.verifiedBy === actor.id) throw new AppError(403, 'SEPARATE_APPROVER_REQUIRED', 'Choose an approver who did not verify this assessment.', caseId);
    if (award?.status === 'APPROVED' || award?.status === 'PAID') return caseDetail(db, caseId);
    if (award?.status !== 'PROPOSED' || award.assessment_version !== assessment.version || award.policy_version !== evaluation.policyVersion) {
      throw new AppError(409, 'EVALUATION_REQUIRED', 'Evaluate the current assessment before approving its award.', caseId);
    }

    const amount = evaluation.recommendation.totalPence;
    const snapshot = {
      assessment: { version: assessment.version, fields: assessment.reviewedFields, sourceNotes: assessment.sourceNotes, verifiedBy: assessment.verifiedBy, verifiedAt: assessment.verifiedAt },
      policy: { ...POLICY, checks: evaluation.checks },
      recommendation: evaluation.recommendation,
    };
    const approvedAt = new Date().toISOString();
    db.prepare('UPDATE awards SET status = ?, amount_pence = ?, breakdown = ?, approved_by = ?, approved_at = ?, approval_snapshot = ? WHERE id = ?')
      .run('APPROVED', amount, JSON.stringify(evaluation.recommendation), actor.id, approvedAt, JSON.stringify(snapshot), award.id);
    audit(db, caseId, actor.id, 'AWARD_APPROVED', {
      awardReference: award.id, amountPence: amount, policyVersion: evaluation.policyVersion,
      assessmentVersion: assessment.version, approvalSnapshot: snapshot,
    }, approvedAt);
    return caseDetail(db, caseId);
  });
}

export function caseEvents(db, caseId) {
  if (!db.prepare('SELECT id FROM cases WHERE id = ?').get(caseId)) throw new AppError(404, 'CASE_NOT_FOUND', 'This case could not be found.', caseId);
  return db.prepare(`
    SELECT event.id, event.case_id AS caseReference, event.event_type AS type, event.details, event.created_at AS createdAt,
      actor.display_name AS actorName FROM audit_events event JOIN actors actor ON actor.id = event.actor_id
    WHERE event.case_id = ? ORDER BY event.id DESC
  `).all(caseId).map((event) => ({ ...event, details: JSON.parse(event.details) }));
}
