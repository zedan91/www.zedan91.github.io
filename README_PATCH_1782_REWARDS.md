# AZOBSS v1782 — Invisible Anti-Cheat (incremental patch)
Apply on v1781 (v1779 and v1780 must already be applied). Deploy backend first, then frontend.
No phone OTP, no conventional CAPTCHA, no purchases, no changes to 100+200+50, no point redemption.
Existing strict UID/email/browser/IP locks remain; suspicious duplicate attempts are blocked and audited for manual review. No automatic IP override.
Browser installation ID is not a physical hardware ID.

## Always-on protections when the campaign is enabled
- Verified Firebase accounts and existing transactional one-entry, self-referral and visitor locks.
- Known disposable email domains blocked by exact domain/subdomain match; configurable additional list. Does not cover all temporary domains or mailbox aliases.
- Firestore transactional fixed-window rate limits: status 40 per UID / 160 per IP per minute, claim 8 per UID / 32 per IP per minute. Coarse pre-auth in-memory per-instance limit: 240 requests/IP/minute, at most 20,000 IP keys per minute. Normal status refresh is once per minute; no mandatory waiting time except on excessive requests.
- HMAC identifiers in Firestore, no raw email or raw IP added to persistent guard records. Disposable domain attempts recorded in existing review audit. Raw IP used transiently for local burst limit.
- Existing admin audit is retained; no VPN/proxy reputation service, verified-phone matching or automatic review release is implemented.

## Optional Invisible Turnstile activation (not active without keys)
Create an **Invisible** widget in Cloudflare for www.azobss.com and azobss.com. No DNS migration needed.
Set both `AZOBSS_REWARDS_TURNSTILE_SITE_KEY` and `AZOBSS_REWARDS_TURNSTILE_SECRET` in Render. Set allowed hostnames to the actual site origins (hostnames only). Never put secret in HTML. Leave both blank to use built-in protections without Cloudflare; setting just one fails closed.
New monthly profile and each claim require server-verified token if enabled; normal existing profile refresh does not. Backend supplies public sitekey only when challenge needed. Frontend silently obtains token and retries once; server checks success, expected action and hostname, and atomically rejects replay. If network or verification fails, no credit is given; retry is allowed. Invisible widget must be selected in Cloudflare dashboard, not a managed visual widget. Review Cloudflare privacy terms and update final data notice before activation.
Official references:
https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/

## Firestore / production
- Deny all client reads/writes to new `azobssRewardsGuard` collection; ensure no broad allow rules override. Existing private collections and admin-controlled draw documents remain protected.
- Set Firestore TTL policy for `azobssRewardsGuard.expiresAt` (timestamp). Rate counter docs are overwritten, replay docs expire; TTL cleanup is asynchronous, not needed for correctness. TTL writes/deletes and rate checks can incur Firebase usage charges. Configure data retention for monthly reviews separately.
- Preserve HMAC secret and verify proxy hop configuration. Shared IPs may be blocked by v1781 strict locks; audit/manual review remains, no override shipped. An account changing IP is not proof of abuse.
- Keep `AZOBSS_REWARDS_COMPLIANCE_APPROVED=false` until approved campaign/legal/privacy review. No actual campaign or draw opened by patch.
- Test against real Firebase and Render and real Invisible Turnstile keys before launch; local tests use fake DB and mock Siteverify. No live integration or browser challenge tested.
- No PA/BM, PC-Build, payment or other frontend file changes. `backend/server.js` differs only in Rewards integration.
## Local checks
14/14 Node tests passed, including 350-point flow, duplicate locks, disposable email, durable rate limiting, mock Turnstile action/hostname/replay and incomplete configuration. Syntax checks passed on three backend JS files and 17 inline JS scripts.
