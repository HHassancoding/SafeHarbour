import type { ApplicationDraft, GrantBreakdown, Incident, SituationFlag, VerificationInput } from './types.ts';

export const OPENABLE_SEVERITY_LEVELS = Object.freeze([1, 2]);
export const INELIGIBLE_INCIDENT_MESSAGE = 'Relief can only be opened for areas with an official Flood Warning or Severe Flood Warning. Flood Alerts mean flooding is only possible.';

export const GRANT_POLICY = Object.freeze({
  version: 'DEMO-GRANT-v1',
  basePence: 20_000,
  perChildPence: 7_500,
  displacementPence: 25_000,
  capPence: 75_000,
});

export const SITUATIONS: readonly { id: SituationFlag; label: string }[] = [
  { id: 'WATER_ENTERED', label: 'Flood water entered my home' },
  { id: 'LEFT_HOME', label: 'I had to leave my home' },
  { id: 'ESSENTIALS_DAMAGED', label: 'My essential electrics, heating or appliances were damaged' },
  { id: 'UNSAFE_HOME', label: 'I cannot safely use my home' },
];

const currency = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });

export class ServiceError extends Error {
  readonly code: string;
  readonly reference?: string;
  readonly fields?: Record<string, string>;

  constructor(code: string, message: string, options: { reference?: string; fields?: Record<string, string> } = {}) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.reference = options.reference;
    this.fields = options.fields;
  }
}

export function formatGBP(pence: number) {
  return currency.format(pence / 100);
}

export function canOpenResponse(incident: Pick<Incident, 'severityLevel'>) {
  return OPENABLE_SEVERITY_LEVELS.includes(incident.severityLevel);
}

export function budgetPenceFromPounds(pounds: number) {
  if (!Number.isInteger(pounds) || pounds < 1_000 || pounds > 100_000) {
    throw new ServiceError('INVALID_BUDGET', 'Enter a budget from £1,000 to £100,000 in whole pounds.');
  }
  return pounds * 100;
}

export function wholeCount(value: number, minimum: number) {
  return Number.isInteger(value) && value >= minimum && value <= 10;
}

export function validSituations(flags: ApplicationDraft['situationFlags']) {
  return Array.isArray(flags) && flags.length > 0 && flags.every((flag) => SITUATIONS.some((item) => item.id === flag));
}

function calculateGrant(children: number, displaced: boolean, eligible: boolean): GrantBreakdown {
  const basePence = eligible ? GRANT_POLICY.basePence : 0;
  const childrenPence = eligible && wholeCount(children, 0) ? children * GRANT_POLICY.perChildPence : 0;
  const displacementPence = eligible && displaced ? GRANT_POLICY.displacementPence : 0;
  const subtotal = basePence + childrenPence + displacementPence;
  const amountPence = Math.min(subtotal, GRANT_POLICY.capPence);
  return {
    amountPence, basePence, childrenPence, displacementPence, capPence: GRANT_POLICY.capPence,
    capAdjustmentPence: subtotal - amountPence,
  };
}

export function estimateApplication(draft: Pick<ApplicationDraft, 'childrenDeclared' | 'displacedDeclared' | 'situationFlags'>) {
  return calculateGrant(draft.childrenDeclared, draft.displacedDeclared === true, validSituations(draft.situationFlags));
}

export function calculateVerifiedGrant(facts: VerificationInput) {
  return calculateGrant(facts.childrenVerified, facts.displacedVerified, ['PARTIAL', 'SEVERE'].includes(facts.damageLevel));
}
