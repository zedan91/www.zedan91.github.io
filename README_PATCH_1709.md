# AZOBSS v1709 - Compact Custom PC navigation

Apply over v1708 (incremental) or v1706/v1707/v1708 (cumulative). Extract into website root and replace matching files.

- Custom PC uses an intrinsic-width grid column, 10px horizontal padding and no text wrapping.
- Six desktop navigation columns; mobile navigation wraps naturally, with Custom PC retaining its intrinsic width and 7px horizontal padding.
- Both PC-Build and Build-Sendiri pages use cache-buster 1709.
- No catalogue, pricing, sync or backend changes from v1708.
- 18/18 targeted Node regression tests passed. Headless Chromium could not launch successfully in this environment; visual browser and live deployment checks remain pending.
