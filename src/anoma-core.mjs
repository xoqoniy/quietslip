import * as sdk from '@anomaorg/anoma-app-sdk';

let sdkInitialized = false;

export async function ensureAnomaSdk() {
  if (!sdkInitialized) {
    await sdk.initSdk();
    sdkInitialized = true;
  }
  return sdk;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

function randomSaltHex() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function createContractorIdentity({ name, role }) {
  await ensureAnomaSdk();
  const keyring = await sdk.createUserKeyring();
  const payAddress = sdk.getPayAddressFromKeyring(keyring);
  const decoded = sdk.decodePayAddress(payAddress);
  return {
    name,
    role,
    payAddress,
    valid: sdk.isValidPayAddress(payAddress),
    components: {
      hasAuthorityKey: Boolean(decoded.authorityPublicKey),
      hasDiscoveryKey: Boolean(decoded.discoveryPublicKey),
      hasEncryptionKey: Boolean(decoded.encryptionPublicKey),
      hasNullifierCommitment: Boolean(decoded.nullifierKeyCommitment),
    },
  };
}

export async function validatePayAddress(payAddress) {
  await ensureAnomaSdk();
  const valid = sdk.isValidPayAddress(String(payAddress || '').trim());
  if (!valid) {
    return { valid: false, error: 'Invalid AnomaPay Pay Address format or checksum.' };
  }
  const decoded = sdk.decodePayAddress(payAddress.trim());
  return {
    valid: true,
    keys: Object.keys(decoded),
  };
}

function canonicalLeafString({
  employerName,
  period,
  asset,
  chain,
  contractorName,
  contractorRole,
  payAddress,
  amountUsd,
  saltHex,
}) {
  return [
    'QUIETSLIP:v1',
    employerName.trim(),
    period.trim(),
    asset.trim(),
    chain.trim(),
    contractorName.trim(),
    contractorRole.trim(),
    payAddress.trim(),
    Number(amountUsd).toFixed(2),
    saltHex.trim(),
  ].join('|');
}

async function computeBatchRoot(commitments) {
  const sorted = [...commitments].sort();
  return sha256Hex(`QUIETSLIP_BATCH:v1:${sorted.join(':')}`);
}

export function calculatePricingComparison(contractorCount) {
  const n = Math.max(1, Math.floor(Number(contractorCount) || 1));
  const deelMonthlyUsd = n * 49;
  const isFree = n <= 3;
  const baseMonthlyUsd = isFree ? 0 : 49;
  const payslipFeesUsd = isFree ? 0 : Number((n * 1.5).toFixed(2));
  const quietSlipMonthlyUsd = Number((baseMonthlyUsd + payslipFeesUsd).toFixed(2));
  const monthlySavingsUsd = Number(Math.max(0, deelMonthlyUsd - quietSlipMonthlyUsd).toFixed(2));
  return {
    contractors: n,
    tier: isFree ? 'Starter (Free up to 3 contractors)' : 'Agency ($49/mo + $1.50/payslip)',
    quietSlipMonthlyUsd,
    deelMonthlyUsd,
    monthlySavingsUsd,
    annualSavingsUsd: Number((monthlySavingsUsd * 12).toFixed(2)),
  };
}

/**
 * Validates every contractor's AnomaPay Pay Address, computes an opaque payroll batch commitment,
 * and issues individual Selective-Disclosure Proof-of-Income Receipts (zero coworker salary leakage).
 */
export async function buildShieldedPayrollBatch({
  employerName,
  period,
  asset = 'USDT',
  chain = 'BNB Smart Chain (Chain ID 56)',
  entries,
}) {
  await ensureAnomaSdk();
  if (!employerName || !period) {
    throw new Error('Employer name and payroll period are required.');
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('At least one contractor entry is required.');
  }

  const leaves = [];
  let totalUsd = 0;

  for (const item of entries) {
    const amount = Number(item.amountUsd);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error(`Invalid payout amount for ${item.name || 'contractor'}.`);
    }
    const addr = String(item.payAddress || '').trim();
    if (!sdk.isValidPayAddress(addr)) {
      throw new Error(`Invalid AnomaPay Pay Address for ${item.name || 'contractor'}.`);
    }

    const saltHex = item.saltHex || randomSaltHex();
    const leafCommitment = await sha256Hex(
      canonicalLeafString({
        employerName,
        period,
        asset,
        chain,
        contractorName: item.name,
        contractorRole: item.role || 'Contractor',
        payAddress: addr,
        amountUsd: amount,
        saltHex,
      })
    );
    totalUsd += amount;
    leaves.push({
      contractorName: item.name,
      contractorRole: item.role || 'Contractor',
      payAddress: addr,
      amountUsd: Number(amount.toFixed(2)),
      saltHex,
      leafCommitment,
    });
  }

  const allCommitments = leaves.map((l) => l.leafCommitment);
  const batchRoot = await computeBatchRoot(allCommitments);

  const receipts = leaves.map((leaf) => ({
    receiptVersion: 'quietslip/v1',
    issuedAt: new Date().toISOString(),
    employerName: employerName.trim(),
    period: period.trim(),
    asset,
    chain,
    contractorName: leaf.contractorName,
    contractorRole: leaf.contractorRole,
    payAddress: leaf.payAddress,
    amountUsd: leaf.amountUsd,
    saltHex: leaf.saltHex,
    leafCommitment: leaf.leafCommitment,
    batchRoot,
    // Opaque sibling hashes let a landlord/accountant verify batch inclusion
    // without ever seeing any coworker's name, address, or salary.
    siblingCommitments: allCommitments.filter((c) => c !== leaf.leafCommitment),
  }));

  return {
    employerName: employerName.trim(),
    period: period.trim(),
    asset,
    chain,
    contractorCount: leaves.length,
    totalUsd: Number(totalUsd.toFixed(2)),
    batchRoot,
    coworkerSalariesExposedOnBscScan: 0,
    pricing: calculatePricingComparison(leaves.length),
    receipts,
  };
}

