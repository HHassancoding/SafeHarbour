import type { Application } from './types.ts';

export type ClaimSignal = 'APPLICANT_NAME' | 'CONTACT_EMAIL' | 'PROPERTY_ADDRESS';

type ClaimDetails = Pick<Application, 'incidentId' | 'householdKey' | 'addressLine1' | 'postcode' | 'fullName' | 'email'>;
type ScreeningCandidate = ClaimDetails & { id?: string };
type ScreeningRecord = ClaimDetails & Pick<Application, 'id' | 'reference' | 'status'>;

export function normalizeClaimName(value: string) {
  return value.trim()
    .replace(/\s+\(demo\)$/iu, '')
    .normalize('NFKD')
    .toLocaleLowerCase('en-GB')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/[^\p{L}\p{M}\p{N}\u200c\u200d]/gu, '');
}

export function normalizeClaimEmail(value: string) {
  return value.trim().toLowerCase();
}

export function normalizeClaimPostcode(value: string) {
  return value.normalize('NFKC').replace(/\s/gu, '').toUpperCase();
}

function propertyNumber(address: string) {
  const streetAddress = address.normalize('NFKC').trim().toLowerCase()
    .replace(/^(?:flat|unit|apartment)\s+[\p{L}\p{N}/-]+(?:\s*,\s*|\s+)/u, '');
  const match = streetAddress.match(/^(?:no\.?\s+)?(\d+)([a-z]?)\b/);
  return match ? `${match[1].replace(/^0+(?=\d)/, '')}${match[2]}` : null;
}

export function screenClaim<T extends ScreeningRecord>(
  candidate: ScreeningCandidate,
  records: readonly T[],
  paidApplicationIds?: ReadonlySet<string>,
) {
  const hasPayment = (record: T) => paidApplicationIds?.has(record.id)
    || record.status === 'PAID' || record.status === 'RECEIPT_CONFIRMED';
  const compareRecords = (first: T, second: T) => Number(hasPayment(second)) - Number(hasPayment(first))
    || first.reference.localeCompare(second.reference, 'en-GB', { numeric: true });
  const active = records.filter((record) => record.id !== candidate.id && (record.status !== 'REJECTED' || hasPayment(record)));
  const duplicate = active.filter((record) => record.incidentId === candidate.incidentId && record.householdKey === candidate.householdKey)
    .sort(compareRecords)[0];
  if (duplicate) return { duplicate, matches: [] as { application: T; signals: ClaimSignal[] }[] };

  const name = normalizeClaimName(candidate.fullName);
  const email = normalizeClaimEmail(candidate.email);
  const postcode = normalizeClaimPostcode(candidate.postcode);
  const number = propertyNumber(candidate.addressLine1);
  const matches: { application: T; signals: ClaimSignal[] }[] = [];

  for (const application of active) {
    const signals: ClaimSignal[] = [];
    if (name && name === normalizeClaimName(application.fullName)) signals.push('APPLICANT_NAME');
    if (email && email === normalizeClaimEmail(application.email)) signals.push('CONTACT_EMAIL');
    if (number && postcode && application.householdKey !== candidate.householdKey
      && postcode === normalizeClaimPostcode(application.postcode) && number === propertyNumber(application.addressLine1)) {
      signals.push('PROPERTY_ADDRESS');
    }
    if (signals.length) matches.push({ application, signals });
  }

  matches.sort((first, second) => second.signals.length - first.signals.length || compareRecords(first.application, second.application));
  return { duplicate, matches };
}
