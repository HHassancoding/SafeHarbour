import {
  budgetPenceFromPounds, calculateVerifiedGrant, canOpenResponse, estimateApplication, formatGBP,
  GRANT_POLICY, INELIGIBLE_INCIDENT_MESSAGE, ServiceError, validSituations, wholeCount,
} from './policy.ts';
import {
  actors, addAudit, applicantProfiles, applicantWalletId, defaultDraft, householdKey, ledgerEntries, newClaimFlag, persist,
  PROGRAMME_NAME, readStore, type Store, type StoredApplication,
} from './store.ts';
import type {
  ApplicationDraft, ApplicationView, Dashboard, FlagDecision, Incident, Payment, PaymentResult,
  Programme, ReceiptStatus, ReviewCheck, Role, VerificationInput,
} from './types.ts';
import { normalizeClaimEmail, normalizeClaimName, normalizeClaimPostcode, screenClaim } from './claim-screening.ts';

export type * from './types.ts';
export type { ClaimSignal } from './claim-screening.ts';
export { actors, applicantProfiles, APPLICANT_ID, GUEST_APPLICANT_ID, FIELD_OFFICER_ID, REVIEWER_ID, PROGRAMME_NAME, resetDemoData } from './store.ts';
export {
  budgetPenceFromPounds, calculateVerifiedGrant, canOpenResponse, estimateApplication, formatGBP, GRANT_POLICY,
  INELIGIBLE_INCIDENT_MESSAGE, OPENABLE_SEVERITY_LEVELS, ServiceError, SITUATIONS,
} from './policy.ts';

function requireRole(actorId: string, ...roles: Role[]) {
  const actor = actors.find((candidate) => candidate.id === actorId);
  if (!actor || !roles.includes(actor.role)) {
    throw new ServiceError('ROLE_NOT_ALLOWED', 'Switch to the role allowed to complete this action.');
  }
  return actor;
}

function incidentIn(state: Store, incidentId: string) {
  const incident = state.incidents.find(({ id }) => incidentId === id);
  if (!incident) throw new ServiceError('INCIDENT_NOT_FOUND', 'This flood incident could not be found.');
  return incident;
}

function incidentView(state: Store, incident: Incident): Incident {
  return { ...incident, applicationCount: state.applications.filter(({ incidentId }) => incidentId === incident.id).length };
}

function programmeFor(state: Store, incident: Incident) {
  return state.programmes.find(({ id }) => id === incident.programmeId) ?? null;
}

function programmeWallet(state: Store, programme: Programme) {
  const wallet = state.wallets.find(({ id }) => id === programme.walletId);
  if (!wallet) throw new ServiceError('DEMO_DATA_UNAVAILABLE', 'The programme wallet could not be found.');
  return wallet;
}

function applicationIn(state: Store, applicationId: string) {
  const normalized = applicationId.trim().toUpperCase();
  const application = state.applications.find(({ id, reference }) => id === normalized || reference === normalized);
  if (!application) throw new ServiceError('APPLICATION_NOT_FOUND', 'This application could not be found.');
  return application;
}

function linkedPayment(state: Store, application: StoredApplication) {
  return state.payments.find((payment) => payment.applicationId === application.id
    || (payment.incidentId === application.incidentId && payment.householdKey === application.householdKey));
}

const comparableText = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-GB');

function walletOwnerFor(application: StoredApplication) {
  const profile = applicantProfiles.find(({ id }) => id === application.applicantId);
  const matchesProfile = profile && normalizeClaimName(application.fullName) === normalizeClaimName(profile.name)
    && normalizeClaimEmail(application.email) === normalizeClaimEmail(profile.email);
  return matchesProfile ? profile.id : `claim-${application.id}`;
}

function walletBalanceFor(state: Store, application: StoredApplication, payment: Payment | null) {
  const walletId = applicantWalletId(walletOwnerFor(application));
  // Earlier guest payments were credited to one shared wallet. Show the claim's credit without rewriting its ledger.
  if (payment && payment.destinationWalletId !== walletId) return payment.amountPence;
  return state.wallets.find(({ id }) => id === walletId)?.balancePence ?? 0;
}

const statusMessages: Record<StoredApplication['status'], string> = {
  AWAITING_VISIT: 'A field officer will visit to confirm your details.',
  SITE_VERIFIED: 'Your site visit is complete. A reviewer will check your application.',
  APPROVED: 'Your support has been approved. Your payment is being prepared.',
  PAID: 'Your simulated payment has been issued.',
  RECEIPT_CONFIRMED: 'Your receipt has been recorded.',
  FLAGGED: 'The charity is checking a possible overlap with another application.',
  NEEDS_INFO: 'The charity needs more information about your application.',
  NOT_VERIFIED: 'The field officer could not verify your application.',
  REJECTED: 'The charity has closed this application.',
};

