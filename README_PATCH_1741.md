# AZOBSS v1741 — Compact Grouped Purchase Order
Apply ONLY over the v1740 website (Copy, Paste & Replace).
- Compact A4 supplier PO: Buyer / Vendor / Ship To side by side, compact delivery/payment/status row, 8 pt specification text.
- Create PO from Paid Receipt now groups each Custom PC as one set. Identical packages merge; per-set quantities retained; laptops/other physical items remain independent. Integrated graphics is not a separate purchase item when identified.
- New Custom PC groups default to Fully assembled & tested; select Components only if AZOBSS assembles. Existing flat POs remain flat; create a new draft or edit grouping manually when required.
- Editable component list (one line: description | quantity | unit | SKU | dealer unit cost). Confirm complete set cost and dealer assembly cost before issuing. Optional component-cost display is informational, never added twice.
- Blind shipping remains forced for external delivery and optional at AZOBSS. Supplier-facing PDF excludes receipt/customer billing data except explicitly entered shipping details.
- Smart page breaks; repeat table headers on item pages; last item kept with totals when possible. PO number and blind shipping indicator on continuation pages. Signature/terms after items.
- No changes to payment or backend code. Admin/Firestore live workflow not tested.
Validation: 6 new tests + 8 v1740 PO tests + 6 v1739 PDF tests (20/20 pass); JavaScript syntax checks and sample PDFs generated from actual renderer. Full baseline v1737 archive available in this session was not a valid ZIP, so only v1740 patch source could be used; full website regression was not run.
