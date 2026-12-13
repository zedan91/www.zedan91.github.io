AZOBSS v1740 — Receipt to Purchase Order + Blind Shipping
Apply to v1739 (Copy, Paste & Replace at website root). Frontend/admin changes only; no payment gateway changes or new environment variables.
- Create PO from saved paid eligible physical-goods receipts (row action and receipt editor).
- Original receipt not modified. PO stores internal receipt reference and supplier-facing PDF omits customer billing data and selling price.
- Buyer is AZOBSS ENTERPRISE; supplier details are separate. Ship To defaults to AZOBSS premises.
- Select Customer / other address for direct delivery, fill recipient/address and optional phone. Blind Shipping automatically checked and cannot be unchecked while external. For AZOBSS premises it is optional (off by default).
- PDF includes prominent special instructions to omit dealer invoices, receipts, price tags and promotional material from parcels, send invoices separately to AZOBSS, and use authorized DO/plain packing slip. Required shipping/legal/warranty documents remain permitted.
- Custom PC components expanded; confirm dealer prices and stock. Unconfirmed prices shown as TBC for draft; confirm before issue.
- Supplier must agree and comply; checkbox does not enforce external vendor actions. Direct delivery requires sharing necessary recipient details with supplier with appropriate authorization.
Verification: 8 focused tests + 6 v1739 PDF regression tests passed. JavaScript syntax checked. Sample one-page PO PDF visually inspected.
Limitations: full baseline archive is incomplete/unreadable in this environment; patch built using recovered v1740 working tree and v1739 patch. No full repository regression, live Admin/Firestore permissions or real supplier delivery test. Back up current v1739 and test on staging before production. Do not deploy if local files newer than v1739.
