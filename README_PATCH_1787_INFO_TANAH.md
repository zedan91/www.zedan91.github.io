AZOBSS v1787 — Info Tanah navigation label
Base: v1786 (apply v1786 first, then this patch).
The three shared/admin/Rewards files are from v1785 (their Git blob hashes matched main at fb0eb48d).
The public page is from v1786, retaining the manual packages.
1. Back up the website. Extract the patch into the website root, overwriting the four matching files only if no later custom changes exist.
2. From the website root run: node UPDATE-INFO-TANAH-NAV-v1787.cjs
   This updates matching static HTML navbar links and old version query strings for shared auth across the remaining site.
3. Review changed files, then deploy using your normal workflow. Refresh with Ctrl+F5.
No URL, role, price, checkout, or backend change is intended. PA/BM stays unchanged.
Only the shared navbar and three known pages were edited directly; the script handles remaining static HTML when run on the complete baseline.
No live deployment or browser test was performed.
