import { getApps } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import { applyPriceAdjustment, getCachedPriceAdjustment, waitForPriceAdjustment } from './azobss-user-price-adjustment.js?v=1525';

const CART_PREFIX = 'azobss_pabm_store_cart_v1_';
const PAYMENT_CART_BACKUP_PREFIX = 'azobss_pabm_payment_cart_backup_v1_';
const PAYMENT_CART_BACKUP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PAID_CART_CLEAR_MARKER_KEY_1371 = 'azobss_pabm_paid_cart_clear_v1371';
const BACKEND_BASE = window.AZOBSS_BACKEND_URL || (
  /^(?:127\.0\.0\.1|localhost)$/.test(window.location.hostname)
    ? window.location.origin
    : 'https://azobss-backend.onrender.com'
);
const CHECKOUT_API_VERSION = 11;
const CART_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_CART_ITEMS = 50;
const PRODUCT_TYPES = new Set(['PA', 'BM', 'SBM', 'GPS', 'NDCDB', 'NDCDB_C3', 'SYIT_PIAWAI']);
const PRODUCT_LABELS = {
  PA: 'PA',
  BM: 'BM',
  SBM: 'SBM',
  GPS: 'GPS',
  NDCDB: 'Lot Kadaster Berdigit',
  NDCDB_C3: 'Lot Kadaster Berdigit C3',
  SYIT_PIAWAI: 'Syit Piawai (Gambar)'
};
const AREA_LABELS = {
  FULL_SHEET: '90%+ keluasan 1 syit',
  AREA_BASED: 'Harga mengikut peratus keluasan'
};
const STATE_LABELS = {
  JOHOR: 'Johor',
  KEDAH: 'Kedah',
  KELANTAN: 'Kelantan',
  MELAKA: 'Melaka',
  'NEGERI SEMBILAN': 'N. Sembilan',
  PAHANG: 'Pahang',
  PERAK: 'Perak',
  PERLIS: 'Perlis',
  'PULAU PINANG': 'P. Pinang',
  SABAH: 'Sabah',
  SARAWAK: 'Sarawak',
  SELANGOR: 'Selangor',
  TERENGGANU: 'Terengganu',
  'WILAYAH PERSEKUTUAN KUALA LUMPUR': 'W.P. KL',
  'WILAYAH PERSEKUTUAN LABUAN': 'W.P. Labuan',
  'WILAYAH PERSEKUTUAN PUTRAJAYA': 'W.P. Putrajaya'
};
const JUPEM_STATE_CODES = {
  JOHOR: '01',
  KEDAH: '02',
  KELANTAN: '03',
  MELAKA: '04',
  'NEGERI SEMBILAN': '05',
  PAHANG: '06',
  'PULAU PINANG': '07',
  PERAK: '08',
  PERLIS: '09',
  SELANGOR: '10',
  TERENGGANU: '11',
  SABAH: '12',
  SARAWAK: '13',
  'WILAYAH PERSEKUTUAN KUALA LUMPUR': '14',
  'WILAYAH PERSEKUTUAN LABUAN': '15',
  'WILAYAH PERSEKUTUAN PUTRAJAYA': '16'
};

let auth = null;
const JUPEM_PRICE_KEYS = ['pa','bmSbm','syitPiawai','paBm','lotKadaster'];
let priceAdjustmentPercents = Object.fromEntries(JUPEM_PRICE_KEYS.map(key=>[key,Number(getCachedPriceAdjustment(key).percent || 0)]));
function jupemPricePercents(adjustment) {
  const map = adjustment?.percentByCategory || {};
  return Object.fromEntries(JUPEM_PRICE_KEYS.map(key=>[key,Number(map[key] ?? map.paBm ?? 0)]));
}
function priceCategoryForType(type) {
  return ({PA:'pa',BM:'bmSbm',SBM:'bmSbm',SYIT_PIAWAI:'syitPiawai',NDCDB:'lotKadaster',NDCDB_C3:'lotKadaster',GPS:'paBm'})[String(type || '').trim().toUpperCase()] || 'paBm';
}

function pricePercentForType(type) {
  return Number(priceAdjustmentPercents[priceCategoryForType(type)] || 0);
}

async function getPaBmAuthToken(forceRefresh = false) {
  if (!auth) return '';
  let user = auth.currentUser;
  if (!user) {
    user = await new Promise((resolve) => {
      let settled = false;
      let unsubscribe = null;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (typeof unsubscribe === 'function') unsubscribe();
        resolve(value || null);
      };
      const timer = window.setTimeout(() => finish(auth.currentUser), 4000);
      unsubscribe = onAuthStateChanged(auth, (nextUser) => {
        window.clearTimeout(timer);
        finish(nextUser);
      }, () => {
        window.clearTimeout(timer);
        finish(null);
      });
    });
  }
  return user ? user.getIdToken(Boolean(forceRefresh)) : '';
}

async function getFreshCheckoutAuthToken() {
  if (!auth) return '';
  let user = auth.currentUser;
  if (!user) {
    await getPaBmAuthToken(false).catch(() => '');
    user = auth.currentUser;
  }
  if (!user) return '';
  try { await user.reload(); } catch (_) {}
  try { return await user.getIdToken(true); } catch (_) {}
  try { return await user.getIdToken(false); } catch (_) {}
  return '';
}