function applicationView(state: Store, application: StoredApplication): ApplicationView {
  const payment = state.payments.find(({ applicationId }) => applicationId === application.id) ?? null;
  const receipt = payment ? state.receipts.find(({ paymentId }) => payment.id === paymentId) ?? null : null;
  return {
    ...application, estimate: estimateApplication(application), payment, receipt,
    walletBalancePence: walletBalanceFor(state, application, payment),
    latestMessage: receipt?.status === 'PROBLEM_REPORTED'
      ? 'The charity has received your payment problem and will review it.'
      : statusMessages[application.status],
  };
}

export function listIncidents() {
  const state = readStore();
  return state.incidents.map((incident) => incidentView(state, incident));
}

export function getIncident(incidentId: string) {
  const state = readStore();
  return incidentView(state, incidentIn(state, incidentId));
}

export function openReliefResponse(incidentId: string, actorId: string, budgetPence: number, approved = true) {
  const actor = requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const incident = incidentIn(state, incidentId);
  if (incident.reliefStatus === 'OPEN') throw new ServiceError('RESPONSE_ALREADY_OPEN', 'Applications are already open for this area.');
  if (incident.reliefStatus === 'CLOSED') throw new ServiceError('RESPONSE_CLOSED', 'Applications for this response are closed.');
  if (!canOpenResponse(incident)) throw new ServiceError('INCIDENT_NOT_ELIGIBLE', INELIGIBLE_INCIDENT_MESSAGE);
  if (!approved) throw new ServiceError('RESPONSE_CONFIRMATION_REQUIRED', 'Confirm that this response is approved to open.');
  budgetPenceFromPounds(budgetPence / 100);
  const id = `PROGRAMME-${incident.postcodePrefix}`;
  const openedAt = new Date().toISOString();
  const programme: Programme = {
    id, incidentId, name: PROGRAMME_NAME, budgetPence, policyVersion: GRANT_POLICY.version,
    walletId: `WALLET-${id}`, openedBy: actor.id, openedAt,
  };
  state.programmes.push(programme);
  state.wallets.push({ id: programme.walletId, ownerType: 'PROGRAMME', ownerId: id, balancePence: budgetPence });
  incident.reliefStatus = 'OPEN';
  incident.programmeId = id;
  addAudit(state, { incidentId, actorId, type: 'RESPONSE_OPENED', description: `Relief response opened with a ${formatGBP(budgetPence)} budget`, details: { budgetPence, programmeId: id }, createdAt: openedAt });
  persist(state);
  return incidentView(state, incident);
}

export function closeApplications(incidentId: string, actorId: string) {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const incident = incidentIn(state, incidentId);
  if (incident.reliefStatus === 'CLOSED') return incidentView(state, incident);
  if (incident.reliefStatus !== 'OPEN') throw new ServiceError('RESPONSE_NOT_OPEN', 'Open relief for this area before closing its applications.');
  incident.reliefStatus = 'CLOSED';
  addAudit(state, { incidentId, actorId, type: 'APPLICATIONS_CLOSED', description: 'Closed applications for this response' });
  persist(state);
  return incidentView(state, incident);
}

const usableText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const normalizedPostcode = normalizeClaimPostcode;
const fullPostcode = (value: string) => value.length >= 5 && value.length <= 7;
const withinArea = (value: string, incident: Incident) => normalizedPostcode(value).slice(0, -3) === incident.postcodePrefix;
const formattedPostcode = (value: string) => `${value.slice(0, -3)} ${value.slice(-3)}`;

