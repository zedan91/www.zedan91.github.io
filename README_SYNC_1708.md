# AZOBSS v1708 — Google Drive Verification JSON sync

Cumulative release from v1706 + v1707. The fixed Drive file ID is `1kLLLe8Xah0Hlf-O_V6hc0pIVJgFxfNjZ` (AZOBSS-Pricelist-Verification.json). The hourly GitHub Actions workflow downloads this exact link and accepts the verification array as well as the existing full-feed object format. No repository variable is required.

## Verified against the supplied JSON (10 December 2026)
- Drive file SHA-256: `cbba3c7606d7e7dee7040a8bffd63ade8c85d5ddc541fd3abb93cf6cfec6341e`
- 1,658 distinct known variants; 1,352 verified + 39 new_verified = 1,391 current prices; 258 historical prices (previous); 9 not_quoted (hidden, regardless of retained historical price field).
- Exact ID, status, selling price and date comparison: 1,658/1,658. Three additional variants withdrawn relative to v1707. No inventory quantities provided; supplier stock requires confirmation.
- 55/55 targeted tests passed, including rejected malformed/duplicate/unknown IDs, private fields and altered historical prices. Actual report re-import is idempotent.
- Only Viewnet canonical/public catalog data is synced. Custom PC totals consume the same catalog. Other retailers unchanged.
- This report is not a full product master: it cannot introduce unknown variant IDs because it lacks model/category/specification/variant labels. Add such variants with a full validated feed using the existing full-feed schema. Never fabricate product metadata or treat historical prices as current.
- GitHub workflow checks hourly and can be manually dispatched. Keep Drive file ID constant by replacing bytes in place; use only publicly safe selling prices, no supplier costs. No live GitHub or Render deployment performed. The actual workflow execution, network download, and permissions must be confirmed after deployment.
- PDFs and CSVs have not been regenerated here. Their synchronization requires the same validated release to be used in their generation.
