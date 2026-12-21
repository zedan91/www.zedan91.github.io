AZOBSS v1788 – Info Tanah WhatsApp Manual Packages
Base: v1787 (Info Tanah nav patch). Apply after v1786 and v1787.
Replace only Perkhidmatan-Ukur-Tanah/index.html.
- Remove the public PA checkout form, RM30 standalone checkout card and old PA information section from the normal page.
- Replace the opening section with a concise description of the land information service.
- Preserve four packages and their existing starting prices (RM50/75/100/130).
- Add direct WhatsApp prefilled messages to each package and separate service, all to +601135600723.
- Add floating WhatsApp at the right, offset from the usual site chat area.
- Keep an initially hidden legacy payment return panel and conditionally load the existing public PA module only when prior bill/order references are present. No new checkout form or payment buttons are present. Prior transactions require live verification after deployment.
- Do not remove or modify the PA/BM member page, backend payment routes or global navbar files.
Tests: HTML structure and link decoding; 3 inline JS syntax checks; isolated Chromium desktop 1366x900/mobile 390x844 (external site scripts excluded), no overflow, 4 CTAs, floating button, no checkout and hidden historical return panel. No live WhatsApp message, legacy transaction, global integrations or deployment tested.
