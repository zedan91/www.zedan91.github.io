(function (window) {
  'use strict';

  const statusUrl = 'https://azobss-render-wake.zedan9107.workers.dev/status';
  const healthUrl = 'https://azobss-backend.onrender.com/api/pc-shop/health';
  const sessionKey = 'azobss.render.confirmed-sleep';
  const checkInterval = 10000;
  const wakeTimeout = 75000;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  let sleepCheck;
  let waking;

  function confirmedStart() {
    try {
      const saved = Number(sessionStorage.getItem(sessionKey));
      const age = Date.now() - saved;
      if (age >= 0 && age < wakeTimeout) return saved;
    } catch (_) {}
    return 0;
  }

  function saveStart(value) {
    try {
      if (value) sessionStorage.setItem(sessionKey, String(value));
      else sessionStorage.removeItem(sessionKey);
    } catch (_) {}
  }

  function checkSleep() {
    if (!sleepCheck) {
      sleepCheck = fetch(statusUrl, {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(2500)
      }).then(response => response.ok ? response.json() : null)
        .then(result => result?.status || 'unknown')
        .catch(() => 'unknown')
        .finally(() => { sleepCheck = undefined; });
    }
    return sleepCheck;
  }

  async function wakeRender(wake) {
    const deadline = wake.startsAt + wakeTimeout;
    while (Date.now() < deadline) {
      wake.nextCheck = Math.min(Date.now() + checkInterval, deadline);
      try {
        const response = await fetch(healthUrl, {
          cache: 'no-store', credentials: 'omit',
          signal: AbortSignal.timeout(Math.max(1, wake.nextCheck - Date.now()))
        });
        const data = response.ok ? await response.json() : null;
        if (data?.ok === true && data.apiVersion === 'pc-shop-v1') return;
      } catch (_) {}
      await pause(Math.max(0, wake.nextCheck - Date.now()));
    }
    throw new Error('Pelayan belum sedia. Cuba lagi sebentar.');
  }

  async function wait(status, {
    anchor,
    signal,
    waiting = 'Pelayan sedang diaktifkan.',
    stillWaiting = 'Pelayan masih diaktifkan.'
  } = {}) {
    signal?.throwIfAborted();
    if (!waking) {
      const detected = await checkSleep();
      signal?.throwIfAborted();
      if (!waking) {
        if (detected === 'awake') {
          saveStart(0);
          return false;
        }
        const startsAt = confirmedStart() || (detected === 'asleep' ? Date.now() : 0);
        if (!startsAt) return false;
        saveStart(startsAt);
        const wake = { startsAt, nextCheck: 0 };
        wake.ready = wakeRender(wake).finally(() => {
          saveStart(0);
          waking = undefined;
        });
        waking = wake;
      }
    }
    const wake = waking;
    let inlineStatus;
    if (anchor?.isConnected) {
      inlineStatus = document.createElement('p');
      inlineStatus.className = 'pabm-direct-status';
      inlineStatus.setAttribute('role', 'status');
      anchor.after(inlineStatus);
      status = inlineStatus;
    }

    let message;
    let timer;
    let abort;
    const wasHidden = status?.hidden;
    if (status?.isConnected) {
      status.hidden = false;
      message = document.createElement('span');
      const label = document.createElement('span');
      const remaining = document.createElement('span');
      remaining.setAttribute('aria-hidden', 'true');
      message.append(label, remaining);
      status.append(message);
      const tick = () => {
        const seconds = Math.max(1, Math.ceil((wake.nextCheck - Date.now()) / 1000));
        const copy = Date.now() >= wake.startsAt + checkInterval ? stillWaiting : waiting;
        if (label.textContent !== copy) label.textContent = copy;
        remaining.textContent = ' Semakan seterusnya dalam ' + seconds + ' saat.';
      };
      tick();
      timer = setInterval(tick, 1000);
    }
    try {
      if (signal) {
        await Promise.race([wake.ready, new Promise((_, reject) => {
          abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, { once: true });
        })]);
      } else {
        await wake.ready;
      }
      return true;
    } finally {
      if (abort) signal.removeEventListener('abort', abort);
      clearInterval(timer);
      if (inlineStatus) {
        inlineStatus.remove();
      } else if (message && message.parentNode === status) {
        message.remove();
        if (wasHidden && !status.childNodes.length) status.hidden = true;
      }
    }
  }

  window.AZOBSSRenderWake = { wait };
})(window);
