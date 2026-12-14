AZOBSS v1752 UI candidate — apply to v1751 only.
Extract PA-BM/index.html and assets/js/azobss-pabm-payment-wait-v1752.js to matching repository paths.
The test is optional, run node tests/pabm-payment-wait-v1752.test.cjs.
Adds animated spinner, 10-second display estimate, continued waiting message and safe reload option.
Does not create, cancel, reopen or mark paid any bill. Does not modify cart, storage, verify API or existing payment owner.
Full payment recovery fix is NOT included: original assets/js/azobss-pabm-storefront.js was unavailable because full ZIP was incomplete and exceeds materialization size limit.
Do not treat countdown as verification timeout or evidence of cancellation.
No version badge bump; no live payment test. Node syntax check and 4 mocked UI scenarios pass.
