import type { ClaimSignal } from './claim-screening.ts';

export type Role = 'APPLICANT' | 'FIELD_OFFICER' | 'REVIEWER';

export interface Actor {
  id: string;
  name: string;
  role: Role;
}

export type SeverityLevel = 1 | 2 | 3;
export type ReliefStatus = 'NOT_OPEN' | 'OPEN' | 'CLOSED';

export interface Incident {
  id: string;
  name: string;
  county: string;
  riverOrSource: string;
  severityLevel: SeverityLevel;
  severityLabel: 'Severe Flood Warning' | 'Flood Warning' | 'Flood Alert';
  lat: number;
  long: number;
  radiusMeters: number;
  postcodePrefix: string;
  message: string;
  estHouseholds: number;
  estPeople: number;
  lastUpdated: string;
  reliefStatus: ReliefStatus;
  programmeId: string | null;
  applicationCount: number;
}

export interface Programme {
  id: string;
  incidentId: string;
  name: string;
  policyVersion: string;
  budgetPence: number;
  walletId: string;
  openedBy: string;
  openedAt: string;
}

export interface Wallet {
  id: string;
  ownerType: 'PROGRAMME' | 'APPLICANT';
  ownerId: string;
  balancePence: number;
}

export type SituationFlag = 'WATER_ENTERED' | 'LEFT_HOME' | 'ESSENTIALS_DAMAGED' | 'UNSAFE_HOME';

export interface ApplicationDraft {
  addressLine1: string;
  postcode: string;
  situationFlags: SituationFlag[];
  displacedDeclared: boolean | null;
  currentLocation: string;
  adultsDeclared: number;
  childrenDeclared: number;
  livesAtAddress: boolean | null;
  linkNote: string;
  fullName: string;
  email: string;
  notes: string;
  truthful: boolean;
  visitConsent: boolean;
  step?: number;
}

export interface GrantBreakdown {
  amountPence: number;
  basePence: number;
  childrenPence: number;
  displacementPence: number;
  capPence: number;
  capAdjustmentPence: number;
}

export type ApplicationStatus = 'AWAITING_VISIT' | 'SITE_VERIFIED' | 'APPROVED' | 'PAID' | 'RECEIPT_CONFIRMED' | 'FLAGGED' | 'NEEDS_INFO' | 'NOT_VERIFIED' | 'REJECTED';

export interface Application extends Omit<ApplicationDraft, 'step'> {
  id: string;
  reference: string;
  incidentId: string;
  applicantId: string;
  householdKey: string;
  estimatePence: number;
  status: ApplicationStatus;
  reason: string | null;
  createdAt: string;
}

export interface VerificationInput {
  damageLevel: 'NONE' | 'PARTIAL' | 'SEVERE';
  linkConfirmed: 'YES' | 'NO' | 'UNABLE';
  adultsVerified: number;
  childrenVerified: number;
  displacedVerified: boolean;
  notes: string;
}

export interface SiteVerification extends VerificationInput {
  id: string;
  applicationId: string;
  verifiedBy: string;
  verifiedAmountPence: number;
  verifiedAt: string;
  breakdown: GrantBreakdown;
}

export interface Approval {
  approvedBy: string;
  approvedAt: string;
  verificationId: string;
  amountPence: number;
  policyVersion: string;
}

export interface Payment {
  id: string;
  applicationId: string;
  incidentId: string;
  householdKey: string;
  amountPence: number;
  sourceWalletId: string;
  destinationWalletId: string;
  issuedBy: string;
  issuedAt: string;
}

export interface LedgerEntry {
  id: string;
  paymentId: string;
  walletId: string;
  direction: 'DEBIT' | 'CREDIT';
  amountPence: number;
}

export type ReceiptStatus = 'AWAITING' | 'CONFIRMED' | 'PROBLEM_REPORTED';

export interface Receipt {
  paymentId: string;
  status: ReceiptStatus;
  note: string | null;
  recordedAt: string | null;
}

export type FlagDecision = 'DISTINCT_HOUSEHOLDS' | 'LINKED_DUPLICATE' | 'MORE_INFORMATION';

export interface OverlapMatch {
  applicationId: string;
  reference: string;
  incidentId: string;
  signals: ClaimSignal[];
}

export interface OverlapFlag {
  reason: string;
  matchedApplicationId: string;
  matchedReference: string;
  matches?: OverlapMatch[];
  status: 'UNRESOLVED' | 'DISTINCT' | 'DUPLICATE';
  decision: FlagDecision | null;
  decisionNote: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface ApplicationView extends Application {
  estimate: GrantBreakdown;
  verification: SiteVerification | null;
  approval: Approval | null;
  payment: Payment | null;
  receipt: Receipt | null;
  walletBalancePence: number;
  flag: OverlapFlag | null;
  latestMessage: string | null;
}

export interface AuditEvent {
  id: string;
  incidentId: string;
  applicationId: string | null;
  actorId: string;
  actorName: string;
  type: string;
  description: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ReviewCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface PaymentResult {
  application: ApplicationView;
  payment: Payment;
  alreadyIssued: boolean;
  programmeBeforePence: number;
  programmeAfterPence: number;
  walletBeforePence: number;
  walletAfterPence: number;
}

export interface Dashboard {
  incident: Incident;
  programme: Programme | null;
  budgetPence: number;
  remainingPence: number;
  applicationCount: number;
  awaitingVisitCount: number;
  siteVerifiedCount: number;
  flaggedCount: number;
  approvedPaidCount: number;
  approvedPaidPence: number;
  issuedPence: number;
  confirmedCount: number;
  confirmedPence: number;
  applications: ApplicationView[];
}
