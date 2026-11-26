import { calculateVerifiedGrant, estimateApplication, formatGBP, GRANT_POLICY, ServiceError } from './policy.ts';
import { screenClaim, type ClaimSignal } from './claim-screening.ts';
import type { Actor, Application, ApplicationDraft, Approval, AuditEvent, Incident, LedgerEntry, OverlapFlag, Payment, Programme, Receipt, SiteVerification, Wallet } from './types.ts';

export const GUEST_APPLICANT_ID = 'applicant-01';
export const APPLICANT_ID = GUEST_APPLICANT_ID;
export const FIELD_OFFICER_ID = 'field-officer-01';
export const REVIEWER_ID = 'reviewer-01';

export const applicantProfiles = Object.freeze([
  Object.freeze({ id: 'applicant-james', name: 'James May', email: 'james@safeharbor.example' }),
  Object.freeze({ id: 'applicant-daniel', name: 'Daniel Reed', email: 'daniel@safeharbor.example' }),
  Object.freeze({ id: 'applicant-priya', name: 'Priya Shah', email: 'priya@safeharbor.example' }),
]);

export const actors: readonly Actor[] = Object.freeze([
  Object.freeze({ id: APPLICANT_ID, name: 'Guest applicant', role: 'APPLICANT' }),
  ...applicantProfiles.map(({ id, name }) => Object.freeze({ id, name, role: 'APPLICANT' as const })),
  Object.freeze({ id: FIELD_OFFICER_ID, name: 'Field Officer 01', role: 'FIELD_OFFICER' }),
  Object.freeze({ id: REVIEWER_ID, name: 'Reviewer 01', role: 'REVIEWER' }),
]);

export const DEMO_STORAGE_KEY = 'safeharbor.demo.v2';
const EMPTY_DRAFT: ApplicationDraft = {
  addressLine1: '', postcode: '', situationFlags: [], displacedDeclared: null, currentLocation: '',
  adultsDeclared: 1, childrenDeclared: 0, livesAtAddress: null, linkNote: '', fullName: '', email: '',
  notes: '', truthful: false, visitConsent: false, step: 1,
};

export function defaultDraft(actorId: string): ApplicationDraft {
  const profile = applicantProfiles.find(({ id }) => id === actorId);
  return { ...EMPTY_DRAFT, situationFlags: [], fullName: profile?.name ?? '', email: profile?.email ?? '' };
}

export function canonicalApplicantId(id: string) {
  if (id === 'demo-daniel') return 'applicant-daniel';
  if (id === 'demo-priya') return 'applicant-priya';
  return id;
}