function validEmail(value: string) {
  return usableText(value, 160) && /^[a-z\d!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z\d!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(value.trim());
}

function validateStep(incident: Incident, draft: ApplicationDraft, step: number): Record<string, string> {
  const errors: Record<string, string> = {};
  if (step === 1) {
    if (!usableText(draft.addressLine1, 160)) errors.addressLine1 = 'Enter the first line of your address.';
    if (!fullPostcode(normalizedPostcode(draft.postcode))) errors.postcode = `Enter a full postcode, for example ${incident.postcodePrefix} 0ZZ.`;
    else if (!withinArea(draft.postcode, incident)) errors.postcode = 'This address is outside the area we’re currently supporting.';
  }
  if (step === 2) {
    if (!validSituations(draft.situationFlags)) errors.situationFlags = 'Select at least one option that describes what happened.';
    if (typeof draft.displacedDeclared !== 'boolean') errors.displacedDeclared = 'Tell us whether you are currently displaced.';
    if (draft.displacedDeclared && !usableText(draft.currentLocation, 160)) errors.currentLocation = 'Enter where you are staying now.';
  }
  if (step === 3) {
    if (!wholeCount(draft.adultsDeclared, 1)) errors.adultsDeclared = 'Enter a whole number from 1 to 10.';
    if (!wholeCount(draft.childrenDeclared, 0)) errors.childrenDeclared = 'Enter a whole number from 0 to 10.';
  }
  if (step === 4) {
    if (typeof draft.livesAtAddress !== 'boolean') errors.livesAtAddress = 'Select whether you normally live at this address.';
    if (draft.livesAtAddress === false && !usableText(draft.linkNote, 500)) errors.linkNote = 'Explain your link to this address in 500 characters or fewer.';
  }
  if (step === 5) {
    if (!usableText(draft.fullName, 100)) errors.fullName = 'Enter your name using 100 characters or fewer.';
    if (!validEmail(draft.email)) errors.email = 'Enter a valid email, for example name@example.com.';
    if (draft.notes.trim().length > 500) errors.notes = 'Keep notes to 500 characters or fewer.';
    if (draft.truthful !== true) errors.truthful = 'Confirm that the information is true to the best of your knowledge.';
    if (draft.visitConsent !== true) errors.visitConsent = 'Confirm that you understand a field officer may visit.';
  }
  return errors;
}

function validateApplication(incident: Incident, draft: ApplicationDraft): Record<string, string> {
  return Object.assign({}, ...[1, 2, 3, 4, 5].map((step) => validateStep(incident, draft, step)));
}

export function validateDraftStep(incidentId: string, draft: ApplicationDraft, step: number) {
  const incident = getIncident(incidentId);
  return step === 6 ? validateApplication(incident, draft) : validateStep(incident, draft, step);
}

const draftKey = (incidentId: string, actorId: string) => `${incidentId}:${actorId}`;

export function getDraft(incidentId: string, actorId: string) {
  requireRole(actorId, 'APPLICANT');
  const state = readStore();
  incidentIn(state, incidentId);
  return state.drafts[draftKey(incidentId, actorId)] ?? defaultDraft(actorId);
}

export function saveDraft(incidentId: string, actorId: string, draft: ApplicationDraft) {
  requireRole(actorId, 'APPLICANT');
  const state = readStore();
  const incident = incidentIn(state, incidentId);
  if (incident.reliefStatus !== 'OPEN') throw new ServiceError('APPLICATIONS_NOT_OPEN', 'Support is not open for this area yet.');
  state.drafts[draftKey(incidentId, actorId)] = { ...draft };
  persist(state);
}

function screenAgainstWorkspace(state: Store, facts: Parameters<typeof screenClaim<StoredApplication>>[0]) {
  return screenClaim(facts, state.applications, new Set(state.payments.map(({ applicationId }) => applicationId)));
}

export function submitApplication(incidentId: string, actorId: string, draft: ApplicationDraft) {
  requireRole(actorId, 'APPLICANT');
  const state = readStore();
  const incident = incidentIn(state, incidentId);
  if (incident.reliefStatus !== 'OPEN') throw new ServiceError('APPLICATIONS_NOT_OPEN', 'Support is not open for this area yet.');
  const errors = validateApplication(incident, draft);
  if (Object.keys(errors).length) throw new ServiceError('APPLICATION_INVALID', Object.values(errors)[0], { fields: errors });
  const addressLine1 = draft.addressLine1.trim();
  const postcode = formattedPostcode(normalizedPostcode(draft.postcode));
  const key = householdKey(addressLine1, postcode);
  const { duplicate, matches } = screenAgainstWorkspace(state, {
    incidentId, addressLine1, postcode, householdKey: key, fullName: draft.fullName, email: draft.email,
  });
  if (duplicate) throw new ServiceError('DUPLICATE_APPLICATION', `This household already has an application for this incident. Existing reference: ${duplicate.reference}.`, { reference: duplicate.reference });

  const flag = newClaimFlag(matches);
  const id = `APP-${state.nextApplication++}`;
  const application: StoredApplication = {
    id, reference: id, incidentId, applicantId: actorId, householdKey: key, addressLine1, postcode,
    situationFlags: [...new Set(draft.situationFlags)], displacedDeclared: draft.displacedDeclared,
    currentLocation: draft.displacedDeclared ? draft.currentLocation.trim() : '', adultsDeclared: draft.adultsDeclared,
    childrenDeclared: draft.childrenDeclared, livesAtAddress: draft.livesAtAddress,
    linkNote: draft.livesAtAddress === false ? draft.linkNote.trim() : '', fullName: draft.fullName.trim(),
    email: draft.email.trim(), notes: draft.notes.trim(), truthful: true, visitConsent: true,
    estimatePence: estimateApplication(draft).amountPence, status: flag ? 'FLAGGED' : 'AWAITING_VISIT',
    createdAt: new Date().toISOString(), flag, verification: null, approval: null, reason: null,
  };
  state.applications.push(application);
  delete state.drafts[draftKey(incidentId, actorId)];
  const context = { incidentId, applicationId: id, actorId, createdAt: application.createdAt };
  addAudit(state, { ...context, type: 'APPLICATION_SUBMITTED', description: 'Application submitted', details: { reference: id } });
  addAudit(state, { ...context, type: 'ESTIMATE_CALCULATED', description: `Estimate calculated: ${formatGBP(application.estimatePence)}`, details: { amountPence: application.estimatePence, policyVersion: GRANT_POLICY.version } });
  if (flag) addAudit(state, { ...context, type: 'OVERLAP_FLAGGED', description: 'Potential overlap flagged', details: { matchedReference: flag.matchedReference, matches: flag.matches, reason: flag.reason } });
  persist(state);
  return applicationView(state, application);
}

const surnameOf = (value: string) => comparableText(value.replace(/\s*\(demo\)$/i, '')).split(/\s+/).at(-1);
const surnameMatches = (application: StoredApplication, surname: string | undefined) => Boolean(surname?.trim() && surnameOf(application.fullName) === comparableText(surname));

export function trackApplication(reference: string, surname: string, actorId: string) {
  requireRole(actorId, 'APPLICANT');
  const state = readStore();
  const target = reference.trim().toUpperCase();
  const application = state.applications.find((entry) => entry.reference === target && entry.applicantId === actorId && surnameMatches(entry, surname));
  if (!application) throw new ServiceError('APPLICATION_NOT_FOUND', 'We could not find an application with that reference and surname. Check both and try again.');
  return applicationView(state, application);
}

export function getApplication(applicationId: string, actorId: string, surname?: string) {
  const actor = requireRole(actorId, 'APPLICANT', 'FIELD_OFFICER', 'REVIEWER');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  if (actor.role === 'APPLICANT' && (application.applicantId !== actorId || (walletOwnerFor(application) !== actorId && !surnameMatches(application, surname)))) {
    throw new ServiceError('APPLICATION_NOT_FOUND', 'This application could not be found.');
  }
  return applicationView(state, application);
}

export function listApplications(actorId: string, incidentId?: string) {
  const actor = requireRole(actorId, 'FIELD_OFFICER', 'REVIEWER');
  const state = readStore();
  return state.applications
    .filter((entry) => (!incidentId || entry.incidentId === incidentId) && (actor.role !== 'FIELD_OFFICER' || entry.status === 'AWAITING_VISIT'))
    .sort((first, second) => first.createdAt.localeCompare(second.createdAt))
    .map((application) => applicationView(state, application));
}

const hasDamage = (facts: VerificationInput | null) => facts?.damageLevel === 'PARTIAL' || facts?.damageLevel === 'SEVERE';
const isPaid = (application: StoredApplication) => application.status === 'PAID' || application.status === 'RECEIPT_CONFIRMED';

function noteFor(value: string, message: string) {
  if (!usableText(value, 500)) throw new ServiceError('NOTE_REQUIRED', message);
  return value.trim();
}

export function verifyApplication(applicationId: string, actorId: string, facts: VerificationInput, decision: 'SITE_VERIFIED' | 'NOT_VERIFIED' | 'NEEDS_INFO') {
  requireRole(actorId, 'FIELD_OFFICER');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  if (isPaid(application) || application.status === 'REJECTED') throw new ServiceError('APPLICATION_READ_ONLY', 'This application is read-only.');
  if (!['SITE_VERIFIED', 'NOT_VERIFIED', 'NEEDS_INFO'].includes(decision)) throw new ServiceError('INVALID_DECISION', 'Choose a site visit outcome.');
  const cleanFacts: VerificationInput = {
    damageLevel: facts.damageLevel, linkConfirmed: facts.linkConfirmed, adultsVerified: facts.adultsVerified,
    childrenVerified: facts.childrenVerified, displacedVerified: facts.displacedVerified, notes: facts.notes.trim(),
  };
  if (!['NONE', 'PARTIAL', 'SEVERE'].includes(cleanFacts.damageLevel) || !['YES', 'NO', 'UNABLE'].includes(cleanFacts.linkConfirmed)
    || !wholeCount(cleanFacts.adultsVerified, 1) || !wholeCount(cleanFacts.childrenVerified, 0) || typeof cleanFacts.displacedVerified !== 'boolean') {
    throw new ServiceError('VERIFICATION_INVALID', 'Complete the damage, address link, household counts and displacement checks.');
  }
  if (cleanFacts.notes.length > 500) throw new ServiceError('VERIFICATION_INVALID', 'Keep field notes to 500 characters or fewer.');
  if (decision === 'SITE_VERIFIED' && (!hasDamage(cleanFacts) || cleanFacts.linkConfirmed !== 'YES')) {
    throw new ServiceError('VERIFICATION_INELIGIBLE', 'Confirm partial or severe damage and the applicant’s link to the address before marking the visit verified.');
  }
  if (decision !== 'SITE_VERIFIED') noteFor(cleanFacts.notes, 'Add a note explaining the outcome in 500 characters or fewer.');

  const verifiedAt = new Date().toISOString();
  const context = { incidentId: application.incidentId, applicationId: application.id, actorId, createdAt: verifiedAt };
  if (application.approval) {
    addAudit(state, { ...context, type: 'APPROVAL_INVALIDATED', description: 'Prior approval invalidated because site findings changed', details: { approval: application.approval } });
    application.approval = null;
  }
  const breakdown = calculateVerifiedGrant(cleanFacts);
  application.verification = decision === 'SITE_VERIFIED' ? {
    ...cleanFacts, id: `VISIT-${application.id}-${state.audit.length + 1}`, applicationId: application.id,
    verifiedBy: actorId, verifiedAt, verifiedAmountPence: breakdown.amountPence, breakdown,
  } : null;
  application.status = decision === 'SITE_VERIFIED' && application.flag?.status === 'UNRESOLVED' ? 'FLAGGED' : decision;
  application.reason = decision === 'SITE_VERIFIED' ? null : cleanFacts.notes;
  const descriptions = {
    SITE_VERIFIED: `Site visit completed. Verified amount ${formatGBP(breakdown.amountPence)}`,
    NOT_VERIFIED: 'Site visit could not verify the application',
    NEEDS_INFO: 'Field officer requested more information',
  };
  addAudit(state, { ...context, type: decision, description: descriptions[decision], details: { facts: cleanFacts, verification: application.verification, reason: application.reason } });
  persist(state);
  return applicationView(state, application);
}

function factsMatchPolicy(application: StoredApplication) {
  return Boolean(application.verification && hasDamage(application.verification)
    && wholeCount(application.verification.adultsVerified, 1) && wholeCount(application.verification.childrenVerified, 0)
    && typeof application.verification.displacedVerified === 'boolean');
}

function checksFor(state: Store, application: StoredApplication): ReviewCheck[] {
  const incident = incidentIn(state, application.incidentId);
  const programme = programmeFor(state, incident);
  const verified = application.verification;
  const amountPence = verified ? calculateVerifiedGrant(verified).amountPence : 0;
  const { duplicate: duplicateClaim } = screenAgainstWorkspace(state, application);
  const priorPayment = linkedPayment(state, application);
  const flagClear = !application.flag || application.flag.status === 'DISTINCT';
  const fundsAvailable = !!programme && (priorPayment?.applicationId === application.id || programmeWallet(state, programme).balancePence >= amountPence);
  const check = (id: string, label: string, passed: boolean, yes: string, no: string): ReviewCheck => ({ id, label, passed, detail: passed ? yes : no });
  return [
    check('response', 'Incident has an eligible relief response', !!programme, 'A programme was opened for this incident.', 'There is no relief programme for this incident.'),
    check('address', 'Address is in the incident area', withinArea(application.postcode, incident), `Postcode matches ${incident.postcodePrefix}.`, 'Address falls outside the support area.'),
    check('verification', 'Field officer verified the damage', factsMatchPolicy(application), 'A field officer confirmed flood damage on site.', 'The application needs a verified site visit.'),
    check('address-link', 'Applicant’s link to the address confirmed', verified?.linkConfirmed === 'YES', 'The applicant’s link was confirmed on site.', 'The field officer must confirm the address link.'),
    check('duplicate', 'Household and applicant overlap check', !duplicateClaim && flagClear && (!priorPayment || priorPayment.applicationId === application.id),
      'No active household duplicate or unresolved overlap.', 'Review the overlap or linked claim before approving.'),
    check('details', 'Application details complete', !Object.keys(validateApplication(incident, application)).length, 'All required information is recorded.', 'The application needs more information.'),
    check('policy-cap', 'Within the programme maximum', !!verified && amountPence > 0 && amountPence <= GRANT_POLICY.capPence,
      `The award is within the ${formatGBP(GRANT_POLICY.capPence)} cap.`, 'A verified amount is required.'),
    check('funds', 'Programme funds available', fundsAvailable, 'The programme can cover the award.', 'Insufficient programme funds.'),
  ];
}

export function reviewChecks(applicationId: string, actorId: string) {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  return checksFor(state, applicationIn(state, applicationId));
}

export function reviewApplication(applicationId: string, actorId: string, decision: 'NEEDS_INFO' | 'REJECTED', reason: string) {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  if (isPaid(application) || application.status === 'REJECTED') throw new ServiceError('APPLICATION_READ_ONLY', 'This application is read-only.');
  if (decision !== 'NEEDS_INFO' && decision !== 'REJECTED') throw new ServiceError('INVALID_DECISION', 'Choose a review decision.');
  application.reason = noteFor(reason, 'Enter a reason in 500 characters or fewer.');
  application.status = decision;
  application.approval = null;
  addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId, type: decision,
    description: decision === 'REJECTED' ? 'Reviewer rejected the application' : 'Reviewer requested more information',
    details: { reason: application.reason },
  });
  persist(state);
  return applicationView(state, application);
}

