# AZOBSS v1756 — Fresh checkout loading and cancellation feedback
Apply on v1755, overwrite repository-relative files and deploy GitHub Pages.
Render must already run v1755 (payment-status-v1753 revision 1755). No backend or package change is necessary for this frontend-only update.
- Start existing shared spinner/countdown before the first checkout await. Finish immediately when the request is ready; 10 seconds is an estimate, not an imposed minimum or an actual sleep measurement.
- Keep busy lock through authentication, wake, capability check, and bill creation. Transfer ownership to existing verification path when resuming.
- Distinguish cancellation request from normal status check. TP-PENDING after cancellation shows that closure is not confirmed and suggests a manual retry after 30–60 seconds, not a gateway SLA.
- Never release an unresolved bill or create a replacement based on the timer. Existing v1755 backend protection unchanged.
- Cache bust PA/BM scripts and update frontend badge.
Validation: 45 targeted tests passed, both edited JS files passed Node module syntax checks. No production browser/Render/ToyyibPay tests or full regression. Lot Kadaster logic unchanged.