async function postPaBmCheckoutWithAuthRetry(payload) {
  let token = await getFreshCheckoutAuthToken();
  if (!token) throw new Error('Sesi log masuk pembayaran belum tersedia. Sila log masuk semula.');
  const send = (authToken) => fetch(`${BACKEND_BASE}/api/toyyib/create-pa-bm-bill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + authToken },
    body: JSON.stringify(payload)
  });
  let response = await send(token);
  if (response.status !== 401) return response;
  token = await getFreshCheckoutAuthToken();
  if (!token) return response;
  return send(token);
}
let paymentButton = null;
let adminTestPaymentButton = null;
let totalObserver = null;
let cartButtonObserver = null;
let cartButtonSyncTimer = null;
let cartDraftSyncTimer = null;
let cartDraftSyncBusy = false;
let cartDraftSyncQueued = false;

function savedUser() {
  try {
    return typeof window.getSavedUser === 'function' ? (window.getSavedUser() || null) : null;
  } catch (_) {
    return null;
  }
}

function userKey() {
  const firebaseUser = auth && auth.currentUser;
  const localUser = savedUser() || {};
  // v1253: keep the cart owner key stable while Firebase Auth is hydrating.
  // Previously firebase uid was preferred first. A click made before auth.currentUser
  // became available could write to the username/local key, then the next render
  // switched to the uid key and the newly-added item appeared to vanish.
  return String(localUser.usernameKey || localUser.username || localUser.uid || (firebaseUser && firebaseUser.uid) || '').trim();
}

function cartKey() {
  return CART_PREFIX + (userKey() || 'guest');
}

function paidCartOwnerAliases1371() {
  const aliases = new Set(['guest']);
  const localUser = savedUser() || {};
  [localUser.usernameKey, localUser.username, localUser.userName, localUser.uid, auth && auth.currentUser && auth.currentUser.uid].forEach((value) => {
    const raw = String(value || '').trim();
    if (raw) { aliases.add(raw); aliases.add(raw.toLowerCase()); }
  });
  return Array.from(aliases).filter(Boolean);
}
function readRecentPaidCartClearMarker1371() {
  try {
    const direct = typeof window.azobssReadPaBmPaidCartClearMarker1371 === 'function'
      ? window.azobssReadPaBmPaidCartClearMarker1371()
      : null;
    if (direct) return direct;
  } catch (_) {}
  try {
    const marker = JSON.parse(localStorage.getItem(PAID_CART_CLEAR_MARKER_KEY_1371) || 'null');
    if (marker && Number(marker.at) && Date.now() - Number(marker.at) <= 10 * 60 * 1000) return marker;
  } catch (_) {}
  return null;
}
function clearPaidBrowserStorageAliases1371() {
  const aliases = paidCartOwnerAliases1371();
  try {
    aliases.forEach((alias) => {
      localStorage.removeItem(CART_PREFIX + alias);
      localStorage.removeItem(PAYMENT_CART_BACKUP_PREFIX + alias);
    });
    localStorage.removeItem('azobss_pa_bm_pending_return');
  } catch (_) {}
  try {
    sessionStorage.removeItem('azobss_pa_bm_pending_order_id');
    sessionStorage.removeItem('azobss_pa_bm_pending_bill_code');
  } catch (_) {}
}

function openLogin() {
  if (typeof window.openSiteAuth === 'function') {
    window.openSiteAuth('signin');
    return;
  }
  const button = document.getElementById('siteSignInButton');
  if (button) button.click();
}

function requireLogin() {
  // v1253: adding to the local cart must not fail just because Firebase Auth has
  // not finished restoring its session yet. AZOBSS already has a saved signed-in
  // profile at this point; checkout still performs the stricter Firebase token check.
  if ((auth && auth.currentUser) || savedUser() || (typeof window.hasSavedLogin === 'function' && window.hasSavedLogin())) return true;
  openLogin();
  return false;
}

function guardCartAction(event) {
  const target = event.target.closest('#downloadTifButton, [data-benchmark-record], [data-pabm-product-add]');
  if (!target || (auth && auth.currentUser) || savedUser() || (typeof window.hasSavedLogin === 'function' && window.hasSavedLogin())) return;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  const message = target.id === 'downloadTifButton'
    ? document.getElementById('paError')
    : target.matches('[data-pabm-product-add]')
      ? target.closest('[data-pa-bm-panel]')?.querySelector('.request-error')
      : document.getElementById('benchmarkError');
  if (message) message.textContent = 'Sila log masuk sebelum menambah item ke troli anda.';
  openLogin();
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  })[char]);
}

function normalizeType(value) {
  const type = String(value || 'PA').trim().toUpperCase();
  if (!PRODUCT_TYPES.has(type)) throw new Error('Unsupported document category.');
  return type;
}

function normalizeCode(value, type) {
  const raw = String(value || '').trim();
  if (type === 'PA') return raw.toUpperCase().replace(/^PA/i, '').replace(/\.TIF$/i, '').replace(/[^0-9]/g, '');
  if (type === 'NDCDB' || type === 'NDCDB_C3') return raw.replace(/\s+/g, ' ');
  return raw.toUpperCase().replace(/\s+/g, ' ');
}

function normalizeVariant(value, type) {
  if (type !== 'NDCDB' && type !== 'NDCDB_C3') return '';
  const variant = String(value || '').trim().toUpperCase();
  if (variant !== 'FULL_SHEET' && variant !== 'AREA_BASED') {
    throw new Error('Harga keluasan Lot Kadaster tidak sah. Buka semula peta pilihan.');
  }
  return variant;
}

function baseProductPrice(type, variant = '', suppliedAmount = 0) {
  if (type === 'PA') return 5;
  if (type === 'BM' || type === 'SBM') return 3;
  if (type === 'GPS') return 9;
  if (type === 'SYIT_PIAWAI') return 7;
  if (type === 'NDCDB' || type === 'NDCDB_C3') {
    const dynamicAmount = Number(suppliedAmount);
    if (Number.isFinite(dynamicAmount) && dynamicAmount > 0) {
      return Math.max(5, Math.floor(dynamicAmount + 0.5 + Number.EPSILON));
    }
    return variant === 'FULL_SHEET' ? 50 : 15;
  }
  throw new Error('Unsupported document category.');
}
function productPrice(type, variant = '', suppliedAmount = 0) {
  return applyPriceAdjustment(baseProductPrice(type, variant, suppliedAmount), pricePercentForType(type));
}

function decodeSelectionTokenPayload(token) {
  try {
    const body = String(token || '').split('.')[0];
    if (!body) return null;
    const base64 = body.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(body.length / 4) * 4, '=');
    return JSON.parse(decodeURIComponent(Array.from(atob(base64), (char) => '%' + char.charCodeAt(0).toString(16).padStart(2, '0')).join('')));
  } catch (_) {
    return null;
  }
}

function selectionAreaRatio(payload) {
  const direct = Number(payload && payload.areaRatio);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const decoded = decodeSelectionTokenPayload(payload && payload.selectionToken);
  const fromToken = Number(decoded && decoded.areaRatio);
  return Number.isFinite(fromToken) && fromToken > 0 ? fromToken : 0;
}

function normalizeItem(payload) {
  const type = normalizeType(payload && (payload.productType || payload.product || payload.type));
  const code = normalizeCode(payload && (payload.itemCode || payload.stationNo || payload.stesen || payload.productId || payload.id), type);
  const negeri = String(payload && (payload.negeri || payload.state) || '').trim().toUpperCase();
  const variant = normalizeVariant(payload && (payload.variant || payload.areaSize), type);
  if (!code || !negeri) throw new Error('Select a state and enter a valid document number.');
  return {
    id: [type, code, negeri, variant].filter(Boolean).join('|'),
    productType: type,
    itemCode: code,
    negeri,
    variant,
    baseAmount: baseProductPrice(type, variant, payload && (payload.baseAmount ?? payload.amount)),
    amount: productPrice(type, variant, payload && (payload.baseAmount ?? payload.amount)),
    priceAdjustmentCategory: priceCategoryForType(type),
    priceAdjustmentPercent: pricePercentForType(type),
    productId: String(payload && (payload.productId || payload.id) || '').trim(),
    stationNo: String(payload && (payload.stationNo || payload.stesen) || '').trim().toUpperCase(),
    jenis: String(payload && payload.jenis || (type === 'SBM' ? '2' : '1')) === '2' ? '2' : '1',
    downloadUrl: String(payload && (payload.downloadUrl || payload.url) || '').trim(),
    filename: String(payload && payload.filename || '').trim(),
    selectionToken: String(payload && payload.selectionToken || '').trim(),
    areaRatio: selectionAreaRatio(payload),
    addedAtMs: Date.now()
  };
}

function readCart() {
  try {
    const rows = JSON.parse(localStorage.getItem(cartKey()) || '[]');
    const now = Date.now();
    if (!Array.isArray(rows)) return [];
    let migrated = false;
    const cleanRows = rows
      .filter((item) => item && now - Number(item.addedAtMs || now) <= CART_MAX_AGE_MS)
      .map((item) => {
        const type = String(item.productType || '').trim().toUpperCase();
        if (!PRODUCT_TYPES.has(type)) return item;
        // A re-carted Pending Payment must keep the exact server-side bill amount.
        // Do not re-price it from a newer profile while the same ToyyibPay bill is being resumed.
        if (item.restoredFromPending === true && item.resumeOrderId && item.resumePaymentUrl) {
          const areaRatio = selectionAreaRatio(item);
          if (Number(item.areaRatio || 0) !== areaRatio) {
            migrated = true;
            return { ...item, areaRatio };
          }
          return item;
        }
        const suppliedBase = Number(item.baseAmount || 0) > 0 ? Number(item.baseAmount) : Number(item.amount || 0);
        const baseAmount = baseProductPrice(type, item.variant, suppliedBase);
        const priceAdjustmentCategory = priceCategoryForType(type);
        const priceAdjustmentPercent = pricePercentForType(type);
        const adjustedAmount = applyPriceAdjustment(baseAmount, priceAdjustmentPercent);
        const areaRatio = selectionAreaRatio(item);
        if (Number(item.baseAmount) === baseAmount && Number(item.amount) === adjustedAmount && Number(item.priceAdjustmentPercent || 0) === priceAdjustmentPercent && String(item.priceAdjustmentCategory || '') === priceAdjustmentCategory && Number(item.areaRatio || 0) === areaRatio) return item;
        migrated = true;
        return { ...item, baseAmount, amount: adjustedAmount, priceAdjustmentCategory, priceAdjustmentPercent, areaRatio };
      })
      .sort((a, b) => Number(b.addedAtMs || 0) - Number(a.addedAtMs || 0))
      .slice(0, MAX_CART_ITEMS);
    if (migrated) localStorage.setItem(cartKey(), JSON.stringify(cleanRows));
    return cleanRows;
  } catch (_) {
    return [];
  }
}

function writeCart(items) {
  const clean = Array.isArray(items) ? items.filter(Boolean).slice(0, MAX_CART_ITEMS) : [];
  localStorage.setItem(cartKey(), JSON.stringify(clean));
  if (!clean.length) clearPaymentCartBackup();
  renderCart();
  scheduleServerCartDraftSync(clean);
  window.dispatchEvent(new CustomEvent('azobss:pabm-cart-updated', { detail: { count: clean.length } }));
}

async function syncServerCartDraftNow(items) {
  if (cartDraftSyncBusy) { cartDraftSyncQueued = true; return false; }
  if (!auth || !auth.currentUser) return false;
  cartDraftSyncBusy = true;
  try {
    let token = await getPaBmAuthToken(false);
    if (!token) token = await getPaBmAuthToken(true);
    if (!token) return false;
    const rows = Array.isArray(items) ? items.filter(Boolean).slice(0, MAX_CART_ITEMS) : readCart();
    const method = rows.length ? 'POST' : 'DELETE';
    const options = {
      method,
      cache:'no-store',
      headers:{ Authorization:'Bearer ' + token, 'Cache-Control':'no-cache' }
    };
    if (rows.length) {
      options.headers['Content-Type']='application/json';
      options.body=JSON.stringify({ items:rows, status:'cart' });
    }
    let response = await fetch(`${BACKEND_BASE}/api/pa-bm/cart-draft`, options);
    if (response.status === 401 || response.status === 403) {
      token = await getPaBmAuthToken(true);
      if (token) { options.headers.Authorization='Bearer ' + token; response = await fetch(`${BACKEND_BASE}/api/pa-bm/cart-draft`, options); }
    }
    return response.ok;
  } catch (error) {
    console.warn('PA/BM server cart draft sync skipped:', error);
    return false;
  } finally {
    cartDraftSyncBusy = false;
    if (cartDraftSyncQueued) {
      cartDraftSyncQueued = false;
      scheduleServerCartDraftSync(readCart(), 250);
    }
  }
}
function scheduleServerCartDraftSync(items = null, delay = 450) {
  if (cartDraftSyncTimer) window.clearTimeout(cartDraftSyncTimer);
  const snapshot = Array.isArray(items) ? items.map(item => ({...item})) : null;
  cartDraftSyncTimer = window.setTimeout(() => {
    cartDraftSyncTimer = null;
    syncServerCartDraftNow(snapshot || readCart());
  }, Math.max(0, Number(delay || 0)));
}

function paymentCartBackupKey() {
  return PAYMENT_CART_BACKUP_PREFIX + (userKey() || 'guest');
}

function savePaymentCartBackup(items, meta = {}) {
  try {
    const rows = Array.isArray(items) ? items.filter(Boolean).slice(0, MAX_CART_ITEMS) : [];
    const marker = readRecentPaidCartClearMarker1371();
    const nextOrder = String(meta.orderId || '').trim();
    const nextBill = String(meta.billCode || '').trim();
    const samePaid = marker && ((nextOrder && marker.orderId === nextOrder) || (nextBill && marker.billCode === nextBill));
    if (marker && !samePaid) {
      localStorage.removeItem(PAID_CART_CLEAR_MARKER_KEY_1371);
      window.__azobssPaBmPaidCartClear1371 = null;
    }
    if (!rows.length) return false;
    localStorage.setItem(paymentCartBackupKey(), JSON.stringify({
      items: rows,
      orderId: String(meta.orderId || ''),
      billCode: String(meta.billCode || ''),
      savedAt: Date.now()
    }));
    return true;
  } catch (_) {
    return false;
  }
}

function readPaymentCartBackup() {
  try {
    const saved = JSON.parse(localStorage.getItem(paymentCartBackupKey()) || '{}');
    const savedAt = Number(saved && saved.savedAt || 0);
    if (!savedAt || Date.now() - savedAt > PAYMENT_CART_BACKUP_MAX_AGE_MS) {
      localStorage.removeItem(paymentCartBackupKey());
      return null;
    }
    const items = Array.isArray(saved && saved.items) ? saved.items.filter(Boolean).slice(0, MAX_CART_ITEMS) : [];
    return items.length ? { ...saved, items } : null;
  } catch (_) {
    return null;
  }
}

function restorePaymentCartBackup() {
  if (readRecentPaidCartClearMarker1371()) {
    clearPaidBrowserStorageAliases1371();
    renderCart();
    return readCart();
  }
  const backup = readPaymentCartBackup();
  if (!backup || !backup.items.length) {
    renderCart();
    return readCart();
  }
  const current = readCart();
  if (current.length) {
    renderCart();
    return current;
  }
  writeCart(backup.items);
  setCartSyncStatus(`Pembayaran belum selesai. ${backup.items.length} item kekal dalam Troli Anda.`);
  return backup.items;
}

function clearPaymentCartBackup() {
  try { localStorage.removeItem(paymentCartBackupKey()); } catch (_) {}
}

const TABLE_CART_BUTTON_SELECTOR = [
  '.pabm-table-cart-button[data-benchmark-record]',
  '.pabm-table-cart-button[data-pa-search-record]',
  '.pabm-table-cart-button[data-gps-record]',
  '.pabm-table-cart-button[data-syit-record]'
].join(',');

function decodeCartButtonPayload(button) {
  if (!button) return null;
  const raw = button.dataset.benchmarkRecord
    || button.dataset.paSearchRecord
    || button.dataset.gpsRecord
    || button.dataset.syitRecord
    || '';
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(raw));
  } catch (_) {
    return null;
  }
}

function cartButtonItemId(button) {
  const payload = decodeCartButtonPayload(button);
  if (!payload) return '';
  try {
    return normalizeItem(payload).id;
  } catch (_) {
    return '';
  }
}

function syncTableCartButtons() {
  const cartIds = new Set(readCart().map((item) => String(item && item.id || '')).filter(Boolean));
  document.querySelectorAll(TABLE_CART_BUTTON_SELECTOR).forEach((button) => {
    const itemId = cartButtonItemId(button);
    const isInCart = !!itemId && cartIds.has(itemId);
    button.classList.toggle('is-in-cart', isInCart);
    button.setAttribute('aria-pressed', isInCart ? 'true' : 'false');
    button.title = isInCart ? 'Tekan lagi untuk buang daripada Troli' : 'Tambah ke Troli';
    const currentLabel = String(button.getAttribute('aria-label') || '').trim();
    if (isInCart) {
      if (!button.dataset.cartOriginalAriaLabel) button.dataset.cartOriginalAriaLabel = currentLabel || 'Tambah ke Troli';
      button.setAttribute('aria-label', 'Item sudah dalam troli. Tekan lagi untuk buang daripada troli');
    } else {
      button.setAttribute('aria-label', button.dataset.cartOriginalAriaLabel || currentLabel || 'Tambah ke Troli');
      delete button.dataset.cartOriginalAriaLabel;
    }
  });
}

function scheduleTableCartButtonSync() {
  if (cartButtonSyncTimer) window.clearTimeout(cartButtonSyncTimer);
  cartButtonSyncTimer = window.setTimeout(() => {
    cartButtonSyncTimer = null;
    syncTableCartButtons();
  }, 20);
}

async function toggleTableCartButton(event) {
  const button = event.target.closest && event.target.closest(TABLE_CART_BUTTON_SELECTOR);
  if (!button || button.dataset.cartToggleBusy === '1') return;

  const payload = decodeCartButtonPayload(button);
  if (!payload) return;

  let itemId = '';
  try {
    itemId = normalizeItem(payload).id;
  } catch (_) {
    return;
  }

  const items = readCart();
  const index = items.findIndex((item) => String(item && item.id || '') === itemId);
  if (index < 0) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();

  const removedItem = items[index];
  items.splice(index, 1);
  button.dataset.cartToggleBusy = '1';
  button.disabled = true;
  writeCart(items);
  setCartSyncStatus('Item berjaya dibuang daripada troli.');

  if (typeof window.azShowToast === 'function') {
    window.azShowToast('Item berjaya dibuang daripada troli.');
  }

  try {
    const removedCount = await removePendingPurchaseItems(removedItem);
    setCartSyncStatus(removedCount
      ? 'Item dan rekod Pending Payment berjaya dibuang.'
      : 'Item berjaya dibuang daripada troli.');
  } catch (error) {
    setCartSyncStatus(error && error.message
      ? error.message
      : 'Item telah dibuang daripada troli, tetapi rekod Pending Payment belum dapat disegerakkan.');
  } finally {
    delete button.dataset.cartToggleBusy;
    button.disabled = false;
    scheduleTableCartButtonSync();
  }
}

function watchTableCartButtons() {
  if (!window.MutationObserver || cartButtonObserver) return;
  cartButtonObserver = new MutationObserver((mutations) => {
    const hasRelevantAddition = mutations.some((mutation) => Array.from(mutation.addedNodes || []).some((node) => {
      if (!(node instanceof Element)) return false;
      return node.matches?.(TABLE_CART_BUTTON_SELECTOR) || !!node.querySelector?.(TABLE_CART_BUTTON_SELECTOR);
    }));
    if (hasRelevantAddition) scheduleTableCartButtonSync();
  });
  cartButtonObserver.observe(document.body, { childList: true, subtree: true });
}

function hasStoredCartSnapshot() {
  try {
    return localStorage.getItem(cartKey()) !== null;
  } catch (_) {
    return false;
  }
}

function setCartSyncStatus(message) {
  const status = document.getElementById('paBmToyyibStatus');
  if (status) status.textContent = message || '';
}

async function waitForPendingCartRemover(attempts = 10) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (typeof window.azobssRemovePendingCartItems === 'function') return window.azobssRemovePendingCartItems;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return null;
}

async function removePendingPurchaseItems(payload) {
  const remover = await waitForPendingCartRemover();
  if (!remover) throw new Error('Sistem rekod pembelian belum tersedia. Sila muat semula halaman.');
  return remover(payload);
}

async function reconcileEmptyStoredCart() {
  // v1265: an empty browser cart is NOT proof that the customer intentionally
  // discarded a pending payment. The tab/browser may have been closed while on
  // ToyyibPay, localStorage may have been cleared, or the cart owner key may have
  // changed during auth restore. Never auto-delete server pending orders here.
  if (readCart().length) return readCart().length;

  const restoredLocal = restorePaymentCartBackup();
  if (restoredLocal.length) return restoredLocal.length;

  // Ask the authenticated server recovery path to restore the latest unresolved
  // PA/BM order. global-auth v1265 writes the returned order back into this cart.
  if (auth && auth.currentUser && typeof window.azobssRecoverPaBmPaymentNow === 'function') {
    try { await window.azobssRecoverPaBmPaymentNow(); } catch (_) {}
  }
  return readCart().length;
}

function formatMoney(value) {
  const amount = Number(value || 0);
  return 'RM' + (Number.isInteger(amount) ? String(amount) : amount.toFixed(2));
}

function lotSelectionPercent(item) {
  if (!item || !['NDCDB', 'NDCDB_C3'].includes(String(item.productType || '').toUpperCase())) return '';
  const ratio = Number(item.areaRatio || 0);
  if (!Number.isFinite(ratio) || ratio <= 0) return '';
  const percent = ratio * 100;
  return (Math.round(percent * 100) / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1') + '%';
}

function cartDisplayTitle(item) {
  const label = PRODUCT_LABELS[item.productType] || item.productType;
  const percent = lotSelectionPercent(item);
  return percent ? `${label} ${percent}` : `${label} ${item.itemCode}`;
}

function cartTotal(items = readCart()) {
  return items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
}

function removeCartIndexDirect(index) {
  const items = readCart();
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= items.length) return false;
  const removedItem = items[i];
  items.splice(i, 1);
  writeCart(items);
  setCartSyncStatus('Item telah dibuang daripada Troli Anda.');
  Promise.resolve(removePendingPurchaseItems(items.length ? removedItem : { all: true }))
    .then((removedCount) => {
      if (removedCount) setCartSyncStatus('Item dan rekod pembayaran belum selesai telah dibuang.');
    })
    .catch(() => {});
  return true;
}

function renderCart() {
  const items = readCart();
  const list = document.getElementById('pabmStoreCartItems');
  const count = document.getElementById('pabmStoreCartCount');
  const total = document.getElementById('pabmStoreCartTotal');
  const paymentTotal = document.getElementById('paBmToyyibTotal');
  const amount = cartTotal(items);

  if (count) count.textContent = items.length + ' item';
  if (total) total.textContent = formatMoney(amount);
  if (paymentTotal && paymentTotal.textContent !== formatMoney(amount)) paymentTotal.textContent = formatMoney(amount);

  if (list) {
    list.innerHTML = items.length ? items.map((item, index) => `
      <div class="pabm-cart-item">
        <div>
          <strong>${escapeHtml(cartDisplayTitle(item))}</strong>
          <small>${escapeHtml(STATE_LABELS[item.negeri] || item.negeri)}${item.variant ? ' &middot; ' + escapeHtml(AREA_LABELS[item.variant] || item.variant) : ''}</small>
        </div>
        <div class="pabm-cart-item-side">
          <span class="pabm-cart-item-price">${formatMoney(item.amount)}</span>
          <button class="pabm-cart-remove" type="button" data-pabm-remove="${index}" aria-label="Buang ${escapeHtml(item.productType)} ${escapeHtml(item.itemCode)}" title="Buang">&times;</button>
        </div>
      </div>`).join('') : '<div class="pabm-cart-empty">Troli anda kosong.</div>';
    // Direct per-button binding: no document-wide capture/bubble dependency.
    list.querySelectorAll('[data-pabm-remove]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        removeCartIndexDirect(button.dataset.pabmRemove);
      });
    });
  }

  if (paymentButton) {
    const loggedIn = !!(auth && auth.currentUser);
    paymentButton.disabled = !items.length;
    paymentButton.textContent = loggedIn ? 'Teruskan Pembayaran' : 'Log Masuk untuk Membayar';
    if (!items.length) paymentButton.textContent = 'Troli Kosong';
  }
  if (adminTestPaymentButton) {
    const loggedIn = !!(auth && auth.currentUser);
    adminTestPaymentButton.disabled = !items.length || !loggedIn;
    adminTestPaymentButton.textContent = items.length ? 'Test Payment (Admin)' : 'Test Payment (Empty Cart)';
  }
  try { window.azobssRenderPaBmPaidStatus1436?.(); } catch (_) {}
  scheduleTableCartButtonSync();
}

async function addToStoreCart(payload) {
  if (!requireLogin()) throw new Error('Sila log masuk sebelum menambah item ke troli anda.');
  const item = normalizeItem(payload || {});
  const items = readCart();
  const exists = items.some((row) => row.id === item.id);
  if (!exists) {
    if (items.length >= MAX_CART_ITEMS) throw new Error('Cart limit reached. Remove an item before adding another.');
    items.unshift(item);
    writeCart(items);
  } else {
    renderCart();
  }
  return { ...item, __azobssAlreadyInCart: exists };
}

function pendingResumeCartKey(orderId, items) {
  const ids = (items || []).map((item) => String(item && item.id || '')).filter(Boolean).sort();
  return String(orderId || '') + '|' + ids.join('~');
}

async function restorePendingOrderToCart(order) {
  if (!requireLogin()) throw new Error('Sila log masuk sebelum memulihkan troli anda.');
  const rawItems = Array.isArray(order && order.items) ? order.items : [];
  const orderId = String(order && order.orderId || '').trim();
  const billCode = String(order && order.billCode || '').trim();
  const paymentUrl = String(order && order.paymentUrl || '').trim();
  if (!orderId || !paymentUrl || !rawItems.length) throw new Error('Rekod Pending Payment ini tidak mempunyai maklumat pembayaran yang lengkap.');
  const normalized = rawItems.map((raw) => {
    const item = normalizeItem({ ...(raw || {}), addedAtMs: Number(raw && raw.createdAtMs || Date.now()) });
    const pendingAmount = Number(raw && raw.amount || 0);
    const pendingBaseAmount = Number(raw && raw.baseAmount || 0);
    return {
      ...item,
      baseAmount: pendingBaseAmount > 0 ? pendingBaseAmount : item.baseAmount,
      amount: pendingAmount > 0 ? pendingAmount : item.amount,
      priceAdjustmentCategory: String(raw && raw.priceAdjustmentCategory || item.priceAdjustmentCategory || ''),
      priceAdjustmentPercent: Number((raw && raw.priceAdjustmentPercent) ?? item.priceAdjustmentPercent ?? 0)
    };
  });
  const resumeCartKey = pendingResumeCartKey(orderId, normalized);
  const restored = normalized.map((item) => ({
    ...item,
    resumeOrderId: orderId,
    resumeBillCode: billCode,
    resumePaymentUrl: paymentUrl,
    resumeItemCount: normalized.length,
    resumeCartKey,
    restoredFromPending: true
  }));
  writeCart(restored);
  setCartSyncStatus(`Pending Payment dipulihkan semula ke troli (${restored.length} item).`);
  const cartPanel = document.getElementById('pabmStoreCartPanel');
  if (cartPanel) {
    cartPanel.classList.remove('is-cart-updated');
    window.requestAnimationFrame(() => cartPanel.classList.add('is-cart-updated'));
    window.setTimeout(() => cartPanel.classList.remove('is-cart-updated'), 1800);
    try { cartPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
  }
  return restored;
}

function removeRecordFromStoreCart(payload) {
  let targetId = '';
  try { targetId = normalizeItem(payload || {}).id; } catch (_) {}
  if (!targetId) return 0;
  const items = readCart();
  const next = items.filter((item) => String(item && item.id || '') !== targetId);
  if (next.length === items.length) return 0;
  writeCart(next);
  return items.length - next.length;
}

function resumablePendingCheckout(items) {
  if (!Array.isArray(items) || !items.length) return null;
  const first = items[0] || {};
  const orderId = String(first.resumeOrderId || '').trim();
  const paymentUrl = String(first.resumePaymentUrl || '').trim();
  const billCode = String(first.resumeBillCode || '').trim();
  const expectedCount = Number(first.resumeItemCount || 0);
  const expectedKey = String(first.resumeCartKey || '').trim();
  if (!orderId || !paymentUrl || expectedCount !== items.length || !expectedKey) return null;
  if (items.some((item) => String(item.resumeOrderId || '') !== orderId || String(item.resumePaymentUrl || '') !== paymentUrl || Number(item.resumeItemCount || 0) !== expectedCount || String(item.resumeCartKey || '') !== expectedKey)) return null;
  if (pendingResumeCartKey(orderId, items) !== expectedKey) return null;
  return { orderId, billCode, paymentUrl };
}

function hydrateStateSelects() {
  const source = document.getElementById('negeri');
  if (!source) return;
  const sourceOptions = Array.from(source.options).filter((option) => option.value);
  document.querySelectorAll('select[data-copy-states]').forEach((select) => {
    if (select.options.length > 1) return;
    sourceOptions.forEach((sourceOption) => {
      const option = document.createElement('option');
      option.value = sourceOption.value;
      option.textContent = sourceOption.textContent;
      select.appendChild(option);
    });
  });
}

function syncStatePickerActive(holder, select) {
  const selected = String(select?.value || '');
  holder.querySelectorAll('.pabm-state-button').forEach((row) => {
    const isActive = String(row.dataset.stateValue || '') === selected;
    row.classList.toggle('is-active', isActive);
    row.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function setupStatePicker(holder) {
  const select = document.getElementById(holder.dataset.statePickerFor || '');
  if (!select) return;
  const options = Array.from(select.options).filter((option) => option.value);
  holder.innerHTML = options.map((option) => {
    const isActive = select.value === option.value;
    return `
    <button class="pabm-state-button${isActive ? ' is-active' : ''}" type="button" aria-pressed="${isActive ? 'true' : 'false'}" data-state-value="${escapeHtml(option.value)}">${escapeHtml(STATE_LABELS[option.value] || option.textContent)}</button>
  `;
  }).join('');
  syncStatePickerActive(holder, select);
  // v1252: the classic early bridge may already own this holder so the state
  // grid is interactive before Firebase/module loading finishes. Reuse that
  // delegated listener instead of binding a duplicate click handler.
  if (holder.dataset.pabmStateBound === '1') return;
  holder.dataset.pabmStateBound = '1';
  holder.addEventListener('click', (event) => {
    const button = event.target.closest('[data-state-value]');
    if (!button) return;
    select.value = button.dataset.stateValue || '';
    syncStatePickerActive(holder, select);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    syncStatePickerActive(holder, select);
  });
}

function setupProductPicker(holder) {
  const select = document.getElementById(holder.dataset.productPickerFor || '');
  if (!select) return;
  holder.innerHTML = Array.from(select.options).map((option) => `
    <button class="pabm-product-button${select.value === option.value ? ' is-active' : ''}" type="button" data-product-value="${escapeHtml(option.value)}">${escapeHtml(option.textContent || option.value)}</button>
  `).join('');
  holder.addEventListener('click', (event) => {
    const button = event.target.closest('[data-product-value]');
    if (!button) return;
    select.value = button.dataset.productValue || 'BM';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    holder.querySelectorAll('.pabm-product-button').forEach((row) => row.classList.toggle('is-active', row === button));
  });
}

function updateConfiguredPrice(button) {
  const type = normalizeType(button.dataset.productType || 'PA');
  const variantSelect = document.getElementById(button.dataset.variantId || '');
  const variant = variantSelect ? variantSelect.value : '';
  const price = productPrice(type, variant);
  const priceNode = button.querySelector('.pabm-button-price');
  if (priceNode) priceNode.textContent = formatMoney(price).replace('.00', '');
}

function setPanelStatus(status, message, state) {
  if (!status) return;
  status.textContent = message || '';
  status.classList.remove('is-checking', 'is-success', 'is-unavailable');
  if (state) status.classList.add(`is-${state}`);
}

async function addViaCanonicalCart1272(payload) {
  const core = window.azobssPaBmCartCore;
  if (core && typeof core.add === 'function') return core.add(payload);
  // Emergency fallback only when the inline classic core truly failed to load.
  return addToStoreCart(payload);
}

async function addConfiguredProduct(button) {
  const panel = button.closest('[data-pa-bm-panel]');
  const error = panel?.querySelector('.request-error');
  const status = panel?.querySelector('.request-status');
  const input = document.getElementById(button.dataset.inputId || '');
  const state = document.getElementById(button.dataset.stateId || '');
  const variant = document.getElementById(button.dataset.variantId || '');
  if (error) error.textContent = '';
  try {
    button.disabled = true;
    const item = await addViaCanonicalCart1272({
      productType: button.dataset.productType || '',
      itemCode: input?.value || '',
      negeri: state?.value || '',
      variant: variant?.value || ''
    });
    setPanelStatus(status, item.__azobssAlreadyInCart
      ? 'Dokumen ini sudah ada dalam troli anda.'
      : `${PRODUCT_LABELS[item.productType] || item.productType} ditambah ke troli anda.`, 'success');
  } catch (addError) {
    if (error) error.textContent = addError.message || 'Dokumen ini tidak dapat ditambah ke troli anda.';
    setPanelStatus(status, addError.message || 'Dokumen ini tidak dapat ditambah ke troli anda.', 'unavailable');
  } finally {
    button.disabled = false;
    updateConfiguredPrice(button);
  }
}

window.azobssAddPreparedLotSelectionToCart = async function (prepared, fallbackStateName = '') {
  if (!prepared || !prepared.jobId || !prepared.selectionToken) {
    throw new Error('Pilihan Lot Kadaster tidak lengkap dan tidak dapat dimasukkan ke troli.');
  }
  const item = await addViaCanonicalCart1272({
    productType: prepared.productType,
    itemCode: prepared.jobId,
    negeri: prepared.negeri || fallbackStateName,
    variant: prepared.variant,
    amount: prepared.amount,
    productId: prepared.jobId,
    downloadUrl: prepared.downloadUrl,
    filename: prepared.filename,
    selectionToken: prepared.selectionToken,
    areaRatio: prepared.areaRatio
  });
  const confirmationMessage = item.__azobssAlreadyInCart
    ? 'Pilihan Lot Kadaster ini sudah ada dalam troli anda.'
    : `Berjaya: ${Number(prepared.lotCount || 0).toLocaleString('ms-MY')} lot telah dimasukkan ke troli anda pada harga ${formatMoney(item.amount)}.`;
  setCartSyncStatus(confirmationMessage);
  if (typeof window.azShowToast === 'function') window.azShowToast(confirmationMessage);
  const cartPanel = document.getElementById('pabmStoreCartPanel');
  if (cartPanel) {
    cartPanel.classList.remove('is-cart-updated');
    window.requestAnimationFrame(() => cartPanel.classList.add('is-cart-updated'));
    window.setTimeout(() => cartPanel.classList.remove('is-cart-updated'), 1800);
  }
  return { item, message: confirmationMessage };
};

async function openJupemLotMap(button) {
  const panel = button.closest('[data-pa-bm-panel]');
  const error = panel?.querySelector('[data-lot-error]');
  const status = panel?.querySelector('[data-lot-status]');
  const state = document.getElementById(button.dataset.stateId || '');
  const stateName = String(state?.value || '').trim().toUpperCase();
  const stateCode = JUPEM_STATE_CODES[stateName] || '';
  const productCode = String(button.dataset.jupemProduct || '1') === '2' ? '2' : '1';
  if (error) error.textContent = '';
  setPanelStatus(status, '', '');
  if (!stateCode) {
    setPanelStatus(status, 'Pilih negeri sebelum membuka peta pilihan.', 'unavailable');
    return;
  }
  if (typeof window.azobssOpenLotSelectionMap === 'function') {
    button.disabled = true;
    try {
      await window.azobssOpenLotSelectionMap({
        productCode,
        stateCode,
        stateName,
        wakeAnchor: button,
        getAuthToken: async () => getPaBmAuthToken(false),
        onPrepared: async (prepared) => {
          const result = await window.azobssAddPreparedLotSelectionToCart(prepared, stateName);
          setPanelStatus(status, result.message, 'success');
          return result;
        }
      });
    } catch (mapError) {
      if (mapError && mapError.code !== 'MAP_CLOSED') {
        setPanelStatus(status, mapError.message || 'Peta pilihan tidak dapat dibuka.', 'unavailable');
      }
    } finally {
      button.disabled = false;
    }
    return;
  }

  const params = new URLSearchParams({
    type: `${stateCode}lot${productCode === '2' ? 'C3' : ''}`,
    c: 'pl',
    jenis: 'Lot',
    produk: productCode,
    neg: stateCode
  });
  const popup = window.open(
    `https://ebiz.jupem.gov.my/PetaInteraktif?${params.toString()}`,
    'azobssJupemLotSelection',
    'popup=yes,width=1200,height=800,resizable=yes,scrollbars=yes'
  );
  if (!popup) {
    setPanelStatus(status, 'Allow popups for AZOBSS, then open the selection map again.', 'unavailable');
    return;
  }
  try { popup.focus(); } catch (_) {}
  setPanelStatus(status, 'Peta pilihan dibuka. Sesi peta sedia ada akan digunakan.', 'success');
}

