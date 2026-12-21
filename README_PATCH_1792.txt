AZOBSS v1792 - Website policies and business disclosure
Base: v1791 (additive patch; no replacement of existing site files).
1. Back up website root. Review all four policy pages, particularly proposed delivery/refund time estimates and actual privacy practices before publishing.
2. Extract ZIP contents directly to website root, beside index.html.
3. Run APPLY_POLICY_FOOTER.bat (Python 3 required), or python apply_policy_footer.py.
4. Confirm footer links on Home, Software Tools, PC Build, IT Services, and other customer-facing pages. Missing optional pages are skipped.
5. Commit and deploy via your normal workflow. Check public URLs after deployment.
The script inserts a static disclosure in the existing footer or creates one if there is no footer. It is idempotent and does not replace entire HTML pages. No backend changes.
Business identifiers from prior AZOBSS business correspondence; verify SSM number, address and contact details before publishing.
Lead-time estimates and refund handling targets are proposed, not verified service commitments. This is a policy draft, not a certification of legal compliance. Confirm PDPA practices, supplier licence/redistribution rights, and consumer-law obligations.
No live website changes or emails are sent by this patch.
