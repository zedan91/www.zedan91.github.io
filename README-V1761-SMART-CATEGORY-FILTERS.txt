AZOBSS v1761 - Smart Category Filters
Baseline: original uploaded v1754 ZIP plus supplied v1757, v1758, v1759 and v1760 patches, applied in order.
Changes:
- Custom PC: RAM and total storage of the default build, with actual quantity; no Screen filter.
- Prebuilt PCs: CPU, GPU, RAM and Storage; no Screen or Office filter.
- Laptops: existing CPU, GPU, RAM, Storage, Screen and Office filters, with options derived from available rows.
- All, Components and Accessories: price ranges, with context-specific specification filters after choosing a product category (e.g. RAM type/capacity/speed, GPU/VRAM, SSD capacity/interface/generation, PSU wattage/efficiency, monitor screen/panel/resolution/refresh, keyboard connection).
- Unknown specs remain in All; inactive filters reset when they do not apply to the new category.
- Existing search, brand, sorting, pagination, product visibility and checkout untouched except for integrating the filter predicate. Catalog JSON and product photos are unchanged from reconstructed v1760.
Verification: JavaScript syntax checks, isolated Chromium browser fixture covering five storefront tabs and Custom PC, and facet extraction on real catalog JSON. Browser URL navigation was blocked by the environment, so isolated fixture used mocked history and did not exercise live backend/auth/deployment.
Deployment: replace the four listed frontend files with patch contents (or use full archive). No backend data migration required. No deployment performed.
