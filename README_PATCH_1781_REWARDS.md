# AZOBSS Rewards v1781 — Progress UI & compliance review
Apply over the **v1780 full baseline**, not v1778 alone. This ZIP is incremental.

## Changes
- Rewards navigation label (existing /lucky-draw/ URL remains compatible).
- Mobile-friendly dark rewards card, 0/350, progress bar, task completion marks, locked/automatic-entry/review states. BM/EN.
- Preserve server-authoritative 100/200/50 and no purchase, one verified entry, separate referred user and share verifier, no redemption/transfer/payment.
- Duplicate attempts by authenticated verified accounts are still refused, now with best-effort durable review records in the existing monthly Rewards Firestore collection (reviews subcollection). Admin's existing Data & Audit list includes these held attempts; no release or whitelist function is provided. A hold is not a finding of fraud. No raw IP is added to these records.
- Campaign terms and campaign-specific privacy notice on the Rewards page. Prior-purchase rights must be reviewed by AZOBSS; no legacy entry has been silently reinstated.
- Server environment gate AZOBSS_REWARDS_COMPLIANCE_APPROVED defaults to false; blocks new Rewards status/claim operations and scheduled/admin official draw. Set true ONLY after appropriate legal and privacy review, campaign terms, identity eligibility and platform compliance are confirmed. Prior official history is unchanged. This does not constitute legal clearance.
- Existing admin settings, prize, countdown, winner history, payment flows are retained. The PA/BM navigation text alone is updated; payment logic unchanged.

## Deployment / outstanding work
1. Apply to v1780. Deploy dedicated Lucky Draw backend and then static frontend. Preserve HMAC secret; verify proxy trust and Firebase rules as described in v1780 README. Deny client reads/writes for Rewards reviews and all existing private Rewards collections, and restrict participant and winner/config writes. Firestore rules are additive.
2. Keep compliance gate off before approval; confirm official campaign policies and data retention. Account email verification exists; phone OTP/verified-phone uniqueness, CAPTCHA, VPN/proxy reputation, disposable email detection and bot detection are NOT implemented here. Do not advertise these as active. The browser installation ID is not a hardware serial/fingerprint; shared IP may block legitimate participants. Review manually; no duplicate override is shipped. No new privacy policy site-wide, only campaign notice.
3. Existing referral logic uses a dedicated Rewards token flow; not a guaranteed merge with historical referral program. Manual admin identity review/prize verification workflow and migration of old paid entrants are not implemented. Audit uses the existing admin panel with limited results; duplicate reviews fail closed if audit storage fails.
4. Test real Firebase auth, concurrent transactions, verified new referral + separate consenting share recipient, proxy headers, responsive UI, live routing and official draw gate before launch.

## Local checks
- 8/8 targeted in-memory backend tests passed (including durable duplicate-review audit).
- Node syntax checks: modified server and Rewards module and inline page scripts passed.
- Isolated Chromium component checks: progress 0/100/300/350, disqualification, duplicate review and compliance pause passed. Not a full-page production browser test.
- No production deployment, no live Firebase testing, no campaign opened.
