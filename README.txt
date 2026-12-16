AZOBSS — NB PLAZA LAPTOPS ONLY / ONLINE REFRESH TOOL

This is an executable updater, not an already completed live catalogue export.
The requested resultsPerPage=9999 page could not be downloaded from the assistant environment. No current prices or stock have been invented. No website or Google Drive files have been changed by preparing this tool.

HOW TO USE
1. Extract this tool into a folder separate from your website.
2. Run RUN-NBPLAZA-UPDATE.bat on Windows with Internet access and Python 3 installed. It installs the HTML parser only if missing.
3. Enter the root of the extracted current AZOBSS website (contains PC-Build, lib, assets).
4. Choose P for preview ZIP only or A to apply two catalogue JSON files after validation. P is recommended for first run. Review the private price-stock audit before deploying.
5. If successful, the tool reports the local audit folder and ZIP location. For P, extract the generated NBPLAZA-LAPTOPS-PATCH.zip to the website root, replacing the two JSON files only. For A, the files are already replaced and original bytes are backed up. Push the website to GitHub and redeploy the backend on Render. Verify laptop filters and quotation flow on the live site.

SCOPE
- PC-Build/pc-shop-storefront-v1512.json (public selling price only)
- lib/data/pc-shop-catalog-v1512.json (internal source information; preserve existing handling)
- No change to layout, HTML, JS, Viewnet, desktops, other retailers, Custom PC, Build PC, cart, payments, or version badge.
- Uses public NB Plaza category URL specified by user, or pagination if the all-results option is unsupported. Verifies category count and product details; excludes printers/AIO/other non-laptops.
- Uses same tiered system markup: 15/12/10/9/8/7 percent, minimum RM250, round up to RM10. Stops if the runtime no longer contains the inspected formula.
- Actual supplier stock label is stored and audited, not represented as AZOBSS physical stock. In-stock entries remain reference-price / request-quote only under existing checkout rules. Out-of-stock, unknown, or no longer listed entries do not carry a current public selling price. Old IDs are retained. Selected/default configurations only; other variant options are not independently imported or priced. New or changed products without a verified local image use the existing unavailable-photo asset. No supplier watermarks or unreviewed photos are copied.
- If access is denied, a page is incomplete, identity/price cannot be established, or catalogue count does not reconcile, original files are left unchanged. No attempt to bypass site restrictions. If the retailer changes its markup, the parser may stop and require adjustment. No automatic retry bypasses access restrictions. This tool does not guarantee a complete import of every selectable SKU combination.
- Source audit and backup contain supplier costs. Keep outside your public repo; do not upload audit files. The existing internal catalogue path follows the website architecture; verify deployment does not serve that private file publicly.
- Tests use simulated HTML plus the inspected baseline schema and price formula. Real source access and actual deployment not tested here. No new date is assigned until data is retrieved on your PC.