export function resolveFlag(applicationId: string, actorId: string, decision: FlagDecision, note: string) {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  const flag = application.flag;
  if (isPaid(application) || application.status === 'REJECTED' || !flag || flag.status !== 'UNRESOLVED') {
    throw new ServiceError('NO_FLAG_TO_RESOLVE', 'There is no open overlap flag on this application.');
  }
  if (!['DISTINCT_HOUSEHOLDS', 'LINKED_DUPLICATE', 'MORE_INFORMATION'].includes(decision)) {
    throw new ServiceError('INVALID_DECISION', 'Choose an overlap review decision.');
  }
  const reason = noteFor(note, 'Enter a note for your overlap decision in 500 characters or fewer.');
  flag.decision = decision;
  flag.decisionNote = reason;
  flag.decidedAt = new Date().toISOString();
  flag.decidedBy = actorId;
  if (decision === 'DISTINCT_HOUSEHOLDS') {
    flag.status = 'DISTINCT';
    application.status = application.verification ? 'SITE_VERIFIED' : 'AWAITING_VISIT';
    application.reason = null;
  } else if (decision === 'LINKED_DUPLICATE') {
    flag.status = 'DUPLICATE';
    application.status = 'REJECTED';
    application.reason = `This claim is linked to ${flag.matchedReference}. ${reason}`;
  } else {
    application.status = 'FLAGGED';
    application.reason = reason;
  }
  const descriptions = { DISTINCT_HOUSEHOLDS: 'Overlap resolved as distinct households', LINKED_DUPLICATE: 'Application linked to the original claim', MORE_INFORMATION: 'More information requested about the overlap' };
  addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId,
    type: 'OVERLAP_REVIEWED', description: descriptions[decision], details: { decision, note: reason, matchedReference: flag.matchedReference } });
  persist(state);
  return applicationView(state, application);
}

