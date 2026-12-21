# AZOBSS v1780 — Rewards / Lucky Draw (no purchase)

Base: full website v1779, including PA/BM pending payment recovery from v1778.
Patch scope: Lucky Draw frontend, its dedicated API (backend/server.js), shared model and draw runner, test suite, and deployment example. Root deploy-server.js/payment services are untouched.

## New rules
- Verified AZOBSS account: 100 points (including existing verified accounts; once per campaign month).
- Referral: +200 after a different person uses the unique referral URL, creates a new Firebase account after the owner's Rewards profile was opened, verifies email, and explicitly confirms the referral within 72 hours of the new account creation. No purchase required.
- Website share: +50 when a separate, verified AZOBSS account confirms the website-share URL after the referral is complete. Clicking Copy/Share or a public click alone does not award points.
- At 350 points, server transaction automatically records one entry. No payment, manual Join or extra chances. Points reset per Malaysia campaign month; old paid-only entries do not qualify under the new rules. Existing winners/history are preserved.
- The same verified email, account UID, browser installation ID or public IP cannot be reused by a different account for this month's Rewards. One verifier may confirm only one task per month; a referral UID can be credited only once ever. Self-referrals and referral/share visitor reuse are rejected.
- Public responses do not expose raw IP, device, email, referral UID or private tokens of other users. HMACs are server-side, domain-separated, month-scoped for device and IP. Raw IP is not persisted by the new Rewards module.
- Device ID is a browser installation identifier, NOT a hardware serial. Private browsing, clearing browser data, alternate browsers/VPN/mobile networks can change identifiers; a web app cannot guarantee one physical person. Strict IP mode can block legitimate people sharing Wi-Fi, offices, carrier NAT. No automatic whitelist. Review suspected cases manually.
- Current-month bulk reset disabled to avoid orphaning awarded points. Individual admin disqualification remains; no automatic re-entry after removal. Admin audit shows verified reward actions; block logs use existing local abuse log infrastructure (not durable on ephemeral filesystem).

## Deployment — required before public launch
1. Backup/merge the patch into v1779 (or use the full v1780 ZIP). Deploy backend changes to **the dedicated Lucky Draw API** used by `/lucky-draw/`: `azobss-lucky-draw-api.onrender.com`, not just the main PA/BM backend.
2. Set a persistent random `AZOBSS_REWARDS_HMAC_SECRET` (32+ characters; for example generate using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Store in Render Environment only. Keep stable; changing during a campaign invalidates lock lookups. Never commit it.
3. Configure `AZOBSS_REWARDS_PROXY_HOPS` based on the real trusted reverse-proxy chain (0 for direct, example 1 for a single trusted proxy). Verify on the deployed Render service that client IP cannot be spoofed by sending an arbitrary X-Forwarded-For header, and that distinct devices on different networks do not all resolve to the same proxy IP. Restrict direct origin access as appropriate. Without this verification, IP checks are not production-certified.
4. Firebase Admin SDK must have access to the authoritative user record and Lucky Draw Firestore. No fallback to local JSON for new Rewards; setup/API errors fail closed.
5. Review and deploy Firestore rules before launch: clients must NOT have read/write access to `/azobssRewardsMonths/{month}/{document=**}`, `/azobssRewardsReferralClaims/{document=**}`, or direct write access to `/luckyDrawMonths/{month}/participants/{id}` and winner/config documents. Use Firebase Admin on the server. An example restriction is `match /azobssRewardsMonths/{document=**} { allow read, write: if false; }` and `match /azobssRewardsReferralClaims/{document=**} { allow read, write: if false; }`. IMPORTANT: Firestore rules are additive; a wider permissive match must be removed or narrowed, not merely overridden with a false rule. Existing full rules were not provided; no live rules have been modified. Do not replace the entire existing rules file with this snippet.
6. Deploy frontend after backend is live; clear cache/hard refresh. Verify real signup and verified email workflow, both links, strict shared IP/browser rejection, and auto entry in real Firestore. Ensure contest terms/privacy disclosures and any applicable local promotional-draw requirements have been checked before public launch. No purchase or cash rewards points.
7. Confirm campaign configuration (minimum participant threshold, deadline, prize). Existing minimum threshold, schedule, prize gallery, official locked result and random draw remain intact.

## Local verification
- Node syntax check on backend and studio JavaScript; inline page scripts parse as their declared script type.
- 19/19 targeted Node tests passed (in-memory transaction simulator plus existing settings/official draw and historical purchase-checker tests, adapted to Rewards policy).
- Test covers 100+200+50, automatic entry, retry idempotence, no purchase, new/verified referral, self-referral, duplicate IP/device, separate verifier, simultaneous claims, closed campaign, missing setup, IP normalization and legacy entry rejection.
- NOT a live Firebase/Render or end-to-end browser test. No production deployment or real customer account was changed.