function checkoutPayload(items) {
  const user = savedUser() || {};
  const pricingProfile = getCachedPriceAdjustment();
  return {
    usernameKey: String(user.usernameKey || user.username || user.displayName || '').trim().toLowerCase(),
    uid: String(user.uid || (auth && auth.currentUser && auth.currentUser.uid) || ''),
    priceProfileDocId: String(pricingProfile?.profileDocId || '').trim(),
    expectedAmountSen: Math.round(cartTotal(items) * 100),
    user,
    items: items.map((item) => ({
      productType: item.productType,
      itemCode: item.itemCode,
      negeri: item.negeri,
      baseAmount: item.baseAmount,
      amount: item.amount,
      priceAdjustmentCategory: item.priceAdjustmentCategory || priceCategoryForType(item.productType),
      priceAdjustmentPercent: Number(item.priceAdjustmentPercent ?? pricePercentForType(item.productType)),
      productId: item.productId,
      stationNo: item.stationNo,
      jenis: item.jenis,
      downloadUrl: item.downloadUrl,
      filename: item.filename,
      selectionToken: item.selectionToken,
      variant: item.variant,
      areaRatio: Number(item.areaRatio || 0),
      partialRecovery1872: item.partialRecovery1872,
      createdAtMs: item.addedAtMs
    }))
  };
}