function ensureDistinctReviewer(application: StoredApplication, actorId: string) {
  if (application.verification?.verifiedBy === actorId) throw new ServiceError('SEPARATE_ACTOR_REQUIRED', 'The reviewer must be different from the field officer who verified the application.');
}

function verifyReadiness(state: Store, application: StoredApplication, includeFunds: boolean) {
  if ((application.flag && application.flag.status !== 'DISTINCT') || application.status === 'FLAGGED') {
    throw new ServiceError('OVERLAP_UNRESOLVED', 'Resolve the overlap before approving this application.');
  }
  if (application.status !== 'SITE_VERIFIED' && application.status !== 'APPROVED') throw new ServiceError('APPLICATION_NOT_VERIFIED', 'The application needs a verified site visit before approval.');
  const blocked = checksFor(state, application).find((check) => !check.passed && (check.id !== 'funds' || includeFunds));
  if (blocked) throw new ServiceError(blocked.id === 'funds' ? 'INSUFFICIENT_FUNDS' : 'REVIEW_CHECK_FAILED', blocked.detail);
}

function addApproval(state: Store, application: StoredApplication, actorId: string) {
  const verification = application.verification;
  if (!verification) throw new ServiceError('APPLICATION_NOT_VERIFIED', 'The application needs a verified site visit before approval.');
  const amountPence = calculateVerifiedGrant(verification).amountPence;
  application.approval = {
    approvedBy: actorId, approvedAt: new Date().toISOString(), verificationId: verification.id,
    amountPence, policyVersion: GRANT_POLICY.version,
  };
  application.status = 'APPROVED';
  application.reason = null;
  addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId,
    type: 'APPLICATION_APPROVED', description: `Application approved for ${formatGBP(amountPence)}`,
    details: { applicationReference: application.reference, amountPence, approval: application.approval },
  });
}

