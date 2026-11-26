import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../server/db.mjs';
import { APPROVER_ACTOR, FIELD_ACTOR, PROGRAMME_ID, PROGRAMME_WALLET, RECIPIENT_ACTOR, SAMPLE_NOTES } from '../server/domain.mjs';
import { createApi } from '../server/http.mjs';

const demoCase = '/cases/RF-104';
const overlapCase = '/cases/RF-105';
const paymentPath = '/awards/AW-104/payments';
const receiptPath = '/payments/PAY-104/receipt';
const walletPath = `/recipients/${RECIPIENT_ACTOR}/wallet`;

async function fixture(t, dbPath = ':memory:') {
  const db = openDatabase(dbPath);
  const server = createServer(createApi(db, { allowReset: true }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, actor = FIELD_ACTOR, method = 'GET', body) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'X-Demo-Actor': actor, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  async function success(...args) {
    const result = await request(...args);
    assert.ok(result.status < 300, JSON.stringify(result));
    return result.data;
  }
  async function extract(path = demoCase, mode = 'offline', sourceNotes = SAMPLE_NOTES) {
    const { assessment } = await success(path);
    return success(`${path}/extract`, FIELD_ACTOR, 'POST', { mode, sourceNotes, expectedVersion: assessment.version });
  }
  async function verify(record, changes = {}) {
    return success(`/cases/${record.id}/verify`, FIELD_ACTOR, 'POST', {
      expectedVersion: record.assessment.version, sourceNotes: record.assessment.sourceNotes,
      fields: { ...record.assessment.reviewedFields, ...changes }, attested: true,
    });
  }
  function evaluate(record) {
    return success(`/cases/${record.id}/evaluate`, APPROVER_ACTOR, 'POST', { expectedVersion: record.assessment.version });
  }
  function approve(record) {
    return success(`/cases/${record.id}/approve`, APPROVER_ACTOR, 'POST', { expectedVersion: record.assessment.version });
  }
  async function prepare() {
    return approve(await evaluate(await verify(await extract())));
  }

  return {
    db, request, success, extract, verify, evaluate, approve, prepare,
    issue: () => success(paymentPath, APPROVER_ACTOR, 'POST'),
    confirm: () => success(receiptPath, RECIPIENT_ACTOR, 'POST'),
    dashboard: () => success(`/programmes/${PROGRAMME_ID}/dashboard`, APPROVER_ACTOR),
    wallet: () => success(walletPath, RECIPIENT_ACTOR),
  };
}

function balances(db) {
  return db.prepare('SELECT id, balance_pence AS balance FROM wallets ORDER BY id').all().map((row) => ({ ...row }));
}

function count(db, table) {
  return db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total;
}

test('AT-01 extracts the H-104 facts and original supporting quotes', async (t) => {
  const demo = await fixture(t);
  const { assessment, assessmentStatus } = await demo.extract();
  assert.equal(assessmentStatus, 'EXTRACTED');
  assert.equal(assessment.extractionMode, 'offline');
  assert.equal(assessment.sourceNotes, SAMPLE_NOTES);
  assert.deepEqual(assessment.extractedFields.adults, { value: 1, evidence: SAMPLE_NOTES.split('\n')[0] });
  assert.deepEqual(assessment.extractedFields.dependentChildren, { value: 2, evidence: SAMPLE_NOTES.split('\n')[0] });
  for (const field of ['displaced', 'floodImpact', 'propertyConnection']) {
    assert.equal(assessment.extractedFields[field].value, true);
    assert.ok(SAMPLE_NOTES.includes(assessment.extractedFields[field].evidence));
  }
  assert.equal(assessment.reviewedFields.reportedNeeds, 'replacement clothing, bedding and food');
});

test('AT-02 preserves missing facts and requires known displacement', async (t) => {
  const demo = await fixture(t);
  const { assessment } = await demo.extract();
  assert.deepEqual(assessment.extractedFields.previousAssistance, { value: null, evidence: null });
  const attempted = await demo.request(`${demoCase}/verify`, FIELD_ACTOR, 'POST', {
    expectedVersion: assessment.version, sourceNotes: assessment.sourceNotes,
    fields: { ...assessment.reviewedFields, displaced: null }, attested: true,
  });
  assert.equal(attempted.status, 422);
  assert.equal(attempted.data.code, 'REQUIRED_INFORMATION_MISSING');
  const verified = await demo.verify({ id: 'RF-104', assessment });
  assert.equal(verified.assessment.reviewedFields.previousAssistance, null);
});

test('AT-03 blocks approval before staff verification', async (t) => {
  const demo = await fixture(t);
  const result = await demo.request(`${demoCase}/approve`, APPROVER_ACTOR, 'POST', { expectedVersion: 1 });
  assert.equal(result.status, 409);
  assert.equal(result.data.code, 'ASSESSMENT_NOT_VERIFIED');
  assert.equal(result.data.caseReference, 'RF-104');
});

test('AT-04 makes an eligible £600 recommendation with an itemised breakdown', async (t) => {
  const demo = await fixture(t);
  const record = await demo.evaluate(await demo.verify(await demo.extract()));
  assert.equal(record.evaluation.eligible, true);
  assert.equal(record.award.status, 'PROPOSED');
  assert.equal(record.award.amountPence, 60_000);
  assert.deepEqual(record.award.breakdown.items.map((item) => item.amountPence), [20_000, 15_000, 25_000]);
});

test('AT-05 stores the staff correction and applies the £750 policy cap', async (t) => {
  const demo = await fixture(t);
  const record = await demo.evaluate(await demo.verify(await demo.extract(), { dependentChildren: 5 }));
  assert.equal(record.assessment.extractedFields.dependentChildren.value, 2);
  assert.equal(record.assessment.reviewedFields.dependentChildren, 5);
  assert.equal(record.award.amountPence, 75_000);
  assert.deepEqual(record.award.breakdown.items.map((item) => item.amountPence), [20_000, 37_500, 25_000, -7_500]);
});

test('AT-06 holds H-105 and links to its matching case and field', async (t) => {
  const demo = await fixture(t);
  const record = await demo.evaluate(await demo.success(overlapCase));
  assert.equal(record.flags[0].matchedCaseReference, 'RF-104');
  assert.equal(record.flags[0].field, 'Synthetic address reference');
  assert.equal(record.flags[0].status, 'OPEN');
  assert.equal(record.award.status, 'ON_HOLD');
  assert.equal(record.evaluation.eligible, false);
  const result = await demo.request(`${overlapCase}/approve`, APPROVER_ACTOR, 'POST', { expectedVersion: 1 });
  assert.equal(result.data.code, 'DUPLICATE_REVIEW_REQUIRED');
  assert.equal((await demo.success(demoCase)).flags.length, 0);
});

test('AT-07 stores the exact approved assessment and policy snapshot', async (t) => {
  const demo = await fixture(t);
  const { assessment, award } = await demo.prepare();
  assert.equal(award.status, 'APPROVED');
  assert.equal(award.approvedBy, APPROVER_ACTOR);
  assert.equal(award.approvalSnapshot.assessment.verifiedBy, FIELD_ACTOR);
  assert.deepEqual(award.approvalSnapshot.assessment.fields, assessment.reviewedFields);
  assert.equal(award.approvalSnapshot.assessment.sourceNotes, SAMPLE_NOTES);
  assert.equal(award.approvalSnapshot.assessment.version, assessment.version);
  assert.equal(award.approvalSnapshot.policy.version, 'DEMO-GRANT-v1');
  assert.equal(award.approvalSnapshot.policy.capPence, 75_000);
});

test('AT-08 issues the server-calculated amount and writes matching ledger entries', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  const result = await demo.request(paymentPath, APPROVER_ACTOR, 'POST', { amountPence: 1 });
  assert.equal(result.status, 201);
  assert.equal(result.data.payment.amountPence, 60_000);
  assert.deepEqual((await demo.dashboard()).totals, { initialFundingPence: 1_000_000, approvedPence: 60_000, issuedPence: 60_000, confirmedPence: 0, remainingPence: 940_000 });
  assert.equal((await demo.wallet()).balancePence, 60_000);
  assert.equal(demo.db.prepare('SELECT balance_pence AS balance FROM wallets WHERE id = ?').get(PROGRAMME_WALLET).balance, 940_000);
  const ledger = demo.db.prepare('SELECT direction, amount_pence AS amount, wallet_id AS wallet FROM ledger_entries ORDER BY direction').all().map((row) => ({ ...row }));
  assert.deepEqual(ledger, [{ direction: 'CREDIT', amount: 60_000, wallet: 'wallet-h-104' }, { direction: 'DEBIT', amount: 60_000, wallet: PROGRAMME_WALLET }]);
});

