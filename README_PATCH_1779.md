# AZOBSS v1779 — PA/BM pending payment recovery
Base: user-provided v1778 full website (2026-12-21).
Deploy: overwrite the matching repository files, publish GitHub Pages, hard refresh /PA-BM/. Backend unchanged; existing compatible exact-status API revision 1755 required.

Root causes in baseline:
- Pending/unknown status explicitly disabled the main button; no automated follow-up after gateway reported pending.
- A hung authentication promise or response body could outlast the fetch abort deadline.
- Dedicated checkout did not recover the exact existing bill when backend responded HTTP 409 pendingRecoveryRequired.
Changes:
- Amber, clickable Semak Status Bayaran; immediate read-only verification of the same order. No artificial cooldown.
- Up to four automatic read-only rechecks at 15, 30, 45, 60 second intervals following responses; no automatic cancellation or bill creation.
- Same-cart confirmed unpaid bill can resume; verified closed bill restores Teruskan Pembayaran. Paid status remains terminal.
- Authentication and response body bounded by existing verification deadline (30 seconds GET, 55 seconds explicit cancellation). Spinner ends as soon as result arrives.
- Recover exact existing bill on 409; pageshow recovery and owner/reference guards.
- Existing payment backend, PA/BM prices, cart, download rules, other website categories untouched.

Validation: 47 targeted Node tests passed, including mocked gateway and DOM/state tests, plus JS syntax checks in tests. No real authenticated ToyyibPay transaction or live browser deployment tested.
Important: If ToyyibPay still reports pending, new payment is not permitted for the same unresolved bill. Only the provider can settle or deactivate that bill. Do not pay twice if bank has been debited.
