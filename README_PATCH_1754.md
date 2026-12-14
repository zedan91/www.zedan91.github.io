# AZOBSS v1754 — PA/BM payment recovery / explicit bill cancellation
Baseline: v1753 PA/BM Payment Recovery (the previously supplied patch or full website).
Date: 2026-12-14 (MYT).

## Install
Extract this patch into the website repository root and overwrite matching files.
Deploy the root `deploy-server.js` to Render AND the frontend files to GitHub Pages.
Confirm that Render actually starts `node deploy-server.js` from the repository root.
After both deployments complete, hard refresh PA/BM. The page badge should show v1754.

## Behavior
- Preserves spinner and the 10-second estimated countdown.
- Requests public ToyyibPay transaction status using billCode (the API documents that
  payment status remains available without userSecretKey).
- Recognizes exact plain-text `No data found!` as no transaction record returned, not proof
  of cancellation or proof of payment. Only a trusted original fixed-price bill may be resumed.
- Shows an explicit Batalkan Bil Asal action for eligible, authenticated bills when the
  customer confirms no debit. The backend requires an exact owned order and bill, checks
  transaction status, asks ToyyibPay to deactivate the bill, checks transactions again,
  and requires durable closure persistence before allowing a replacement.
- Unknown, pending, transport failure, incorrect ownership, and unconfirmed deactivation
  cannot authorize a new payment. The checkout guard continues to block unresolved same-cart bills.
- Confirmed closure preserves the cart and excludes that bill from recovery.
- Diagnostic codes distinguish API-404 (route not found), REF-404 (order/bill ownership
  or references not found), AUTH-401, RATE-429, SERVER-503, TIMEOUT, NETWORK and
  BACKEND-VERSION (old verifier response).
- No modification to Lot Kadaster geometry, pricing or downloads.

## Production checks
Use a controlled low-value bill; do not submit a real payment just to test cancellation.
1. Open ToyyibPay then return without paying; check same-bill resume.
2. Change cart; choose Batalkan Bil Asal and confirm only if no bank debit.
   After verified closure check Teruskan Pembayaran and retained cart.
3. Refresh and confirm no stale closed bill reappears.
4. Pending transaction or unavailable gateway: cannot create another bill.
5. In a controlled test, verify real paid callback, history and downloads.
6. If a diagnostic code appears, capture it and the Render logs without exposing tokens.

## Verification
36 targeted node tests passed (including simulated gateway closure/ownership scenarios).
JavaScript syntax checks passed for changed modules. No live authenticated gateway,
Firestore, Render, browser end-to-end or full regression test was performed.
The precise production cause cannot be confirmed without response/logs. This patch
addresses a plausible response-format bug and adds explicit recovery and diagnostics.
