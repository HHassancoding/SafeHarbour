import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateVerifiedGrant, estimateApplication } from '../src/services/index.ts';

const examples = [
  { adults: 1, children: 3, displaced: true, expectedPence: 67_500 },
  { adults: 1, children: 2, displaced: true, expectedPence: 60_000 },
  { adults: 2, children: 1, displaced: false, expectedPence: 27_500 },
  { adults: 2, children: 6, displaced: true, expectedPence: 75_000 },
];

for (const { adults, children, displaced, expectedPence } of examples) {
  test(`SafeHarbor policy with ${adults} adult(s), ${children} child(ren) and displacement ${displaced}`, () => {
    const estimate = estimateApplication({ childrenDeclared: children, displacedDeclared: displaced, situationFlags: ['WATER_ENTERED'] });
    const verified = calculateVerifiedGrant({ damageLevel: 'SEVERE', linkConfirmed: 'YES', adultsVerified: adults, childrenVerified: children, displacedVerified: displaced, notes: '' });
    assert.equal(estimate.amountPence, expectedPence);
    assert.equal(verified.amountPence, expectedPence);
  });
}
