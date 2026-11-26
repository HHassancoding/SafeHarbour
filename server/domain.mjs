export const INCIDENT_ID = 'DEMO-FLOOD-01';
export const PROGRAMME_ID = 'DEMO-PROG-01';
export const PROGRAMME_WALLET = 'wallet-programme';
export const FIELD_ACTOR = 'field-01';
export const APPROVER_ACTOR = 'approver-01';
export const RECIPIENT_ACTOR = 'recipient-h104';

export const POLICY = Object.freeze({
  version: 'DEMO-GRANT-v1',
  basePence: 20_000,
  perChildPence: 7_500,
  displacementPence: 25_000,
  capPence: 75_000,
});

export const SAMPLE_NOTES = [
  'The household has one adult and two dependent children.',
  'Floodwater entered the ground floor and damaged household essentials.',
  'They are staying temporarily with relatives.',
  'Field staff confirmed the household lives at this property.',
  'Reported needs: replacement clothing, bedding and food.',
].join('\n');

export const EMPTY_FIELDS = Object.freeze({
  adults: null,
  dependentChildren: null,
  floodImpact: null,
  displaced: null,
  propertyConnection: null,
  previousAssistance: null,
  reportedNeeds: null,
});

export class AppError extends Error {
  constructor(status, code, message, caseReference) {
    super(message);
    this.status = status;
    this.code = code;
    this.caseReference = caseReference;
  }
}

export function parseNotes(value) {
  if (typeof value !== 'string' || value.length > 12_000) {
    throw new AppError(422, 'INVALID_NOTES', 'Enter assessment notes of up to 12,000 characters.');
  }
  return value.replace(/\r\n?/g, '\n');
}

export function parseFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(422, 'INVALID_ASSESSMENT', 'Provide the reviewed assessment fields.');
  }

  const fields = {};
  for (const key of Object.keys(EMPTY_FIELDS)) {
    const value = input[key];
    if (value === null) {
      fields[key] = null;
      continue;
    }

    if (key === 'adults' || key === 'dependentChildren') {
      if (!Number.isSafeInteger(value) || value < 0 || value > 99) {
        throw new AppError(422, 'INVALID_HOUSEHOLD_COUNT', 'Enter a whole number from 0 to 99 or leave the count unknown.');
      }
      fields[key] = value;
    } else if (key === 'reportedNeeds') {
      if (typeof value !== 'string' || value.length > 1000) {
        throw new AppError(422, 'INVALID_REPORTED_NEEDS', 'Keep reported needs to 1,000 characters or fewer.');
      }
      fields[key] = value.trim() || null;
    } else {
      if (typeof value !== 'boolean') {
        throw new AppError(422, 'INVALID_ASSESSMENT', 'Use Yes, No or Unknown for each assessment check.');
      }
      fields[key] = value;
    }
  }
  return fields;
}

const numbers = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countPattern = `(${numbers.join('|')}|\\d{1,2})`;
const adultPattern = new RegExp(`(?<![\\w.+-])${countPattern} adults?\\b`, 'gi');
const childPattern = new RegExp(`(?<![\\w.+-])${countPattern} (?:dependent )?(?:child(?:ren)?|dependents?)\\b`, 'gi');
const uncertain = /\b(?:may|might|unclear|unconfirmed|unknown|suspected|whether|estimate[ds]?)\b|\b(?:not confirmed|no evidence)\b/i;

function countMatches(sentences, pattern) {
  return sentences.flatMap((evidence) => [...evidence.matchAll(pattern)].map((match) => ({
    value: numbers.includes(match[1].toLowerCase()) ? numbers.indexOf(match[1].toLowerCase()) : Number(match[1]),
    evidence,
  })));
}

function checkMatches(sentences, yes, no) {
  return sentences.flatMap((evidence) => {
    const matches = [];
    if (no.test(evidence)) matches.push({ value: false, evidence });
    if (yes.test(evidence) && !/\b(?:no|not|never)\b/i.test(evidence)) matches.push({ value: true, evidence });
    return matches;
  });
}

function singleValue(matches) {
  if (matches.length && matches.every((match) => match.value === matches[0].value)) return matches[0];
  return { value: null, evidence: null };
}

export function extractFields(notes) {
  const sentences = notes.split(/\n+|(?<=[.!?])\s+/).map((text) => text.trim()).filter(Boolean);
  const explicit = sentences.filter((sentence) => !uncertain.test(sentence) && !sentence.endsWith('?'));
  const facts = explicit.filter((sentence) => !/\b(?:reported needs|previous assistance|prior assistance)\b/i.test(sentence));

  return {
    adults: singleValue(countMatches(facts, adultPattern)),
    dependentChildren: singleValue(countMatches(facts, childPattern)),
    floodImpact: singleValue(checkMatches(facts,
      /\b(?:floodwater|flood water|flooding|river water) (?:entered|reached|damaged|affected)\b|\bflood (?:impact|damage) (?:was )?(?:confirmed|verified)\b/i,
      /\bno (?:direct )?flood (?:impact|damage)\b|\b(?:home|property) was not (?:flooded|affected)\b/i)),
    displaced: singleValue(checkMatches(facts,
      /\b(?:staying temporarily (?:with|at|in)|temporarily displaced|evacuated from (?:their |the )?(?:home|property))\b/i,
      /\b(?:not (?:temporarily )?displaced|no displacement|remained in (?:their |the )?home)\b/i)),
    propertyConnection: singleValue(checkMatches(facts,
      /\b(?:confirmed (?:the )?household li(?:ves|ved) at|(?:property|household) connection (?:was )?(?:confirmed|verified))\b/i,
      /\b(?:no (?:property|household) connection|household does not live at (?:the|this) property)\b/i)),
    previousAssistance: singleValue(checkMatches(explicit,
      /\b(?:(?:previous|prior) assistance (?:was )?received|received (?:previous|prior) assistance)\b/i,
      /\b(?:no (?:previous|prior) assistance|did not receive (?:previous|prior) assistance)\b/i)),
    reportedNeeds: singleValue(explicit.flatMap((evidence) => {
      const value = evidence.match(/^reported needs:\s*(.+?)[.!]?$/i)?.[1].trim();
      return value && value.length <= 1000 ? [{ value, evidence }] : [];
    })),
  };
}

