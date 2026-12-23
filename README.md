# QuietSlip

[![QuietSlip CI](https://github.com/xoqoniy/quietslip/actions/workflows/ci.yml/badge.svg)](https://github.com/xoqoniy/quietslip/actions/workflows/ci.yml)

Confidential contractor payroll and selective-disclosure proof-of-income receipts for remote teams on BNB Chain, powered by `@anomaorg/anoma-app-sdk` (v2.0.1) and `@anomaorg/arm-bindings` (v2.0.0).

- **Live Public App (GitHub Pages):** https://xoqoniy.github.io/quietslip/
- **Demo Video (1m 48s live walkthrough):** https://youtu.be/6-Qb4Y_gIoU

## Who it is for

Remote software agencies, Web3 studios, and global freelance teams (5 to 50 people) paying international contractors in USDT on BNB Chain.

## The everyday problem

1. **Salary leakage on public chains:** Paying 12 remote contractors from one BNB treasury wallet lets every employee open BscScan and read every coworker's exact salary in seconds.
2. **Competitor burn-rate exposure:** Public treasury outflows expose agency headcount and monthly payroll to competitors and clients.
3. **Proof-of-income friction for freelancers:** International contractors still need a verifiable payslip for landlords, banks, or visa/tax offices without handing over a public wallet link showing their entire financial history.

## How QuietSlip solves it

1. **Client-side AnomaPay keyrings (`@anomaorg/anoma-app-sdk` WASM):** Contractors generate genuine AnomaPay keyrings and shareable Pay Addresses (`authorityPublicKey`, `discoveryPublicKey`, `encryptionPublicKey`, `nullifierKeyCommitment`) locally in the browser.
2. **Shielded payroll batch commitment:** Employers validate every Pay Address via `isValidPayAddress()` and commit one opaque `batchRoot` for the payroll run, exposing **0 coworker salaries** on-chain.
3. **Selective-Disclosure Proof-of-Income Receipts:** Each contractor receives a verifiable receipt binding `(employer, period, asset, amount, Pay Address, salt)` into a `leafCommitment` + opaque sibling hashes. Any landlord, bank, or accountant can verify exact monthly income locally in 1 second, while any 1-digit salary forgery is rejected immediately.

## Business model & monetization

- **Starter:** Free up to 3 contractors
- **Agency:** $49/month + $1.50 per verified payslip (up to 25 contractors)
- **Enterprise:** 0.15% volume tier for 25+ contractors with multi-entity audit exports

A 15-person remote agency pays **$71.50/month** on QuietSlip vs. **$735/month** on Deel ($49/contractor/month), saving **$663.50/month ($7,962/year)**.

## How to run locally (Web & CLI)

```sh
npm install
npm test
npm run build:web

# Run a real CSV payroll batch from the terminal
node scripts/quietslip-cli.mjs batch examples/payroll.csv --employer "Danube Labs Ltd." --period 2026-12

# Verify an individual contractor payslip from the terminal
node scripts/quietslip-cli.mjs verify out/elena-k-payslip.json
```

In the web app (`https://xoqoniy.github.io/quietslip/`), employers can import any `payroll.csv`, see the side-by-side **Public BscScan Leak vs. QuietSlip + AnomaPay** diff, export printable **Official Proof-of-Income PDF Payslips**, and share **1-click Landlord Verify Links** (`#verify=...`) that verify income automatically with zero JSON copy-pasting.

All 7 unit tests run against the real `@anomaorg/anoma-app-sdk` v2.0.1 WebAssembly binary, verifying keyring generation, Pay Address validation, 4-contractor shielded payroll batching (confirming zero coworker salary exposure), valid receipt verification, forged salary rejection, tampered batch root rejection, and B2B pricing calculations.