export function householdKey(address: string, postcode: string) {
  return `${address}${postcode}`.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export interface StoredApplication extends Application {
  verification: SiteVerification | null;
  approval: Approval | null;
  flag: OverlapFlag | null;
}

export interface Store {
  incidents: Incident[];
  programmes: Programme[];
  wallets: Wallet[];
  applications: StoredApplication[];
  payments: Payment[];
  ledger: LedgerEntry[];
  receipts: Receipt[];
  audit: AuditEvent[];
  drafts: Record<string, ApplicationDraft>;
  nextApplication: number;
  nextPayment: number;
}

const incidents: readonly Incident[] = [
  {
    id: 'INC-W4', name: 'Chiswick, London (W4)', county: 'Greater London', riverOrSource: 'River Thames',
    severityLevel: 2, severityLabel: 'Flood Warning', lat: 51.49, long: -0.26, radiusMeters: 5200,
    postcodePrefix: 'W4', message: 'Flooding is expected near the river. Properties along the riverside are at risk.',
    estHouseholds: 120, estPeople: 300, lastUpdated: '2026-11-25T14:10:00.000Z',
    reliefStatus: 'NOT_OPEN', programmeId: null, applicationCount: 0,
  },
  {
    id: 'INC-GL20', name: 'Tewkesbury, Gloucestershire (GL20)', county: 'Gloucestershire', riverOrSource: 'River Severn',
    severityLevel: 1, severityLabel: 'Severe Flood Warning', lat: 51.99, long: -2.16, radiusMeters: 7400,
    postcodePrefix: 'GL20', message: 'Flooding is affecting homes near the River Severn. Some households have moved to temporary accommodation.',
    estHouseholds: 340, estPeople: 850, lastUpdated: '2026-11-25T13:20:00.000Z',
    reliefStatus: 'OPEN', programmeId: 'PROGRAMME-GL20', applicationCount: 2,
  },
  {
    id: 'INC-YO1', name: 'York, North Yorkshire (YO1)', county: 'North Yorkshire', riverOrSource: 'River Ouse',
    severityLevel: 3, severityLabel: 'Flood Alert', lat: 53.96, long: -1.08, radiusMeters: 4200,
    postcodePrefix: 'YO1', message: 'Flooding is possible in low-lying areas near the River Ouse as water levels rise.',
    estHouseholds: 90, estPeople: 210, lastUpdated: '2026-11-25T12:40:00.000Z',
    reliefStatus: 'NOT_OPEN', programmeId: null, applicationCount: 0,
  },
];

export const PROGRAMME_NAME = 'Emergency Household Support';
const programmeId = 'PROGRAMME-GL20';
const donorWallet = `WALLET-${programmeId}`;
const approvedAt = '2026-11-25T11:45:00.000Z';

export function applicantWalletId(applicantId: string) {
  // Keep the stored wallet IDs for the original profiles and their ledger records.
  if (applicantId === 'applicant-daniel') return 'WALLET-demo-daniel';
  if (applicantId === 'applicant-priya') return 'WALLET-demo-priya';
  return `WALLET-${applicantId}`;
}

function seedStore(): Store {
  const draft: Omit<ApplicationDraft, 'step'> = {
    addressLine1: '14 Mill Lane', postcode: 'GL20 5ZZ', situationFlags: ['WATER_ENTERED'],
    displacedDeclared: false, currentLocation: '', adultsDeclared: 2, childrenDeclared: 1,
    livesAtAddress: true, linkNote: '', fullName: 'Daniel Reed', email: 'daniel@safeharbor.example',
    notes: '', truthful: true, visitConsent: true,
  };
  const facts = { damageLevel: 'PARTIAL', linkConfirmed: 'YES', adultsVerified: 2, childrenVerified: 1, displacedVerified: false, notes: '' } as const;
  const breakdown = calculateVerifiedGrant(facts);
  const verification: SiteVerification = {
    ...facts, id: 'VISIT-APP-1000-1', applicationId: 'APP-1000', verifiedBy: FIELD_OFFICER_ID,
    verifiedAt: '2026-11-25T11:30:00.000Z', verifiedAmountPence: breakdown.amountPence, breakdown,
  };
  const daniel: StoredApplication = {
    ...draft, id: 'APP-1000', reference: 'APP-1000', incidentId: 'INC-GL20', applicantId: 'applicant-daniel',
    householdKey: householdKey(draft.addressLine1, draft.postcode), estimatePence: estimateApplication(draft).amountPence,
    status: 'PAID', reason: null, createdAt: '2026-11-25T10:02:00.000Z', verification, flag: null,
    approval: { approvedBy: REVIEWER_ID, approvedAt, verificationId: verification.id, amountPence: breakdown.amountPence, policyVersion: GRANT_POLICY.version },
  };
  const priya: StoredApplication = {
    ...draft, addressLine1: '14 Mill Lane Flat 2', fullName: 'Priya Shah', email: 'priya@safeharbor.example',
    id: 'APP-1001', reference: 'APP-1001', incidentId: 'INC-GL20', applicantId: 'applicant-priya',
    householdKey: householdKey('14 Mill Lane Flat 2', draft.postcode), estimatePence: estimateApplication(draft).amountPence,
    status: 'FLAGGED', reason: null, createdAt: '2026-11-25T10:08:00.000Z', verification: null, approval: null,
    flag: newClaimFlag([{ application: daniel, signals: ['PROPERTY_ADDRESS'] }]),
  };
  const payment: Payment = {
    id: 'PAY-2000', applicationId: daniel.id, incidentId: daniel.incidentId, householdKey: daniel.householdKey,
    amountPence: breakdown.amountPence, sourceWalletId: donorWallet, destinationWalletId: applicantWalletId(daniel.applicantId),
    issuedBy: REVIEWER_ID, issuedAt: approvedAt,
  };
  const budgetPence = 1_500_000;
  const programme: Programme = {
    id: programmeId, incidentId: 'INC-GL20', name: PROGRAMME_NAME, policyVersion: GRANT_POLICY.version,
    budgetPence, walletId: donorWallet, openedBy: REVIEWER_ID, openedAt: '2026-11-25T09:00:00.000Z',
  };
  const state: Store = {
    incidents: incidents.map((incident) => ({ ...incident })), programmes: [programme],
    wallets: [
      { id: donorWallet, ownerType: 'PROGRAMME', ownerId: programme.id, balancePence: budgetPence - payment.amountPence },
      { id: payment.destinationWalletId, ownerType: 'APPLICANT', ownerId: daniel.applicantId, balancePence: payment.amountPence },
    ],
    applications: [daniel, priya], payments: [payment], ledger: ledgerEntries(payment),
    receipts: [{ paymentId: payment.id, status: 'AWAITING', note: null, recordedAt: null }],
    audit: [], drafts: {}, nextApplication: 1042, nextPayment: 2001,
  };
  addAudit(state, { incidentId: programme.incidentId, actorId: REVIEWER_ID, type: 'RESPONSE_OPENED', description: 'Relief response opened', details: { budgetPence, programmeId }, createdAt: programme.openedAt });
  for (const application of [daniel, priya]) {
    addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId: application.applicantId, type: 'APPLICATION_SUBMITTED', description: 'Application submitted', createdAt: application.createdAt });
    addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId: application.applicantId, type: 'ESTIMATE_CALCULATED', description: `Estimate calculated: ${formatGBP(application.estimatePence)}`, details: { amountPence: application.estimatePence }, createdAt: application.createdAt });
  }
  addAudit(state, { incidentId: priya.incidentId, applicationId: priya.id, actorId: priya.applicantId, type: 'OVERLAP_FLAGGED', description: 'Potential overlap flagged', details: { matchedReference: daniel.reference }, createdAt: priya.createdAt });
  addAudit(state, { incidentId: daniel.incidentId, applicationId: daniel.id, actorId: FIELD_OFFICER_ID, type: 'SITE_VERIFIED', description: 'Site visit completed and verified', details: { verification }, createdAt: verification.verifiedAt });
  addAudit(state, { incidentId: daniel.incidentId, applicationId: daniel.id, actorId: REVIEWER_ID, type: 'APPLICATION_APPROVED', description: `Application approved for ${formatGBP(payment.amountPence)}`, createdAt: approvedAt });
  addAudit(state, { incidentId: daniel.incidentId, applicationId: daniel.id, actorId: REVIEWER_ID, type: 'PAYMENT_ISSUED', description: `${formatGBP(payment.amountPence)} issued as ${payment.id}`, details: { paymentId: payment.id, amountPence: payment.amountPence }, createdAt: approvedAt });
  return state;
}

