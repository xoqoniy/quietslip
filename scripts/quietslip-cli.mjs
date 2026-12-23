import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  createContractorIdentity,
  verifyQuietSlipReceipt,
} from '../src/anoma-core.mjs';

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    const row = {};
    headers.forEach((h, i) => (row[h] = cols[i] ?? ''));
    return row;
  });
}

async function main() {
  const [cmd, fileArg, ...rest] = process.argv.slice(2);
  if (cmd === 'batch' && fileArg) {
    const employerIdx = rest.indexOf('--employer');
    const periodIdx = rest.indexOf('--period');
    const employerName = employerIdx !== -1 ? rest[employerIdx + 1] : 'Danube Labs Ltd.';
    const period = periodIdx !== -1 ? rest[periodIdx + 1] : '2026-12';

    const rows = parseCsv(fs.readFileSync(fileArg, 'utf8'));
    const entries = [];
    for (const r of rows) {
      let payAddress = r.payAddress;
      if (!payAddress) {
        const id = await createContractorIdentity({ name: r.name, role: r.role });
        payAddress = id.payAddress;
      }
      entries.push({
        name: r.name,
        role: r.role || 'Contractor',
        amountUsd: Number(r.amountUsd),
        payAddress,
      });
    }

    const batch = await buildShieldedPayrollBatch({ employerName, period, entries });
    const outDir = path.resolve(process.cwd(), 'out');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'batch-summary.json'), JSON.stringify(batch, null, 2));
    for (const rc of batch.receipts) {
      const slug = rc.contractorName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      fs.writeFileSync(path.join(outDir, `${slug}-payslip.json`), JSON.stringify(rc, null, 2));
    }
    console.log(`QuietSlip shielded batch complete: ${batch.contractorCount} contractors, $${batch.totalUsd} USDT`);
    console.log(`Opaque batchRoot: ${batch.batchRoot}`);
    console.log(`Coworker salaries exposed on BscScan: ${batch.coworkerSalariesExposedOnBscScan}`);
    console.log(`Saved receipts to ${outDir}`);
    return;
  }

  if (cmd === 'verify' && fileArg) {
    const receipt = JSON.parse(fs.readFileSync(fileArg, 'utf8'));
    const res = await verifyQuietSlipReceipt(receipt);
    console.log(JSON.stringify({ valid: res.valid, reason: res.reason, checks: res.checks }, null, 2));
    process.exit(res.valid ? 0 : 1);
  }

  console.log('Usage:');
  console.log('  node scripts/quietslip-cli.mjs batch examples/payroll.csv --employer "Danube Labs Ltd." --period 2026-12');
  console.log('  node scripts/quietslip-cli.mjs verify out/elena-k-payslip.json');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