/**
 * Verifies a contractor's Selective-Disclosure Proof-of-Income Receipt locally
 * (for landlords, banks, visa officers, or tax accountants).
 */
export async function verifyQuietSlipReceipt(receipt) {
  await ensureAnomaSdk();
  const payAddressValid = sdk.isValidPayAddress(String(receipt?.payAddress || '').trim());

  const expectedLeaf = await sha256Hex(
    canonicalLeafString({
      employerName: String(receipt?.employerName || ''),
      period: String(receipt?.period || ''),
      asset: String(receipt?.asset || ''),
      chain: String(receipt?.chain || ''),
      contractorName: String(receipt?.contractorName || ''),
      contractorRole: String(receipt?.contractorRole || ''),
      payAddress: String(receipt?.payAddress || ''),
      amountUsd: Number(receipt?.amountUsd || 0),
      saltHex: String(receipt?.saltHex || ''),
    })
  );
  const leafCommitmentValid = expectedLeaf === receipt?.leafCommitment;

  const siblings = Array.isArray(receipt?.siblingCommitments) ? receipt.siblingCommitments : [];
  const expectedRoot = await computeBatchRoot([expectedLeaf, ...siblings]);
  const batchInclusionValid = expectedRoot === receipt?.batchRoot;

  const valid = payAddressValid && leafCommitmentValid && batchInclusionValid;
  let reason = 'Receipt verified: AnomaPay address, salary commitment, and payroll batch root all match.';
  if (!payAddressValid) reason = 'Invalid AnomaPay Pay Address.';
  else if (!leafCommitmentValid) reason = 'Tamper detected: salary, employer, or contractor fields do not match leaf commitment.';
  else if (!batchInclusionValid) reason = 'Batch root mismatch: receipt does not belong to the claimed payroll batch.';

  return {
    valid,
    reason,
    checks: {
      payAddressValid,
      leafCommitmentValid,
      batchInclusionValid,
    },
    recomputedLeaf: expectedLeaf,
    recomputedRoot: expectedRoot,
  };
}