const signalLabels: Record<ClaimSignal, string> = {
  APPLICANT_NAME: 'applicant name', CONTACT_EMAIL: 'contact email', PROPERTY_ADDRESS: 'property address',
};

export function newClaimFlag(matches: { application: StoredApplication; signals: ClaimSignal[] }[]): OverlapFlag | null {
  const [first] = matches;
  if (!first) return null;
  const signals = [...new Set(matches.flatMap((match) => match.signals))];
  return {
    reason: `Possible overlap: matching ${signals.map((signal) => signalLabels[signal]).join(', ')}. Review the related ${matches.length === 1 ? 'claim' : 'claims'} before approving.`,
    matchedApplicationId: first.application.id, matchedReference: first.application.reference, status: 'UNRESOLVED',
    matches: matches.map(({ application, signals }) => ({ applicationId: application.id, reference: application.reference, incidentId: application.incidentId, signals })),
    decision: null, decisionNote: null, decidedBy: null, decidedAt: null,
  };
}

function screenExistingClaims(state: Store) {
  const paid = new Set(state.payments.map(({ applicationId }) => applicationId));
  const earlier: StoredApplication[] = [];
  for (const application of state.applications) {
    if (!application.flag && !paid.has(application.id) && ['AWAITING_VISIT', 'SITE_VERIFIED', 'APPROVED'].includes(application.status)) {
      const evidence = screenClaim(application, earlier, paid);
      const flag = newClaimFlag(evidence.matches);
      if (flag) {
        application.flag = flag;
        application.status = 'FLAGGED';
        application.approval = null;
        addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId: 'workspace',
          type: 'OVERLAP_FLAGGED', description: 'Potential overlap flagged', details: { matches: flag.matches }, createdAt: application.createdAt });
      }
    }
    earlier.push(application);
  }
}