test('AT-09 returns the original payment and preserves both balances on repeat', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  const first = await demo.issue();
  const before = balances(demo.db);
  const second = await demo.issue();
  assert.equal(first.alreadyIssued, false);
  assert.equal(second.alreadyIssued, true);
  assert.deepEqual(second.payment, first.payment);
  assert.deepEqual(balances(demo.db), before);
  assert.equal(count(demo.db, 'ledger_entries'), 2);
});

test('AT-10 concurrent HTTP requests result in one transfer', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  const results = await Promise.all(Array.from({ length: 8 }, () => demo.request(paymentPath, APPROVER_ACTOR, 'POST')));
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(results.filter((result) => result.status === 200 && result.data.alreadyIssued).length, 7);
  assert.deepEqual(new Set(results.map((result) => result.data.payment.id)), new Set(['PAY-104']));
  assert.equal(count(demo.db, 'payments'), 1);
  assert.equal(count(demo.db, 'ledger_entries'), 2);
  assert.equal((await demo.dashboard()).totals.remainingPence, 940_000);
});

test('AT-11 blocks issuance if funds are insufficient and logs the attempt', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  demo.db.prepare('UPDATE wallets SET balance_pence = 50_000 WHERE id = ?').run(PROGRAMME_WALLET);
  demo.db.prepare('UPDATE programmes SET initial_funding_pence = 50_000 WHERE id = ?').run(PROGRAMME_ID);
  const before = balances(demo.db);
  const result = await demo.request(paymentPath, APPROVER_ACTOR, 'POST');
  assert.equal(result.status, 409);
  assert.equal(result.data.code, 'INSUFFICIENT_PROGRAMME_FUNDS');
  assert.deepEqual(balances(demo.db), before);
  assert.equal(count(demo.db, 'payments'), 0);
  assert.equal(count(demo.db, 'ledger_entries'), 0);
  assert.equal((await demo.success(demoCase)).award.status, 'APPROVED');
  assert.equal((await demo.success(`${demoCase}/events`))[0].type, 'PAYMENT_BLOCKED');
});