export function approveApplication(applicationId: string, actorId: string) {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  ensureDistinctReviewer(application, actorId);
  if (application.status === 'APPROVED' || isPaid(application)) return applicationView(state, application);
  verifyReadiness(state, application, false);
  addApproval(state, application, actorId);
  persist(state);
  return applicationView(state, application);
}

function repeatResult(state: Store, application: StoredApplication, payment: Payment): PaymentResult {
  const programmeBalance = state.wallets.find(({ id }) => id === payment.sourceWalletId)?.balancePence ?? 0;
  const paidApplication = state.applications.find(({ id }) => id === payment.applicationId);
  const walletBalance = paidApplication ? walletBalanceFor(state, paidApplication, payment) : payment.amountPence;
  return { application: applicationView(state, application), payment, alreadyIssued: true,
    programmeBeforePence: programmeBalance, programmeAfterPence: programmeBalance, walletBeforePence: walletBalance, walletAfterPence: walletBalance };
}

function pay(applicationId: string, actorId: string, approveOnConfirm: boolean): PaymentResult {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  ensureDistinctReviewer(application, actorId);
  const existing = linkedPayment(state, application);
  if (existing) return repeatResult(state, application, existing);

  if (!approveOnConfirm && application.status !== 'APPROVED') throw new ServiceError('APPROVAL_REQUIRED', 'Approve the application before issuing a payment.');
  verifyReadiness(state, application, true);
  if (application.status !== 'APPROVED') addApproval(state, application, actorId);
  const verification = application.verification;
  const approval = application.approval;
  if (!verification || !approval || approval.verificationId !== verification.id || approval.policyVersion !== GRANT_POLICY.version) {
    throw new ServiceError('APPROVAL_OUTDATED', 'The approved facts have changed. Review and approve the current verification.');
  }
  const amountPence = calculateVerifiedGrant(verification).amountPence;
  const programme = programmeFor(state, incidentIn(state, application.incidentId));
  if (!programme) throw new ServiceError('PROGRAMME_NOT_FOUND', 'The relief programme could not be found.');
  const source = programmeWallet(state, programme);
  if (source.balancePence < amountPence) throw new ServiceError('INSUFFICIENT_FUNDS', 'Insufficient programme funds.');
  const ownerId = walletOwnerFor(application);
  const walletId = applicantWalletId(ownerId);
  let destination = state.wallets.find(({ id }) => id === walletId);
  if (!destination) {
    destination = { id: walletId, ownerType: 'APPLICANT', ownerId, balancePence: 0 };
    state.wallets.push(destination);
  }
  const programmeBeforePence = source.balancePence;
  const walletBeforePence = destination.balancePence;
  const payment: Payment = {
    id: `PAY-${state.nextPayment++}`, applicationId: application.id, incidentId: application.incidentId,
    householdKey: application.householdKey, amountPence, sourceWalletId: source.id, destinationWalletId: destination.id,
    issuedBy: actorId, issuedAt: new Date().toISOString(),
  };
  state.payments.push(payment);
  state.ledger.push(...ledgerEntries(payment));
  source.balancePence -= amountPence;
  destination.balancePence += amountPence;
  state.receipts.push({ paymentId: payment.id, status: 'AWAITING', note: null, recordedAt: null });
  application.status = 'PAID';
  addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId,
    type: 'PAYMENT_ISSUED', description: `${formatGBP(amountPence)} issued as ${payment.id}`,
    details: { amountPence, paymentId: payment.id, reference: application.reference,
      programmeBeforePence, programmeAfterPence: source.balancePence, walletBeforePence, walletAfterPence: destination.balancePence },
    createdAt: payment.issuedAt,
  });
  // All changes are local to this snapshot until a single synchronous storage write succeeds.
  persist(state);
  return { application: applicationView(state, application), payment, alreadyIssued: false,
    programmeBeforePence, programmeAfterPence: source.balancePence, walletBeforePence, walletAfterPence: destination.balancePence };
}

