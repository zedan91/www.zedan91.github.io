# AZOBSS v1785 — Rewards Test Mode & Deployment Monitor

Base: v1784 (live commit ff1115dd8f2e6890f893bb30d543e359280e1447).
Apply the relative paths in this ZIP to the corresponding website repository paths.
Back up the current working tree first. Do not overwrite unrelated changes.
The hash manifest records the expected v1784 source hashes for existing files.

## What changes
- Corrects the legacy purchase requirement text, campaign-state messaging and minimum participant wording on Rewards.
- Adds administrator-only Diagnostics in Competition Manager and Admin Dashboard > System Health.
- Rewards Test Mode runs the existing Rewards eligibility engine with synthetic accounts in a fresh in-memory database (100, 300, 350 points, duplicate and referral checks).
- Firebase probe writes, reads, deletes and verifies deletion of a uniquely named document in azobssSystemDiagnostics only. It reports cleanup failure explicitly. It never writes participants or triggers a draw.
- Health monitor uses verified Firebase admin authorization, shows frontend module/backend release, configuration presence, commit, read status and last authenticated scheduler request since backend process start.
- Adds an explicit email verification button for unverified real email addresses. It does not artificially mark emails verified. Legacy @azobss.local users need a real email via existing account support.
- Updates backend package/health and common admin badge to 1785; Admin and Rewards explicitly use new cache-busted scripts.
- Adds manually triggered npm security audit workflow, which creates reports without running package lifecycle scripts or automatically upgrading dependencies.

## Deploy and test
1. Apply patch to v1784, commit and push to main.
2. Confirm GitHub Pages and Render deploy the new commit. Keep AZOBSS_REWARDS_COMPLIANCE_APPROVED=false.
3. Log into the admin account, Ctrl+F5 on /admin/ > System Health or /lucky-draw/ > Competition Manager > Diagnostik.
4. Click Semak Status Sistem, Uji Firebase Read/Write, and Jalankan Rewards Test Mode. Check each result. The simulation is not a real public-account referral E2E test.
5. To refresh scheduler status, run existing AZOBSS Rewards scheduled draw workflow only while compliance is false. Then repeat health check. No scheduler run is performed by the new diagnostic buttons.
6. GitHub Actions > AZOBSS npm security audit > Run workflow (main). Inspect npm-audit-production.json and npm-audit-all.json in artifacts; workflow may intentionally fail for high/critical findings. Report exact advisories before dependency remediation.

## Verification and limitations
31/31 selected local Node tests passed (including new diagnostics and existing v1783/v1784 suites).
Syntax checks passed for six changed JS modules and 36 inline scripts across Rewards and Admin.
Production Firebase write, browser E2E, Render and GitHub deployment not tested here.
npm dependency resolution failed locally (EAI_AGAIN registry.npmjs.org). No package versions were upgraded; the 20 reported vulnerabilities are not resolved. Audit workflow is new and has not been run.
Version sync on other pages may need a hard refresh because their existing script URL cache keys remain unchanged.
Scheduler results are in memory and disappear on restart; configuration flags do not prove external service functionality.
The Compliance Lock stays enforced; this release does not open the campaign or alter the official draw or winner history.
