/* AZOBSS public pages. The build number comes from the page, never from a cached checker. */
(() => {
  'use strict';
  if (window.top !== window || !/^https?:$/.test(location.protocol)) return;
  const auth = document.querySelector('script[src*="/azobss-global-auth.js?"]');
  if (!auth) return;
  const current = Number(new URL(auth.src).searchParams.get('v'));
  if (!Number.isSafeInteger(current) || current < 1) return;

  // Revalidate static documents on subsequent navigations, including the first visit
  // to another page still in the HTTP cache. No dependency on service worker support.
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/azobss-page-worker.js', {updateViaCache:'none'}).catch(() => {});
  }

  const protectedPath = /^\/(?:admin|staff|checkout|cart|PA-BM)(?:\/|$)/i;
  const safeURL = () => !protectedPath.test(location.pathname) &&
    !location.search && !/(?:[?=&]|pay|checkout|bill|callback|token|order|auth)/i.test(location.hash);
  if (!safeURL()) return;

  let changed = false, lastAction = 0, checking = false, checkedAt = 0;
  const mark = () => { changed = true; };
  const touch = () => { lastAction = Date.now(); };
  for (const name of ['input','change','submit','compositionstart','drop']) {
    document.addEventListener(name, mark, true);
  }
  // Button-driven configurations such as a PC build can change without an input event.
  document.addEventListener('click', event => {
    if (event.target.closest?.('button,[role=button],input,select,textarea,[contenteditable]')) mark();
  }, true);
  for (const name of ['keydown','pointerdown','touchstart','wheel','scroll']) {
    window.addEventListener(name, touch, {passive:true, capture:true});
  }
  function idle() {
    if (changed || document.hidden || !safeURL() || navigator.onLine === false ||
        Date.now() - lastAction < 3000 || document.fullscreenElement) return false;
    if (document.activeElement?.matches('input,select,textarea,[contenteditable]')) return false;
    if ([...document.querySelectorAll('dialog[open],[role=dialog],.modal.open,.auth-modal.is-open,[aria-modal=true]')]
        .some(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')) return false;
    if ([...document.querySelectorAll('video,audio')].some(node => !node.paused && !node.ended)) return false;
    return ![...document.querySelectorAll('input:not([type=hidden]),textarea,select')].some(el => {
      if (!el.getClientRects().length) return false;
      if (el.tagName === 'SELECT') return [...el.options].some(o => o.selected !== o.defaultSelected) &&
        (el.selectedIndex > 0 || [...el.options].some(o => o.defaultSelected));
      return /^(checkbox|radio)$/.test(el.type) ? el.checked !== el.defaultChecked : el.value !== el.defaultValue;
    });
  }

  async function read(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, {cache:'no-store', credentials:'omit', redirect:'error',
        referrerPolicy:'no-referrer', signal:controller.signal});
      if (response.status !== 200) throw Error('Update unavailable');
      return await response.text();
    } finally { clearTimeout(timer); }
  }

  async function check() {
    if (checking || changed || document.hidden || navigator.onLine === false ||
        !safeURL() || Date.now() - checkedAt < 10000) return;
    checking = true;
    checkedAt = Date.now();
    try {
      const meta = JSON.parse(await read('/package.json?azCheck=' + Math.floor(checkedAt / 60000)));
      const latest = Number(/^1\.0\.(\d+)$/.exec(meta.version)?.[1]);
      if (meta.name !== 'azobss-docs' || !Number.isSafeInteger(latest) || latest <= current || !idle()) return;
      const path = location.pathname;
      const key = 'azobss:refresh:' + path;
      // During rollout the release number may reach an edge before the HTML.
      // Permit only one reload per target build in a tab, even if the edge stays stale.
      if (Number(sessionStorage.getItem(key)) >= latest) return;
      const html = await read(path + '?azCheck=' + latest);
      const published = Number(/<script\b[^>]*\bsrc=["']\/assets\/js\/azobss-global-auth\.js\?v=(\d+)\b/i.exec(html)?.[1]);
      if (published !== latest || location.pathname !== path || !idle()) return;
      sessionStorage.setItem(key, String(latest));
      location.reload();
    } catch (_) { /* Keep the current page when offline or storage is unavailable. */ }
    finally { checking = false; }
  }
  window.addEventListener('pageshow', check);
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 60000);
  check();
})();
