# AZOBSS v1711 — Custom PC Add to Cart & Buy Now
Apply incremental patch on v1710. Cumulative patch applies on v1706 through v1710.
Extract and merge all directories into website root; do not replace entire folders or delete unrelated files.
- Add to Cart adds all selected Custom PC components and quantities to the existing hardware cart; stays on Custom PC page.
- Buy Now adds the components to cart and opens existing checkout for only those components and quantities; unrelated items remain in cart. Authentication, existing quote/payment flow, shipping and server price checks retained.
- Customize PC remains available; both purchase actions disabled when profile is not ready. No artificial bundle SKU, no automatic payment, no assembly fee added.
- Existing admin-only profit and Viewnet sync retained. No private costs packaged.
- Syntax checks passed. Targeted tests: 26/26; additional legacy/cart/checkout tests: 17/22 passed, same five legacy hardening assertions fail on unmodified v1710 baseline. No browser or live payment/deployment test.
