const backend = 'https://azobss-backend.onrender.com';
const myTime = new Intl.DateTimeFormat('ms-MY', {timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', hour12: false});
const myVisitTime = new Intl.DateTimeFormat('ms-MY', {timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
const number = new Intl.NumberFormat('ms-MY');
const localDay = () => new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

async function request(path, options = {}) {
  const response = await fetch(backend + path, {...options, cache: 'no-store', signal: AbortSignal.timeout(12000)});
  if (!response.ok) throw Object.assign(new Error('Statistik tidak dapat dimuatkan.'), {status: response.status});
  return response.json();
}

function browserForDay(day) {
  const key = 'azobssDailyBrowser';
  const saved = JSON.parse(localStorage.getItem(key) || 'null');
  if (saved?.day === day && typeof saved.id === 'string') return saved.id;
  const id = crypto.randomUUID();
  localStorage.setItem(key, JSON.stringify({day, id}));
  return id;
}

export function startSiteActivity({auth, onAuthStateChanged, getProfile, isAdmin}) {
  if (!['https://www.azobss.com', 'https://azobss.com'].includes(location.origin) || /^\/admin(?:\/|$)/i.test(location.pathname)) return;
  const home = document.querySelector('[data-site-activity-home]');
  let sending = false, retryAfter = 0, homeRequest = 0;
  async function recordVisit() {
    if (document.visibilityState !== 'visible' || sending || Date.now() < retryAfter) return;
    const user = auth.currentUser, day = localDay();
    const account = user?.uid || '';
    const receiptKey = 'azobssDailyVisitRecorded';
    try {
      const recorded = JSON.parse(localStorage.getItem(receiptKey) || 'null');
      if (recorded?.day === day && recorded.adminFilter === true && (!account || recorded.account === account)) return;
      sending = true;
      const headers = {'Content-Type': 'application/json'};
      if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
      const browser = navigator.locks?.request
        ? await navigator.locks.request('azobss-daily-visit', () => browserForDay(day))
        : browserForDay(day);
      const result = await request('/api/site-activity/visit', {method: 'POST', headers, body: JSON.stringify({browser})});
      localStorage.setItem(receiptKey, JSON.stringify({day: result.day, account, adminFilter: true}));
    } catch (_) {
      retryAfter = Date.now() + 60000;
    } finally {
      sending = false;
      if ((auth.currentUser?.uid || '') !== account) await recordVisit();
    }
  }

  async function updateHome() {
    if (!home) return;
    const user = auth.currentUser, current = ++homeRequest;
    if (!user || !isAdmin(getProfile())) {home.hidden = true; return;}
    try {
      const token = await user.getIdToken();
      const info = await request('/api/admin/site-activity?summary=1', {headers: {Authorization: 'Bearer ' + token}});
      if (current !== homeRequest || auth.currentUser?.uid !== user.uid) return;
      home.querySelector('[data-today-visitors]').textContent = number.format(info.totals.visits);
      home.querySelector('[data-today-signups]').textContent = number.format(info.totals.signups);
      home.hidden = false;
    } catch (_) {
      if (current === homeRequest) home.hidden = true;
    }
  }

  onAuthStateChanged(auth, user => {
    if (!user && home) home.hidden = true;
    recordVisit().then(updateHome);
  });
  window.addEventListener('azobss:auth-state-ready', () => {recordVisit().then(updateHome);});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recordVisit().then(updateHome);
  });
  // Visiting continuously across midnight starts a new MYT day without a reload.
  setInterval(() => recordVisit(), 60000);
}

export function mountSiteActivityReport(report, getToken) {
  const date = report.querySelector('#activity-date');
  const views = report.querySelectorAll('[data-activity-kind]');
  let kind = new URLSearchParams(location.search).get('kind') === 'signups' ? 'signups' : 'visits';
  const status = report.querySelector('[role="status"]');
  const body = report.querySelector('tbody');
  const columns = report.querySelector('thead tr');
  const title = report.querySelector('[data-activity-title]');
  const total = report.querySelector('[data-activity-total]');
  const more = report.querySelector('#activity-more');
  const login = report.querySelector('[data-auth-open]');
  const content = report.querySelector('[data-report-content]');
  let next = '', generation = 0, loading = false;

  function cell(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (tag === 'th') node.scope = 'col';
    return node;
  }

  function visitAccount(item) {
    return item.username || (item.signedIn ? 'Log masuk' : 'Tetamu');
  }

  function groupedVisitCells(item) {
    const account = visitAccount(item);
    const ip = item.ip || '—';
    const details = document.createElement('details');
    details.className = 'site-activity-visit-times';
    const summary = document.createElement('summary');
    summary.textContent = `${number.format(item.times.length)} rekod`;
    summary.setAttribute('aria-label', `${summary.textContent} untuk ${account}, IP ${ip}`);
    const times = document.createElement('ul');
    for (const at of item.times) {
      const time = document.createElement('li');
      time.textContent = myVisitTime.format(at);
      times.append(time);
    }
    details.append(summary, times);
    const history = document.createElement('td');
    history.append(details);
    return [cell('td', account), cell('td', ip), history];
  }

  async function load(append = false) {
    if (append && (loading || !next)) return;
    const current = ++generation, type = kind;
    loading = true;
    more.disabled = true;
    status.textContent = 'Memuatkan statistik…';
    if (!append) {
      body.replaceChildren();
      next = '';
      total.textContent = '—';
      title.textContent = type === 'visits' ? 'Pelawat pada tarikh dipilih' : 'Pendaftaran pada tarikh dipilih';
      const labels = type === 'visits' ? ['Masa lawatan pertama', 'Alamat IP', 'Akaun semasa lawatan'] : ['Masa daftar', 'Nama pengguna', 'Pengesahan e-mel'];
      columns.replaceChildren(...labels.map(label => cell('th', label)));
      for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.activityKind === type));
    }
    try {
      const token = await getToken();
      if (!token) throw Object.assign(new Error(), {status: 401});
      const params = new URLSearchParams({kind: type});
      if (type === 'visits') params.set('group', 'account-ip');
      if (date.value) params.set('date', date.value);
      if (append) params.set('cursor', next);
      const data = await request('/api/admin/site-activity?' + params, {headers: {Authorization: 'Bearer ' + token}});
      if (current !== generation) return;
      date.min = data.oldest;
      date.max = data.today;
      date.value = data.date;
      total.textContent = number.format(data.totals[type]);
      const grouped = type === 'visits' && data.grouped === true;
      if (grouped && !append) {
        columns.replaceChildren(...['Akaun semasa lawatan', 'Alamat IP', 'Jumlah & waktu lawatan'].map(label => cell('th', label)));
      }
      for (const item of data.items) {
        const row = document.createElement('tr');
        if (grouped) row.append(...groupedVisitCells(item));
        else {
          const time = myTime.format(item.atMs);
          const values = type === 'visits'
            ? [time, item.ip || '—', visitAccount(item)]
            : [time, item.username, item.verified ? 'Disahkan' : 'Belum disahkan'];
          row.append(...values.map(value => cell('td', value)));
        }
        body.append(row);
      }
      next = data.next;
      status.textContent = body.childElementCount ? '' : 'Tiada rekod pada tarikh ini.';
      if (login) login.hidden = true;
      content.hidden = false;
    } catch (error) {
      if (current !== generation) return;
      if ([401, 403].includes(error.status)) {
        body.replaceChildren();
        content.hidden = true;
        if (login) login.hidden = error.status !== 401;
        status.textContent = 'Log masuk menggunakan akaun admin AZOBSS untuk melihat statistik ini.';
      } else status.textContent = 'Statistik tidak dapat dimuatkan. Cuba muat semula.';
    } finally {
      if (current === generation) {
        loading = false;
        more.disabled = !next;
        more.hidden = !next;
      }
    }
  }

  date.addEventListener('change', () => load());
  for (const button of views) button.addEventListener('click', () => {
    if (button.dataset.activityKind === kind) return;
    kind = button.dataset.activityKind;
    const url = new URL(location.href);
    if (report.id === 'siteactivity') url.searchParams.set('tab', 'siteactivity');
    if (kind === 'signups') url.searchParams.set('kind', kind);
    else url.searchParams.delete('kind');
    history.replaceState(history.state, '', url);
    load();
  });
  report.querySelector('#activity-refresh').addEventListener('click', () => load());
  more.addEventListener('click', () => load(true));
  function reset() {
    generation++;
    next = '';
    loading = false;
    body.replaceChildren();
    columns.replaceChildren();
    content.hidden = true;
    more.hidden = true;
    status.textContent = 'Log masuk menggunakan akaun admin AZOBSS untuk melihat statistik ini.';
  }
  return {load, reset};
}

const standalone = document.querySelector('[data-site-activity-standalone]');
if (standalone) {
  const {load, reset} = mountSiteActivityReport(standalone, () => window.azobssWaitForFirebaseAuthToken?.(false, 8000));
  let started = false;
  const start = () => { started = true; return load(); };
  window.addEventListener('azobss:auth-state-ready', event => {
    if (event.detail?.loggedIn === false) reset();
    start();
  });
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', () => {if (!started) start();}, {once: true});
}
