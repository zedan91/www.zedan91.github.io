(function (window) {
  'use strict';

  const statusUrl = 'https://azobss-render-wake.zedan9107.workers.dev/status';
  const healthUrl = 'https://azobss-backend.onrender.com/api/pc-shop/health';
  const checkInterval = 10000;
  const wakeTimeout = 75000;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  let sleepCheck;
  let waking;

  function checkSleep() {
    if (!sleepCheck) {
      sleepCheck = fetch(statusUrl, {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(2500)
      }).then(response => response.ok ? response.json() : null)
        .then(result => result?.status === 'asleep')
        .catch(() => false)
        .finally(() => { sleepCheck = undefined; });
    }
    return sleepCheck;
  }

  async function wakeRender() {
    const deadline = Date.now() + wakeTimeout;
    while (Date.now() < deadline) {
      const nextCheck = Date.now() + checkInterval;
      try {
        const response = await fetch(healthUrl, {
          cache: 'no-store', credentials: 'omit',
          signal: AbortSignal.timeout(Math.min(checkInterval, deadline - Date.now()))
        });
        const data = response.ok ? await response.json() : null;
        if (data?.ok === true && data.apiVersion === 'pc-shop-v1') return;
      } catch (_) {}
      await pause(Math.max(0, Math.min(nextCheck, deadline) - Date.now()));
    }
    throw new Error('Pelayan belum sedia. Cuba lagi sebentar.');
  }

  async function wait(status, {
    waiting = 'Pelayan sedang diaktifkan.',
    stillWaiting = 'Pelayan masih diaktifkan. Proses diteruskan apabila sedia.'
  } = {}) {
    if (!waking) {
      if (!await checkSleep()) return;
      if (!waking) {
        waking = {
          startsAt: Date.now(),
          ready: wakeRender().finally(() => { waking = undefined; })
        };
      }
    }
    const { startsAt, ready } = waking;
    let message;
    let timer;
    const wasHidden = status?.hidden;
    if (status?.isConnected) {
      status.hidden = false;
      message = document.createElement('span');
      const label = document.createElement('span');
      const remaining = document.createElement('span');
      remaining.setAttribute('aria-hidden', 'true');
      label.textContent = waiting;
      message.append(label, remaining);
      status.append(message);
      const tick = () => {
        const seconds = Math.max(0, Math.ceil((startsAt + checkInterval - Date.now()) / 1000));
        if (seconds) {
          remaining.textContent = ' Semakan seterusnya dalam ' + seconds + ' saat.';
        } else {
          label.textContent = stillWaiting;
          remaining.textContent = '';
          clearInterval(timer);
        }
      };
      tick();
      if (Date.now() < startsAt + checkInterval) timer = setInterval(tick, 1000);
    }
    try {
      await ready;
    } finally {
      clearInterval(timer);
      if (message && message.parentNode === status) {
        message.remove();
        if (wasHidden && !status.childNodes.length) status.hidden = true;
      }
    }
  }

  window.AZOBSSRenderWake = { wait };
})(window);
