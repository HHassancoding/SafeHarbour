import { useEffect, useState } from 'react';

export const actors = [
  { id: 'field-01', name: 'Field Staff 01', role: 'field', initials: 'FS' },
  { id: 'approver-01', name: 'Approver 01', role: 'approver', initials: 'AP' },
  { id: 'recipient-h104', name: 'Recipient H-104', role: 'recipient', initials: 'RH' },
] as const;

export type Actor = typeof actors[number];
export type AssessmentStatus = 'DRAFT' | 'EXTRACTED' | 'VERIFIED' | 'NEEDS_CLARIFICATION';
export type AwardStatus = 'PROPOSED' | 'ON_HOLD' | 'APPROVED' | 'INVALIDATED' | 'PAID';
export type ReceiptStatus = 'AWAITING_CONFIRMATION' | 'CONFIRMED';

export interface Incident {
  id: string;
  name: string;
  locationLabel: string;
  description: string;
  sourceLabel: string;
  programmeId: string;
  programmeName: string;
  policyVersion: string;
  active: boolean;
}

export interface Totals {
  initialFundingPence: number;
  approvedPence: number;
  issuedPence: number;
  confirmedPence: number;
  remainingPence: number;
}

export interface CaseSummary {
  id: string;
  householdReference: string;
  addressReference: string;
  assessmentStatus: AssessmentStatus;
  clarificationNote: string | null;
  reviewHold: boolean;
  linkedDuplicate: boolean;
  awardPence: number | null;
  awardStatus: AwardStatus | null;
  paymentReference: string | null;
  receiptStatus: ReceiptStatus | null;
}

export interface Dashboard {
  incident: Incident;
  totals: Totals;
  cases: CaseSummary[];
  recentEvents: AuditEvent[];
  casesNeedingReview: number;
}

export interface Fields {
  adults: number | null;
  dependentChildren: number | null;
  floodImpact: boolean | null;
  displaced: boolean | null;
  propertyConnection: boolean | null;
  previousAssistance: boolean | null;
  reportedNeeds: string | null;
}

export type ExtractedFields = { [K in keyof Fields]: { value: Fields[K]; evidence: string | null } };
export type ExtractionMode = 'offline' | 'sample';

export interface Assessment {
  version: number;
  sourceNotes: string;
  extractedFields: ExtractedFields | null;
  extractionMode: ExtractionMode | null;
  reviewedFields: Fields;
  verifiedBy: Actor['id'] | null;
  verifierName: string | null;
  verifiedAt: string | null;
}

export interface Breakdown {
  totalPence: number;
  items: { key: string; label: string; amountPence: number }[];
}

export interface Check {
  id: string;
  label: string;
  status: 'passed' | 'missing' | 'failed' | 'held';
  detail: string;
}

export type Decision = 'DISTINCT_HOUSEHOLDS' | 'LINKED_DUPLICATE' | 'MORE_INFORMATION';
export const decisionLabels: Record<Decision, string> = {
  DISTINCT_HOUSEHOLDS: 'Distinct households',
  LINKED_DUPLICATE: 'Duplicate case · link to original',
  MORE_INFORMATION: 'More information required',
};

export interface ReviewFlag {
  id: number;
  matchedCaseReference: string;
  field: string;
  value: string;
  reason: string;
  status: 'OPEN' | 'RESOLVED';
  decision: Decision | null;
  decisionNote: string | null;
  reviewerName: string | null;
  decidedAt: string | null;
}

export interface Payment {
  id: string;
  amountPence: number;
  issuedAt: string;
  receiptStatus: ReceiptStatus;
  confirmedAt: string | null;
}

export interface CaseDetail {
  id: string;
  householdReference: string;
  addressReference: string;
  incidentId: string;
  programmeId: string;
  programmeName: string;
  assessmentStatus: AssessmentStatus;
  clarificationNote: string | null;
  sampleNotes: string | null;
  hasDemoRecipient: boolean;
  assessment: Assessment;
  flags: ReviewFlag[];
  evaluation: {
    policyVersion: string;
    checks: Check[];
    eligible: boolean;
    recommendation: Breakdown | null;
    exceptionalReview: boolean;
  };
  award: {
    id: string;
    status: AwardStatus;
    amountPence: number;
    breakdown: Breakdown;
    assessmentVersion: number;
    policyVersion: string;
    approverName: string | null;
    approvedAt: string | null;
    approvalSnapshot: { assessment: { version: number }; policy: { version: string } } | null;
  } | null;
  payment: Payment | null;
}

export interface AuditEvent {
  id: number;
  caseReference: string;
  type: string;
  details: { [key: string]: unknown };
  actorName: string;
  createdAt: string;
}

export interface Wallet {
  householdReference: string;
  balancePence: number;
  currency: 'GBP';
  awards: {
    awardReference: string;
    amountPence: number;
    breakdown: Breakdown;
    status: 'APPROVED' | 'PAID';
    programmeName: string;
    paymentReference: string | null;
    issuedAt: string | null;
    receiptStatus: ReceiptStatus | null;
    confirmedAt: string | null;
  }[];
}

export class ApiError extends Error {
  code: string;
  caseReference: string | null;

  constructor(code: string, message: string, caseReference: string | null = null) {
    super(message);
    this.code = code;
    this.caseReference = caseReference;
  }
}

export async function api<T>(actor: Actor, path: string, options: { method?: string; body?: object; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-Demo-Actor': actor.id, Accept: 'application/json' };
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api${path}`, {
    method: options.method,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    headers,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(error.code ?? 'REQUEST_FAILED', error.message ?? 'The workspace could not complete this action. Try again.', error.caseReference);
  }
  return response.json();
}

export const errorMessage = (error: unknown) => error instanceof ApiError
  ? error.message
  : 'Could not connect to ReliefFlow. Check that the workspace is running and try again.';

type LoadState<T> = { status: 'loading' } | { status: 'loaded'; data: T } | { status: 'error'; message: string };

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    load(controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ status: 'loaded', data });
    }).catch((error) => {
      if (!controller.signal.aborted) setState({ status: 'error', message: errorMessage(error) });
    });
    return () => controller.abort();
  }, [load, revision]);

  return {
    state,
    reload: () => setRevision((current) => current + 1),
    replace: (data: T) => setState({ status: 'loaded', data }),
  };
}

export function gbp(pence: number) {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: pence % 100 ? 2 : 0 }).format(pence / 100);
}

export function dateTime(iso: string) {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }).format(new Date(iso));
}