test('AT-12 revisions invalidate unpaid approvals and preserve the historical snapshot', async (t) => {
  const demo = await fixture(t);
  const { assessment } = await demo.prepare();
  const revised = await demo.success(`${demoCase}/assessment`, FIELD_ACTOR, 'PUT', {
    expectedVersion: assessment.version, sourceNotes: assessment.sourceNotes,
    fields: { ...assessment.reviewedFields, dependentChildren: 1 },
  });
  assert.equal(revised.award.status, 'INVALIDATED');
  assert.equal(revised.assessment.verifiedBy, null);
  assert.equal((await demo.request(paymentPath, APPROVER_ACTOR, 'POST')).data.code, 'APPROVAL_OUTDATED');
  assert.equal((await demo.dashboard()).totals.approvedPence, 0);
  const updated = await demo.approve(await demo.evaluate(await demo.verify(revised)));
  assert.equal(updated.award.amountPence, 52_500);
  const approvals = (await demo.success(`${demoCase}/events`)).filter((event) => event.type === 'AWARD_APPROVED');
  assert.equal(approvals.length, 2);
  assert.equal(approvals[1].details.approvalSnapshot.assessment.fields.dependentChildren, 2);
});

test('AT-13 confirms the receipt without moving money', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  await demo.issue();
  const before = balances(demo.db);
  const receipt = await demo.confirm();
  assert.equal(receipt.status, 'CONFIRMED');
  assert.equal(receipt.paymentReference, 'PAY-104');
  assert.deepEqual(balances(demo.db), before);
  assert.equal(count(demo.db, 'ledger_entries'), 2);
  assert.equal((await demo.dashboard()).totals.confirmedPence, 60_000);
  assert.equal((await demo.wallet()).awards[0].receiptStatus, 'CONFIRMED');
});

