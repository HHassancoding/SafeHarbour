import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import {
  APPLICANT_ID, FIELD_OFFICER_ID, REVIEWER_ID, approveAndPay, approveApplication, closeApplications,
  getApplication, getDashboard, getDraft, getIncident, getTimeline, issuePayment, listApplications,
  openReliefResponse, recordReceipt, resetDemoData, resolveFlag, saveDraft, submitApplication,
  trackApplication, validateDraftStep, verifyApplication,
} from '../src/services/index.ts';

const W4 = 'INC-W4';
const GL20 = 'INC-GL20';
let stored;
let writes;
let failWrites;

beforeEach(() => {
  stored = null;
  writes = 0;
  failWrites = false;
  globalThis.window = {
    localStorage: {
      getItem: () => stored,
      setItem: (_, value) => {
        if (failWrites) throw new Error('Simulated storage failure');
        writes += 1;
        stored = value;
      },
    },
  };
  resetDemoData();
});

after(() => { delete globalThis.window; });

const errorCode = (code) => (error) => error.code === code;
const verification = {
  damageLevel: 'SEVERE', linkConfirmed: 'YES', adultsVerified: 1,
  childrenVerified: 2, displacedVerified: true, notes: 'Synthetic visit findings.',
};

function draft(overrides = {}, incidentId = W4) {
  return {
    ...getDraft(incidentId, APPLICANT_ID),
    addressLine1: '8 Demo Reach', postcode: 'W4 0ZZ', situationFlags: ['WATER_ENTERED'], displacedDeclared: true,
    currentLocation: 'Demo shelter', adultsDeclared: 1, childrenDeclared: 3, livesAtAddress: true,
    fullName: 'Amira Hassan', email: 'amira@safeharbor.example', truthful: true, visitConsent: true,
    ...overrides,
  };
}

function openW4(budget = 1_000_000) {
  return openReliefResponse(W4, REVIEWER_ID, budget, true);
}

function verifiedApp(overrides = {}) {
  const application = submitApplication(W4, APPLICANT_ID, draft(overrides));
  return verifyApplication(application.id, FIELD_OFFICER_ID, verification, 'SITE_VERIFIED');
}

test('opening applies warning severity, requires reviewer approval and protects the existing response', () => {
  assert.equal(getIncident(W4).reliefStatus, 'NOT_OPEN');
  assert.throws(() => openReliefResponse('INC-YO1', REVIEWER_ID, 1_000_000), errorCode('INCIDENT_NOT_ELIGIBLE'));
  assert.throws(() => openReliefResponse(W4, FIELD_OFFICER_ID, 1_000_000), errorCode('ROLE_NOT_ALLOWED'));
  assert.throws(() => openReliefResponse(W4, REVIEWER_ID, 1_005), errorCode('INVALID_BUDGET'));
  assert.throws(() => openReliefResponse(W4, REVIEWER_ID, 1_000_000, false), errorCode('RESPONSE_CONFIRMATION_REQUIRED'));
  assert.throws(() => openReliefResponse(GL20, REVIEWER_ID, 1_000_000), errorCode('RESPONSE_ALREADY_OPEN'));
  assert.equal(openW4().reliefStatus, 'OPEN');
  assert.equal(getDashboard(W4, REVIEWER_ID).remainingPence, 1_000_000);
  assert.equal(getTimeline(W4, REVIEWER_ID)[0].type, 'RESPONSE_OPENED');
});

test('wizard drafts persist by incident and require open support and a matching postcode', () => {
  assert.throws(() => submitApplication(W4, APPLICANT_ID, draft()), errorCode('APPLICATIONS_NOT_OPEN'));
  openW4();
  const wrongArea = draft({ postcode: 'GL20 5ZZ' });
  assert.match(validateDraftStep(W4, wrongArea, 1).postcode, /outside the area/);
  assert.throws(() => submitApplication(W4, APPLICANT_ID, wrongArea), errorCode('APPLICATION_INVALID'));
  saveDraft(W4, APPLICANT_ID, draft({ step: 4 }));
  assert.equal(getDraft(W4, APPLICANT_ID).step, 4);
  assert.equal(getDraft(GL20, APPLICANT_ID).addressLine1, '');
  const application = submitApplication(W4, APPLICANT_ID, draft({ postcode: 'w40zz' }));
  assert.equal(application.postcode, 'W4 0ZZ');
  assert.equal(application.estimatePence, 67_500);
  assert.equal(getDraft(W4, APPLICANT_ID).step, 1);
  assert.equal(trackApplication('app-1042', 'hassan', APPLICANT_ID).reference, application.reference);
  assert.throws(() => trackApplication('APP-1000', 'Reed', APPLICANT_ID), errorCode('APPLICATION_NOT_FOUND'));
});