export function approveAndPay(applicationId: string, actorId: string) { return pay(applicationId, actorId, true); }
export function issuePayment(applicationId: string, actorId: string) { return pay(applicationId, actorId, false); }

export function recordReceipt(applicationId: string, actorId: string, status: Exclude<ReceiptStatus, 'AWAITING'>, note = '', surname?: string) {
  requireRole(actorId, 'APPLICANT');
  const state = readStore();
  const application = applicationIn(state, applicationId);
  if (actorId !== application.applicantId || (walletOwnerFor(application) !== actorId && !surnameMatches(application, surname))) {
    throw new ServiceError('APPLICATION_NOT_FOUND', 'This application could not be found.');
  }
  const payment = state.payments.find((entry) => entry.applicationId === application.id);
  const receipt = payment ? state.receipts.find(({ paymentId }) => payment.id === paymentId) : undefined;
  if (!payment || !receipt) throw new ServiceError('PAYMENT_NOT_ISSUED', 'Receipt can be recorded once your simulated payment is issued.');
  if (status !== 'CONFIRMED' && status !== 'PROBLEM_REPORTED') throw new ServiceError('INVALID_DECISION', 'Choose a receipt outcome.');
  if (receipt.status === status || receipt.status === 'CONFIRMED') return applicationView(state, application);
  const reason = status === 'PROBLEM_REPORTED' ? noteFor(note, 'Describe the payment problem in 500 characters or fewer.') : null;
  receipt.status = status;
  receipt.note = reason;
  receipt.recordedAt = new Date().toISOString();
  if (status === 'CONFIRMED') application.status = 'RECEIPT_CONFIRMED';
  addAudit(state, { incidentId: application.incidentId, applicationId: application.id, actorId,
    type: status === 'CONFIRMED' ? 'RECEIPT_CONFIRMED' : 'RECEIPT_PROBLEM_REPORTED',
    description: status === 'CONFIRMED' ? `Receipt confirmed for ${payment.id}` : `Applicant reported a problem with ${payment.id}`,
    details: { paymentId: payment.id, note: reason }, createdAt: receipt.recordedAt });
  persist(state);
  return applicationView(state, application);
}

