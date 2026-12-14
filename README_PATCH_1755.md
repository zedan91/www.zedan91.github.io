# AZOBSS v1755 — PA/BM explicit cancellation recovery
Based on v1754 patch; includes all v1754 deployment files.
Install at repository root, overwrite matching files, deploy GitHub Pages frontend and Render root deploy-server.js, hard refresh. PA/BM badge v1755.
Root cause in v1754 source: exact-status endpoint returned early for pending/unknown, with no canClose flag; frontend hid the cancellation action. Screenshot matches this path, but production gateway response has not been inspected.
Changes:
- Authenticated exact owned pending/unknown bill exposes Batalkan Bil Asal (request cancellation).
- Explicit POST asks ToyyibPay inactiveBill even if initial status is ambiguous. The gateway can refuse an in-flight transaction. No replacement is authorized unless deactivation is positively acknowledged, fresh transaction recheck is unpaid/no-record, and closure is persisted. Paid wins. Unknown remains locked.
- Distinguish TP-PENDING (status 2 or 4), TP-RESPONSE, TP-UNKNOWN, TP-NOT-CLOSED and BACKEND-VERSION; retain retry.
- Original same-cart resume behavior, cart persistence, 10-second spinner/countdown and lot geometry unchanged.
- Shared ToyyibPay status checker now explicitly rejects conflicting pending code 4.
Tests: 40 targeted node tests passed. Node syntax checks passed. No production, authenticated gateway, browser E2E or full regression testing.
Test using existing unpaid test bill first. If TP-PENDING persists after cancellation request, inspect original bill in ToyyibPay merchant dashboard and request gateway assistance; never create another payment until reconciled. If BACKEND-VERSION appears, check Render deployment.
