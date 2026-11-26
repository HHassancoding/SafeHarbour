import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeClaimEmail, normalizeClaimName, screenClaim } from '../src/services/claim-screening.ts';

const candidate = {
  id: 'APP-1042', incidentId: 'INC-W4', householdKey: 'flat2014milllanew40zz',
  addressLine1: 'Flat 2, 014 Mill Lane', postcode: 'W4 0ZZ',
  fullName: 'José O’Neill', email: 'Jose@example.net',
};

function record(id, overrides) {
  return { ...candidate, id, reference: id, status: 'AWAITING_VISIT', ...overrides };
}

test('claim keys normalize names and postcodes without merging mailbox aliases or changing non-Latin letters', () => {
  assert.equal(normalizeClaimName('  JOSE   O-NEILL (demo) '), normalizeClaimName(candidate.fullName));
  assert.notEqual(normalizeClaimName('অপর'), normalizeClaimName('অপরা'));
  assert.notEqual(normalizeClaimEmail('Jose+family@example.net'), normalizeClaimEmail(candidate.email));

  const nameAndEmail = record('APP-1004', {
    incidentId: 'INC-GL20', householdKey: '2rillroadgl205zz', addressLine1: '2 Rill Road', postcode: 'GL20 5ZZ',
    fullName: '  Jose   O-Neill ', email: ' jose@EXAMPLE.NET ',
  });
  const nameOnly = record('APP-1003', { ...nameAndEmail, id: 'APP-1003', reference: 'APP-1003', email: 'other@example.org' });
  const sameProperty = record('APP-1001', {
    householdKey: '14milllanew40zz', addressLine1: 'No. 14 Mill Lane', postcode: 'ｗ４０ｚｚ',
    fullName: 'Ravi Patel', email: 'ravi@example.org',
  });
  const differentDoor = record('APP-1000', {
    ...sameProperty, id: 'APP-1000', reference: 'APP-1000', householdKey: '14amilllanew40zz',
    addressLine1: '14A Mill Lane', email: 'JOSE+house@example.net',
  });
  const rejected = record('APP-1005', { ...nameAndEmail, id: 'APP-1005', reference: 'APP-1005', status: 'REJECTED' });
  const result = screenClaim(candidate, [sameProperty, differentDoor, rejected, nameOnly, record(candidate.id), nameAndEmail]);

  assert.equal(result.duplicate, undefined);
  assert.deepEqual(result.matches.map(({ application, signals }) => [application.id, signals]), [
    ['APP-1004', ['APPLICANT_NAME', 'CONTACT_EMAIL']],
    ['APP-1001', ['PROPERTY_ADDRESS']],
    ['APP-1003', ['APPLICANT_NAME']],
  ]);
});

test('an exact household duplicate takes priority and preserves the paid record despite a stale rejection status', () => {
  const active = record('APP-1010', { fullName: 'Ravi Patel' });
  const paid = record('APP-1020', { status: 'REJECTED' });
  const unsupported = record('APP-1000', { status: 'REJECTED' });
  const result = screenClaim(candidate, [unsupported, active, paid], new Set([paid.id]));

  assert.equal(result.duplicate, paid);
  assert.deepEqual(result.matches, []);
  assert.equal(screenClaim(candidate, [unsupported]).duplicate, undefined);
});
