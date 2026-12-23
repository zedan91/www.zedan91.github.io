# AZOBSS Rewards v1794 — Objective quiz and random draw (staging only)

Baseline: verified production v1793 (8373 files, SHA-256 654472de7a4a27ea76e43477b0a522d479f8a40b8dd2eba77dd44d380d0970f7).

- Retains 100 account + 200 referral + 50 share points. Completing 350 points unlocks five bilingual multiple-choice questions.
- All five answers must be correct. A failed attempt has a one-minute retry interval. The server provides questions and choices only, evaluates answers, stores score and attempt counts (without storing selected answers), and writes exactly one entry transactionally after a pass. Existing active pre-quiz reward entries must pass before qualifying; historical official winners remain immutable.
- The scheduled draw selects randomly with `crypto.randomInt` among valid quiz-qualified entries at the established deadline. Incomplete, deleted, late and pre-quiz entries do not count toward the active pool. Existing participant edit restrictions remain.
- Existing anti-abuse controls apply to the quiz; the optional Turnstile action is `rewards_quiz`. The quiz is disabled while the compliance lock is active. No change to other payment, PC catalog, document or ERP business logic.
- Public and admin text amended to reflect quiz and random selection. Root and Rewards backend versions are 1794; shared auth cache references are refreshed.
- This is a staging-only package. Do not submit it to the GitHub ZIP watcher until production deployment is expressly due. Keep `AZOBSS_REWARDS_COMPLIANCE_APPROVED=false` until the approved campaign/legal/privacy review is recorded.
- The quiz is an entry condition; the random draw still determines the winner. Section 4(1)(h) of the Common Gaming Houses Act 1953 and the Lotteries Act 1952 need review for the exact mechanism, including non-monetary referral/share tasks. The implementation is not a legal approval.
- Privacy notice includes score and attempt timestamps. Production Guard TTL is independently configured; broader retention and campaign terms must be approved and implemented before opening. See the owner compliance review outside the website archive.

## References

- Common Gaming Houses Act 1953: https://lom.agc.gov.my/ilims/upload/portal/akta/LOM/EN/Act%20289.pdf
- Lotteries Act 1952: https://lom.agc.gov.my/ilims/upload/portal/akta/LOM/EN/Act%20288.pdf
- Malaysia Personal Data Protection Commissioner: https://www.pdp.gov.my/en/akta/pdp-act-2010-en/

