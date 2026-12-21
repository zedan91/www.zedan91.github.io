# AZOBSS v1784 – Rewards Monthly Auto Draw & Carry Forward

Base: v1783 Verified Account Progress, plus existing v1780–v1782 dependencies.
The uploaded full v1782 archive available in this runtime is truncated (ZIP directory absent).
This patch uses the readable previous patch files, not a full website reconstruction.

## Behaviour
- Initial threshold 50 verified Rewards participants; existing legacy min setting is migrated to 50
  when the campaign policy is first initialized. Minimum cannot change once campaign is initialized.
- Official draw is scheduled for 22:00 Malaysia (14:00 UTC) on the last calendar day.
- No official manual draw, reroll, bulk participant reset, or winner deletion.
- If below threshold at deadline, existing campaign key, participant records, points, referral tokens,
  device/IP locks, and prize key remain unchanged; only due month advances.
- Prize editor and folder sync are locked after deferral/closure. Announce the correct prize before activation.
- Firestore transaction selects only complete valid entries joined no later than the deadline;
  cryptographic random selection and existing winner guard protect against concurrent ticks.
- A service restart can recover an overdue initialized campaign. If a campaign was never initialized
  before deployment, older historical campaigns are not automatically reconstructed.
- Next campaign starts in the month following actual completion. No new points required during
  carry-forward; new campaigns follow existing Rewards verification rules.
- The UI uses the backend campaign date and shows the official stored result. A visible page can
  animate newly observed results; closed tabs simply show the result on reopening.
- The old visual simulation remains separate from official draws. The notification delivery path
  previously invoked by manual admin spin is not verified for automatic email/push delivery.

## Apply
1. Back up current files and Firestore. Apply to v1783 only; compare hashes if local custom edits exist.
2. Copy these relative paths over the frontend/backend repository. Do not overwrite unrelated files.
3. Deploy frontend and backend together. Keep the compliance flag disabled until approval and
   authenticated staging tests are complete. Never paste secrets into chat.
4. Ensure persistent Firestore is configured (`LUCKY_DRAW_STORAGE=firestore`), existing Firebase
   service account is working, and rewards HMAC/proxy/Turnstile settings are preserved.
5. Generate a random secret locally (e.g. `openssl rand -hex 32`). Set the same value as
   `AZOBSS_REWARDS_SCHEDULER_SECRET` in Render environment and GitHub Actions repository secret.
   If using the supplied GitHub workflow, ensure it is present on the default branch and enabled.
   An external trusted scheduler can instead POST to the same endpoint with Bearer authentication.
6. Use an always-on Render service for the closest timing to 22:00. Cron checks every minute
   when awake; GitHub Actions is a backup wake/retry mechanism, not an exact-time guarantee.
   External scheduler requests before deadline cannot trigger a draw.
7. Before opening, verify prize, current campaign key, 50 minimum, official schedule, Firestore
   rules, compliance approval, and end-to-end behaviour in staging. Existing live data and
   old campaign migration must be reviewed before activation.

## Tests run locally
18 existing v1783 Rewards tests + 7 scheduling tests + 1 carry-forward Rewards integration
test with fake Firestore transactions. No production Firebase/Render or browser end-to-end
test, no deployment, no real draw was performed.