async function ensureCheckoutBackend(items) {
  let response;
  try {
    response = await fetch(`${BACKEND_BASE}/api/pa-bm-checkout-capabilities?_=${Date.now()}`, { cache: 'no-store' });
  } catch (_) {
    throw new Error('Perkhidmatan pembayaran tidak tersedia buat sementara waktu. Sila cuba sebentar lagi.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok || Number(data.version || 0) < CHECKOUT_API_VERSION) {
    throw new Error('Perkhidmatan pembayaran sedang dikemas kini. Tiada pembayaran dibuat. Sila cuba sebentar lagi.');
  }
  const supported = new Set(Array.isArray(data.productTypes) ? data.productTypes.map((type) => String(type || '').toUpperCase()) : []);
  const missing = items.map((item) => item.productType).filter((type) => !supported.has(String(type || '').toUpperCase()));
  if (missing.length) throw new Error(`Perkhidmatan pembayaran tidak menyokong: ${Array.from(new Set(missing)).join(', ')}.`);
  return data;
}

function assertCheckoutResponse(data, items) {
  const expectedAmountSen = Math.round(cartTotal(items) * 100);
  const receivedAmountSen = Number(data.amountSen || 0) || Math.round(Number(data.amount || 0) * 100);
  const receivedUnits = Number(data.unit || 0);
  if (receivedAmountSen !== expectedAmountSen || receivedUnits !== items.length) {
    throw new Error(`Jumlah pembayaran tidak sepadan. Jumlah sepatutnya ${formatMoney(expectedAmountSen / 100)} untuk ${items.length} item. Tiada pengalihan dibuat.`);
  }
}

async function proceedToPayment() {
  if (!requireLogin()) return;
  const items = readCart();
  if (!items.length) return;
  const status = document.getElementById('paBmToyyibStatus');
  if (paymentButton?.disabled) return;
  if (typeof window.azobssPaBmCheckoutGate1753 === 'function' && !window.azobssPaBmCheckoutGate1753()) return;
  // v1756: own the busy state before the first await (including auth and cold start).
  if (paymentButton) paymentButton.disabled = true;
  let handedToVerification = false;
  window.azobssPaBmCheckoutWait1753?.(true);
  if (status) status.textContent = 'Menghubungkan server untuk menyediakan pembayaran...';
  try {
    const checkoutToken = await getFreshCheckoutAuthToken();
    if (!checkoutToken) throw new Error('Sesi log masuk pembayaran belum tersedia. Sila log masuk semula.');
    const resumable = resumablePendingCheckout(items);
    if (resumable) {
      savePaymentCartBackup(items, { orderId: resumable.orderId, billCode: resumable.billCode });
      window.azobssRememberPaBmPending1753?.(resumable.orderId,resumable.billCode);
      window.azobssPaBmCheckoutWait1753?.(false);
      handedToVerification = true;
      window.azobssVerifyPaBmPending1753?.();
      return;
    }
    await window.AZOBSSRenderWake?.wait(status, { anchor: paymentButton });
    // Cold start may finish in less than ten seconds. Do not impose a minimum delay.
    await ensureCheckoutBackend(items);
    if (status) status.textContent = 'Menyediakan bil pembayaran...';
    const response = await postPaBmCheckoutWithAuthRetry(checkoutPayload(items));
    const data = await response.json().catch(() => ({}));
    // v1779: recover the exact prior bill returned by the server instead of repeating checkout.
    if (response.status === 409 && data.pendingRecoveryRequired === true && (data.orderId || data.billCode)) {
      window.azobssRememberPaBmPending1753?.(data.orderId || '', data.billCode || '');
      savePaymentCartBackup(items, {orderId: data.orderId || '', billCode: data.billCode || ''});
      window.azobssPaBmCheckoutWait1753?.(false);
      handedToVerification = true;
      window.azobssVerifyPaBmPending1753?.();
      return;
    }
    if (!response.ok || !data.ok) throw new Error(data.error || 'Bil pembayaran tidak dapat dibuat.');
    assertCheckoutResponse(data, items);
    // v1370: if this exact stale cart already belongs to a just-paid order, the
    // backend returns the existing paid transaction instead of creating a second
    // Pending invoice / consuming a new AZI sequence.
    if (data.alreadyPaid === true || data.duplicateCheckoutPrevented === true || data.clearCart === true) {
      await clearPaidCartEverywhere('duplicate-paid-checkout-prevented');
      if (status) status.textContent = data.receiptNo
        ? `Pembayaran ini sudah berjaya (${data.receiptNo}). Troli telah dikosongkan.`
        : 'Pembayaran ini sudah berjaya. Troli telah dikosongkan.';
      try {
        window.dispatchEvent(new CustomEvent('azobss:pabm-payment-paid', { detail:{ orderId:String(data.orderId || ''), billCode:String(data.billCode || ''), receiptNo:String(data.receiptNo || ''), duplicateCheckoutPrevented:true, version:1370 } }));
      } catch (_) {}
      if (typeof window.azobssRenderPurchaseRecords === 'function') await window.azobssRenderPurchaseRecords();
      else if (typeof window.azobssRefreshPaBmPurchasesNow === 'function') window.azobssRefreshPaBmPurchasesNow();
      return;
    }
    if (typeof window.azobssRememberPaBmPending1753 === 'function') {
      window.azobssRememberPaBmPending1753(data.orderId, data.billCode);
    } else {
      try {
        localStorage.setItem('azobss_pa_bm_pending_return', JSON.stringify({
          orderId: String(data.orderId || ''), billCode: String(data.billCode || ''), savedAt: Date.now()
        }));
      } catch (_) {}
    }
    savePaymentCartBackup(items, { orderId: String(data.orderId || ''), billCode: String(data.billCode || '') });
    window.location.href = data.paymentUrl || data.url || data.redirectUrl;
  } catch (error) {
    if (status) status.textContent = error.message || 'Bil pembayaran tidak dapat dibuat.';
    alert(error.message || 'Bil pembayaran tidak dapat dibuat.');
  } finally {
    // Do not tear down the timer of a pending-bill verification we just started.
    if (!handedToVerification) window.azobssPaBmCheckoutWait1753?.(false);
    if (paymentButton) {
      renderCart();
    }
  }
}

async function proceedAdminTestPayment() {
  if (!requireLogin()) return;
  const items = readCart();
  if (!items.length) return;
  const status = document.getElementById('paBmToyyibStatus');
  const oldText = adminTestPaymentButton ? adminTestPaymentButton.textContent : '';

  // Admin Test Payment is completed directly by the protected backend. Stop any
  // stale ToyyibPay return poll so the empty cart does not keep alternating
  // between "Mengesahkan pembayaran..." and reconnect messages.
  window.__azobssPaBmReturnPollingSuppressedUntil = Date.now() + 15000;
  try {
    clearTimeout(window.__azobssPaBmReturnCheckTimer);
    window.__azobssPaBmReturnCheckTimer = 0;
    window.__azobssPaBmReturnCheckActive = false;
    window.__azobssPaBmPaymentPollKey = '';
    window.__azobssPaBmPaymentPollStartedAt = 0;
    window.__azobssPaBmPaymentPollAttempts = 0;
    sessionStorage.removeItem('azobss_pa_bm_pending_order_id');
    sessionStorage.removeItem('azobss_pa_bm_pending_bill_code');
    localStorage.removeItem('azobss_pa_bm_pending_return');
    const cleanUrl = new URL(window.location.href);
    ['payment','status_id','status','billcode','billCode','BillCode','orderId','order_id','transaction_id','payment_id'].forEach((key) => cleanUrl.searchParams.delete(key));
    window.history.replaceState({}, document.title, cleanUrl.pathname + (cleanUrl.search ? cleanUrl.search : '') + cleanUrl.hash);
  } catch (_) {}

  try {
    // v1270: Admin Test Payment must tolerate the same Firebase hydration window
    // as normal checkout/map actions. The navbar/saved profile can already show
    // Admin while auth.currentUser is still restoring after a reload.
    let adminTestToken = await getFreshCheckoutAuthToken();
    if (!adminTestToken && typeof window.azobssWaitForFirebaseAuthToken === 'function') {
      adminTestToken = await window.azobssWaitForFirebaseAuthToken(false, 10000).catch(() => '');
    }
    if (!adminTestToken) throw new Error('Sesi Admin Firebase belum tersedia. Sila tunggu beberapa saat dan cuba lagi.');
    if (adminTestPaymentButton) {
      adminTestPaymentButton.disabled = true;
      adminTestPaymentButton.textContent = 'Creating Test Payment...';
    }
    if (status) status.textContent = 'Checking checkout pricing and creating an admin-only paid test order...';
    // Admin test payment must use the same checkout capability/version gate as
    // the real ToyyibPay route. This prevents an older Render backend from
    // accepting the test request with pre-discount Lot Kadaster pricing.
    await ensureCheckoutBackend(items);
    const sendTestPayment = async (token) => fetch(`${BACKEND_BASE}/api/admin/test-pa-bm-payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(checkoutPayload(items))
    });
    let response = await sendTestPayment(adminTestToken);
    if (response.status === 401 || response.status === 403) {
      adminTestToken = await getFreshCheckoutAuthToken();
      if (!adminTestToken && typeof window.azobssWaitForFirebaseAuthToken === 'function') {
        adminTestToken = await window.azobssWaitForFirebaseAuthToken(true, 10000).catch(() => '');
      }
      if (adminTestToken) response = await sendTestPayment(adminTestToken);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok || !data.paid) throw new Error(data.error || 'Unable to complete the admin test payment.');
    assertCheckoutResponse(data, items);
    localStorage.removeItem(cartKey());
    renderCart();
    // Admin Test Payment is already confirmed as paid by the protected backend
    // endpoint. Do not save it as a pending ToyyibPay return, otherwise the
    // success modal may only appear after a later refresh.
    try {
      sessionStorage.removeItem('azobss_pa_bm_pending_order_id');
      sessionStorage.removeItem('azobss_pa_bm_pending_bill_code');
      localStorage.removeItem('azobss_pa_bm_pending_return');
    } catch (_) {}

    if (status) status.textContent = 'Admin test payment successful. Refreshing Latest Purchase List...';
    if (typeof window.azobssRenderPurchaseRecords === 'function') {
      await window.azobssRenderPurchaseRecords();
    } else if (typeof window.azobssRefreshPaBmPurchasesNow === 'function') {
      window.azobssRefreshPaBmPurchasesNow();
    }

    const verifiedKey = String(
      data.orderId || data.recordId || data.paymentReference || `admin-test-${Date.now()}`
    ).trim();
    window.__azobssPaBmPaymentVerifiedKey = verifiedKey;
    window.__azobssPaBmPaymentVerifiedAt = Date.now();

    let popupOpened = false;
    if (typeof window.azobssShowPaBmPaymentSuccessPopup === 'function') {
      popupOpened = window.azobssShowPaBmPaymentSuccessPopup(verifiedKey) !== false;
    }
    window.dispatchEvent(new CustomEvent('azobss:pabm-payment-verified', {
      detail: { key: verifiedKey, orderId: String(data.orderId || ''), testPayment: true }
    }));

    // Keep the old scroll behaviour only as a fallback if the popup component
    // is unavailable for any reason.
    if (!popupOpened) {
      const latestPurchase = document.getElementById('userPaPurchasePanel') || document.getElementById('purchaseSummaryList');
      if (latestPurchase) latestPurchase.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (status) {
      const seconds = Number(data.processingMs || 0) > 0 ? ` in ${(Number(data.processingMs) / 1000).toFixed(1)}s` : '';
      status.textContent = `Admin test payment successful${seconds}. Latest Purchase List is ready.`;
      setTimeout(() => {
        if (status && String(status.textContent || '').startsWith('Admin test payment successful')) {
          status.textContent = 'Pergi ke halaman pembayaran';
        }
      }, 2200);
    }
  } catch (error) {
    if (status) status.textContent = error.message || 'Unable to complete the admin test payment.';
    alert(error.message || 'Unable to complete the admin test payment.');
  } finally {
    if (adminTestPaymentButton) {
      adminTestPaymentButton.disabled = false;
      adminTestPaymentButton.textContent = oldText || 'Test Payment (Admin)';
      renderCart();
    }
  }
}

function bindPaymentButton() {
  const current = document.getElementById('payPaBmToyyibButton');
  if (!current) return;
  const clone = current.cloneNode(true);
  current.replaceWith(clone);
  paymentButton = clone;
  paymentButton.dataset.azobssCheckoutOwner = 'storefront-v1272';
  paymentButton.addEventListener('click', proceedToPayment);
}

function bindAdminTestPaymentButton() {
  const current = document.getElementById('adminTestPaBmPaymentButton');
  if (!current) return;
  const clone = current.cloneNode(true);
  current.replaceWith(clone);
  adminTestPaymentButton = clone;
  adminTestPaymentButton.dataset.azobssAdminTestOwner = 'storefront-v1272';
  adminTestPaymentButton.addEventListener('click', proceedAdminTestPayment);
}

async function clearPaidCartEverywhere(reason = 'paid') {
  // v1371: this can run either before or after global-auth verification.  Clear
  // all current owner aliases and keep a short paid marker so a late module/auth
  // callback cannot restore the pre-payment backup into Troli Anda.
  try {
    const core = window.azobssPaBmCartCore;
    if (core && typeof core.write === 'function') core.write([]);
    else writeCart([]);
  } catch (_) {
    try { localStorage.removeItem(cartKey()); } catch (_e) {}
  }
  try { localStorage.removeItem(cartKey()); } catch (_) {}
  clearPaymentCartBackup();
  clearPaidBrowserStorageAliases1371();
  try {
    sessionStorage.removeItem('azobss_pa_bm_pending_order_id');
    sessionStorage.removeItem('azobss_pa_bm_pending_bill_code');
    localStorage.removeItem('azobss_pa_bm_pending_return');
  } catch (_) {}
  renderCart();
  try { await syncServerCartDraftNow([]); } catch (_) {}
  try {
    window.dispatchEvent(new CustomEvent('azobss:pabm-cart-cleared-after-paid', { detail:{ reason, version:1370 } }));
  } catch (_) {}
}

async function clearCartAfterPaidReturn() {
  const params = new URLSearchParams(window.location.search || '');
  const backup = readPaymentCartBackup();
  const orderId = params.get('orderId') || params.get('order_id') || sessionStorage.getItem('azobss_pa_bm_pending_order_id') || String(backup && backup.orderId || '');
  const billCode = params.get('billCode') || params.get('billcode') || sessionStorage.getItem('azobss_pa_bm_pending_bill_code') || String(backup && backup.billCode || '');
  if (!orderId && !billCode) return;
  try {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 12000);
    let response, data;
    try {
      response = await fetch('https://azobss-backend.onrender.com/api/verify-payment?orderId=' + encodeURIComponent(orderId) + '&billCode=' + encodeURIComponent(billCode), { cache: 'no-store', signal: controller.signal });
      data = await response.json();
    } finally { clearTimeout(deadline); }
    if (response.ok && data && (data.paid === true || data.status === 'paid' || data.status === 'success')) {
      if (typeof window.azobssCompletePaBmPaid1436 === 'function') window.azobssCompletePaBmPaid1436(orderId, billCode, 'storefront-verify');
      else await clearPaidCartEverywhere('verified-return');
    }
  } catch (_) {}
}

function watchPaymentTotal() {
  const total = document.getElementById('paBmToyyibTotal');
  if (!total || !window.MutationObserver) return;
  if (totalObserver) totalObserver.disconnect();
  totalObserver = new MutationObserver(() => {
    const expected = formatMoney(cartTotal());
    if (total.textContent !== expected) total.textContent = expected;
  });
  totalObserver.observe(total, { childList: true, characterData: true, subtree: true });
}

function publishPaBmStoreCartApi(){
  const core = window.azobssPaBmCartCore;
  window.azobssPaBmStoreCart = {
    read: () => (core && typeof core.read === 'function' ? core.read() : readCart()),
    add: (payload) => (core && typeof core.add === 'function' ? core.add(payload) : addToStoreCart(payload)),
    clear: () => (core && typeof core.write === 'function' ? core.write([]) : writeCart([])),
    render: () => (core && typeof core.render === 'function' ? core.render() : renderCart()),
    restorePendingOrder: restorePendingOrderToCart,
    readPaymentBackup: readPaymentCartBackup,
    restorePaymentBackup: restorePaymentCartBackup,
    clearPaymentBackup: clearPaymentCartBackup,
    removeRecord: removeRecordFromStoreCart
  };
  try{
    window.dispatchEvent(new CustomEvent('azobss:pabm-store-cart-ready', { detail:{ version:1370 } }));
  }catch(_){ }
  return window.azobssPaBmStoreCart;
}

async function init() {
  // v1258: hard singleton. Even if an old cached script tries to import this
  // file again with a different query string, only one storefront instance may
  // own cart globals/listeners on /PA-BM/.
  if (window.__AZOBSS_PABM_STOREFRONT_ACTIVE__) return;
  window.__AZOBSS_PABM_STOREFRONT_ACTIVE__ = 'v1370';
  // v1249: the storefront UI and Add to Cart must never wait for the async
  // profile price-adjustment lookup. Use the cached adjustment immediately,
  // bind the current state-button picker/cart handlers now, then refresh prices
  // in the background when the authoritative profile adjustment arrives.
  const apps = getApps();
  auth = apps.length ? getAuth(apps[0]) : null;
  publishPaBmStoreCartApi();

  // v1371: global-auth is loaded earlier than this module and may already have
  // verified payment. If so, NEVER restore the old payment backup on late init.
  // Otherwise keep the v1265 durability behavior for genuine unpaid checkouts.
  if (readRecentPaidCartClearMarker1371()) await clearPaidCartEverywhere('late-storefront-init-after-paid');
  else restorePaymentCartBackup();

  // Restore the current PA/BM state-picker UI immediately. Without this class
  // the raw legacy <select> remains visible until Firestore/profile lookup ends.
  document.body.classList.add('pabm-store-ready');
  watchTableCartButtons();
  hydrateStateSelects();
  document.querySelectorAll('[data-state-picker-for]').forEach(setupStatePicker);
  document.querySelectorAll('[data-product-picker-for]').forEach(setupProductPicker);
  document.querySelectorAll('[data-pabm-product-add]').forEach((button) => {
    updateConfiguredPrice(button);
    const variant = document.getElementById(button.dataset.variantId || '');
    if (variant) variant.addEventListener('change', () => updateConfiguredPrice(button));
  });
  bindPaymentButton();
  bindAdminTestPaymentButton();
  // v1272 stabilization: the inline classic cart core is the sole normal cart owner.
  // Storefront may become an emergency owner only if that core failed to initialize.
  if (!window.azobssPaBmCartCore || typeof window.azobssPaBmCartCore.add !== 'function') {
    window.__AZOBSS_PABM_CART_OWNER__ = 'storefront-fallback-v1272';
    window.azobssAddToPaBmCart = addToStoreCart;
    window.azobssRecordPurchase = addToStoreCart;
  } else {
    window.__AZOBSS_PABM_CART_OWNER__ = 'classic-core-v1272';
  }
  window.azobssGetPaBmAuthToken = getPaBmAuthToken;
  publishPaBmStoreCartApi();
  document.addEventListener('click', guardCartAction, true);
  document.addEventListener('click', toggleTableCartButton, true);
  document.addEventListener('click', async (event) => {
    // v1272: Lot Kadaster map clicks are owned exclusively by azobss-pabm-early-bridge.js.
    const addButton = event.target.closest('[data-pabm-product-add]');
    if (addButton) {
      event.preventDefault();
      addConfiguredProduct(addButton);
      return;
    }
  });
  window.addEventListener('storage', renderCart);
  window.addEventListener('azobss:pabm-cart-updated', renderCart);
  window.addEventListener('azobss:pabm-payment-unpaid', () => {
    const rows = restorePaymentCartBackup();
    if (rows.length) setCartSyncStatus(`Pembayaran dibatalkan / belum berjaya. ${rows.length} item kekal dalam Troli Anda.`);
  });
  window.addEventListener('azobss:pabm-payment-paid', () => {
    clearPaidCartEverywhere('payment-paid-event').catch(error => console.warn('Paid cart sync deferred:', error));
  });
  // Server-side recovery uses this verified event when ToyyibPay confirmation
  // arrives after the short return-page polling window.
  window.addEventListener('azobss:pabm-payment-verified', () => {
    clearPaidCartEverywhere('payment-verified-event').catch(error => console.warn('Paid cart sync deferred:', error));
  });
  window.addEventListener('azobss:pabm-pending-order-recovered', async (event) => {
    if (readCart().length) return;
    const order = event && event.detail && event.detail.order ? event.detail.order : null;
    if (!order || !Array.isArray(order.items) || !order.items.length || !order.paymentUrl) return;
    try {
      const restored = await restorePendingOrderToCart(order);
      if (restored.length) setCartSyncStatus(`Pembayaran belum selesai. ${restored.length} item dipulihkan semula ke Troli Anda.`);
    } catch (_) {}
  });
  window.addEventListener('azobss:price-adjustment-change', (event) => { priceAdjustmentPercents = jupemPricePercents(event.detail); const rows=readCart(); localStorage.setItem(cartKey(), JSON.stringify(rows)); document.querySelectorAll('[data-pabm-product-add]').forEach(updateConfiguredPrice); renderCart(); });
  watchPaymentTotal();
  renderCart();
  const initialCartRows = readCart();
  if (initialCartRows.length || hasStoredCartSnapshot()) scheduleServerCartDraftSync(initialCartRows, 1200);

  // Fetch the latest per-user adjustment in the background. This must not block
  // state-picker rendering or Add to Cart. The cached value above remains usable
  // until this resolves (or the existing price-adjustment event updates it).
  waitForPriceAdjustment().then((adjustment) => {
    priceAdjustmentPercents = jupemPricePercents(adjustment);
    const rows = readCart();
    try { localStorage.setItem(cartKey(), JSON.stringify(rows)); } catch (_) {}
    document.querySelectorAll('[data-pabm-product-add]').forEach(updateConfiguredPrice);
    renderCart();
  }).catch(() => {});

  if (auth) onAuthStateChanged(auth, (user) => {
    if (user) {
      if (readRecentPaidCartClearMarker1371()) clearPaidCartEverywhere('late-auth-after-paid');
      else restorePaymentCartBackup();
    }
    renderCart();
    if (user) setTimeout(() => reconcileEmptyStoredCart().catch(() => {}), 500);
  });
  [1500, 4000].forEach((delay) => setTimeout(() => reconcileEmptyStoredCart().catch(() => {}), delay));
  // v1753: global-auth is the single exact payment-return verification owner.
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