type AuditInput = Omit<AuditEvent, 'id' | 'actorName' | 'applicationId' | 'createdAt' | 'details'> & Partial<Pick<AuditEvent, 'applicationId' | 'createdAt' | 'details'>>;

export function addAudit(state: Store, entry: AuditInput) {
  const application = state.applications.find(({ id, applicantId }) => id === entry.applicationId && applicantId === entry.actorId);
  const actorName = application?.fullName ?? actors.find(({ id }) => id === entry.actorId)?.name ?? 'SafeHarbor';
  state.audit.push({
    id: `EVENT-${state.audit.length + 1}`, applicationId: null, details: {}, createdAt: new Date().toISOString(),
    ...entry, actorName,
  });
}

export function ledgerEntries(payment: Payment): LedgerEntry[] {
  return [
    { id: `${payment.id}-DR`, paymentId: payment.id, walletId: payment.sourceWalletId, direction: 'DEBIT', amountPence: payment.amountPence },
    { id: `${payment.id}-CR`, paymentId: payment.id, walletId: payment.destinationWalletId, direction: 'CREDIT', amountPence: payment.amountPence },
  ];
}

let memory: string | null = null;

export function readStore(): Store {
  try {
    const value = typeof window === 'undefined' ? memory : window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (!value) return seedStore();
    const state = JSON.parse(value) as Store;
    // Normalise the original seed profile display fields without changing claim, payment or ledger references.
    for (const application of state.applications) {
      application.applicantId = canonicalApplicantId(application.applicantId);
      if (application.id === 'APP-1000' && application.fullName === 'Daniel Reed (demo)') application.fullName = 'Daniel Reed';
      if (application.id === 'APP-1001' && application.fullName === 'Priya Shah (demo)') application.fullName = 'Priya Shah';
    }
    for (const wallet of state.wallets) wallet.ownerId = canonicalApplicantId(wallet.ownerId);
    for (const event of state.audit) {
      const owner = canonicalApplicantId(event.actorId);
      const application = state.applications.find(({ id, applicantId }) => id === event.applicationId && applicantId === owner);
      if (application) event.actorName = application.fullName;
    }
    screenExistingClaims(state);
    return state;
  } catch {
    throw new ServiceError('DEMO_DATA_UNAVAILABLE', 'Could not read your saved workspace data. Check browser storage or reset the workspace.');
  }
}

export function persist(state: Store) {
  try {
    const value = JSON.stringify(state);
    if (typeof window === 'undefined') memory = value;
    else window.localStorage.setItem(DEMO_STORAGE_KEY, value);
  } catch {
    throw new ServiceError('DEMO_DATA_UNAVAILABLE', 'Could not save this change. Check that browser storage is available and try again.');
  }
}

export function resetDemoData() {
  persist(seedStore());
}
