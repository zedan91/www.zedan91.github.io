AZOBSS v1739 – Compact Custom PC Invoice & Receipt
Base: v1737 full ZIP + v1738 PATCH; apply this patch to v1738.
Changes:
- Shared PDF renderer: 10 pt bold bundle title; 8 pt component labels bold / values regular; 9.2 pt leading; no empty rows.
- Supports old newline descriptions and structured specs. Identical bundles with matching price and no distinct serial/warranty are combined for PDF display only. Existing order data and totals are not modified.
- Uses existing A4 pagination, repeated table header and footer page numbers; keeps normal-sized custom PC rows together.
- Non-custom rows and quotations retain original formatting.
- Cache-bust PDF renderer, document loader, global version badge; package version 1.0.1739.
- No change to payment API, checkout prices, cart, markup, or shipping.
Verification:
- New targeted tests 6/6 passed; legacy PDF/share tests 4/4 passed; JS syntax checks passed.
- Rendered sample invoice: 1 page. Six different demo configurations: 4 pages on old renderer, 2 pages on new renderer. Four configurations on first page.
- Identical demo packages grouped in one row; different prices/configurations/serial numbers remain distinct.
- Ordinary service document renders pixel-identical in sample comparison.
Limitations: Full website regression, live browser deployment, live payment, WhatsApp sharing not tested. Very unusually long single item descriptions beyond a page remain subject to existing pagination constraints.
Install: extract patch and copy/paste/replace into v1738; push GitHub Pages. Backend payment code unchanged; existing deployment automation may also run.