export function buildBreakdown(fields) {
  const rawTotal = POLICY.basePence + fields.dependentChildren * POLICY.perChildPence + (fields.displaced ? POLICY.displacementPence : 0);
  const totalPence = Math.min(rawTotal, POLICY.capPence);
  const items = [
    { key: 'base', label: 'Base household award', amountPence: POLICY.basePence },
    { key: 'children', label: `Dependent children (${fields.dependentChildren} × £75)`, amountPence: fields.dependentChildren * POLICY.perChildPence },
    { key: 'displacement', label: 'Temporary displacement', amountPence: fields.displaced ? POLICY.displacementPence : 0 },
  ];
  if (totalPence < rawTotal) items.push({ key: 'cap', label: 'Adjustment to £750 policy cap', amountPence: totalPence - rawTotal });
  return { items, totalPence };
}

export function blocksAward(flag) {
  return flag.status === 'OPEN' || flag.decision === 'LINKED_DUPLICATE';
}

export function evaluateRules({ row, assessment, flags, existingAwardId }) {
  const fields = assessment.reviewedFields;
  const verified = row.assessment_status === 'VERIFIED' && Boolean(assessment.verifiedBy);
  const compositionKnown = fields.adults !== null && fields.dependentChildren !== null;
  const compositionValid = compositionKnown && fields.adults + fields.dependentChildren > 0;
  const incidentSupported = row.incident_id === INCIDENT_ID && row.policy_version === POLICY.version;
  const overlap = flags.find(blocksAward);
  const overlapDetail = overlap?.decision === 'LINKED_DUPLICATE'
    ? `This duplicate case is linked to ${overlap.matchedCaseReference}.`
    : 'An overlapping case needs review before approval.';
  const checks = [
    rule('programme', 'Active programme', row.programme_active ? 'passed' : 'failed', row.programme_active ? 'Emergency Household Support is open.' : 'This programme is closed.'),
    rule('incident', 'Supported incident', incidentSupported ? 'passed' : 'failed', incidentSupported ? 'Case is linked to the demo flood incident.' : 'Check the incident and policy linked to this case.'),
    rule('verification', 'Staff verification', verified ? 'passed' : 'missing', verified ? 'Assessment verified by field staff.' : 'Verify the household assessment before approval.'),
    factRule('connection', 'Household connection', fields.propertyConnection, 'Confirm the household’s connection to the property.', 'Property connection was recorded as No.', 'Property connection confirmed.'),
    factRule('impact', 'Flood impact', fields.floodImpact, 'Confirm whether the flood affected this household.', 'Relevant flood impact was recorded as No.', 'Relevant flood impact confirmed.'),
    rule('composition', 'Household composition', compositionValid ? 'passed' : 'missing', compositionValid ? 'Adult and dependent-child counts are recorded.' : 'Record valid adult and dependent-child counts.'),
    rule('displacement', 'Displacement status', fields.displaced === null ? 'missing' : 'passed', fields.displaced === null ? 'Record whether the household was temporarily displaced.' : 'Displacement status is recorded.'),
    rule('overlap', 'Potential overlap', overlap ? 'held' : 'passed', overlap ? overlapDetail : 'No unresolved overlap flags.'),
    rule('existing-award', 'One award per household', existingAwardId ? 'held' : 'passed', existingAwardId ? 'An active award already exists for this household.' : 'No other active award for this household.'),
  ];
  const eligible = checks.every((check) => check.status === 'passed');
  const canCalculate = verified && incidentSupported && compositionValid && fields.displaced !== null && fields.floodImpact === true && fields.propertyConnection === true && Boolean(row.programme_active);
  return {
    policyVersion: row.policy_version,
    assessmentVersion: assessment.version,
    checks,
    eligible,
    recommendation: canCalculate ? buildBreakdown(fields) : null,
    exceptionalReview: verified && (fields.floodImpact === false || fields.propertyConnection === false),
  };
}

function rule(id, label, status, detail) {
  return { id, label, status, detail };
}

function factRule(id, label, value, missing, failed, passed) {
  if (value === null) return rule(id, label, 'missing', missing);
  return value ? rule(id, label, 'passed', passed) : rule(id, label, 'failed', failed);
}
