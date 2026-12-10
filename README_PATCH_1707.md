# AZOBSS v1707 — Viewnet pricelist + Custom PC

Baseline: v1706 (2026-12-07). Release source: Viewnet PRICELIST 10/12/2026, two-page PDF from supplier Drive. Supplier PDF and unencrypted dealer prices are not included in this patch. Source SHA-256: `2b43ae485e50c9088e9fe3060ab9867d771187258f768217d4f4c65b459f0f20`.

## Data coverage — partial validation, not full new supplier release
- 1,354 existing price options verified against the source; 39 newly listed priced PSU options; 6 explicit no-price options suppressed; 259 older price options remain reference-only with their previous price date. 1,393 current verified options; 1,652 total visible priced options before existing visibility/freshness rules. No inventory quantities inferred. An absent price is not proof of stock depletion.
- Existing stable IDs and variant indexes preserved. Other retailer source catalogues are unchanged. Prior PDF/CSV release remains unchanged, so do not claim that it already matches this partial website snapshot. Existing sealed private source-cost audit is historical and was not re-encrypted. Do not use historical cost for new-date pricing.
- Price updates: three existing verified selling-price changes. See per-option report accompanying release. New PSU options have generic placeholder when an exact local photo is absent.

## Custom PC
- New navigation link immediately before Prebuilt PCs & Laptops. URL: `/PC-Build/Build-Sendiri/?mode=custom`.
- 7 starting configurations, Office, Gaming, Creator/CAD 3D, Workstation. Totals are computed from current catalogue variant IDs, not a separate hardcoded price list. Configurations are sorted by total, component picker in custom mode by price. `Customize PC` loads the existing editable builder and quote flow.
- Missing, stale or incompatible configuration cannot be selected. Existing admin visibility is required before loading the builder. Compatibility rules are a preliminary screen; exact fit, BIOS, RAM, PSU connectors, supplier bundle restrictions and stock must still be confirmed. Totals exclude assembly, delivery and additional items not selected.

## Recommended sync architecture (configuration required)
Use a stable user-owned Google Drive **AZOBSS_VIEWNET_FEED.json** containing only public selling prices. Keep the raw supplier PDF and internal margin audit private. The validated feed is the single source for PDF/CSV and website; generate all from the same approved source release. Do not parse supplier PDF in the customer browser or directly expose supplier cost.

1. Existing hourly pricelist automation should extract the latest source PDF, reconcile stable IDs/variants, validate each price and the markup rule, and output JSON only after full validation. Generate customer CSV/PDF from the same release. If extraction is incomplete, do not publish an incomplete feed as complete.
2. Create a user-owned file `AZOBSS_VIEWNET_FEED.json` in Drive with the complete validated JSON. Share that *selling-price-only* file as link-readable (not the internal audit or supplier source). Update its bytes in place to retain the same Drive file ID. Do not share raw dealer data. The ZIP does not create or publish a Drive file.
3. In the website GitHub repository, set **Settings → Secrets and variables → Actions → Variables** `AZOBSS_VIEWNET_FEED_FILE_ID` to the stable file ID. Upload/deploy this baseline (frontend and backend). `.github/workflows/sync-viewnet-pricelist.yml` checks hourly and can also be run manually. Repository Actions must be allowed to write to main; branch protection may require a controlled bot/PR workflow instead. The workflow dispatches the existing Pages publishing workflow after a changed feed. Ensure Render auto-deploy is configured from main, or deploy backend from the corresponding commit manually. Verify both deployments before treating the prices as synchronized. Pages publishing must use the existing workflow mode for dispatch to deploy.
4. Failed download, partial schema, older source, missing existing product, changed variant identity, duplicate product or private field → reject without committing. A complete validated source at same date with changed source checksum can be accepted. Exact same complete source checksum → idempotent. The validator verifies schema and consistency, not independent accuracy of a supplier PDF. Human/automation must validate the source and formula before publishing.

Schema (example shape only, not a publishable full feed):
```json
{
  "schema": "azobss-viewnet-price-feed-v1",
  "supplier": "viewnet",
  "currency": "MYR",
  "status": "complete",
  "sourceDate": "2026-12-10",
  "sourceSha256": "<64 lowercase hexadecimal characters>",
  "products": [{"id":"<existing stable VNP ID>","category":"<existing category>","name":"<exact existing name>","options":[{"label":"Harga","price":528,"sourceStatus":"verified"}]}]
}
```
- Include every existing product and option in its original index, even when no longer quoted: `{"label":"<exact label>","price":null,"sourceStatus":"not_quoted"}`. Append new options after existing ones; new IDs use `VNP-` + 12 lowercase hexadecimal characters. Preserve the four existing legacy promo IDs. New rows may carry `brand`, `specs`, `note` and must use a supported category. No cost/markup fields, no new image URLs. Prices are even positive MYR integers. Reject a large drop in verified row count pending review.
- Run locally: `node scripts/sync-viewnet-pricelist.cjs --input /path/to/validated-feed.json`; `--rebuild` regenerates only the public snapshot from the current canonical file. These are two data files, not an update to the other retailer catalogues.
- Tests: `node --test tests/pc-custom-viewnet-v1707.test.cjs tests/pc-hub-v1526.test.cjs tests/pc-builder-session-v1546.test.cjs tests/pc-builder-compatibility-v1602.test.cjs tests/pc-shared-visibility-v1601.test.cjs tests/pc-storefront-v1512.test.cjs tests/pc-catalog-shell-v1529.test.cjs tests/pc-brand-facets-v1603.test.cjs`.

No live deployment or GitHub/Drive feed setup performed in this release.
