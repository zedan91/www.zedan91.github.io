# AZOBSS v1753 — PA/BM exact payment recovery and countdown
Baseline: (1752)FIXED-lot-kadaster_20261214_172347_20261214_191254.zip
Date: 2026-12-14 (MYT)

## Installation
Apply this patch to the ROOT of the exact baseline and overwrite the included paths.
Deploy the root Render backend (`deploy-server.js`) AND the website frontend
(`PA-BM/index.html`, both changed assets). The new endpoint requires both parts;
if the backend is still on the older version, PA/BM will correctly display an
unconfirmed status instead of allowing an unsafe new payment.
Retain the baseline as a rollback until live tests have passed.

## Changes
- One exact, authenticated payment-return verifier, with order and bill matching.
- One automatic verification per view; 30-second verification request deadline.
- Animated spinner and 10-second estimated countdown on the active payment button.
  The timer is a UI estimate only; it does not decide payment success or failure.
- A confirmed open/unpaid bill (including a failed payment attempt on that
  still-open bill) can be resumed only when the cart matches the original order.
- A confirmed closed/expired order outside the configured bill lifetime may
  release checkout. Unknown, mismatched or in-flight statuses keep references
  and offer Semak Semula Status Bayaran. Browser URL status_id is not trusted.
- Preserve cart until verified paid; reuse the original ToyyibPay bill, protect
  against recent unresolved same-cart orders, keep existing paid/snapshot paths.
- Old v1752 DOM observer no longer loads on PA/BM; the active button may be cloned
  by storefront and is resolved on each render by the new state owner.
- No changes to Lot Kadaster selection, geometry, pricing or download flow.

## Production checks (not performed in this environment)
1. Signed-in customer: create a low-value PA order and open ToyyibPay, then Back
   without paying. The exact old bill should be resumable after verification.
2. Reload PA/BM and verify the cart and original bill are retained.
3. Cancel a failed attempt and check the same original bill can be resumed if open.
4. Test cold backend: countdown 10 to 1, then spinner; failed verification should
   show Semak Semula and must not create another bill.
5. Test paid via actual gateway once in controlled conditions. Verify paid-only
   purchase history, receipt, cart cleanup and no duplicate order.
6. Test account switching, browser restart, altered cart and admin test payment.

## Limitations
Local syntax and simulated tests are not live ToyyibPay/Render/Firebase validation.
The new endpoint conservatively accepts an explicit transaction array; any
unexpected gateway schema or connection error remains unknown and offers retry.
An old bill without positive closure confirmation is not automatically replaced.