test('programme and applicant balances move in one write and a repeat makes no changes', () => {
  openW4();
  const application = verifiedApp();
  assert.equal(application.verification.verifiedAmountPence, 60_000);
  const beforeWrites = writes;
  const result = approveAndPay(application.id, REVIEWER_ID);
  assert.equal(writes, beforeWrites + 1);
  assert.equal(result.payment.id, 'PAY-2001');
  assert.equal(result.payment.amountPence, 60_000);
  assert.deepEqual([result.programmeBeforePence, result.programmeAfterPence, result.walletBeforePence, result.walletAfterPence], [1_000_000, 940_000, 0, 60_000]);
  const entries = JSON.parse(stored).ledger.filter(({ paymentId }) => paymentId === result.payment.id);
  assert.deepEqual(entries.map(({ direction, amountPence }) => [direction, amountPence]), [['DEBIT', 60_000], ['CREDIT', 60_000]]);
  const snapshot = stored;
  const repeat = approveAndPay(application.id, REVIEWER_ID);
  assert.equal(repeat.alreadyIssued, true);
  assert.deepEqual(repeat.payment, result.payment);
  assert.equal(stored, snapshot);
  assert.equal(writes, beforeWrites + 1);
});

test('insufficient funds leave approval, balances, ledger and audit unchanged', () => {
  openW4(100_000);
  approveAndPay(verifiedApp().id, REVIEWER_ID);
  const second = verifiedApp({ addressLine1: '9 Demo Reach' });
  const snapshot = stored;
  assert.throws(() => approveAndPay(second.id, REVIEWER_ID), errorCode('INSUFFICIENT_FUNDS'));
  assert.equal(stored, snapshot);
  assert.equal(getApplication(second.id, REVIEWER_ID).status, 'SITE_VERIFIED');
  assert.equal(getDashboard(W4, REVIEWER_ID).remainingPence, 40_000);
});

test('a storage-write failure rolls the entire simulated payment back', () => {
  openW4();
  const application = verifiedApp();
  const snapshot = stored;
  failWrites = true;
  assert.throws(() => approveAndPay(application.id, REVIEWER_ID), errorCode('DEMO_DATA_UNAVAILABLE'));
  assert.equal(stored, snapshot);
  assert.equal(getApplication(application.id, REVIEWER_ID).status, 'SITE_VERIFIED');
  failWrites = false;
  assert.equal(approveAndPay(application.id, REVIEWER_ID).payment.id, 'PAY-2001');
});

test('field verification precedes approval, changes invalidate unpaid approval and closed intake allows payment', () => {
  openW4();
  const submitted = submitApplication(W4, APPLICANT_ID, draft());
  assert.throws(() => approveAndPay(submitted.id, REVIEWER_ID), errorCode('APPLICATION_NOT_VERIFIED'));
  assert.throws(() => approveAndPay(submitted.id, FIELD_OFFICER_ID), errorCode('ROLE_NOT_ALLOWED'));
  assert.throws(() => verifyApplication(submitted.id, REVIEWER_ID, verification, 'SITE_VERIFIED'), errorCode('ROLE_NOT_ALLOWED'));
  assert.throws(() => verifyApplication(submitted.id, FIELD_OFFICER_ID, { ...verification, damageLevel: 'NONE' }, 'SITE_VERIFIED'), errorCode('VERIFICATION_INELIGIBLE'));
  verifyApplication(submitted.id, FIELD_OFFICER_ID, verification, 'SITE_VERIFIED');
  assert.equal(approveApplication(submitted.id, REVIEWER_ID).status, 'APPROVED');
  const edited = verifyApplication(submitted.id, FIELD_OFFICER_ID, { ...verification, childrenVerified: 1 }, 'SITE_VERIFIED');
  assert.equal(edited.status, 'SITE_VERIFIED');
  assert.equal(edited.approval, null);
  assert.equal(edited.verification.verifiedAmountPence, 52_500);
  assert.throws(() => issuePayment(submitted.id, REVIEWER_ID), errorCode('APPROVAL_REQUIRED'));
  closeApplications(W4, REVIEWER_ID);
  assert.throws(() => submitApplication(W4, APPLICANT_ID, draft({ addressLine1: '9 Demo Reach' })), errorCode('APPLICATIONS_NOT_OPEN'));
  assert.equal(approveAndPay(submitted.id, REVIEWER_ID).payment.amountPence, 52_500);
  assert.throws(() => verifyApplication(submitted.id, FIELD_OFFICER_ID, verification, 'SITE_VERIFIED'), errorCode('APPLICATION_READ_ONLY'));
});