test('AT-14 repeated receipt submissions keep one receipt and event', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  await demo.issue();
  const first = await demo.confirm();
  const second = await demo.confirm();
  assert.equal(first.alreadyConfirmed, false);
  assert.equal(second.alreadyConfirmed, true);
  assert.equal(second.confirmedAt, first.confirmedAt);
  assert.equal(count(demo.db, 'receipts'), 1);
  assert.equal((await demo.success(`${demoCase}/events`)).filter((event) => event.type === 'RECEIPT_CONFIRMED').length, 1);
});

test('AT-15 enforces demo role checks and restricts recipient data', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  assert.equal((await demo.request(paymentPath, FIELD_ACTOR, 'POST')).data.code, 'ROLE_NOT_ALLOWED');
  assert.equal(count(demo.db, 'payments'), 0);
  await demo.issue();
  assert.equal((await demo.request(receiptPath, APPROVER_ACTOR, 'POST')).status, 403);
  assert.equal((await demo.request(demoCase, RECIPIENT_ACTOR)).status, 403);
  assert.equal((await demo.request('/recipients/recipient-h105/wallet', RECIPIENT_ACTOR)).status, 404);
  const safeWallet = JSON.stringify(await demo.wallet());
  assert.doesNotMatch(safeWallet, /SYN-RIVER-014|sourceNotes|approvalSnapshot/);
});

test('AT-16 supports labelled sample extraction and manual entry offline', async (t) => {
  const demo = await fixture(t);
  const unavailable = await demo.request(`${demoCase}/extract`, FIELD_ACTOR, 'POST', { mode: 'live', sourceNotes: SAMPLE_NOTES, expectedVersion: 1 });
  assert.equal(unavailable.data.code, 'EXTRACTION_MODE_UNAVAILABLE');
  const sample = await demo.extract(demoCase, 'sample');
  assert.equal(sample.assessment.extractionMode, 'sample');
  assert.equal(sample.assessment.reviewedFields.dependentChildren, 2);
  const manual = await demo.success(`${demoCase}/verify`, FIELD_ACTOR, 'POST', {
    expectedVersion: sample.assessment.version, sourceNotes: 'Staff completed a second visit to confirm the synthetic record.',
    fields: sample.assessment.reviewedFields, attested: true,
  });
  assert.equal(manual.assessmentStatus, 'VERIFIED');
  assert.equal(manual.assessment.extractedFields, null);
});

test('AT-17 restores documented starting balances, cases and statuses', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  await demo.issue();
  await demo.confirm();
  await demo.success('/cases', FIELD_ACTOR, 'POST', { programmeId: PROGRAMME_ID, householdReference: 'H-107', addressReference: 'SYN-HILL-015' });
  await demo.success('/demo/reset', FIELD_ACTOR, 'POST');
  const { totals, cases } = await demo.dashboard();
  assert.deepEqual(totals, { initialFundingPence: 1_000_000, approvedPence: 0, issuedPence: 0, confirmedPence: 0, remainingPence: 1_000_000 });
  assert.deepEqual(cases.map((record) => record.id), ['RF-104', 'RF-105', 'RF-106']);
  assert.equal(cases[0].assessmentStatus, 'DRAFT');
  assert.equal(cases[1].reviewHold, true);
  assert.equal(cases[2].assessmentStatus, 'NEEDS_CLARIFICATION');
  assert.equal((await demo.wallet()).balancePence, 0);
  assert.equal(count(demo.db, 'ledger_entries'), 0);
});

test('a reviewed distinct household can proceed after the audit note is saved', async (t) => {
  const demo = await fixture(t);
  const record = await demo.evaluate(await demo.success(overlapCase));
  const body = { expectedVersion: 1, flagId: record.flags[0].id, decision: 'DISTINCT_HOUSEHOLDS', note: 'Separate synthetic households with a shared address.' };
  const path = `${overlapCase}/overlap-review`;
  assert.equal((await demo.request(path, FIELD_ACTOR, 'POST', body)).status, 403);
  assert.equal((await demo.request(path, APPROVER_ACTOR, 'POST', { ...body, note: '' })).status, 422);
  const reviewed = await demo.success(path, APPROVER_ACTOR, 'POST', body);
  assert.equal(reviewed.evaluation.eligible, true);
  assert.equal(reviewed.flags[0].status, 'RESOLVED');
  assert.equal(reviewed.flags[0].reviewerName, 'Approver 01');
  assert.equal((await demo.success(`${overlapCase}/events`))[0].details.note, body.note);
  const approved = await demo.approve(await demo.evaluate(reviewed));
  assert.equal(approved.award.amountPence, 27_500);
});

