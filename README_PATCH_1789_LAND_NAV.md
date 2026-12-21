# AZOBSS v1789 — Carian Lokasi & Data Lot
Base: v1788. Changes only public land navigation label, two compact lines (10 px), accessible full label and shared auth cache version.
Existing button width, height, URL, role access, active state, package prices and WhatsApp links unchanged.
Apply: back up current website; extract into website root then run `node UPDATE-LAND-NAV-v1789.cjs` to update remaining static navbars and cache tags. If local files have newer custom edits, copy only UPDATE-LAND-NAV-v1789.cjs into root and run it instead of overwriting HTML/JS.
Review diff before deploying. Refresh browser after deployment.
No live deployment or full browser testing performed.
