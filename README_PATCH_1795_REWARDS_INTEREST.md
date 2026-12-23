# AZOBSS Rewards v1795 — Interest registration

Baseline: v1794 production, SHA-256 32a8b1624452a67311ff02c197c2f2a4c01ea1a8d39c48a231073b59975f1ced.

- Set `AZOBSS_REWARDS_INTEREST_OPEN=true` on the dedicated Lucky Draw backend to allow free monthly interest registration when the existing registration setting is checked and the official compliance flag is false.
- Verified customer expressly accepts the bilingual interest privacy notice before a profile and token are created. The retained 100/200/50 tasks record interest independently from official competition entries. Completing 350 points is displayed as interest completed. A new calendar month starts a new interest record.
- Existing referral checks and duplicate controls remain. Visitors must confirm interest consent before a referral or share can be credited.
- Interest collections use unique names: `azobssRewardsInterestMonths` with subcollections `azobssInterestProfiles`, `azobssInterestTokens`, `azobssInterestLocks`, `azobssInterestReviews`; separate `azobssInterestReferralClaims`. All stored records have an expiresAt timestamp 90 days after the end of the relevant calendar month. Enable and verify Firestore TTL for each of the five unique collection groups. The pre-existing temporary security guard TTL remains active.
- Interest records cannot create official participants, submit the official quiz or select a winner. The official campaign configuration, scheduled runner, prize records, historical winners and compliance flag are retained. Interest points have no monetary value and grant no official entry by themselves. Opening a compliant official campaign will require its own eligibility and entry conditions.
- Public UI distinguishes interest registration from the official draw and includes a bilingual privacy notice. The official scheduler still stays paused while `AZOBSS_REWARDS_COMPLIANCE_APPROVED=false`.
- Verify real staged Firebase, customer consent, 100/300/350 interest points, expiry, duplicate control, official mutation denial and all regressions before production publication. Verify the TTL configuration and the owner-authorized interest flag before opening public interest registration.