test('more information retains the hold and linking to the original prevents payment', async (t) => {
  const demo = await fixture(t);
  const record = await demo.evaluate(await demo.success(overlapCase));
  const path = `${overlapCase}/overlap-review`;
  const body = { expectedVersion: 1, flagId: record.flags[0].id };
  const more = await demo.success(path, APPROVER_ACTOR, 'POST', { ...body, decision: 'MORE_INFORMATION', note: 'Confirm whether this is a second request.' });
  assert.equal(more.flags[0].status, 'OPEN');
  assert.equal(more.evaluation.eligible, false);
  const linked = await demo.success(path, APPROVER_ACTOR, 'POST', { ...body, decision: 'LINKED_DUPLICATE', note: 'Verified the referral matches the household in RF-104.' });
  assert.equal(linked.flags[0].status, 'RESOLVED');
  assert.equal(linked.evaluation.eligible, false);
  const approve = await demo.request(`${overlapCase}/approve`, APPROVER_ACTOR, 'POST', { expectedVersion: 1 });
  assert.equal(approve.data.code, 'DUPLICATE_CASE_LINKED');
  assert.equal((await demo.request('/awards/AW-105/payments', APPROVER_ACTOR, 'POST')).status, 409);
  assert.equal((await demo.dashboard()).cases.find((entry) => entry.id === 'RF-105').linkedDuplicate, true);
});

test('a repeated household reference opens the existing case and formatted address matches are held', async (t) => {
  const demo = await fixture(t);
  const duplicate = await demo.request('/cases', FIELD_ACTOR, 'POST', { programmeId: PROGRAMME_ID, householdReference: 'h-104', addressReference: 'SYN-OTHER-001' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.caseReference, 'RF-104');
  const normalised = await demo.success('/cases', FIELD_ACTOR, 'POST', { programmeId: PROGRAMME_ID, householdReference: 'h-107', addressReference: 'syn river 014' });
  assert.equal(normalised.addressReference, 'SYN-RIVER-014');
  assert.equal(normalised.flags.length, 2);
});

test('a late transaction failure rolls back the preceding debit, credit entry and payment', async (t) => {
  const demo = await fixture(t);
  await demo.prepare();
  const before = balances(demo.db);
  demo.db.exec(`CREATE TRIGGER test_fail_credit BEFORE INSERT ON ledger_entries WHEN NEW.direction = 'CREDIT' BEGIN SELECT RAISE(ABORT, 'test rollback'); END;`);
  const result = await demo.request(paymentPath, APPROVER_ACTOR, 'POST');
  assert.equal(result.status, 500);
  assert.deepEqual(balances(demo.db), before);
  assert.equal(count(demo.db, 'payments'), 0);
  assert.equal(count(demo.db, 'ledger_entries'), 0);
  assert.equal(count(demo.db, 'receipts'), 0);
  demo.db.exec('DROP TRIGGER test_fail_credit');
  assert.equal((await demo.issue()).payment.amountPence, 60_000);
});

test('payment survives a separate database connection and makes the assessment read-only', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'reliefflow-test-'));
  const path = join(directory, 'demo.sqlite');
  const demo = await fixture(t, path);
  t.after(() => {
    for (const file of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(file)) unlinkSync(file);
    rmdirSync(directory);
  });
  const { assessment } = await demo.prepare();
  await demo.issue();
  const reopened = openDatabase(path);
  try {
    assert.equal(count(reopened, 'payments'), 1);
    assert.equal(reopened.prepare('SELECT balance_pence AS balance FROM wallets WHERE id = ?').get(PROGRAMME_WALLET).balance, 940_000);
  } finally {
    reopened.close();
  }
  const revised = await demo.request(`${demoCase}/assessment`, FIELD_ACTOR, 'PUT', {
    expectedVersion: assessment.version, sourceNotes: assessment.sourceNotes, fields: { ...assessment.reviewedFields, displaced: false },
  });
  assert.equal(revised.data.code, 'PAID_ASSESSMENT_LOCKED');
});
