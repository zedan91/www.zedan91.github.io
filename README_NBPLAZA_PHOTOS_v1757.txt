AZOBSS — NB Plaza laptop photos / v1757 partial recovery
Baseline: supplied (1754)~1.ZIP (already contains PC Build v1756-devices1 frontend).

Scope: 330 current laptop records (46 historical not-listed records kept untouched).
Before: 143 photos, 187 placeholders. After: 231 photos, 99 placeholders.
Recovered 88 local product images by exact listing image or matching SKU / same chassis.
Removed independent Office promo header from 17 existing photos by cropping the separated header, preserving the device, keeping original files. One recovered image used a similar crop.
All specifications, Office badge data, IDs, prices, stock, ordering, and other catalogue records unchanged.
Some products with multiple listed colours have one representative listed colour. No generated AI photos.

Install: FULL ZIP is the entire baseline plus these changes. Alternatively use PATCH ZIP over the exact supplied baseline; overwrite matching files. Deploy frontend to GitHub Pages and backend to Render as usual. No live deployment performed.

Remaining 99 photos: external image binary downloads unavailable in the assistant environment. Do not report 100% coverage. Optional Windows tool RUN-NBPLAZA-PHOTOS.bat fetches exact existing supplier listing and detail gallery photos; review, choose, and export approvals.json; apply approved photos. Tool requires Python 3 and internet. It does not auto-approve images, edit product data, or publish anything. No need to run the price-update script.
See separate JSON audit and pending CSV for remaining model names and supplier references. Source URL and visual model/colour must be checked before approval. If supplier access fails or image cannot be verified, keep the placeholder.

Verification: JSON field-by-field diff, local image existence, frontend/backend image equality and manual contact sheet review. Windows downloader syntax checked; live network and browser deployment not tested.
