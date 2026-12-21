# AZOBSS v1783 — Rewards Verified Account Progress
Incremental patch based on original v1782 Rewards patch files. The newly uploaded full v1782 ZIP was incomplete in the accessible runtime (central directory missing); do not overwrite an unrelated or newer server file. Compare SHA-256 hashes in V1783-FILE-HASHES.json with the installed v1782 files before copying; if different, merge the specific changes rather than replacing the file. Back up current files. Deploy backend first, then frontend.

## Changes
- Closed/compliance-pending campaign status returns a read-only, server-authenticated preview: 100 for a verified Firebase account, 0 for an unverified account, existing genuine progress if present.
- No new profiles, credits, invitation tokens, device/IP locks or competition entries during preview. Claim and draw compliance gates remain in place. Registration closed/winner selected also blocks status from issuing a token.
- Existing account does not need to register again. Own-account description clarified; no misleading login placeholder when logged in and campaign paused.
- Limited retry on HTTP 401 during auth hydration; only when same account and request sequence remain current.
- All anti-cheat, 350-point qualification, real campaign registration and claim checks unchanged. No Phone OTP or traditional CAPTCHA introduced.
- Read-only preview uses Firebase Admin account verification; not a client-side point grant. Existing monthly progress may be displayed but does not allow entry.
- No changes to PA/BM, checkout, PC Build or other pages in the patch.
- Keep AZOBSS_REWARDS_COMPLIANCE_APPROVED=false until compliance approval.

## Tests
18/18 local Node tests passed (mock Firestore and mocked Turnstile), including no writes during preview, no forged verification, pause with existing progress, and normal entry after opening. Both backend files and 17 inline frontend scripts pass syntax checks. No real Firebase, Render, or live browser verification; deployment not performed.