export function getTimeline(incidentId: string, actorId: string, applicationId?: string) {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  incidentIn(state, incidentId);
  return state.audit.filter((event) => event.incidentId === incidentId && (!applicationId || event.applicationId === applicationId))
    .sort((first, second) => first.createdAt.localeCompare(second.createdAt));
}

export function getDashboard(incidentId: string, actorId: string): Dashboard {
  requireRole(actorId, 'REVIEWER');
  const state = readStore();
  const incident = incidentIn(state, incidentId);
  const programme = programmeFor(state, incident);
  const applications = state.applications.filter((application) => application.incidentId === incidentId);
  const payments = state.payments.filter((payment) => payment.incidentId === incidentId);
  const confirmed = payments.filter((payment) => state.receipts.some((receipt) => receipt.paymentId === payment.id && receipt.status === 'CONFIRMED'));
  const sum = (entries: { amountPence: number }[]) => entries.reduce((total, entry) => total + entry.amountPence, 0);
  const approvedUnpaid = applications.filter((application) => application.status === 'APPROVED');
  return {
    incident: incidentView(state, incident), programme, budgetPence: programme?.budgetPence ?? 0,
    remainingPence: programme ? programmeWallet(state, programme).balancePence : 0, applicationCount: applications.length,
    awaitingVisitCount: applications.filter(({ status }) => status === 'AWAITING_VISIT').length,
    siteVerifiedCount: applications.filter(({ status }) => status === 'SITE_VERIFIED').length,
    flaggedCount: applications.filter(({ flag, status }) => status !== 'REJECTED' && flag?.status === 'UNRESOLVED').length,
    approvedPaidCount: approvedUnpaid.length + payments.length,
    approvedPaidPence: sum(payments) + approvedUnpaid.reduce((total, application) => total + (application.approval?.amountPence ?? 0), 0),
    issuedPence: sum(payments), confirmedCount: confirmed.length, confirmedPence: sum(confirmed),
    applications: applications.map((application) => applicationView(state, application)),
  };
}
