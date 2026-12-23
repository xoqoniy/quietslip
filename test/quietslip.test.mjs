import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

// Enable file:// WASM loading for @anomaorg/arm-bindings in Node.js test runner.
const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const s = String(input);
  if (s.startsWith('file://')) {
    const buf = fs.readFileSync(fileURLToPath(s));
    return new Response(buf, { status: 200, headers: { 'content-type': 'application/wasm' } });
  }
  return origFetch(input, init);
};

import {
  buildShieldedPayrollBatch,
  calculatePricingComparison,
  createContractorIdentity,
  validatePayAddress,
  verifyQuietSlipReceipt,
} from '../src/anoma-core.mjs';

test('derives real AnomaPay keyring and valid Pay Address via WASM SDK', async () => {
  const c = await createContractorIdentity({ name: 'Elena K.', role: 'Senior Backend Engineer' });
  assert.equal(c.valid, true);
  assert.ok(c.payAddress.length > 80);
  assert.equal(c.components.hasAuthorityKey, true);
  assert.equal(c.components.hasEncryptionKey, true);
  assert.equal(c.components.hasNullifierCommitment, true);
});

test('rejects invalid AnomaPay Pay Addresses', async () => {
  const bad = await validatePayAddress('0x1234567890abcdef');
  assert.equal(bad.valid, false);
});

test('builds 4-contractor shielded payroll batch with zero coworker salary exposure', async () => {
  const team = await Promise.all([
    createContractorIdentity({ name: 'Elena K.', role: 'Backend Engineer' }),
    createContractorIdentity({ name: 'Mateo R.', role: 'Product Designer' }),
    createContractorIdentity({ name: 'Priya S.', role: 'Smart Contract Auditor' }),
    createContractorIdentity({ name: 'David T.', role: 'DevOps Engineer' }),
  ]);

  const batch = await buildShieldedPayrollBatch({
    employerName: 'Danube Labs Ltd.',
    period: '2026-12',
    entries: [
      { ...team[0], amountUsd: 4800 },
      { ...team[1], amountUsd: 3400 },
      { ...team[2], amountUsd: 5200 },
      { ...team[3], amountUsd: 3900 },
    ],
  });

  assert.equal(batch.contractorCount, 4);
  assert.equal(batch.totalUsd, 17300);
  assert.equal(batch.coworkerSalariesExposedOnBscScan, 0);
  assert.equal(batch.receipts.length, 4);
  assert.equal(batch.receipts[0].siblingCommitments.length, 3);
  // Receipt JSON must not contain any coworker's name or salary.
  const serialized = JSON.stringify(batch.receipts[0]);
  assert.equal(serialized.includes('Mateo R.'), false);
  assert.equal(serialized.includes('5200'), false);
});

test('verifies valid Selective-Disclosure Proof-of-Income Receipt', async () => {
  const c1 = await createContractorIdentity({ name: 'Elena K.', role: 'Backend Engineer' });
  const c2 = await createContractorIdentity({ name: 'Mateo R.', role: 'Designer' });
  const batch = await buildShieldedPayrollBatch({
    employerName: 'Danube Labs Ltd.',
    period: '2026-12',
    entries: [
      { ...c1, amountUsd: 4800 },
      { ...c2, amountUsd: 3400 },
    ],
  });
  const check = await verifyQuietSlipReceipt(batch.receipts[0]);
  assert.equal(check.valid, true);
  assert.equal(check.checks.payAddressValid, true);
  assert.equal(check.checks.leafCommitmentValid, true);
  assert.equal(check.checks.batchInclusionValid, true);
});

test('detects forged salary edit in contractor income receipt', async () => {
  const c1 = await createContractorIdentity({ name: 'Elena K.', role: 'Backend Engineer' });
  const batch = await buildShieldedPayrollBatch({
    employerName: 'Danube Labs Ltd.',
    period: '2026-12',
    entries: [{ ...c1, amountUsd: 4800 }],
  });
  const forged = { ...batch.receipts[0], amountUsd: 9800 };
  const check = await verifyQuietSlipReceipt(forged);
  assert.equal(check.valid, false);
  assert.equal(check.checks.leafCommitmentValid, false);
});

test('detects tampered batch root or substituted Pay Address', async () => {
  const c1 = await createContractorIdentity({ name: 'Elena K.', role: 'Backend Engineer' });
  const batch = await buildShieldedPayrollBatch({
    employerName: 'Danube Labs Ltd.',
    period: '2026-12',
    entries: [{ ...c1, amountUsd: 4800 }],
  });
  const badRoot = { ...batch.receipts[0], batchRoot: '0'.repeat(64) };
  assert.equal((await verifyQuietSlipReceipt(badRoot)).valid, false);

  const badAddr = { ...batch.receipts[0], payAddress: 'invalid_pay_address' };
  assert.equal((await verifyQuietSlipReceipt(badAddr)).valid, false);
});

test('pricing calculator computes Starter free tier and Agency savings vs Deel', () => {
  const free = calculatePricingComparison(3);
  assert.equal(free.quietSlipMonthlyUsd, 0);

  const agency = calculatePricingComparison(15);
  assert.equal(agency.quietSlipMonthlyUsd, 71.5);
  assert.equal(agency.deelMonthlyUsd, 735);
  assert.equal(agency.monthlySavingsUsd, 663.5);
});