test('exact duplicate claims are blocked, and reviewing a flat overlap can release it to the visit queue', () => {
  const knownAddress = { addressLine1: '14 mill-lane', postcode: 'gl205zz' };
  assert.throws(() => submitApplication(GL20, APPLICANT_ID, draft(knownAddress, GL20)), (error) => error.code === 'DUPLICATE_APPLICATION' && error.reference === 'APP-1000');
  const overlap = submitApplication(GL20, APPLICANT_ID, draft({ ...knownAddress, addressLine1: 'Flat 3, 14 Mill Lane' }, GL20));
  assert.equal(overlap.status, 'FLAGGED');
  assert.equal(overlap.flag.matchedReference, 'APP-1000');
  assert.throws(() => approveAndPay(overlap.id, REVIEWER_ID), errorCode('OVERLAP_UNRESOLVED'));
  assert.throws(() => resolveFlag(overlap.id, REVIEWER_ID, 'DISTINCT_HOUSEHOLDS', ''), errorCode('NOTE_REQUIRED'));
  const moreInfo = resolveFlag(overlap.id, REVIEWER_ID, 'MORE_INFORMATION', 'Check the household link.');
  assert.equal(moreInfo.flag.status, 'UNRESOLVED');
  const released = resolveFlag(overlap.id, REVIEWER_ID, 'DISTINCT_HOUSEHOLDS', 'Separate flats confirmed.');
  assert.equal(released.status, 'AWAITING_VISIT');
  assert.equal(released.flag.status, 'DISTINCT');
  assert.equal(listApplications(FIELD_OFFICER_ID, GL20)[0].id, released.id);
  const linked = resolveFlag('APP-1001', REVIEWER_ID, 'LINKED_DUPLICATE', 'Same household.');
  assert.equal(linked.status, 'REJECTED');
  assert.match(linked.reason, /APP-1000/);
});

test('reporting a payment problem and confirming a receipt never move balances', () => {
  openW4();
  const application = verifiedApp();
  const result = approveAndPay(application.id, REVIEWER_ID);
  assert.throws(() => recordReceipt(application.id, REVIEWER_ID, 'CONFIRMED'), errorCode('ROLE_NOT_ALLOWED'));
  const problem = recordReceipt(application.id, APPLICANT_ID, 'PROBLEM_REPORTED', 'The simulated payment needs checking.');
  assert.equal(problem.receipt.status, 'PROBLEM_REPORTED');
  const snapshot = stored;
  recordReceipt(application.id, APPLICANT_ID, 'PROBLEM_REPORTED', 'Duplicate click');
  assert.equal(stored, snapshot);
  assert.equal(getDashboard(W4, REVIEWER_ID).confirmedPence, 0);
  const confirmed = recordReceipt(application.id, APPLICANT_ID, 'CONFIRMED');
  assert.equal(confirmed.status, 'RECEIPT_CONFIRMED');
  assert.equal(confirmed.walletBalancePence, result.walletAfterPence);
  const dashboard = getDashboard(W4, REVIEWER_ID);
  assert.deepEqual([dashboard.remainingPence, dashboard.issuedPence, dashboard.confirmedPence], [940_000, 60_000, 60_000]);
  const timeline = getTimeline(W4, REVIEWER_ID, application.id);
  assert.deepEqual(timeline.map(({ type }) => type), [
    'APPLICATION_SUBMITTED', 'ESTIMATE_CALCULATED', 'SITE_VERIFIED', 'APPLICATION_APPROVED',
    'PAYMENT_ISSUED', 'RECEIPT_PROBLEM_REPORTED', 'RECEIPT_CONFIRMED',
  ]);
  const afterConfirmation = stored;
  recordReceipt(application.id, APPLICANT_ID, 'CONFIRMED');
  assert.equal(stored, afterConfirmation);
  resetDemoData();
  assert.equal(getIncident(W4).reliefStatus, 'NOT_OPEN');
  assert.equal(getDashboard(GL20, REVIEWER_ID).issuedPence, 27_500);
});
