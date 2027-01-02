(function () {
  'use strict';

  const BACKEND_BASE = window.AZOBSS_BACKEND_URL || (
    /^(?:127\.0\.0\.1|localhost)$/.test(window.location.hostname)
      ? window.location.origin
      : 'https://azobss-backend.onrender.com'
  );
  const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  const LEAFLET_DRAW_JS = 'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js';
  const LEAFLET_DRAW_CSS = 'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css';
  const CORRIDOR_MODULE = '/assets/js/azobss-lot-corridor.js?v=1620';
  const ESTIMATE_RETRY_DELAYS_MS = [1200, 2400];
  const LOT_STATUS_RETRY_DELAYS_MS = [2000, 4000, 8000];
  const LOT_STATUS_WAIT_MS = 10 * 60 * 1000;
  const lotJobSucceeded = (status) => /^esriJobSucceeded$/i.test(String(status || ''));
  let libraryPromise = null;
  let lotFocusOpenSerial = 0;
  let lotFocusPrefetchController = null;

  function publicMapMessage(value) {
    return String(value == null ? '' : value)
      .replace(/JUPEM\s+eBiz/gi, 'server peta')
      .replace(/JUPEM\s+live/gi, 'server data')
      .replace(/JUPEM/gi, 'server peta');
  }

  function userAdjustedAmount(amount) {
    try {
      const percent = typeof window.azobssGetPriceAdjustmentPercent === 'function'
        ? Number(window.azobssGetPriceAdjustmentPercent('lotKadaster') || 0)
        : Number(window.azobssGetPriceAdjustment?.('lotKadaster')?.percent || 0);
      return typeof window.azobssApplyPriceAdjustment === 'function'
        ? window.azobssApplyPriceAdjustment(Number(amount || 0), percent)
        : Number(amount || 0);
    } catch (_) { return Number(amount || 0); }
  }


  // v1204: user-facing processing ETA for Lot Kadaster. The first estimate uses
  // conservative lot-count buckets. Successful jobs are then remembered in this
  // browser so the displayed average gradually follows the real server speed.
  const LOT_PROCESSING_STATS_KEY = 'azobssLotProcessingStatsV1204';
  const LOT_PROCESSING_BUCKETS = [
    { key: '1-25', min: 1, max: 25, low: 10, high: 25 },
    { key: '26-100', min: 26, max: 100, low: 20, high: 45 },
    { key: '101-250', min: 101, max: 250, low: 35, high: 75 },
    { key: '251-500', min: 251, max: 500, low: 60, high: 120 },
    { key: '501-1000', min: 501, max: 1000, low: 90, high: 210 },
    { key: '1001-2000', min: 1001, max: 2000, low: 150, high: 300 },
    { key: '2001+', min: 2001, max: Infinity, low: 240, high: 480 }
  ];

  function lotProcessingBucket(lotCount) {
    const count = Math.max(1, Math.round(Number(lotCount || 1)));
    return LOT_PROCESSING_BUCKETS.find((row) => count >= row.min && count <= row.max) || LOT_PROCESSING_BUCKETS[LOT_PROCESSING_BUCKETS.length - 1];
  }

  function loadLotProcessingStats() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(LOT_PROCESSING_STATS_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) { return {}; }
  }

  function formatProcessingDuration(seconds, compact = false) {
    const value = Math.max(0, Math.round(Number(seconds || 0)));
    if (value < 60) {
      const rounded = Math.max(5, Math.round(value / 5) * 5);
      return compact ? `${rounded}s` : `${rounded} saat`;
    }
    const minutes = Math.floor(value / 60);
    const remainder = value % 60;
    if (!remainder || compact) return compact ? `${minutes}m${remainder ? ` ${String(remainder).padStart(2, '0')}s` : ''}` : `${minutes} min`;
    const roundedSeconds = Math.round(remainder / 10) * 10;
    if (roundedSeconds >= 60) return `${minutes + 1} min`;
    return `${minutes} min ${roundedSeconds}s`;
  }

  function getLotProcessingTiming(lotCount) {
    const bucket = lotProcessingBucket(lotCount);
    const stats = loadLotProcessingStats();
    const samples = Array.isArray(stats[bucket.key])
      ? stats[bucket.key].map(Number).filter((value) => Number.isFinite(value) && value >= 5 && value <= 1800).slice(-12)
      : [];
    if (samples.length) {
      const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      return {
        bucket: bucket.key,
        learned: true,
        sampleCount: samples.length,
        average,
        low: Math.max(5, average * 0.72),
        high: Math.max(10, average * 1.38)
      };
    }
    return {
      bucket: bucket.key,
      learned: false,
      sampleCount: 0,
      average: (bucket.low + bucket.high) / 2,
      low: bucket.low,
      high: bucket.high
    };
  }

  function rememberLotProcessingDuration(lotCount, seconds) {
    const duration = Number(seconds || 0);
    if (!Number.isFinite(duration) || duration < 5 || duration > 1800) return;
    try {
      const bucket = lotProcessingBucket(lotCount);
      const stats = loadLotProcessingStats();
      const samples = Array.isArray(stats[bucket.key]) ? stats[bucket.key].slice(-11) : [];
      samples.push(Number(duration.toFixed(1)));
      stats[bucket.key] = samples;
      window.localStorage.setItem(LOT_PROCESSING_STATS_KEY, JSON.stringify(stats));
    } catch (_) {}
  }

  function lotProcessingRangeText(timing) {
    if (!timing) return '';
    return `${formatProcessingDuration(timing.low)}–${formatProcessingDuration(timing.high)}`;
  }

  function lotProcessingProgress(jobStatus, elapsedSeconds, timing) {
    const status = String(jobStatus || '').replace(/^esriJob/i, '').toLowerCase();
    const elapsed = Math.max(0, Number(elapsedSeconds || 0));
    const average = Math.max(10, Number(timing && timing.average || 60));
    let floor = 8;
    if (/execut/.test(status)) floor = 22;
    const timed = Math.round((elapsed / average) * 82);
    return Math.min(90, Math.max(floor, timed));
  }

  function lotProcessingRemainingText(elapsedSeconds, timing) {
    const elapsed = Math.max(0, Number(elapsedSeconds || 0));
    const lowRemaining = Math.max(0, Number(timing.low || 0) - elapsed);
    const highRemaining = Math.max(0, Number(timing.high || 0) - elapsed);
    if (highRemaining <= 0) return 'Melebihi anggaran awal. Pemprosesan masih berjalan.';
    if (lowRemaining <= 5) return `Baki anggaran ≤ ${formatProcessingDuration(highRemaining, true)}`;
    return `Baki anggaran ${formatProcessingDuration(lowRemaining, true)}–${formatProcessingDuration(highRemaining, true)}`;
  }

  function createLotFocusParams(input, productCode, stateCode) {
    const source = input && typeof input === 'object' ? input : {};
    const params = new URLSearchParams();
    params.set('produk', String(productCode || source.productCode || '1') === '2' ? '2' : '1');
    if (stateCode) params.set('negeri', String(stateCode).padStart(2, '0'));
    const lotNo = String(source.lotNo || source.lot || '').trim();
    const paNo = String(source.paNo || source.pa || '').trim();
    const objectId = String(source.objectId || '').trim();
    const mapUrl = String(source.mapUrl || source.url || '').trim();
    if (lotNo) params.set('lot', lotNo);
    if (paNo) params.set('paNo', paNo);
    if (objectId) params.set('objectId', objectId);
    if (mapUrl) params.set('url', mapUrl);
    if (source.daerah || source.district) params.set('daerah', String(source.daerah || source.district));
    if (source.mukim) params.set('mukim', String(source.mukim));
    if (source.seksyen || source.section) params.set('seksyen', String(source.seksyen || source.section));
    return params;
  }

  async function fetchExactLotFocus(input, productCode, stateCode, signal) {
    const params = createLotFocusParams(input, productCode, stateCode);
    const response = await fetch(`${BACKEND_BASE}/api/jupem-lot-map/focus?${params.toString()}`, {
      cache: 'no-store',
      signal
    });
    const focused = await response.json().catch(() => ({}));
    if (!response.ok || !focused.ok) throw new Error(focused.error || 'Lot tidak dapat dipaparkan.');
    return focused;
  }

  function addStyles() {
    // v951: remove stale map style blocks before injecting the current rules.
    // This avoids older cached copies of this script leaving the original
    // overflow:auto / larger spacing rules active in the same page.
    document.querySelectorAll('#azobssLotSelectionStyles, #azobssLotSelectionStylesV950, #azobssLotSelectionStylesV951, #azobssLotSelectionStylesV1072').forEach((node) => {
      try { node.remove(); } catch (_) {}
    });
    const style = document.createElement('style');
    style.id = 'azobssLotSelectionStylesV1072';
    style.textContent = `
      .az-lot-map-modal{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,.84);backdrop-filter:blur(5px)}
      .az-lot-map-dialog{width:min(1180px,calc(100vw - 24px));height:min(820px,calc(100vh - 24px));display:grid;grid-template-rows:auto minmax(0,1fr);overflow:hidden;border:1px solid #38506f;border-radius:8px;background:#0d1729;color:#f8fafc;box-shadow:0 24px 80px rgba(0,0,0,.65)}
      .az-lot-map-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 16px;border-bottom:1px solid #2d405b;background:#111f34}
      .az-lot-map-head h2{margin:0;font-size:19px;line-height:1.2;letter-spacing:0}
      .az-lot-map-head small{display:block;margin-top:3px;color:#9fb3cf;font-size:12px}
      .az-lot-map-close{flex:0 0 38px;width:38px;height:38px;border:1px solid #4b607d;border-radius:6px;background:#1d2c43;color:#fff;font-size:24px;line-height:1;cursor:pointer;box-shadow:0 2px 0 #07101e}
      .az-lot-map-body{min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 320px}
      .az-lot-map-stage{position:relative;min-width:0;min-height:420px;background:#172033}
      .az-lot-map-canvas{position:absolute;inset:0}
      .az-lot-earth-switch{position:absolute;z-index:1002;top:10px;right:10px;display:flex;align-items:center;gap:6px}
      .az-lot-earth-btn,.az-lot-mylot-link{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 11px;border:1px solid rgba(255,255,255,.72);border-radius:6px;background:rgba(15,23,42,.91);color:#fff;font-size:12px;font-weight:900;line-height:1;text-decoration:none;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.35);backdrop-filter:blur(5px)}
      .az-lot-earth-btn:hover,.az-lot-mylot-link:hover{background:#1e3a5f;border-color:#93c5fd}
      .az-lot-earth-btn.is-earth{background:#166534;border-color:#86efac;color:#ecfdf5}
      .az-lot-earth-legend{position:absolute;z-index:1001;bottom:68px;right:10px;display:none;min-width:188px;max-width:245px;padding:8px 10px;border:1px solid rgba(255,255,255,.7);border-radius:6px;background:rgba(15,23,42,.9);color:#e2e8f0;font-size:10px;line-height:1.4;box-shadow:0 2px 8px rgba(0,0,0,.35);backdrop-filter:blur(5px)}
      .az-lot-earth-legend.is-visible{display:block}.az-lot-earth-legend strong{display:block;margin-bottom:3px;color:#fff;font-size:11px}
      .az-lot-coordinate-search{position:absolute;z-index:1000;top:10px;left:52px;box-sizing:border-box;width:min(454px,calc(100% - 230px));padding:6px;border:1px solid rgba(51,65,85,.9);border-radius:6px;background:rgba(255,255,255,.97);box-shadow:0 2px 8px rgba(15,23,42,.3);overflow:visible}
      .az-lot-coordinate-form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px}
      .az-lot-coordinate-input{width:100%;min-width:0;height:34px;padding:0 10px;border:1px solid #94a3b8;border-radius:4px;background:#fff;color:#0f172a;font-size:13px;letter-spacing:0;outline:none}
      .az-lot-coordinate-input:focus{border-color:#2563eb;box-shadow:0 0 0 2px rgba(37,99,235,.2)}
      .az-lot-coordinate-input[aria-invalid="true"]{border-color:#dc2626;box-shadow:0 0 0 2px rgba(220,38,38,.15)}
      .az-lot-coordinate-submit{height:34px;padding:0 13px;border:1px solid #1d4ed8;border-radius:4px;background:#2563eb;color:#fff;font-size:13px;font-weight:800;cursor:pointer;box-shadow:0 2px 0 #1e3a8a}
      .az-lot-coordinate-submit:active{transform:translateY(1px);box-shadow:0 1px 0 #1e3a8a}
      .az-lot-coordinate-feedback{display:none;margin:5px 2px 0;color:#b91c1c;font-size:11px;font-weight:700;line-height:1.25}
      .az-lot-coordinate-feedback.is-visible{display:block}
      .az-lot-coordinate-feedback.is-info,.az-lot-coordinate-feedback.is-loading{color:#1d4ed8}
      .az-lot-coordinate-feedback.is-success{color:#047857}
      .az-lot-location-results[hidden]{display:none!important}
      .az-lot-location-results{position:absolute;left:0;right:0;top:calc(100% + 5px);max-height:min(310px,48vh);overflow:auto;border:1px solid #64748b;border-radius:7px;background:#fff;color:#0f172a;box-shadow:0 14px 34px rgba(15,23,42,.34)}
      .az-lot-location-option{display:block;width:100%;padding:9px 11px;border:0;border-bottom:1px solid #e2e8f0;background:#fff;color:#0f172a;text-align:left;cursor:pointer}
      .az-lot-location-option:last-of-type{border-bottom:0}
      .az-lot-location-option:hover,.az-lot-location-option.is-active{background:#dbeafe}
      .az-lot-location-option strong{display:flex;align-items:center;gap:7px;overflow:hidden;color:#0f172a;font-size:13px;line-height:1.3;text-overflow:ellipsis;white-space:nowrap}
      .az-lot-location-kind{flex:0 0 auto;padding:2px 5px;border:1px solid #93c5fd;border-radius:4px;background:#dbeafe;color:#1e3a8a;font-size:9px;font-style:normal;font-weight:900;line-height:1.1}
      .az-lot-location-kind.is-pa{border-color:#c4b5fd;background:#ede9fe;color:#5b21b6}
      .az-lot-location-option span{display:block;margin-top:2px;overflow:hidden;color:#475569;font-size:11px;line-height:1.3;text-overflow:ellipsis;white-space:nowrap}
      .az-lot-location-option strong>span{min-width:0;margin:0;color:#0f172a;font-size:13px;font-weight:800}
      .az-lot-location-attribution{padding:6px 10px;border-top:1px solid #e2e8f0;background:#f8fafc;color:#64748b;font-size:10px;text-align:right}
      .az-lot-map-side{min-height:0;overflow:auto;padding:14px;border-left:1px solid #2d405b;background:#101c2f}
      .az-lot-map-status{min-height:42px;margin:0 0 12px;padding:10px 11px;border:1px solid #405574;border-radius:6px;background:#15233a;color:#d9e8ff;font-size:13px;line-height:1.45;white-space:pre-line}
      .az-lot-map-status.is-loading{border-color:#b97713;color:#ffe0a3;background:#2a2118}
      .az-lot-map-status.is-error{border-color:#c44949;color:#ffb7b7;background:#2b171d}
      .az-lot-map-status.is-success{border-color:#12855c;color:#74f5b7;background:#102b27}
      .az-lot-tile-health{display:flex;align-items:center;gap:6px;margin:0 0 6px;font-size:11px;line-height:1.3;color:#b9d6ee}
      .az-lot-tile-health span{flex:1;min-width:0}
      .az-lot-tile-health span[data-error="true"]{color:#ffc58a}
      .az-lot-tile-health button{border:1px solid #405574;background:#15233a;color:#d9e8ff;border-radius:5px;padding:4px 6px;font-size:10px;cursor:pointer;white-space:nowrap}
      .az-lot-map-summary{display:grid;grid-template-columns:1fr auto;gap:0;border:1px solid #30445f;border-radius:6px;overflow:hidden;background:#142238}
      .az-lot-map-summary dt,.az-lot-map-summary dd{margin:0;padding:9px 10px;border-bottom:1px solid rgba(148,163,184,.16);font-size:13px}
      .az-lot-map-summary dt{color:#aebed4}.az-lot-map-summary dd{text-align:right;font-weight:800;color:#fff}
      .az-lot-map-summary dt:last-of-type,.az-lot-map-summary dd:last-of-type{border-bottom:0}
      .az-lot-map-price{margin:14px 0 10px;padding:11px;border:1px solid #e0b100;border-radius:6px;background:#ffd400;color:#111827;text-align:center;font-size:16px;font-weight:900}
      .az-lot-map-add{width:100%;min-height:48px;border:1px solid #4ff0b1;border-radius:6px;background:#0c9f72;color:#fff;font-size:16px;font-weight:900;cursor:pointer;box-shadow:0 3px 0 #056a4c}
      .az-lot-map-add:disabled{cursor:not-allowed;opacity:.45;box-shadow:none}
      .az-lot-map-add.is-processing{display:grid;grid-template-columns:auto auto;grid-template-areas:"spinner main" "sub sub";align-items:center;justify-content:center;column-gap:8px;row-gap:4px;min-height:58px;padding:7px 12px;line-height:1;text-align:center;white-space:nowrap}
      .az-lot-map-processing-spinner{grid-area:spinner;display:inline-block;width:19px;height:19px;border:2px solid rgba(255,255,255,.30);border-top-color:#fff;border-radius:50%;animation:azLotMapSpin1088 .72s linear infinite}
      .az-lot-map-processing-main{grid-area:main;display:block;font-size:16px;font-weight:900;line-height:1.05;white-space:nowrap}
      .az-lot-map-processing-sub{grid-area:sub;display:block;max-width:290px;margin:0;color:#d8f7eb;font-size:11px;font-weight:700;line-height:1.15;white-space:normal}
      @keyframes azLotMapSpin1088{to{transform:rotate(360deg)}}
      @media (prefers-reduced-motion:reduce){.az-lot-map-processing-spinner{animation-duration:1.4s}}
      .az-lot-map-add.is-cart-success{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:8px 48px;background:#087f5b;border-color:#5cf2b5;line-height:1.15;text-align:center;cursor:pointer}
      .az-lot-map-add.is-cart-success:hover,.az-lot-map-add.is-cart-success:focus-visible{background:#07966b;box-shadow:0 0 0 3px rgba(92,242,181,.22)}
      .az-lot-map-cart-success-main{display:block;width:100%;text-align:center}
      .az-lot-map-cart-success-tick{position:absolute;right:12px;top:50%;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;width:25px;height:25px;border:2px solid #fff;border-radius:50%;font-size:17px;font-weight:1000;line-height:1}
      .az-lot-map-cart-success-sub{display:block;width:100%;color:#d7fff0;font-size:12px;font-weight:800;text-align:center}
      .az-lot-map-reset{width:100%;min-height:40px;margin-top:9px;border:1px solid #49607e;border-radius:6px;background:#1c2d46;color:#fff;font-weight:800;cursor:pointer;box-shadow:0 2px 0 #07101e}
      .az-lot-radius-tool{margin:12px 0 0;padding:10px;border:1px solid #285a78;border-radius:7px;background:#0b2238}
      .az-lot-reference-title{margin-bottom:7px;color:#e0f2fe;font-size:12px;font-weight:900}
      .az-lot-reference-shapes{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:7px}
      .az-lot-reference-shape-btn{min-height:34px;border:1px solid #37556f;border-radius:6px;background:#122b42;color:#b9cde2;font-size:12px;font-weight:900;cursor:pointer}
      .az-lot-reference-shape-btn:hover,.az-lot-reference-shape-btn:focus-visible{border-color:#38bdf8;color:#e0f2fe}
      .az-lot-reference-shape-btn.is-active{border-color:#67e8f9;background:#075985;color:#fff;box-shadow:0 0 0 2px rgba(103,232,249,.12)}
      .az-lot-radius-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:42px;padding:8px 12px;border:1px solid #38bdf8;border-radius:6px;background:#0b2b46;color:#e0f2fe;font-size:14px;font-weight:900;cursor:pointer;box-shadow:0 2px 0 #061521}
      .az-lot-radius-btn:hover,.az-lot-radius-btn:focus-visible{background:#0c3a5d;box-shadow:0 0 0 3px rgba(56,189,248,.16)}
      .az-lot-radius-btn.is-active{border-color:#67e8f9;background:#075985;color:#fff;box-shadow:0 0 0 3px rgba(103,232,249,.16)}
      .az-lot-radius-icon{font-size:19px;line-height:1}
      .az-lot-radius-select-option{display:flex;align-items:flex-start;gap:8px;margin-top:8px;padding:8px;border:1px solid rgba(103,232,249,.22);border-radius:6px;background:rgba(7,89,133,.14);color:#d8efff;font-size:11px;font-weight:800;line-height:1.35;cursor:pointer}
      .az-lot-radius-select-option input{flex:0 0 auto;width:16px;height:16px;margin:0;accent-color:#22c55e}
      .az-lot-radius-select-option.is-enabled{border-color:#22c55e;background:rgba(34,197,94,.10);color:#dcfce7}
      .az-lot-radius-readout{margin-top:7px;padding:8px 10px;border:1px solid #285a78;border-radius:6px;background:#081c2e}
      .az-lot-radius-readout[hidden]{display:none!important}
      .az-lot-radius-row{display:grid;grid-template-columns:1fr auto;gap:10px;padding:4px 0;border-bottom:1px solid rgba(148,163,184,.13);font-size:12px}
      .az-lot-radius-row:last-of-type{border-bottom:0}
      .az-lot-radius-row span{color:#9fb3cf}.az-lot-radius-row strong{color:#e0f2fe;text-align:right}
      .az-lot-radius-note{display:block;margin-top:6px;color:#7dd3fc;font-size:10px;line-height:1.35}
      .az-lot-radius-note.is-selecting{color:#86efac}
      .az-lot-map-canvas.is-radius-mode,.az-lot-map-canvas.is-radius-mode .leaflet-container{cursor:crosshair!important}
      .az-lot-radius-tooltip{border:1px solid #0284c7!important;background:#e0f2fe!important;color:#0c4a6e!important;font-size:11px!important;font-weight:900!important;box-shadow:0 2px 7px rgba(15,23,42,.24)!important}
      .az-lot-radius-tooltip:before{border-top-color:#0284c7!important}
      .az-lot-map-modal .leaflet-container{font-family:Arial,sans-serif;background:#d8e1eb}
      .az-lot-map-modal .leaflet-draw-toolbar a{background-color:#fff}
      .az-lot-map-modal .leaflet-control-layers{border-radius:6px;color:#172033;background:#fff;font-size:12px;margin-bottom:24px!important}
      .az-lot-map-modal .leaflet-control-layers label{cursor:pointer;color:inherit}
      .az-lot-focus-dialog .az-lot-map-body{grid-template-columns:minmax(0,1fr) 300px}
      .az-lot-focus-dialog .az-lot-map-stage{min-height:460px}
      .az-lot-focus-details{display:grid;grid-template-columns:minmax(0,1fr) auto;margin:0;border:1px solid #30445f;border-radius:6px;overflow:hidden;background:#142238}
      .az-lot-focus-details dt,.az-lot-focus-details dd{margin:0;padding:10px;border-bottom:1px solid rgba(148,163,184,.16);font-size:13px}
      .az-lot-focus-details dt{color:#aebed4}.az-lot-focus-details dd{text-align:right;font-weight:800;color:#fff;overflow-wrap:anywhere}
      .az-lot-focus-details dt:last-of-type,.az-lot-focus-details dd:last-of-type{border-bottom:0}
      .az-lot-focus-open{display:flex;align-items:center;justify-content:center;width:100%;min-height:42px;margin-top:12px;border:1px solid #60a5fa;border-radius:6px;background:#1d4ed8;color:#fff!important;font-weight:900;text-decoration:none!important;box-shadow:0 2px 0 #172554}
      .az-lot-focus-note{margin:12px 0 0;color:#9fb3cf;font-size:12px;line-height:1.45}
      .az-lot-search-tooltip{border:1px solid #b91c1c!important;background:#fff7cc!important;color:#7f1d1d!important;font-weight:900!important;box-shadow:0 2px 8px rgba(15,23,42,.3)!important}
      .az-lot-focus-dialog .az-lot-map-canvas.is-loading:after{content:'Sedang memuatkan lot...';position:absolute;z-index:500;left:50%;top:50%;transform:translate(-50%,-50%);padding:10px 14px;border-radius:6px;background:rgba(15,23,42,.9);color:#fff;font-weight:800;white-space:nowrap}
      /* v950: compact the desktop side panel so all controls fit without an inner scrollbar. */
      @media (min-width:761px) and (max-height:920px){
        .az-lot-map-dialog{height:min(840px,calc(100vh - 16px))}
        .az-lot-map-body{grid-template-columns:minmax(0,1fr) 306px}
        .az-lot-map-side{overflow:hidden;padding:9px 10px}
        .az-lot-map-status{min-height:0;margin:0 0 7px;padding:7px 8px;font-size:11.5px;line-height:1.28}
        .az-lot-map-summary dt,.az-lot-map-summary dd{padding:6px 8px;font-size:12px;line-height:1.2}
        .az-lot-radius-tool{margin:7px 0 0;padding:7px 8px}
        .az-lot-reference-title{margin-bottom:5px;font-size:11px}
        .az-lot-reference-shapes{gap:5px;margin-bottom:5px}
        .az-lot-reference-shape-btn{min-height:30px;font-size:11px}
        .az-lot-radius-btn{gap:6px;min-height:34px;padding:5px 9px;font-size:12px}
        .az-lot-radius-icon{font-size:16px}
        .az-lot-radius-select-option{gap:6px;margin-top:5px;padding:6px;font-size:10px;line-height:1.2}
        .az-lot-radius-select-option input{width:14px;height:14px}
        .az-lot-radius-readout{margin-top:5px;padding:5px 8px}
        .az-lot-radius-row{gap:8px;padding:2.5px 0;font-size:11px;line-height:1.18}
        .az-lot-radius-note{margin-top:4px;font-size:9px;line-height:1.18}
        .az-lot-map-price{margin:7px 0 7px;padding:8px 9px;font-size:14px;line-height:1.15}
        .az-lot-map-add{min-height:40px;font-size:14px}
        .az-lot-map-add.is-processing{min-height:50px;padding:6px 8px;column-gap:6px;row-gap:3px}
        .az-lot-map-processing-spinner{width:16px;height:16px}
        .az-lot-map-processing-main{font-size:14px}
        .az-lot-map-processing-sub{font-size:9px;margin:0}
        .az-lot-map-reset{min-height:33px;margin-top:6px;font-size:12px}
      }
      @media (min-width:761px) and (max-height:780px){
        .az-lot-map-dialog{height:calc(100vh - 10px)}
        .az-lot-map-head{padding:8px 12px}
        .az-lot-map-head h2{font-size:17px}
        .az-lot-map-head small{margin-top:2px;font-size:10px}
        .az-lot-map-close{width:34px;height:34px;flex-basis:34px;font-size:21px}
        .az-lot-map-side{padding:7px 8px}
        .az-lot-map-status{margin-bottom:5px;padding:5px 7px;font-size:10.5px;line-height:1.2}
        .az-lot-map-summary dt,.az-lot-map-summary dd{padding:4.5px 7px;font-size:11px}
        .az-lot-radius-tool{margin-top:5px;padding:6px 7px}
        .az-lot-reference-title{margin-bottom:4px}
        .az-lot-reference-shape-btn{min-height:27px}
        .az-lot-radius-btn{min-height:31px;padding:4px 8px}
        .az-lot-radius-select-option{margin-top:4px;padding:5px}
        .az-lot-radius-readout{margin-top:4px;padding:4px 7px}
        .az-lot-radius-row{padding:2px 0;font-size:10.5px}
        .az-lot-radius-note{font-size:8.5px}
        .az-lot-map-price{margin:5px 0;padding:7px 8px;font-size:13px}
        .az-lot-map-add{min-height:36px;font-size:13px}
        .az-lot-map-reset{min-height:30px;margin-top:5px;font-size:11px}
      }
      /* v951: hard desktop compact profile.
         Unlike v950, this does not rely only on viewport-height media queries.
         The dialog gets a runtime class, so stale/overlapping rules cannot
         leave the side panel scrollable on normal laptop screens. */
      @media (min-width:761px){
        .az-lot-map-dialog.az-lot-compact-v951{height:min(840px,calc(100vh - 14px))!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-body{grid-template-columns:minmax(0,1fr) 300px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-side{overflow:hidden!important;padding:7px 8px!important;scrollbar-width:none!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-side::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-status{min-height:0!important;margin:0 0 5px!important;padding:5px 7px!important;font-size:10.5px!important;line-height:1.18!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-summary dt,
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-summary dd{padding:4px 7px!important;font-size:11px!important;line-height:1.16!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-tool{margin:5px 0 0!important;padding:6px 7px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-reference-title{margin-bottom:4px!important;font-size:10.5px!important;line-height:1.1!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-reference-shapes{gap:4px!important;margin-bottom:4px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-reference-shape-btn{min-height:27px!important;padding:3px 5px!important;font-size:10.5px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-btn{gap:5px!important;min-height:31px!important;padding:4px 7px!important;font-size:11px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-icon{font-size:15px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-select-option{gap:5px!important;margin-top:4px!important;padding:5px 6px!important;font-size:9.5px!important;line-height:1.15!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-select-option input{width:13px!important;height:13px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-readout{margin-top:4px!important;padding:4px 7px!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-row{gap:7px!important;padding:1.5px 0!important;font-size:10.5px!important;line-height:1.15!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-radius-note{margin-top:3px!important;font-size:8.5px!important;line-height:1.13!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-price{margin:5px 0!important;padding:7px 8px!important;font-size:13px!important;line-height:1.1!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-add{min-height:35px!important;padding:5px 7px!important;font-size:13px!important;line-height:1.1!important}
        .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-reset{min-height:29px!important;margin-top:4px!important;padding:4px 7px!important;font-size:11px!important;line-height:1.1!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-head{padding:7px 11px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-head h2{font-size:16px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-head small{margin-top:1px!important;font-size:9px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-close{width:31px!important;height:31px!important;flex-basis:31px!important;font-size:19px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-status{font-size:9.5px!important;padding:4px 6px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-summary dt,
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-summary dd{padding:3px 6px!important;font-size:10px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-radius-tool{padding:5px 6px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-radius-note{font-size:8px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-price{padding:6px!important;font-size:12px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-add{min-height:32px!important;font-size:12px!important}
        .az-lot-map-dialog.az-lot-ultra-compact-v951 .az-lot-map-reset{min-height:27px!important}
      }

      /* v956: slightly larger desktop side panel while keeping the no-scroll compact layout. */
      @media (min-width:761px){
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-body{grid-template-columns:minmax(0,1fr) 320px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-side{padding:9px 10px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-status{margin-bottom:6px!important;padding:6px 8px!important;font-size:11px!important;line-height:1.2!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-summary dt,
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-summary dd{padding:4.5px 8px!important;font-size:11.5px!important;line-height:1.18!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-radius-tool{margin-top:6px!important;padding:7px 8px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-reference-title{font-size:11px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-reference-shape-btn{min-height:29px!important;padding:4px 6px!important;font-size:11px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-radius-btn{min-height:33px!important;padding:5px 8px!important;font-size:11.5px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-radius-select-option{padding:5px 7px!important;font-size:10px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-radius-readout{padding:5px 8px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-radius-row{padding:2px 0!important;font-size:11px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-radius-note{font-size:9px!important;line-height:1.15!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-price{margin:6px 0!important;padding:8px 9px!important;font-size:14px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-add{min-height:37px!important;padding:6px 8px!important;font-size:14px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956 .az-lot-map-reset{min-height:31px!important;margin-top:5px!important;padding:5px 8px!important;font-size:11.5px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-body{grid-template-columns:minmax(0,1fr) 312px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-side{padding:7px 8px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-status{font-size:10px!important;padding:4px 6px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-summary dt,
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-summary dd{padding:3px 6px!important;font-size:10.5px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-radius-tool{padding:5px 6px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-radius-row{font-size:10.5px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-radius-note{font-size:8.25px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-price{padding:6px!important;font-size:12.5px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-add{min-height:33px!important;font-size:12.5px!important}
        .az-lot-map-dialog.az-lot-panel-comfort-v956.az-lot-ultra-compact-v951 .az-lot-map-reset{min-height:28px!important;font-size:11px!important}
      }
      /* v958: direct shape drawing + independent edge resize handles for Petak. */
      .az-lot-reference-resize-icon{display:flex!important;align-items:center!important;justify-content:center!important;background:transparent!important;border:0!important}
      .az-lot-reference-resize-icon span{display:block;background:#e0f2fe;border:2px solid #0284c7;border-radius:4px;box-shadow:0 1px 5px rgba(15,23,42,.45)}
      .az-lot-reference-resize-icon.is-vertical{cursor:ew-resize!important}
      .az-lot-reference-resize-icon.is-vertical span{width:7px;height:24px}
      .az-lot-reference-resize-icon.is-horizontal{cursor:ns-resize!important}
      .az-lot-reference-resize-icon.is-horizontal span{width:24px;height:7px}
      .az-lot-reference-vertex{display:grid!important;place-items:center;cursor:move!important}
      .az-lot-reference-vertex span{width:11px;height:11px;border-radius:50%;background:#e0f2fe;border:2px solid #0284c7;box-shadow:0 1px 5px rgba(15,23,42,.55)}
      .az-lot-reference-vertex:hover span,.az-lot-reference-vertex.leaflet-drag-target span{background:#fde68a}
      /* v1018: finalized Petak uses an SVG capture layer so move works on preferCanvas maps. */
      /* v1018: dedicated SVG capture path sits above the Canvas lot/shape layer. */
      .az-lot-reference-movable,.az-lot-reference-move-capture{cursor:grab!important;pointer-events:auto!important}
      .az-lot-reference-movable.is-moving,.az-lot-reference-move-capture.is-moving{cursor:grabbing!important}
      .az-lot-reference-move-capture{fill:rgba(255,255,255,.001)!important;fill-opacity:.001!important;stroke:none!important}
      /* v961: dimension labels sit above/beside the guide line and exactly
         halfway between centre and edge. DivIcon prevents vertical text clipping. */
      .az-lot-reference-guide-icon{background:transparent!important;border:0!important;pointer-events:none!important;overflow:visible!important;width:1px!important;height:1px!important}
      .az-lot-reference-guide-text{position:absolute;left:0;top:0;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;white-space:nowrap;background:rgba(8,47,73,.90);border:1px solid rgba(125,211,252,.92);color:#e0f2fe;border-radius:4px;box-shadow:0 1px 3px rgba(15,23,42,.35);padding:3px 7px;font-size:13px;font-weight:900;line-height:1;pointer-events:none;transform:translate(calc(-50% + var(--az-guide-offset-x,0px)),calc(-50% + var(--az-guide-offset-y,0px)))}
      .az-lot-reference-guide-text.is-vertical{transform:translate(calc(-50% + var(--az-guide-offset-x,0px)),calc(-50% + var(--az-guide-offset-y,0px))) rotate(-90deg);transform-origin:center center}
      .az-lot-reference-shape-btn.is-active{box-shadow:inset 0 0 0 1px rgba(125,211,252,.55)!important}
      @media(max-width:760px){
        .az-lot-map-modal{padding:0;align-items:stretch}
        .az-lot-map-dialog{width:100vw;height:100dvh;border:0;border-radius:0}
        .az-lot-map-body{display:flex;flex-direction:column;overflow:auto}
        .az-lot-map-stage{flex:0 0 56vh;min-height:360px}
        .az-lot-earth-legend{max-width:calc(100% - 85px)}
        .az-lot-coordinate-search{top:58px;left:52px;width:calc(100% - 64px)}
        .az-lot-map-side{overflow:visible;border-left:0;border-top:1px solid #2d405b}
        .az-lot-map-head h2{font-size:16px}
      }
      .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-side{overflow-y:auto!important;scrollbar-width:thin!important}
      .az-lot-map-dialog.az-lot-compact-v951 .az-lot-map-side::-webkit-scrollbar{display:initial!important;width:7px!important}
      .az-lot-corridor{min-width:0;margin:6px 0 0;padding:8px 0 0;border:0;border-top:1px solid #285a78}
      .az-lot-corridor-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
      .az-lot-corridor button{min-height:32px;padding:4px;color:#e0f2fe}
      .az-lot-corridor button:disabled{opacity:.55;cursor:default}
      .az-lot-corridor-fields{margin-top:7px}
      .az-lot-corridor-fields[hidden]{display:none}
      .az-lot-corridor label{font-size:11px;font-weight:800;color:#e0f2fe}
      .az-lot-corridor input,.az-lot-corridor select{box-sizing:border-box;width:100%;min-height:34px;margin-top:4px;padding:4px 7px;border:1px solid #49607e;border-radius:5px;background:#081c2e;color:#fff;font:inherit;font-size:14px}
      .az-lot-corridor .az-lot-import-picker{display:block;margin-top:8px}
      .az-lot-corridor .az-lot-import-picker[hidden]{display:none}
      .az-lot-corridor .az-lot-corridor-apply{width:100%;margin-top:7px;border-color:#38bdf8;background:#0b3a57}
      .az-lot-corridor-note{display:block;margin-top:5px;color:#b9cde2;font-size:11px;line-height:1.4;overflow-wrap:anywhere}
    `;
    document.head.appendChild(style);
  }

  function loadStyle(href, id) {
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  }

  function loadScript(src, id) {
    return new Promise((resolve, reject) => {
      const existing = document.getElementById(id);
      if (existing) {
        if (existing.dataset.loaded === '1') resolve();
        else {
          existing.addEventListener('load', resolve, { once: true });
          existing.addEventListener('error', reject, { once: true });
        }
        return;
      }
      const script = document.createElement('script');
      script.id = id;
      script.src = src;
      script.async = true;
      script.addEventListener('load', () => {
        script.dataset.loaded = '1';
        resolve();
      }, { once: true });
      script.addEventListener('error', () => reject(new Error('Komponen peta tidak dapat dimuatkan.')), { once: true });
      document.head.appendChild(script);
    });
  }

  function loadMapLibraries() {
    if (window.L && window.L.Control && window.L.Control.Draw) return Promise.resolve();
    if (libraryPromise) return libraryPromise;
    loadStyle(LEAFLET_CSS, 'azobssLeafletCss');
    loadStyle(LEAFLET_DRAW_CSS, 'azobssLeafletDrawCss');
    libraryPromise = loadScript(LEAFLET_JS, 'azobssLeafletJs')
      .then(() => loadScript(LEAFLET_DRAW_JS, 'azobssLeafletDrawJs'));
    return libraryPromise;
  }

  function formatNumber(value, decimals) {
    return Number(value || 0).toLocaleString('ms-MY', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function geometryFromLayer(layer) {
    const geoJson = layer && layer.toGeoJSON ? layer.toGeoJSON() : null;
    const geometry = geoJson && geoJson.geometry;
    if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) {
      throw new Error('Gunakan pilihan polygon atau segi empat tepat.');
    }
    const rings = geometry.type === 'MultiPolygon'
      ? geometry.coordinates.flatMap((polygon) => Array.isArray(polygon) ? polygon : [])
      : geometry.coordinates;
    return {
      rings: Array.isArray(rings) ? rings : [],
      spatialReference: { wkid: 4326 }
    };
  }

  function parseWgs84Coordinates(value) {
    const match = String(value || '').trim().match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(?:,\s*|\s+)([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/);
    if (!match) return null;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    return { latitude, longitude };
  }

  function isPaNumberSearch(value) {
    return /^(?:NO\.?\s*)?PA\s*[:#-]?\s*\d{1,12}$/i.test(String(value || '').trim());
  }

  function setStatus(node, message, state) {
    node.textContent = publicMapMessage(message || '');
    node.classList.remove('is-loading', 'is-error', 'is-success');
    if (state) node.classList.add(`is-${state}`);
  }

  async function getJson(path, token, signal) {
    const response = await fetch(`${BACKEND_BASE}${path}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || 'Backend tidak dapat disemak.');
    return data;
  }

  async function postJson(path, payload, token, signal) {
    const response = await fetch(`${BACKEND_BASE}${path}`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      const legacyTransient = response.status === 502 && /^Sambungan server peta (?:terputus sementara|mengambil masa terlalu lama)/i.test(String(data.error || ''));
      throw Object.assign(new Error(data.error || 'Pilihan tidak dapat diproses.'), {
        retryable: data.retryable === true || legacyTransient,
        status: response.status,
        terminal: data.terminal === true,
        stage: data.stage || "",
        diagnosticId: /^[a-f0-9]{12}$/.test(String(data.diagnosticId || '')) ? data.diagnosticId : '',
        submissionUncertain: data.submissionUncertain === true
      });
    }
    return data;
  }

  window.azobssOpenLotSelectionMap = async function (options) {
    const inputOptions = options && typeof options === 'object' ? options : {};
    const productCode = String(inputOptions.productCode || '1') === '2' ? '2' : '1';
    const rawStateCode = String(inputOptions.stateCode || '').trim();
    const stateCode = rawStateCode ? rawStateCode.padStart(2, '0') : '';
    const stateName = String(inputOptions.stateName || '').trim();
    const initialFocus = inputOptions.initialFocus && typeof inputOptions.initialFocus === 'object'
      ? { ...inputOptions.initialFocus }
      : null;
    const initialResolvedFocus = initialFocus && initialFocus.resolvedFocus && typeof initialFocus.resolvedFocus === 'object'
      ? initialFocus.resolvedFocus
      : null;
    const isDirectLotFocus = Boolean(initialFocus && (initialFocus.lotNo || initialFocus.paNo || initialFocus.mapUrl || initialFocus.objectId || initialResolvedFocus));
    if (!stateCode) throw new Error('Pilih negeri sebelum membuka peta.');

    if (typeof window.azobssCloseLotSelectionMap === 'function') {
      try { window.azobssCloseLotSelectionMap(); } catch (_) {}
    }
    addStyles();
    if (!initialResolvedFocus) {
      await window.AZOBSSRenderWake?.wait(inputOptions.wakeStatus, { anchor: inputOptions.wakeAnchor });
    }
    await loadMapLibraries();
    const configResponse = await fetch(`${BACKEND_BASE}/api/jupem-lot-map/config?produk=${encodeURIComponent(productCode)}&negeri=${encodeURIComponent(stateCode)}`, { cache: 'no-store' });
    const config = await configResponse.json().catch(() => ({}));
    if (!configResponse.ok || !config.ok) throw new Error(config.error || 'Peta kadaster tidak tersedia untuk negeri ini.');

    return await new Promise((resolve, reject) => {
      let settled = false;
      let map = null;
      let streetLayer = null;
      let earthLayer = null;
      let earthSecondaryLayer = null;
      const earthSecondaryProduct = productCode === '2' ? '1' : '2';
      let earthMode = false;
      let jupemLotsLayer = null;
      let jupemSheetsLayer = null;
      let jupemLayer = null;
      let jupemRefreshTimer = null;
      let jupemViewportSettleTimer = null;
      const jupemTileRetryCounts = new WeakMap();
      const cadastralTileStates = new Map();
      let cadastralTileStatusTimer = null;
      let cadastralReloadSerial = 0;
      let selectedGeometry = null;
      let estimate = null;
      let estimateController = null;
      let operationController = null;
      let resumablePreparation = null;
      let fileStartedAt = 0;
      let prepareRequestId = null;
      let activeStateCode = stateCode;
      let activeStateName = stateName || config.negeri;

      const previousBodyOverflow = document.body.style.overflow;
      const modal = document.createElement('div');
      modal.className = `az-lot-map-modal${isDirectLotFocus ? ' az-lot-focus-modal az-lot-unified-focus-modal' : ''}`;
      modal.innerHTML = `
        <section class="az-lot-map-dialog" role="dialog" aria-modal="true" aria-labelledby="azLotMapTitle">
          <header class="az-lot-map-head">
            <div><h2 id="azLotMapTitle">Peta Pilihan Lot Kadaster</h2><small data-map-state>${activeStateName} &middot; ${productCode === '2' ? 'Lot Kadaster Berdigit C3' : 'Lot Kadaster Berdigit'}</small></div>
            <button class="az-lot-map-close" type="button" aria-label="Tutup" title="Tutup">&times;</button>
          </header>
          <div class="az-lot-map-body">
            <div class="az-lot-map-stage">
              <div class="az-lot-map-canvas"></div>
              <div class="az-lot-earth-switch">
                <button class="az-lot-earth-btn" type="button" aria-pressed="false" title="Tukar Map / Earth">&#127758; Earth</button>
                <a class="az-lot-mylot-link" href="https://jupem2u.kul.jupem.gov.my/mylot/negeri.html" target="_blank" rel="noopener noreferrer" title="Buka MyLot">MyLot &#8599;</a>
              </div>
              <div class="az-lot-earth-legend"><strong>Earth + Kadaster</strong><span>NDCDB + C3 dipaparkan di atas imej satelit.</span></div>
              <div class="az-lot-coordinate-search">
                <form class="az-lot-coordinate-form" role="search">
                  <input class="az-lot-coordinate-input" type="text" inputmode="text" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="azLotLocationResults" aria-label="Cari koordinat WGS84, nama tempat atau nombor lot" placeholder="WGS84, nama tempat atau No. Lot">
                  <button class="az-lot-coordinate-submit" type="submit" title="Cari koordinat, lokasi atau lot">Cari</button>
                </form>
                <div class="az-lot-coordinate-feedback" role="status" aria-live="polite"></div>
                <div class="az-lot-location-results" id="azLotLocationResults" role="listbox" hidden></div>
              </div>
            </div>
            <aside class="az-lot-map-side">
              <p class="az-lot-map-status" role="status" aria-live="polite">${isDirectLotFocus ? 'Sedang memaparkan lot yang dipilih. Carian dan alat pilihan kawasan masih boleh digunakan.' : 'Zum masuk dan lukis kawasan, atau import laluan daripada fail KML/KMZ.'}</p>
              <div class="az-lot-tile-health"><span data-cadastral-tile-status role="status" aria-live="polite">Memuatkan lapisan kadaster...</span><button type="button" data-cadastral-reload title="Muat semula lapisan Lot Kadaster">Muat semula</button></div>
              <dl class="az-lot-map-summary">
                <dt>Jumlah lot</dt><dd data-lot-count>-</dd>
                <dt>Keluasan pilihan</dt><dd data-lot-area>-</dd>
                <dt>Garisan syit dilintasi</dt><dd data-sheet-count>-</dd>
                <dt>Nisbah saiz 1 syit</dt><dd data-sheet-ratio>-</dd>
              </dl>
              <div class="az-lot-radius-tool">
                <div class="az-lot-reference-title">Pilih Kawasan Lot</div>
                <div class="az-lot-reference-shapes" role="group" aria-label="Pilih bentuk kawasan lot">
                  <button class="az-lot-reference-shape-btn" type="button" data-reference-shape="square" aria-pressed="false" title="Klik untuk terus lukis kawasan petak">□ Petak</button>
                  <button class="az-lot-reference-shape-btn" type="button" data-reference-shape="circle" aria-pressed="false" title="Klik untuk terus lukis kawasan bulatan">◉ Bulatan</button>
                </div>
                <div class="az-lot-radius-readout" data-radius-readout hidden>
                  <div class="az-lot-radius-row"><span data-reference-primary-label>Radius</span><strong data-radius-value>-</strong></div>
                  <div class="az-lot-radius-row"><span data-reference-secondary-label>Diameter</span><strong data-diameter-value>-</strong></div>
                  <div class="az-lot-radius-row"><span data-reference-area-label>Luas bulatan</span><strong data-radius-area>-</strong></div>
                  <div class="az-lot-radius-row"><span>Hektar / Ekar</span><strong data-radius-land-area>-</strong></div>
                  <small class="az-lot-radius-note" data-radius-note>Lot dalam kawasan yang dilukis akan dipilih secara automatik.</small>
                </div>
                <fieldset class="az-lot-corridor" aria-label="Pilihan lot mengikut laluan">
                  <div class="az-lot-corridor-row">
                    <button class="az-lot-reference-shape-btn" type="button" data-route-draw>Lukis Laluan</button>
                    <button class="az-lot-reference-shape-btn" type="button" data-route-import>Import KML/KMZ</button>
                    <input type="file" accept=".kml,.kmz" aria-label="Fail KML atau KMZ" data-route-file hidden>
                  </div>
                  <label class="az-lot-import-picker" data-route-picker hidden>Garisan atau kawasan dalam fail
                    <select data-route-select></select>
                  </label>
                  <div class="az-lot-corridor-fields" data-route-fields hidden>
                    <div data-route-offsets>
                      <div class="az-lot-corridor-row">
                        <label>Offset kiri (m)<input type="number" min="0" step="any" value="25" inputmode="decimal" data-route-left></label>
                        <label>Offset kanan (m)<input type="number" min="0" step="any" value="25" inputmode="decimal" data-route-right></label>
                      </div>
                      <small class="az-lot-corridor-note">Kiri dan kanan mengikut arah dari titik mula ke titik tamat setiap garisan.</small>
                    </div>
                    <button class="az-lot-reference-shape-btn az-lot-corridor-apply" type="button" data-route-apply>Pilih Lot Laluan</button>
                  </div>
                </fieldset>
              </div>
              <div class="az-lot-map-price" data-lot-price>Harga akan dikira automatik</div>
              <button class="az-lot-map-add" type="button" disabled>Sediakan &amp; Tambah ke Troli</button>
              <button class="az-lot-map-reset" type="button">Padam Pilihan</button>
            </aside>
          </div>
        </section>`;
      document.body.appendChild(modal);
      document.body.style.overflow = 'hidden';

      // v951: apply compact sizing from the real browser viewport instead of
      // depending only on CSS max-height matching. This also wins against any
      // stale v950 style block that may have been injected earlier.
      const dialogNode = modal.querySelector('.az-lot-map-dialog');
      const applyV951CompactLayout = () => {
        if (!dialogNode) return;
        const desktop = window.matchMedia('(min-width: 761px)').matches;
        dialogNode.classList.toggle('az-lot-compact-v951', desktop);
        dialogNode.classList.toggle('az-lot-ultra-compact-v951', desktop && window.innerHeight <= 760);
        dialogNode.classList.toggle('az-lot-panel-comfort-v956', desktop);
      };
      applyV951CompactLayout();
      window.addEventListener('resize', applyV951CompactLayout, { passive: true });

      const canvas = modal.querySelector('.az-lot-map-canvas');
      const earthButton = modal.querySelector('.az-lot-earth-btn');
      const earthSwitch = modal.querySelector('.az-lot-earth-switch');
      const earthLegend = modal.querySelector('.az-lot-earth-legend');
      const mapTitleNode = modal.querySelector('#azLotMapTitle');
      const coordinateForm = modal.querySelector('.az-lot-coordinate-form');
      const coordinateInput = modal.querySelector('.az-lot-coordinate-input');
      const coordinateFeedback = modal.querySelector('.az-lot-coordinate-feedback');
      const locationResultsNode = modal.querySelector('.az-lot-location-results');
      const status = modal.querySelector('.az-lot-map-status');
      // Independent of status text so wake messages and retries don't hide the clock.
      const meter = document.createElement('div');
      meter.className = 'az-lot-meter';
      meter.hidden = true;
      meter.style.cssText = 'margin:0 0 7px;color:#cffafe;font-size:12px;line-height:1.4;font-weight:600';
      meter.innerHTML = '<div></div><progress max="100" aria-label="Kemajuan anggaran" style="display:block;width:100%;height:8px;accent-color:#2dd4bf"></progress>';
      status.insertAdjacentElement('beforebegin', meter);
      let meterOwner = null;
      let lastEstimateMs = 10000;
      function beginMeter(signal, title, duration, started = Date.now()) {
        const owner = {};
        meterOwner = owner;
        let timer, current = 0;
        const render = (done = false) => {
          if (meterOwner !== owner || signal.aborted) return;
          const ms = Math.max(0,Date.now() - started);
          const elapsed = Math.floor(ms / 1000);
          const time = Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
          const step = duration ? Math.round(96 * (1 - Math.exp(-1.7 * ms / duration))) : 0;
          current = done ? 100 : Math.min(99, Math.max(1, current, step));
          meter.hidden = false;
          meter.firstElementChild.textContent = title + ' · ' + (done ? '' : 'Anggaran ') + current + '% · ' + time;
          meter.lastElementChild.value = current;
        };
        const stop = (ok = false) => {
          window.clearInterval(timer);
          signal.removeEventListener('abort', cancel);
          if (meterOwner !== owner) return;
          if (ok) {
            render(true);
            if (duration) lastEstimateMs = Math.max(2000, Math.min(60000,Date.now() - started));
          } else meter.hidden = true;
          meterOwner = null;
        };
        const cancel = () => stop(false);
        signal.addEventListener('abort',cancel,{once:true});
        render();
        if (duration) timer = window.setInterval(render,1000);
        return { stop, update(value) { current = Math.max(current, value); render(); return current; } };
      }

      const retryEstimateButton = document.createElement('button');
      retryEstimateButton.type = 'button';
      retryEstimateButton.textContent = 'Cuba Semula Kiraan';
      retryEstimateButton.hidden = true;
      retryEstimateButton.className = 'az-lot-map-retry-estimate';
      retryEstimateButton.style.cssText = 'width:100%;margin:5px 0;padding:7px;border:1px solid #47647e;border-radius:5px;background:#20344a;color:white;cursor:pointer';
      status.insertAdjacentElement('afterend', retryEstimateButton);
      retryEstimateButton.addEventListener('click', () => {
        if (selectedGeometry && !operationController && !estimateController) {
          estimateGeometry(selectedGeometry, selectionSource || 'manual');
        }
      });
      const cadastralTileStatus = modal.querySelector('[data-cadastral-tile-status]');
      const cadastralReloadButton = modal.querySelector('[data-cadastral-reload]');
      const addButton = modal.querySelector('.az-lot-map-add');
      const resetButton = modal.querySelector('.az-lot-map-reset');
      const circleShapeButton = modal.querySelector('[data-reference-shape="circle"]');
      const squareShapeButton = modal.querySelector('[data-reference-shape="square"]');
      const routeTools = modal.querySelector('.az-lot-corridor');
      const routeDrawButton = routeTools.querySelector('[data-route-draw]');
      const routeImportButton = routeTools.querySelector('[data-route-import]');
      const routeFile = routeTools.querySelector('[data-route-file]');
      const routePicker = routeTools.querySelector('[data-route-picker]');
      const routeSelect = routeTools.querySelector('[data-route-select]');
      const routeFields = routeTools.querySelector('[data-route-fields]');
      const routeOffsets = routeTools.querySelector('[data-route-offsets]');
      const routeLeft = routeTools.querySelector('[data-route-left]');
      const routeRight = routeTools.querySelector('[data-route-right]');
      const routeApplyButton = routeTools.querySelector('[data-route-apply]');
      const radiusReadout = modal.querySelector('[data-radius-readout]');
      const radiusPrimaryLabel = modal.querySelector('[data-reference-primary-label]');
      const radiusSecondaryLabel = modal.querySelector('[data-reference-secondary-label]');
      const radiusAreaLabel = modal.querySelector('[data-reference-area-label]');
      const radiusNoteNode = modal.querySelector('[data-radius-note]');
      const radiusValueNode = modal.querySelector('[data-radius-value]');
      const diameterValueNode = modal.querySelector('[data-diameter-value]');
      const radiusAreaNode = modal.querySelector('[data-radius-area]');
      const radiusLandAreaNode = modal.querySelector('[data-radius-land-area]');
      const countNode = modal.querySelector('[data-lot-count]');
      const areaNode = modal.querySelector('[data-lot-area]');
      const sheetNode = modal.querySelector('[data-sheet-count]');
      const ratioNode = modal.querySelector('[data-sheet-ratio]');
      const priceNode = modal.querySelector('[data-lot-price]');
      const mapStateNode = modal.querySelector('[data-map-state]');
      const drawnItems = new window.L.FeatureGroup();
      if (isDirectLotFocus && mapTitleNode) {
        const directLotNo = String(initialFocus.lotNo || '').trim();
        mapTitleNode.textContent = directLotNo ? `Peta Pilihan Lot ${directLotNo}` : 'Peta Pilihan Lot Kadaster';
      }
      let coordinateMarker = null;
      let cadastreFocusLayer = null;
      let cadastreFocusController = null;
      let cadastreFocusSerial = 0;
      let cadastreRefitTimers = [];
      let locationSuggestions = [];
      let activeLocationIndex = -1;
      let locationSearchTimer = null;
      let locationSearchController = null;
      let locationSearchSerial = 0;
      let radiusReferenceMode = false;
      let radiusReferenceCenter = null;
      let radiusReferenceShapeLayer = null;
      let radiusReferenceCenterMarker = null;
      let radiusReferenceFinalized = false;
      let radiusReferenceSizeMeters = 0;
      let referenceShape = '';
      let referenceSelectionEnabled = true;
      let referenceRectangleBounds = null;
      let referenceResizeHandles = [];
      let referenceVertices = null;
      let referenceVertexHandles = [];
      let referenceGuideLayers = [];
      let referenceGuideFrame = 0;
      let referenceMoveCleanup = null;
      let referenceMoveCaptureLayer = null;
      let referenceMoveRenderer = null;
      let selectionSource = null;
      let activeDrawType = '';
      let routeSelection = null;
      let routePreviewLayer = null;
      let routeAreaLayer = null;
      let routeRequest = 0;
      let importedShapes = [];

      function formatReferenceDistance(meters) {
        const value = Math.max(0, Number(meters) || 0);
        if (value >= 1000) return `${formatNumber(value / 1000, 2)} km`;
        return `${formatNumber(value, value >= 100 ? 0 : 1)} m`;
      }

      function referenceShapeName() {
        if (referenceShape === 'square') return 'Petak';
        if (referenceShape === 'circle') return 'Bulatan';
        return 'Kawasan';
      }

      function destinationLatLng(center, distanceMeters, bearingDegrees) {
        const earthRadius = 6378137;
        const distance = Math.max(0, Number(distanceMeters) || 0) / earthRadius;
        const bearing = Number(bearingDegrees || 0) * Math.PI / 180;
        const lat1 = Number(center.lat) * Math.PI / 180;
        const lon1 = Number(center.lng) * Math.PI / 180;
        const lat2 = Math.asin(
          Math.sin(lat1) * Math.cos(distance)
          + Math.cos(lat1) * Math.sin(distance) * Math.cos(bearing)
        );
        const lon2 = lon1 + Math.atan2(
          Math.sin(bearing) * Math.sin(distance) * Math.cos(lat1),
          Math.cos(distance) - Math.sin(lat1) * Math.sin(lat2)
        );
        return window.L.latLng(lat2 * 180 / Math.PI, lon2 * 180 / Math.PI);
      }

      function squareBoundsFromCenterSize(center, sizeMeters) {
        if (!center) return null;
        const size = Math.max(0.5, Number(sizeMeters) || 0.5);
        const north = destinationLatLng(center, size, 0);
        const east = destinationLatLng(center, size, 90);
        const south = destinationLatLng(center, size, 180);
        const west = destinationLatLng(center, size, 270);
        return window.L.latLngBounds(window.L.latLng(south.lat, west.lng), window.L.latLng(north.lat, east.lng));
      }

      function referenceLatLngs(sizeMeters) {
        if (!radiusReferenceCenter) return [];
        const size = Math.max(0.5, Number(sizeMeters) || 0.5);
        if (referenceShape === 'square') {
          if (referenceVertices) return referenceVertices;
          const bounds = referenceRectangleBounds || squareBoundsFromCenterSize(radiusReferenceCenter, size);
          if (!bounds || !bounds.isValid()) return [];
          const north = bounds.getNorth();
          const south = bounds.getSouth();
          const east = bounds.getEast();
          const west = bounds.getWest();
          return [
            window.L.latLng(north, west),
            window.L.latLng(north, east),
            window.L.latLng(south, east),
            window.L.latLng(south, west)
          ];
        }
        const points = [];
        for (let bearing = 0; bearing < 360; bearing += 5) points.push(destinationLatLng(radiusReferenceCenter, size, bearing));
        return points;
      }

      function referenceGeometry() {
        const points = referenceLatLngs(radiusReferenceSizeMeters);
        if (points.length < 3) return null;
        const ring = points.map((point) => [Number(point.lng), Number(point.lat)]);
        if (ring.length) ring.push([...ring[0]]);
        return { rings: [ring], spatialReference: { wkid: 4326 } };
      }

      function signedReferenceArea(points) {
        const rad = Math.PI / 180;
        const base = 2 * Math.sin(points[0].lat * rad);
        let area = 0;
        for (let i = 0; i < points.length; i++) {
          const a = points[i], b = points[(i + 1) % points.length];
          area += (b.lng - a.lng) * rad * (Math.sin(a.lat * rad) + Math.sin(b.lat * rad) - base);
        }
        return area * 6378137 ** 2 / 2;
      }

      function referenceMetrics(sizeMeters) {
        const size = Math.max(0, Number(sizeMeters) || 0);
        if (referenceShape === 'square') {
          const bounds = referenceRectangleBounds || squareBoundsFromCenterSize(radiusReferenceCenter, size);
          let widthMeters = size * 2;
          let heightMeters = size * 2;
          if (bounds && bounds.isValid() && map) {
            const center = bounds.getCenter();
            widthMeters = map.distance(window.L.latLng(center.lat, bounds.getWest()), window.L.latLng(center.lat, bounds.getEast()));
            heightMeters = map.distance(window.L.latLng(bounds.getSouth(), center.lng), window.L.latLng(bounds.getNorth(), center.lng));
          }
          const areaM2 = referenceVertices ? Math.abs(signedReferenceArea(referenceVertices)) : widthMeters * heightMeters;
          return { size: Math.max(widthMeters, heightMeters) / 2, diameterOrSide: widthMeters, widthMeters, heightMeters, areaM2, hectares: areaM2 / 10000, acres: areaM2 / 4046.8564224 };
        }
        const areaM2 = Math.PI * size * size;
        return { size, diameterOrSide: size * 2, widthMeters: size * 2, heightMeters: size * 2, areaM2, hectares: areaM2 / 10000, acres: areaM2 / 4046.8564224 };
      }

      function radiusReferenceLabel(sizeMeters) {
        const metrics = referenceMetrics(sizeMeters);
        if (referenceShape === 'square') return `Petak · Lebar ${formatReferenceDistance(metrics.widthMeters)} · Panjang ${formatReferenceDistance(metrics.heightMeters)} · ${formatNumber(metrics.hectares, metrics.hectares >= 10 ? 1 : 2)} ha · ${formatNumber(metrics.acres, metrics.acres >= 10 ? 1 : 2)} ekar`;
        return `Bulatan · Radius ${formatReferenceDistance(metrics.size)} · ${formatNumber(metrics.hectares, metrics.hectares >= 10 ? 1 : 2)} ha · ${formatNumber(metrics.acres, metrics.acres >= 10 ? 1 : 2)} ekar`;
      }

      function updateRadiusReferenceReadout(sizeMeters) {
        const metrics = referenceMetrics(sizeMeters);
        radiusReadout.hidden = false;
        if (referenceShape === 'square') {
          radiusPrimaryLabel.textContent = referenceVertices ? 'Rentang timur–barat' : 'Lebar';
          radiusSecondaryLabel.textContent = referenceVertices ? 'Rentang utara–selatan' : 'Panjang';
          radiusAreaLabel.textContent = referenceVertices ? 'Luas bentuk' : 'Luas petak';
          radiusValueNode.textContent = formatReferenceDistance(metrics.widthMeters);
          diameterValueNode.textContent = formatReferenceDistance(metrics.heightMeters);
        } else {
          radiusPrimaryLabel.textContent = 'Radius';
          radiusSecondaryLabel.textContent = 'Diameter';
          radiusAreaLabel.textContent = 'Luas bulatan';
          radiusValueNode.textContent = formatReferenceDistance(metrics.size);
          diameterValueNode.textContent = formatReferenceDistance(metrics.diameterOrSide);
        }
        radiusAreaNode.textContent = `${formatNumber(metrics.areaM2, metrics.areaM2 >= 1000 ? 0 : 1)} m²`;
        radiusLandAreaNode.textContent = `${formatNumber(metrics.hectares, metrics.hectares >= 10 ? 1 : 2)} ha / ${formatNumber(metrics.acres, metrics.acres >= 10 ? 1 : 2)} ekar`;
        radiusNoteNode.classList.add('is-selecting');
        radiusNoteNode.textContent = referenceShape === 'square' && radiusReferenceFinalized
          ? 'Seret bucu untuk ubah bentuk. Tahan Ctrl dan klik garisan tepi untuk tambah bucu. Seret dalam kawasan untuk alihkan semuanya.'
          : `Lot dipilih automatik — lot yang berada dalam atau benar-benar dilintasi ${referenceShape === 'square' ? 'petak' : 'bulatan'} akan dikira. Sentuhan bucu/sempadan sahaja tidak dikira.`;
      }

      function updateReferenceShapeButtons() {
        [circleShapeButton, squareShapeButton].forEach((button) => {
          if (!button) return;
          const active = button.dataset.referenceShape === referenceShape;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }

      function updateReferenceSelectionUi() {
        referenceSelectionEnabled = true;
        if (!radiusReadout.hidden) updateRadiusReferenceReadout(radiusReferenceSizeMeters);
      }

      function setReferenceDrawingCursor(active) {
        canvas.classList.toggle('is-radius-mode', Boolean(active));
      }

      function removeReferenceResizeHandles() {
        if (map && Array.isArray(referenceResizeHandles)) referenceResizeHandles.forEach((marker) => { try { map.removeLayer(marker); } catch (_) {} });
        referenceResizeHandles = [];
      }

      function removeReferenceGuideLayers() {
        if (map && Array.isArray(referenceGuideLayers)) referenceGuideLayers.forEach((layer) => { try { map.removeLayer(layer); } catch (_) {} });
        referenceGuideLayers = [];
      }

      function disableReferenceRectangleMove() {
        if (typeof referenceMoveCleanup === 'function') {
          try { referenceMoveCleanup(); } catch (_) {}
        }
        referenceMoveCleanup = null;
      }

      function cancelReferenceGuideFrame() {
        if (!referenceGuideFrame) return;
        try { window.cancelAnimationFrame(referenceGuideFrame); } catch (_) {}
        referenceGuideFrame = 0;
      }

      function scheduleReferenceGuideCross() {
        if (referenceGuideFrame) return;
        referenceGuideFrame = window.requestAnimationFrame(() => {
          referenceGuideFrame = 0;
          refreshReferenceGuideCross();
        });
      }

      function makeReferenceGuideLabel(latlng, text, direction = 'top', offset = [0, 0], orientation = 'horizontal') {
        // v961: use a DivIcon instead of a Leaflet tooltip. Rotating a tooltip's
        // inner text could clip vertical dimension values (for example showing
        // only "92" instead of "492 m"). A DivIcon keeps the whole label visible.
        const vertical = orientation === 'vertical';
        const safeText = String(text == null ? '' : text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
        const x = Array.isArray(offset) ? (Number(offset[0]) || 0) : 0;
        const y = Array.isArray(offset) ? (Number(offset[1]) || 0) : 0;
        const html = `<span class="az-lot-reference-guide-text${vertical ? ' is-vertical' : ''}" style="--az-guide-offset-x:${x}px;--az-guide-offset-y:${y}px">${safeText}</span>`;
        const marker = window.L.marker(latlng, {
          interactive: false,
          keyboard: false,
          zIndexOffset: 900,
          icon: window.L.divIcon({
            className: `az-lot-reference-guide-icon${vertical ? ' is-vertical' : ' is-horizontal'}`,
            html,
            iconSize: [1, 1],
            iconAnchor: [0, 0]
          })
        }).addTo(map);
        referenceGuideLayers.push(marker);
      }

      function refreshReferenceGuideCross() {
        removeReferenceGuideLayers();
        // v1016: dimensions are useful while sizing too. Do not wait for the
        // second click/finalization; render against the latest preview bounds.
        if (!map || !radiusReferenceCenter || referenceVertices) return;
        const lineOptions = { color: '#0369a1', weight: 2, opacity: 0.9, dashArray: '5 4', interactive: false };
        if (referenceShape === 'square' && referenceRectangleBounds && referenceRectangleBounds.isValid()) {
          const bounds = referenceRectangleBounds;
          const center = bounds.getCenter();
          const centerLatLng = window.L.latLng(center.lat, center.lng);
          const west = window.L.latLng(center.lat, bounds.getWest());
          const east = window.L.latLng(center.lat, bounds.getEast());
          const north = window.L.latLng(bounds.getNorth(), center.lng);
          const south = window.L.latLng(bounds.getSouth(), center.lng);

          // v962: draw four separate centre-to-edge guide segments instead of
          // two full side-to-side lines. Each half-line gets its own distance
          // label so it cannot be mistaken for the total width/height.
          const westLine = window.L.polyline([centerLatLng, west], lineOptions).addTo(map);
          const eastLine = window.L.polyline([centerLatLng, east], lineOptions).addTo(map);
          const northLine = window.L.polyline([centerLatLng, north], lineOptions).addTo(map);
          const southLine = window.L.polyline([centerLatLng, south], lineOptions).addTo(map);
          referenceGuideLayers.push(westLine, eastLine, northLine, southLine);

          const centerToWest = map.distance(centerLatLng, west);
          const centerToEast = map.distance(centerLatLng, east);
          const centerToNorth = map.distance(centerLatLng, north);
          const centerToSouth = map.distance(centerLatLng, south);

          // Place every value halfway along its own centre-to-side segment.
          // Horizontal values sit above the line; vertical values stay rotated
          // and sit beside the corresponding top/bottom segment.
          const westMid = window.L.latLng(center.lat, center.lng + (bounds.getWest() - center.lng) * 0.50);
          const eastMid = window.L.latLng(center.lat, center.lng + (bounds.getEast() - center.lng) * 0.50);
          const northMid = window.L.latLng(center.lat + (bounds.getNorth() - center.lat) * 0.50, center.lng);
          const southMid = window.L.latLng(center.lat + (bounds.getSouth() - center.lat) * 0.50, center.lng);

          makeReferenceGuideLabel(westMid, formatReferenceDistance(centerToWest), 'top', [0, -11], 'horizontal');
          makeReferenceGuideLabel(eastMid, formatReferenceDistance(centerToEast), 'top', [0, -11], 'horizontal');
          makeReferenceGuideLabel(northMid, formatReferenceDistance(centerToNorth), 'right', [11, 0], 'vertical');
          makeReferenceGuideLabel(southMid, formatReferenceDistance(centerToSouth), 'right', [11, 0], 'vertical');
          return;
        }
        if (referenceShape === 'circle') {
          const radius = Math.max(0, Number(radiusReferenceSizeMeters) || 0);
          const centerLatLng = window.L.latLng(radiusReferenceCenter.lat, radiusReferenceCenter.lng);
          const east = destinationLatLng(radiusReferenceCenter, radius, 90);
          const west = destinationLatLng(radiusReferenceCenter, radius, 270);
          const north = destinationLatLng(radiusReferenceCenter, radius, 0);
          const south = destinationLatLng(radiusReferenceCenter, radius, 180);

          referenceGuideLayers.push(window.L.polyline([centerLatLng, west], lineOptions).addTo(map));
          referenceGuideLayers.push(window.L.polyline([centerLatLng, east], lineOptions).addTo(map));
          referenceGuideLayers.push(window.L.polyline([centerLatLng, north], lineOptions).addTo(map));
          referenceGuideLayers.push(window.L.polyline([centerLatLng, south], lineOptions).addTo(map));

          const westLabelPoint = destinationLatLng(radiusReferenceCenter, radius * 0.50, 270);
          const eastLabelPoint = destinationLatLng(radiusReferenceCenter, radius * 0.50, 90);
          const northLabelPoint = destinationLatLng(radiusReferenceCenter, radius * 0.50, 0);
          const southLabelPoint = destinationLatLng(radiusReferenceCenter, radius * 0.50, 180);
          const radiusText = formatReferenceDistance(radius);
          makeReferenceGuideLabel(westLabelPoint, radiusText, 'top', [0, -11], 'horizontal');
          makeReferenceGuideLabel(eastLabelPoint, radiusText, 'top', [0, -11], 'horizontal');
          makeReferenceGuideLabel(northLabelPoint, radiusText, 'right', [11, 0], 'vertical');
          makeReferenceGuideLabel(southLabelPoint, radiusText, 'right', [11, 0], 'vertical');
        }
      }

      function clearRadiusReference(resetReadout = true) {
        radiusReferenceMode = false;
        radiusReferenceCenter = null;
        radiusReferenceFinalized = false;
        radiusReferenceSizeMeters = 0;
        referenceRectangleBounds = null;
        referenceVertices = null;
        disableReferenceRectangleMove();
        removeReferenceResizeHandles();
        removeReferenceVertexHandles();
        removeReferenceGuideLayers();
        if (map && radiusReferenceShapeLayer) { try { map.removeLayer(radiusReferenceShapeLayer); } catch (_) {} }
        if (map && radiusReferenceCenterMarker) { try { map.removeLayer(radiusReferenceCenterMarker); } catch (_) {} }
        radiusReferenceShapeLayer = null;
        radiusReferenceCenterMarker = null;
        cancelReferenceGuideFrame();
        if (selectionSource === 'reference') {
          if (estimateController) estimateController.abort();
          clearSummary();
        }
        setReferenceDrawingCursor(false);
        if (resetReadout) {
          radiusReadout.hidden = true;
          radiusValueNode.textContent = '-';
          diameterValueNode.textContent = '-';
          radiusAreaNode.textContent = '-';
          radiusLandAreaNode.textContent = '-';
        }
      }

      function firstManualSelectionLayer() {
        let found = null;
        drawnItems.eachLayer((layer) => { if (!found) found = layer; });
        return found;
      }

      async function restoreManualSelectionAfterReference() {
        const manualLayer = firstManualSelectionLayer();
        if (!manualLayer) { clearSummary(); return; }
        await estimateLayer(manualLayer);
      }

      async function applyReferenceSelection() {
        if (!radiusReferenceFinalized) return;
        const geometry = referenceGeometry();
        if (!geometry) return;
        await estimateGeometry(geometry, 'reference');
      }

      function startRadiusReference() {
        if (referenceShape !== 'square' && referenceShape !== 'circle') return;
        clearLotRoute();
        drawnItems.clearLayers();
        if (selectionSource === 'manual') clearSummary();
        clearRadiusReference(true);
        radiusReferenceMode = true;
        updateReferenceShapeButtons();
        setReferenceDrawingCursor(true);
        setStatus(status, referenceShape === 'square'
          ? 'Petak aktif. Klik titik pusat, kemudian klik titik tepi untuk saiz awal. Selepas itu bucu boleh diseret.'
          : 'Bulatan aktif. Klik titik pusat, kemudian klik titik tepi bulatan.', '');
      }

      function referenceRectangleHandleLatLng(side) {
        if (!referenceRectangleBounds || !referenceRectangleBounds.isValid()) return null;
        const center = referenceRectangleBounds.getCenter();
        if (side === 'west') return window.L.latLng(center.lat, referenceRectangleBounds.getWest());
        if (side === 'east') return window.L.latLng(center.lat, referenceRectangleBounds.getEast());
        if (side === 'north') return window.L.latLng(referenceRectangleBounds.getNorth(), center.lng);
        return window.L.latLng(referenceRectangleBounds.getSouth(), center.lng);
      }

      function refreshReferenceRectangleVisual(skipHandleSide = '', deferGuide = false) {
        if (!map || !referenceRectangleBounds || !referenceRectangleBounds.isValid()) return;
        radiusReferenceCenter = referenceRectangleBounds.getCenter();
        const points = referenceLatLngs(radiusReferenceSizeMeters);
        radiusReferenceShapeLayer?.setLatLngs(points);
        referenceMoveCaptureLayer?.setLatLngs(points);
        if (radiusReferenceCenterMarker && typeof radiusReferenceCenterMarker.setLatLng === 'function') radiusReferenceCenterMarker.setLatLng(radiusReferenceCenter);
        referenceResizeHandles.forEach((marker) => {
          const side = marker && marker.options ? marker.options.azReferenceSide : '';
          if (!side || side === skipHandleSide) return;
          const target = referenceRectangleHandleLatLng(side);
          if (target) marker.setLatLng(target);
        });
        referenceVertexHandles.forEach((marker, index) => {
          if (!marker.getLatLng().equals(points[index], 0)) marker.setLatLng(points[index]);
        });
        const center = referenceRectangleBounds.getCenter();
        radiusReferenceSizeMeters = map.distance(center, window.L.latLng(center.lat, referenceRectangleBounds.getEast()));
        updateRadiusReferenceReadout(radiusReferenceSizeMeters);
        try { radiusReferenceShapeLayer.unbindTooltip(); } catch (_) {}
        if (deferGuide) scheduleReferenceGuideCross();
        else refreshReferenceGuideCross();
      }

      function enableReferenceRectangleMove() {
        disableReferenceRectangleMove();
        if (!map || referenceShape !== 'square' || !radiusReferenceFinalized || !referenceRectangleBounds || !referenceRectangleBounds.isValid()) return;

        // v1018 root-cause fix: the map uses preferCanvas:true, so the visible
        // Leaflet rectangle has no DOM/SVG element for pointerdown listeners.
        // Create a transparent SVG polygon in its own pane above Canvas lots,
        // but below marker resize handles, and use that as the drag hit-area.
        const paneName = 'azLotReferenceMovePane';
        let movePane = map.getPane(paneName);
        if (!movePane) movePane = map.createPane(paneName);
        if (movePane) {
          movePane.style.zIndex = '590';
        }
        if (!referenceMoveRenderer) referenceMoveRenderer = window.L.svg({ pane: paneName, padding: 0.5 });
        referenceMoveCaptureLayer = window.L.polygon(referenceLatLngs(radiusReferenceSizeMeters), {
          pane: paneName,
          renderer: referenceMoveRenderer,
          color: 'transparent',
          weight: 0,
          opacity: 0,
          fill: true,
          fillColor: '#ffffff',
          fillOpacity: 0.001,
          interactive: true,
          bubblingMouseEvents: false,
          className: 'az-lot-reference-move-capture'
        }).addTo(map);

        const element = typeof referenceMoveCaptureLayer.getElement === 'function' ? referenceMoveCaptureLayer.getElement() : null;
        if (!element) {
          try { map.removeLayer(referenceMoveCaptureLayer); } catch (_) {}
          referenceMoveCaptureLayer = null;
          return;
        }
        element.classList.add('az-lot-reference-movable');
        element.setAttribute('aria-label', 'Seret untuk alihkan petak');

        let dragging = false;
        let pointerId = null;
        let startLatLng = null;
        let startBounds = null;
        let startVertices = null;
        let moved = false;
        let mapDraggingWasEnabled = false;

        const finish = (cancelled = false) => {
          if (!dragging) return;
          dragging = false;
          element.classList.remove('is-moving');
          window.removeEventListener('pointermove', onPointerMove, true);
          window.removeEventListener('pointerup', onPointerUp, true);
          window.removeEventListener('pointercancel', onPointerCancel, true);
          try { if (pointerId != null && element.hasPointerCapture && element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId); } catch (_) {}
          try { if (mapDraggingWasEnabled && map && map.dragging) map.dragging.enable(); } catch (_) {}
          try { window.L.DomUtil.enableTextSelection(); } catch (_) {}
          pointerId = null;
          if (cancelled && startBounds) {
            referenceRectangleBounds = window.L.latLngBounds(
              window.L.latLng(startBounds.south, startBounds.west),
              window.L.latLng(startBounds.north, startBounds.east)
            );
            referenceVertices = startVertices;
          }
          refreshReferenceRectangleVisual('');
          if (moved) {
            setStatus(status, 'Petak dialihkan. Mengemas kini pilihan lot...', 'loading');
            void applyReferenceSelection();
          }
        };

        const onPointerMove = (event) => {
          if (!dragging || !startLatLng || !startBounds) return;
          if (pointerId != null && event.pointerId !== pointerId) return;
          let current;
          try { current = map.mouseEventToLatLng(event); } catch (_) { return; }
          const dLat = Number(current.lat) - Number(startLatLng.lat);
          const dLng = Number(current.lng) - Number(startLatLng.lng);
          if (!moved) {
            if (map.latLngToContainerPoint(current).distanceTo(map.latLngToContainerPoint(startLatLng)) < 2) return;
            moved = true;
            clearSummary();
          }
          if (startVertices) referenceVertices = startVertices.map(({lat, lng}) => window.L.latLng(lat + dLat, lng + dLng));
          referenceRectangleBounds = window.L.latLngBounds(
            window.L.latLng(startBounds.south + dLat, startBounds.west + dLng),
            window.L.latLng(startBounds.north + dLat, startBounds.east + dLng)
          );
          refreshReferenceRectangleVisual('', true);
          try { event.preventDefault(); event.stopPropagation(); } catch (_) {}
        };

        const onPointerUp = (event) => {
          if (pointerId != null && event.pointerId !== pointerId) return;
          finish(false);
        };
        const onPointerCancel = (event) => {
          if (pointerId != null && event.pointerId !== pointerId) return;
          finish(true);
        };

        const onPointerDown = (event) => {
          if (!radiusReferenceFinalized || referenceShape !== 'square' || operationController || event.ctrlKey) return;
          if (event.pointerType !== 'touch' && event.pointerType !== 'pen' && Number(event.button) !== 0) return;
          let latlng;
          try { latlng = map.mouseEventToLatLng(event); } catch (_) { return; }
          const b = referenceRectangleBounds;
          if (!b || !b.isValid()) return;
          dragging = true;
          pointerId = event.pointerId;
          startLatLng = latlng;
          startBounds = { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() };
          startVertices = referenceVertices;
          moved = false;
          element.classList.add('is-moving');
          try { if (element.setPointerCapture && pointerId != null) element.setPointerCapture(pointerId); } catch (_) {}
          try { mapDraggingWasEnabled = Boolean(map.dragging && map.dragging.enabled()); } catch (_) { mapDraggingWasEnabled = false; }
          try { if (mapDraggingWasEnabled) map.dragging.disable(); } catch (_) {}
          try { window.L.DomUtil.disableTextSelection(); } catch (_) {}
          try { event.preventDefault(); event.stopPropagation(); } catch (_) {}
          window.addEventListener('pointermove', onPointerMove, true);
          window.addEventListener('pointerup', onPointerUp, true);
          window.addEventListener('pointercancel', onPointerCancel, true);
        };

        element.addEventListener('pointerdown', onPointerDown, true);
        referenceMoveCleanup = () => {
          try { element.removeEventListener('pointerdown', onPointerDown, true); } catch (_) {}
          try { window.removeEventListener('pointermove', onPointerMove, true); } catch (_) {}
          try { window.removeEventListener('pointerup', onPointerUp, true); } catch (_) {}
          try { window.removeEventListener('pointercancel', onPointerCancel, true); } catch (_) {}
          try { element.classList.remove('az-lot-reference-movable', 'is-moving'); } catch (_) {}
          try { if (dragging && mapDraggingWasEnabled && map && map.dragging) map.dragging.enable(); } catch (_) {}
          try { if (map && referenceMoveCaptureLayer) map.removeLayer(referenceMoveCaptureLayer); } catch (_) {}
          referenceMoveCaptureLayer = null;
          dragging = false;
        };
      }

      function updateRectangleEdgeFromDrag(side, latlng) {
        if (!referenceRectangleBounds || !referenceRectangleBounds.isValid() || !latlng) return;
        let north = referenceRectangleBounds.getNorth();
        let south = referenceRectangleBounds.getSouth();
        let east = referenceRectangleBounds.getEast();
        let west = referenceRectangleBounds.getWest();
        const minLatGap = 0.000002;
        const minLngGap = 0.000002;
        if (side === 'west') west = Math.min(Number(latlng.lng), east - minLngGap);
        if (side === 'east') east = Math.max(Number(latlng.lng), west + minLngGap);
        if (side === 'north') north = Math.max(Number(latlng.lat), south + minLatGap);
        if (side === 'south') south = Math.min(Number(latlng.lat), north - minLatGap);
        referenceRectangleBounds = window.L.latLngBounds(window.L.latLng(south, west), window.L.latLng(north, east));
        refreshReferenceRectangleVisual(side);
      }

      function removeReferenceVertexHandles() {
        referenceVertexHandles.forEach((marker) => map.removeLayer(marker));
        referenceVertexHandles = [];
      }

      function setReferenceVertices(points) {
        if (!referenceVertices) {
          removeReferenceResizeHandles();
          if (radiusReferenceCenterMarker) map.removeLayer(radiusReferenceCenterMarker);
          radiusReferenceCenterMarker = null;
        }
        referenceVertices = points;
        referenceRectangleBounds = window.L.latLngBounds(points);
        refreshReferenceRectangleVisual('', true);
      }

      function vertexOrientation(a, b, c) {
        const area = (b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng);
        return Math.abs(area) < 1e-14 ? 0 : Math.sign(area);
      }

      function referenceEdgesIntersect(a, b, c, d) {
        const separated = (key) => Math.max(a[key], b[key]) < Math.min(c[key], d[key])
          || Math.max(c[key], d[key]) < Math.min(a[key], b[key]);
        return !separated('lng') && !separated('lat')
          && vertexOrientation(a, b, c) * vertexOrientation(a, b, d) <= 0
          && vertexOrientation(c, d, a) * vertexOrientation(c, d, b) <= 0;
      }

      function isValidReferenceVertex(points, index) {
        const count = points.length;
        const previous = (index + count - 1) % count;
        const next = (index + 1) % count;
        if (map.distance(points[previous], points[index]) < 0.02
          || map.distance(points[index], points[next]) < 0.02
          || signedReferenceArea(points) < 0.01) return false;

        for (const pivot of [previous, index, next]) {
          const a = points[(pivot + count - 1) % count], b = points[pivot], c = points[(pivot + 1) % count];
          if (!vertexOrientation(a, b, c) && (a.lng - b.lng) * (c.lng - b.lng) + (a.lat - b.lat) * (c.lat - b.lat) > 0) {
            return false;
          }
        }
        for (const [from, to] of [[previous, index], [index, next]]) {
          for (let edge = 0; edge < count; edge++) {
            const end = (edge + 1) % count;
            if (edge === from || edge === to || end === from || end === to) continue;
            if (referenceEdgesIntersect(points[from], points[to], points[edge], points[end])) return false;
          }
        }
        return true;
      }

      function createReferenceVertexHandles() {
        removeReferenceVertexHandles();
        const icon = window.L.divIcon({
          className: 'az-lot-reference-resize-icon az-lot-reference-vertex',
          html: '<span aria-hidden="true"></span>', iconSize: [22, 22], iconAnchor: [11, 11]
        });
        referenceLatLngs(radiusReferenceSizeMeters).forEach((point, index) => {
          const marker = window.L.marker(point, {
            icon, draggable: true, keyboard: false, autoPan: false, zIndexOffset: 50,
            bubblingMouseEvents: false, title: `Seret bucu ${index + 1} untuk ubah bentuk`
          }).addTo(map);
          marker.on('dragstart', clearSummary);
          marker.on('drag', () => {
            const original = referenceLatLngs(radiusReferenceSizeMeters);
            const next = original.slice();
            next[index] = marker.getLatLng();
            if (isValidReferenceVertex(next, index)) setReferenceVertices(next);
            else marker.setLatLng(original[index]);
          });
          marker.on('dragend', () => void applyReferenceSelection());
          referenceVertexHandles.push(marker);
        });
      }

      function insertReferenceVertex(event) {
        if (!event.ctrlKey || event.button !== 0 || !radiusReferenceFinalized || referenceShape !== 'square'
          || activeDrawType || operationController || event.target.closest('.leaflet-control, .az-lot-reference-vertex')) return;
        const points = referenceLatLngs(radiusReferenceSizeMeters);
        const click = map.mouseEventToContainerPoint(event);
        const screen = points.map((point) => map.latLngToContainerPoint(point));
        let closest = null;
        let hitDistance = 14;
        for (let i = 0; i < screen.length; i++) {
          const a = screen[i], b = screen[(i + 1) % screen.length];
          const dx = b.x - a.x, dy = b.y - a.y;
          const length = Math.hypot(dx, dy);
          if (length < 16) continue;
          const fraction = ((click.x - a.x) * dx + (click.y - a.y) * dy) / length ** 2;
          if (fraction * length < 8 || (1 - fraction) * length < 8) continue;
          const distance = Math.hypot(click.x - a.x - fraction * dx, click.y - a.y - fraction * dy);
          if (distance >= hitDistance) continue;
          hitDistance = distance;
          closest = { index: i, fraction };
        }
        if (!closest) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (points.length >= 999) {
          setStatus(status, 'Kawasan sudah mencapai had 999 bucu.', 'error');
          return;
        }
        const { index, fraction } = closest;
        const a = points[index], b = points[(index + 1) % points.length];
        const next = points.slice();
        next.splice(index + 1, 0, window.L.latLng(a.lat + fraction * (b.lat - a.lat), a.lng + fraction * (b.lng - a.lng)));
        // Clear the old handles before redrawing: their indices change after insertion.
        removeReferenceVertexHandles();
        setReferenceVertices(next);
        createReferenceVertexHandles();
        void applyReferenceSelection();
      }

      function createReferenceResizeHandles() {
        removeReferenceResizeHandles();
        if (!map || referenceShape !== 'square' || !referenceRectangleBounds || !referenceRectangleBounds.isValid()) return;
        ['west', 'east', 'north', 'south'].forEach((side) => {
          const point = referenceRectangleHandleLatLng(side);
          if (!point) return;
          const vertical = side === 'west' || side === 'east';
          const icon = window.L.divIcon({ className: `az-lot-reference-resize-icon ${vertical ? 'is-vertical' : 'is-horizontal'}`, html: '<span aria-hidden="true"></span>', iconSize: vertical ? [10, 28] : [28, 10], iconAnchor: vertical ? [5, 14] : [14, 5] });
          const marker = window.L.marker(point, { icon, draggable: true, keyboard: false, bubblingMouseEvents: false, riseOnHover: true, azReferenceSide: side, title: vertical ? 'Seret kiri/kanan untuk laras petak' : 'Seret atas/bawah untuk laras petak' }).addTo(map);
          marker.on('dragstart', clearSummary);
          marker.on('drag', (event) => {
            updateRectangleEdgeFromDrag(side, event.target.getLatLng());
            const snap = referenceRectangleHandleLatLng(side);
            if (snap) event.target.setLatLng(snap);
          });
          marker.on('dragend', () => {
            refreshReferenceRectangleVisual('');
            setStatus(status, 'Saiz petak dilaraskan. Mengemas kini pilihan lot...', 'loading');
            void applyReferenceSelection();
          });
          referenceResizeHandles.push(marker);
        });
      }

      function updateRadiusReference(edgeLatLng, finalized = false) {
        if (!map || !radiusReferenceCenter || !edgeLatLng) return;
        radiusReferenceSizeMeters = Math.max(0, map.distance(radiusReferenceCenter, edgeLatLng));
        const shapeOptions = { color: '#0284c7', weight: 2, dashArray: '7 5', fillColor: '#38bdf8', fillOpacity: 0.10, interactive: referenceShape === 'square', bubblingMouseEvents: true, className: referenceShape === 'square' ? 'az-lot-reference-shape' : '' };
        if (referenceShape === 'square') {
          referenceRectangleBounds = squareBoundsFromCenterSize(radiusReferenceCenter, radiusReferenceSizeMeters);
          const points = referenceLatLngs(radiusReferenceSizeMeters);
          if (!radiusReferenceShapeLayer) radiusReferenceShapeLayer = window.L.polygon(points, shapeOptions).addTo(map);
          else radiusReferenceShapeLayer.setLatLngs(points);
        } else if (!radiusReferenceShapeLayer) {
          radiusReferenceShapeLayer = window.L.circle(radiusReferenceCenter, { ...shapeOptions, radius: Math.max(1, radiusReferenceSizeMeters) }).addTo(map);
        } else {
          radiusReferenceShapeLayer.setRadius(Math.max(1, radiusReferenceSizeMeters));
        }
        updateRadiusReferenceReadout(radiusReferenceSizeMeters);
        try { radiusReferenceShapeLayer.unbindTooltip(); } catch (_) {}
        if (finalized) {
          radiusReferenceFinalized = true;
          radiusReferenceMode = false;
          setReferenceDrawingCursor(false);
          if (referenceShape === 'square') {
            createReferenceResizeHandles();
            createReferenceVertexHandles();
            enableReferenceRectangleMove();
          }
          updateRadiusReferenceReadout(radiusReferenceSizeMeters);
          cancelReferenceGuideFrame();
          refreshReferenceGuideCross();
          void applyReferenceSelection();
        } else {
          // v1016: show centre-to-side/radius dimensions live while the mouse
          // moves. RAF throttling keeps Leaflet DOM work to once per frame.
          scheduleReferenceGuideCross();
        }
      }

      function handleRadiusMapClick(event) {
        if (!radiusReferenceMode || !event || !event.latlng) return;
        if (!radiusReferenceCenter) {
          radiusReferenceCenter = event.latlng;
          radiusReferenceCenterMarker = window.L.circleMarker(radiusReferenceCenter, { radius: 5, color: '#0369a1', weight: 2, fillColor: '#67e8f9', fillOpacity: 1, interactive: false }).addTo(map);
          updateRadiusReferenceReadout(0);
          setStatus(status, `Pusat ${referenceShapeName().toLowerCase()} ditetapkan. Gerakkan tetikus untuk melihat saiz, kemudian klik titik tepi.`, '');
          return;
        }
        updateRadiusReference(event.latlng, true);
      }

      function handleRadiusMouseMove(event) {
        if (!radiusReferenceMode || !radiusReferenceCenter || !event || !event.latlng) return;
        updateRadiusReference(event.latlng, false);
      }

      function setCoordinateFeedback(message, state = 'error') {
        coordinateFeedback.textContent = publicMapMessage(message || '');
        coordinateFeedback.classList.toggle('is-visible', Boolean(message));
        coordinateFeedback.classList.remove('is-info', 'is-loading', 'is-success');
        if (message && state && state !== 'error') coordinateFeedback.classList.add(`is-${state}`);
        coordinateInput.setAttribute('aria-invalid', message && state === 'error' ? 'true' : 'false');
      }

      // Only public map images go to the tile service. All selection and order requests stay on BACKEND_BASE.
      const tileOrigin = /^(www\.)?azobss\.com$/.test(window.location.hostname) ? 'https://azobss-lot-tiles.zedan9107.workers.dev' : BACKEND_BASE;
      function cadastralTileUrl(product, state, layerMode = '') {
        const adjacent = ['10', '14', '16'].includes(String(state));
        return `${tileOrigin}/api/jupem-lot-map/tile/{z}/{x}/{y}.png?produk=${encodeURIComponent(product)}&negeri=${encodeURIComponent(state)}${adjacent ? '&scope=adjacent' : ''}${layerMode ? '&layerMode=' + encodeURIComponent(layerMode) : ''}&v=1917${cadastralReloadSerial ? '&_azreload=' + cadastralReloadSerial : ''}`;
      }

      function scheduleCadastralTileStatus() {
        if (settled || !cadastralTileStatus) return;
        if (cadastralTileStatusTimer) window.clearTimeout(cadastralTileStatusTimer);
        cadastralTileStatusTimer = window.setTimeout(() => {
          cadastralTileStatusTimer = null;
          if (settled || !map || !cadastralTileStatus) return;
          const visible = jupemLayer && map.hasLayer(jupemLayer);
          const minZoom = Number(config.minSelectionZoom || 13);
          const states = [...cadastralTileStates.values()];
          const errors = states.filter(value => value === 'error').length;
          const pending = states.filter(value => value === 'loading').length;
          const loaded = states.filter(value => value === 'loaded').length;
          let message = 'Memuatkan lapisan kadaster...';
          if (!visible) message = 'Lapisan Lot Kadaster dimatikan.';
          else if (map.getZoom() < minZoom) message = 'Zum masuk untuk melihat Lot Kadaster.';
          else if (errors) message = loaded ? 'Sebahagian tile gagal. Cuba muat semula.' : 'Tile server peta gagal. Cuba muat semula.';
          else if (pending) message = 'Memuatkan lapisan kadaster… ' + loaded + '/' + states.length;
          else if (loaded) message = 'Tile diterima. Jika lot tidak kelihatan, zum masuk atau semak lokasi.';
          cadastralTileStatus.textContent = message;
          cadastralTileStatus.dataset.error = String(Boolean(visible && errors && map.getZoom() >= minZoom));
        }, 180);
      }

      // Phone browsers can leave an image request pending without a tileerror.
      const tileTimers1917 = new Map();
      function clearTileTimer1917(tile) {
        window.clearTimeout(tileTimers1917.get(tile));
        tileTimers1917.delete(tile);
      }
      function watchTile1917(tile) {
        clearTileTimer1917(tile);
        const backup = jupemTileRetryCounts.get(tile) === 2;
        tileTimers1917.set(tile, window.setTimeout(() => {
          tileTimers1917.delete(tile);
          if (settled || !tile.isConnected || cadastralTileStates.get(tile) !== 'loading') return;
          if (tile.complete && tile.naturalWidth === 256) {
            cadastralTileStates.set(tile, 'loaded');
          } else if (backup) {
            cadastralTileStates.set(tile, 'error');
          } else {
            jupemTileRetryCounts.set(tile, 1);
            retryFailedJupemTile({tile});
          }
          scheduleCadastralTileStatus();
        }, backup ? 32000 : 8500));
      }

      function trackPrimaryCadastralTiles(layer) {
        layer.on('tileloadstart', event => { cadastralTileStates.set(event.tile, 'loading'); watchTile1917(event.tile); scheduleCadastralTileStatus(); });
        layer.on('tileload', event => { clearTileTimer1917(event.tile); if (!cadastralTileStates.has(event.tile)) return; cadastralTileStates.set(event.tile, 'loaded'); scheduleCadastralTileStatus(); });
        layer.on('tileerror', event => { clearTileTimer1917(event.tile); if (!cadastralTileStates.has(event.tile)) return; cadastralTileStates.set(event.tile, jupemTileRetryCounts.has(event.tile) && !event.tile.dataset.retryExhausted ? 'loading' : 'error'); scheduleCadastralTileStatus(); });
        layer.on('tileunload', event => { clearTileTimer1917(event.tile); cadastralTileStates.delete(event.tile); scheduleCadastralTileStatus(); });
      }

      function refreshJupemOverlay(delay = 100, forceReload = true) {
        if (jupemRefreshTimer) window.clearTimeout(jupemRefreshTimer);
        jupemRefreshTimer = window.setTimeout(() => {
          jupemRefreshTimer = null;
          if (!map || !jupemLayer || !map.hasLayer(jupemLayer)) return;
          try { map.invalidateSize({ pan: false }); } catch (_) {}
          // Keep tile URLs synchronized if a searched coordinate/lot auto-detects
          // another state while the modal remains open.
          try {
            // v1118: primary cadastral overlay is a single composite tile (lot + sheet)
            // for the ACTIVE state only. This halves tile traffic and avoids the
            // expensive scope=all request that previously rendered every state's
            // cadastral layer for every tile.
            // setUrl(..., true) prevents a duplicate redraw before our explicit redraw.
            const pairs = [
              [jupemLotsLayer, cadastralTileUrl(productCode, activeStateCode)],
              [earthSecondaryLayer, cadastralTileUrl(earthSecondaryProduct, activeStateCode, 'lots')]
            ];
            pairs.forEach(([layer, url]) => {
              if (!layer || layer._url === url) return;
              layer.setUrl(url, true);
              if (!forceReload && map.hasLayer(layer)) layer.redraw();
            });
          } catch (_) {}
          [jupemLotsLayer, jupemSheetsLayer, earthSecondaryLayer].forEach((layer) => {
            if (!layer || !map.hasLayer(layer)) return;
            try {
              if (forceReload && typeof layer.redraw === 'function') layer.redraw();
            } catch (_) {}
            try { layer.bringToFront(); } catch (_) {}
          });
          try { if (cadastreFocusLayer) cadastreFocusLayer.bringToFront(); } catch (_) {}
          try { drawnItems.bringToFront(); } catch (_) {}
          try { if (coordinateMarker) coordinateMarker.bringToFront(); } catch (_) {}
          scheduleCadastralTileStatus();
        }, Math.max(0, Number(delay) || 0));
      }

      function retryFailedJupemTile(event) {
        const tile = event && event.tile;
        if (!tile || !tile.src || settled || !tile.isConnected) return;
        const previous = Number(jupemTileRetryCounts.get(tile) || 0);
        if (previous >= 2) { tile.dataset.retryExhausted = '1'; return; }
        const attempt = previous + 1;
        jupemTileRetryCounts.set(tile, attempt);
        const delay = [600, 1050][attempt - 1] + Math.floor(Math.random() * 450);
        window.setTimeout(() => {
          if (settled || !tile || !tile.isConnected || !tile.src || jupemTileRetryCounts.get(tile) !== attempt) return;
          try {
            const retryUrl = new URL(tile.src, window.location.href);
            if (attempt === 2 && tileOrigin !== BACKEND_BASE) {
              const backup = new URL(BACKEND_BASE, window.location.href);
              retryUrl.protocol = backup.protocol;
              retryUrl.host = backup.host;
            }
            retryUrl.searchParams.set('_azretry', String(attempt));
            retryUrl.searchParams.set('_azretryts', String(Date.now()));
            tile.src = retryUrl.toString();
            if (cadastralTileStates.has(tile)) watchTile1917(tile);
          } catch (_) {}
        }, delay);
      }

      function markJupemTileLoaded(event) {
        if (event && event.tile) jupemTileRetryCounts.delete(event.tile);
      }

      function settleJupemViewport(delay = 220) {
        if (jupemViewportSettleTimer) window.clearTimeout(jupemViewportSettleTimer);
        jupemViewportSettleTimer = window.setTimeout(() => {
          jupemViewportSettleTimer = null;
          if (!map || settled) return;
          try { map.invalidateSize({ pan: false }); } catch (_) {}
          // Leaflet already requests the correct tile grid after move/zoom ends.
          // Do not redraw every tile here; a full redraw was one of the causes of
          // duplicated JUPEM requests and blank/slow patches while zooming.
          refreshJupemOverlay(0, false);
        }, Math.max(0, Number(delay) || 0));
      }

      function hideLocationSuggestions(clear = false) {
        activeLocationIndex = -1;
        coordinateInput.setAttribute('aria-expanded', 'false');
        coordinateInput.removeAttribute('aria-activedescendant');
        locationResultsNode.hidden = true;
        locationResultsNode.querySelectorAll('.az-lot-location-option').forEach((node) => {
          node.classList.remove('is-active');
          node.setAttribute('aria-selected', 'false');
        });
        if (clear) {
          locationSuggestions = [];
          locationResultsNode.replaceChildren();
        }
      }

      function setActiveLocationIndex(index) {
        if (!locationSuggestions.length) return;
        activeLocationIndex = ((index % locationSuggestions.length) + locationSuggestions.length) % locationSuggestions.length;
        const optionsNodes = Array.from(locationResultsNode.querySelectorAll('.az-lot-location-option'));
        optionsNodes.forEach((node, optionIndex) => {
          const isActive = optionIndex === activeLocationIndex;
          node.classList.toggle('is-active', isActive);
          node.setAttribute('aria-selected', isActive ? 'true' : 'false');
          if (isActive) {
            coordinateInput.setAttribute('aria-activedescendant', node.id);
            node.scrollIntoView({ block: 'nearest' });
          }
        });
      }

      function clearCadastreFocus(invalidateRequest = true) {
        if (invalidateRequest) cadastreFocusSerial += 1;
        cadastreRefitTimers.forEach((timer) => window.clearTimeout(timer));
        cadastreRefitTimers = [];
        if (cadastreFocusController) {
          try { cadastreFocusController.abort(); } catch (_) {}
          cadastreFocusController = null;
        }
        if (cadastreFocusLayer && map) {
          try { map.removeLayer(cadastreFocusLayer); } catch (_) {}
        }
        cadastreFocusLayer = null;
      }

      async function focusCadastreSuggestion(suggestion, keepLabel = true) {
        const lotNo = String(suggestion && suggestion.lotNo || '').trim();
        const paNo = String(suggestion && suggestion.paNo || '').trim();
        const suggestionStateCode = String(suggestion && suggestion.stateCode || activeStateCode).padStart(2, '0');
        const suggestionStateName = String(suggestion && (suggestion.negeri || suggestion.stateName || suggestion.state) || '').trim();
        if (!lotNo && !paNo) return;
        clearCadastreFocus(false);
        // A lot opened from Cari Lot must become the active purchase selection.
        // Remove any older hand-drawn rectangle/polygon so its large estimate
        // cannot remain attached to the newly focused lot.
        drawnItems.clearLayers();
        if (estimateController) {
          try { estimateController.abort(); } catch (_) {}
          estimateController = null;
        }
        clearSummary();
        const focusSerial = ++cadastreFocusSerial;
        if (coordinateMarker) {
          try { map.removeLayer(coordinateMarker); } catch (_) {}
          coordinateMarker = null;
        }
        cadastreFocusController = new AbortController();
        hideLocationSuggestions(false);
        setCoordinateFeedback(`Mencari lokasi tepat ${paNo || `Lot ${lotNo}`} pada peta...`, 'loading');
        try {
          const preResolved = suggestion && suggestion.resolvedFocus && typeof suggestion.resolvedFocus === 'object'
            ? suggestion.resolvedFocus
            : null;
          const focused = preResolved || await fetchExactLotFocus(
            suggestion,
            String(suggestion && suggestion.productCode || productCode) === '2' ? '2' : '1',
            suggestionStateCode,
            cadastreFocusController.signal
          );
          if (focusSerial !== cadastreFocusSerial || settled || !map) return;
          const focusedLotCount = Math.max(1, Number(focused.lotCount || 1));
          const convertRing = (ring) => (Array.isArray(ring) ? ring.map((point) => {
            const latitude = Number(point && point[1]);
            const longitude = Number(point && point[0]);
            return Number.isFinite(latitude) && Number.isFinite(longitude) ? [latitude, longitude] : null;
          }).filter(Boolean) : []).filter(Boolean);
          const sourcePolygons = focused.geometry && Array.isArray(focused.geometry.polygons) ? focused.geometry.polygons : [];
          const leafletPolygons = sourcePolygons.map((polygon) => (Array.isArray(polygon)
            ? polygon.map(convertRing).filter((ring) => ring.length >= 3)
            : [])).filter((polygon) => polygon.length);
          const rings = focused.geometry && Array.isArray(focused.geometry.rings) ? focused.geometry.rings : [];
          const leafletRings = rings.map(convertRing).filter((ring) => ring.length >= 3);
          const focusShape = leafletPolygons.length ? leafletPolygons : leafletRings;
          if (!focusShape.length) throw new Error('Geometri lot semasa tidak tersedia.');
          cadastreFocusLayer = window.L.polygon(focusShape, {
            color: '#ef4444',
            weight: 4,
            opacity: 1,
            fillColor: '#facc15',
            fillOpacity: 0.3,
            interactive: true
          }).addTo(map);
          const focusedLot = String(focused.lotNo || lotNo || '').trim();
          const focusedPa = String(focused.paNo || paNo || '').trim();
          const focusedStateCode = String(focused.stateCode || suggestionStateCode || activeStateCode).padStart(2, '0');
          const focusedStateName = String(focused.negeri || suggestionStateName || activeStateName).trim();
          const tooltip = focusedLot
            ? [`Lot ${focusedLot}`, focusedPa].filter(Boolean).join(' · ')
            : [focusedPa, focusedLotCount > 1 ? `${focusedLotCount} lot` : ''].filter(Boolean).join(' · ');
          cadastreFocusLayer.bindTooltip(tooltip || 'Lot', {
            permanent: true,
            direction: 'center',
            className: 'az-lot-search-tooltip'
          }).openTooltip();
          activeStateCode = focusedStateCode;
          activeStateName = focusedStateName || activeStateName;
          if (mapStateNode) {
            mapStateNode.textContent = `${activeStateName} · ${productCode === '2' ? 'Lot Kadaster Berdigit C3' : 'Lot Kadaster Berdigit'}`;
          }
          const applyExactFocus = () => {
            if (focusSerial !== cadastreFocusSerial || settled || !map || !cadastreFocusLayer) return;
            try { map.stop(); } catch (_) {}
            try { map.invalidateSize({ pan: false }); } catch (_) {}
            // The rendered polygon is the source of truth. Using its live Leaflet
            // bounds avoids a stale initial state view or server-bound conversion
            // from winning on the first click.
            const exactBounds = cadastreFocusLayer.getBounds();
            if (!exactBounds || !exactBounds.isValid || !exactBounds.isValid()) return;
            map.fitBounds(exactBounds, { padding: [70, 70], maxZoom: 19, animate: false, duration: 0 });
            try { cadastreFocusLayer.bringToFront(); } catch (_) {}
          };
          applyExactFocus();
          // Re-lock the same lot after the modal and tile pane finish their first
          // layout. These are position locks, not a second network lookup.
          cadastreRefitTimers = [80, 240, 650].map((delay) => window.setTimeout(applyExactFocus, delay));
          if (keepLabel) coordinateInput.value = [
            focusedPa,
            focusedLot ? `Lot ${focusedLot}` : '',
            !focusedLot && focusedLotCount > 1 ? `${focusedLotCount} lot` : '',
            focusedStateName
          ].filter(Boolean).join(' · ');
          hideLocationSuggestions(true);
          const paLotNotice = !focusedLot && focusedLotCount > 1 ? ` · ${focusedLotCount} lot dalam PA dipaparkan` : (focusedLot && focusedPa ? ` · Lot ${focusedLot}` : '');
          setCoordinateFeedback(`${focusedPa || `Lot ${focusedLot}`} ditemui di ${focusedStateName || 'negeri berkenaan'}${paLotNotice}.`, 'success');

          // Use the exact JUPEM polygon as the active selection immediately.
          // This makes LIHAT PETA from Cari Lot behave like Buka Peta Pilihan,
          // without requiring the customer to draw a second rectangle manually.
          await estimateLayer(cadastreFocusLayer);
          if (focusSerial !== cadastreFocusSerial || settled || !map) return;
          if (estimate && selectedGeometry) {
            setStatus(status, `${focusedLot ? `Lot ${focusedLot}` : focusedPa} telah dipilih tepat dan sedia disediakan. Kamu masih boleh melukis kawasan lain menggunakan polygon atau segi empat.`, 'success');
          } else {
            setStatus(status, `${focusedLot ? `Lot ${focusedLot}` : focusedPa} dipaparkan tepat pada peta, tetapi anggaran pilihan belum berjaya. Sila cuba semula atau lukis kawasan secara manual.`, 'error');
          }
          refreshJupemOverlay(120, true);
        } catch (error) {
          if (error && error.name === 'AbortError') return;
          if (focusSerial !== cadastreFocusSerial) return;
          clearCadastreFocus();
          setCoordinateFeedback(error.message || 'Lot atau PA tidak dapat dipaparkan.', 'error');
        }
      }

      function selectMapSuggestion(suggestion, keepLabel = true) {
        const kind = String(suggestion && suggestion.kind || 'location').toLowerCase();
        if (kind === 'lot' || kind === 'pa') {
          focusCadastreSuggestion(suggestion, keepLabel);
          return;
        }
        placeLocationMarker(suggestion, keepLabel);
      }

      function placeLocationMarker(location, keepLabel = true) {
        clearCadastreFocus();
        const latitude = Number(location && location.latitude);
        const longitude = Number(location && location.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
        const point = [latitude, longitude];
        if (coordinateMarker) map.removeLayer(coordinateMarker);
        coordinateMarker = window.L.circleMarker(point, {
          radius: 8,
          color: '#ffffff',
          weight: 3,
          fillColor: '#dc2626',
          fillOpacity: 1
        }).addTo(map);
        const label = String(location.label || `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`).trim();
        coordinateMarker.bindTooltip(label, {
          direction: 'top',
          offset: [0, -8]
        }).openTooltip();

        const extent = Array.isArray(location.extent) ? location.extent.map(Number) : null;
        try { map.stop(); } catch (_) {}
        if (extent && extent.length === 4 && extent.every(Number.isFinite)) {
          const west = Math.min(extent[0], extent[2]);
          const east = Math.max(extent[0], extent[2]);
          const south = Math.min(extent[1], extent[3]);
          const north = Math.max(extent[1], extent[3]);
          const bounds = [[south, west], [north, east]];
          map.fitBounds(bounds, { padding: [42, 42], maxZoom: 17, animate: false });
          const targetZoom = Math.max(16, Math.min(17, map.getZoom()));
          map.setView(point, targetZoom, { animate: false });
        } else {
          map.setView(point, Math.max(17, map.getZoom()), { animate: false });
        }
        refreshJupemOverlay(140, true);
        if (keepLabel) coordinateInput.value = label;
        hideLocationSuggestions(true);
        setCoordinateFeedback(`Lokasi dipilih: ${label}`, 'success');
      }

      function renderLocationSuggestions(results) {
        locationSuggestions = (Array.isArray(results) ? results : []).filter((item) => String(item && item.kind || '').toLowerCase() !== 'pa');
        activeLocationIndex = -1;
        locationResultsNode.replaceChildren();
        if (!locationSuggestions.length) {
          hideLocationSuggestions(false);
          return;
        }

        locationSuggestions.forEach((location, index) => {
          const option = document.createElement('button');
          option.type = 'button';
          option.className = 'az-lot-location-option';
          option.id = `azLotLocationOption${index}`;
          option.setAttribute('role', 'option');
          option.setAttribute('aria-selected', 'false');
          const title = document.createElement('strong');
          const kind = String(location.kind || 'location').toLowerCase();
          if (kind === 'lot') {
            const badge = document.createElement('em');
            badge.className = 'az-lot-location-kind';
            badge.textContent = 'LOT';
            title.appendChild(badge);
          }
          const titleText = document.createElement('span');
          titleText.textContent = String(location.name || location.label || 'Lokasi');
          title.appendChild(titleText);
          const detail = document.createElement('span');
          detail.textContent = String(location.detail || location.label || 'Malaysia');
          option.append(title, detail);
          option.addEventListener('mousedown', (event) => event.preventDefault());
          option.addEventListener('click', () => selectMapSuggestion(location, true));
          locationResultsNode.appendChild(option);
        });
        const attribution = document.createElement('div');
        attribution.className = 'az-lot-location-attribution';
        const hasCadastre = locationSuggestions.some((item) => String(item && item.kind || '').toLowerCase() === 'lot');
        attribution.textContent = hasCadastre ? 'Carian lot: Data Kadaster' : 'Carian lokasi: © OpenStreetMap contributors';
        locationResultsNode.appendChild(attribution);
        locationResultsNode.hidden = false;
        coordinateInput.setAttribute('aria-expanded', 'true');
      }

      async function searchLocationSuggestions(queryValue, chooseFirst = false) {
        const query = String(queryValue || '').replace(/\s+/g, ' ').trim();
        if (isPaNumberSearch(query)) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('Gunakan WGS84, nama tempat atau No. Lot untuk carian peta.', 'info');
          return;
        }
        if (query.length < 3) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('Taip sekurang-kurangnya 3 aksara untuk mencari lokasi atau lot.', 'info');
          return;
        }
        if (locationSearchController) locationSearchController.abort();
        locationSearchController = new AbortController();
        const serial = ++locationSearchSerial;
        setCoordinateFeedback('Mencari lokasi atau nombor lot...', 'loading');
        try {
          const response = await fetch(`${BACKEND_BASE}/api/map-location-suggestions?q=${encodeURIComponent(query)}&negeri=${encodeURIComponent(activeStateCode)}&produk=${encodeURIComponent(productCode)}`, {
            cache: 'no-store',
            signal: locationSearchController.signal
          });
          const data = await response.json().catch(() => ({}));
          if (serial !== locationSearchSerial) return;
          if (!response.ok || !data.ok) throw new Error(data.error || 'Carian peta tidak tersedia.');
          renderLocationSuggestions(data.results || []);
          if (!locationSuggestions.length) {
            setCoordinateFeedback(`Tiada lokasi atau lot ditemui untuk “${query}”.`, 'error');
            return;
          }
          const hasCadastre = locationSuggestions.some((item) => String(item && item.kind || '').toLowerCase() === 'lot');
          setCoordinateFeedback(hasCadastre ? 'Pilih lot daripada cadangan. Negeri dipaparkan pada setiap hasil.' : 'Pilih lokasi daripada cadangan atau gunakan ↑ ↓ dan Enter.', 'info');
          if (chooseFirst && locationSuggestions.length === 1) selectMapSuggestion(locationSuggestions[0], true);
          else if (chooseFirst && !hasCadastre) selectMapSuggestion(locationSuggestions[0], true);
        } catch (error) {
          if (error && error.name === 'AbortError') return;
          if (serial !== locationSearchSerial) return;
          hideLocationSuggestions(true);
          setCoordinateFeedback(error.message || 'Carian peta tidak tersedia.', 'error');
        }
      }

      function findCoordinateOrLocation() {
        const raw = String(coordinateInput.value || '').trim();
        if (isPaNumberSearch(raw)) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('Gunakan WGS84, nama tempat atau No. Lot untuk carian peta.', 'info');
          return;
        }
        const coordinate = parseWgs84Coordinates(raw);
        if (coordinate) {
          placeLocationMarker({
            latitude: coordinate.latitude,
            longitude: coordinate.longitude,
            label: `${coordinate.latitude.toFixed(6)}, ${coordinate.longitude.toFixed(6)}`
          }, false);
          coordinateInput.value = raw;
          setCoordinateFeedback('Koordinat WGS84 ditemui dan penanda telah diletakkan.', 'success');
          return;
        }
        if (activeLocationIndex >= 0 && locationSuggestions[activeLocationIndex]) {
          selectMapSuggestion(locationSuggestions[activeLocationIndex], true);
          return;
        }
        if (locationSuggestions.length === 1) {
          selectMapSuggestion(locationSuggestions[0], true);
          return;
        }
        if (locationSuggestions.length) {
          const hasCadastre = locationSuggestions.some((item) => String(item && item.kind || '').toLowerCase() === 'lot');
          if (!hasCadastre) {
            selectMapSuggestion(locationSuggestions[0], true);
            return;
          }
          setCoordinateFeedback('Terdapat beberapa hasil lot. Pilih hasil yang betul berdasarkan negeri dan butiran kawasan.', 'info');
          return;
        }
        searchLocationSuggestions(raw, true);
      }

      function scheduleLocationSuggestions() {
        const raw = String(coordinateInput.value || '').trim();
        if (locationSearchTimer) window.clearTimeout(locationSearchTimer);
        if (locationSearchController) locationSearchController.abort();
        hideLocationSuggestions(true);
        if (!raw) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('');
          return;
        }
        if (isPaNumberSearch(raw)) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('Gunakan WGS84, nama tempat atau No. Lot untuk carian peta.', 'info');
          return;
        }
        if (parseWgs84Coordinates(raw)) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('Koordinat sah. Tekan Enter atau Cari untuk meletakkan penanda.', 'info');
          return;
        }
        if (raw.length < 3) {
          hideLocationSuggestions(true);
          setCoordinateFeedback('Taip sekurang-kurangnya 3 aksara untuk cadangan lokasi atau lot.', 'info');
          return;
        }
        locationSearchTimer = window.setTimeout(() => searchLocationSuggestions(raw, false), 450);
      }

      function cleanup() {
        if (estimateController) estimateController.abort();
        if (operationController) operationController.abort();
        routeRequest += 1;
        if (locationSearchTimer) window.clearTimeout(locationSearchTimer);
        if (locationSearchController) locationSearchController.abort();
        clearCadastreFocus();
        if (jupemRefreshTimer) window.clearTimeout(jupemRefreshTimer);
        if (jupemViewportSettleTimer) window.clearTimeout(jupemViewportSettleTimer);
        if (cadastralTileStatusTimer) window.clearTimeout(cadastralTileStatusTimer);
        tileTimers1917.forEach(id => window.clearTimeout(id)); tileTimers1917.clear(); cadastralTileStates.clear();
        locationSearchSerial += 1;
        document.removeEventListener('keydown', onDocumentKeyDown);
        try { window.removeEventListener('resize', applyV951CompactLayout); } catch (_) {}
        disableReferenceRectangleMove();
        try { if (map) map.remove(); } catch (_) {}
        modal.remove();
        document.body.style.overflow = previousBodyOverflow;
        if (window.azobssCloseLotSelectionMap === close) window.azobssCloseLotSelectionMap = null;
      }

      function close() {
        if (settled) return;
        settled = true;
        cleanup();
        reject(Object.assign(new Error('Peta pilihan ditutup.'), { code: 'MAP_CLOSED' }));
      }

      function onDocumentKeyDown(event) {
        if (event.key !== 'Escape') return;
        if (document.activeElement === coordinateInput && !locationResultsNode.hidden) return;
        if (activeDrawType) return;
        if (radiusReferenceMode) {
          event.preventDefault();
          clearRadiusReference(true);
          setStatus(status, 'Lukisan kawasan rujukan dibatalkan. Pilihan lot sedia ada tidak berubah.', '');
          return;
        }
        close();
      }

      window.azobssCloseLotSelectionMap = close;
      document.addEventListener('keydown', onDocumentKeyDown);

      function setAddButtonDefault() {
        addButton.classList.remove('is-cart-success', 'is-processing');
        addButton.removeAttribute('title');
        addButton.removeAttribute('aria-label');
        addButton.removeAttribute('aria-busy');
        addButton.textContent = 'Sediakan & Tambah ke Troli';
      }

      function setAddButtonSuccess() {
        addButton.classList.remove('is-processing');
        addButton.classList.add('is-cart-success');
        addButton.disabled = false;
        addButton.removeAttribute('aria-busy');
        addButton.setAttribute('aria-label', 'Telah dimasukkan ke troli anda. Tekan untuk pergi ke Troli anda.');
        addButton.title = 'Tekan untuk pergi ke Troli anda';
        addButton.innerHTML = '<span class="az-lot-map-cart-success-main">Sudah Masuk Troli</span><span class="az-lot-map-cart-success-tick" aria-hidden="true">✓</span><small class="az-lot-map-cart-success-sub">(Sila tekan untuk ke Troli)</small>';
      }

      function setAddButtonProcessing(details = {}) {
        const lotCount = Math.max(0, Number(details.lotCount || estimate && estimate.lotCount || 0));
        const elapsedSeconds = Math.max(0, Number(details.elapsedSeconds || 0));
        const timing = details.timing || getLotProcessingTiming(lotCount);
        const jobStatus = String(details.jobStatus || 'esriJobSubmitted');
        const progress = details.progress;
        const label = details.stage || `Sedang Diproses... ${progress}%`;
        const remainingText = details.stage
          ? (details.reconnecting ? 'Menyambung semula semakan yang sama' : 'Berlalu ' + elapsedSeconds + ' saat')
          : lotProcessingRemainingText(elapsedSeconds, timing);
        addButton.classList.remove('is-cart-success');
        addButton.classList.add('is-processing');
        addButton.disabled = true;
        addButton.setAttribute('aria-busy', 'true');
        addButton.setAttribute('aria-label', `${label} ${lotCount.toLocaleString('ms-MY')} lot. ${remainingText}.`);
        addButton.innerHTML = `<span class="az-lot-map-processing-spinner" aria-hidden="true"></span><span class="az-lot-map-processing-main">${label}</span><small class="az-lot-map-processing-sub">${lotCount.toLocaleString('ms-MY')} lot • ${remainingText}</small>`;
      }

      function focusCartPanel() {
        const cartPanel = document.getElementById('pabmStoreCartPanel');
        close();
        window.setTimeout(() => {
          if (!cartPanel) return;
          cartPanel.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          cartPanel.setAttribute('tabindex', '-1');
          try { cartPanel.focus({ preventScroll: true }); } catch (_) { try { cartPanel.focus(); } catch (_) {} }
          cartPanel.classList.remove('is-cart-updated');
          window.requestAnimationFrame(() => cartPanel.classList.add('is-cart-updated'));
          window.setTimeout(() => cartPanel.classList.remove('is-cart-updated'), 2200);
        }, 60);
      }

      function clearSummary() {
        meter.hidden = true;
        if (estimateController) {
          estimateController.abort();
          estimateController = null;
        }
        selectedGeometry = null;
        estimate = null;
        selectionSource = null;
        resumablePreparation = null;
        prepareRequestId = null;
        retryEstimateButton.hidden = true;
        addButton.disabled = true;
        setAddButtonDefault();
        countNode.textContent = '-';
        areaNode.textContent = '-';
        sheetNode.textContent = '-';
        ratioNode.textContent = '-';
        priceNode.textContent = 'Harga akan dikira automatik';
      }

      async function estimateGeometry(geometry, source = 'manual') {
        clearSummary();
        selectedGeometry = geometry;
        selectionSource = source;
        const controller = new AbortController();
        estimateController = controller;
        const estimateMeter = beginMeter(controller.signal, 'Kiraan lot', lastEstimateMs);
        let estimateDone = false;
        setStatus(status, '', '');
        const payload = { productCode, stateCode: activeStateCode, geometry, selectionMode: source === 'reference' && !referenceVertices ? 'reference' : 'manual' };
        const requestEstimate = () => postJson('/api/jupem-lot-selection/estimate', payload, '', controller.signal);
        try {
          await window.AZOBSSRenderWake?.wait(status, { signal: controller.signal });
          setStatus(status, 'Menyemak lot dan keluasan syit dalam kawasan pilihan...', 'loading');
          let result;
          for (let attempt = 0; !controller.signal.aborted; attempt += 1) {
            try {
              result = await requestEstimate();
              break;
            } catch (error) {
              const delay = ESTIMATE_RETRY_DELAYS_MS[attempt];
              if (controller.signal.aborted || delay === undefined || (!error.retryable && error.name !== 'TypeError')) throw error;
              setStatus(status, `Sambungan peta terputus. Sedang cuba semula kiraan lot (${attempt + 1}/${ESTIMATE_RETRY_DELAYS_MS.length})...`, 'loading');
              await new Promise((resolve) => window.setTimeout(resolve, delay));
            }
          }
          if (!result || estimateController !== controller) return;
          estimate = result;
          const previousStateCode = activeStateCode;
          activeStateCode = String(estimate.stateCode || activeStateCode).padStart(2, '0');
          activeStateName = String(estimate.negeri || activeStateName).trim();
          if (mapStateNode) {
            mapStateNode.textContent = `${activeStateName} · ${productCode === '2' ? 'Lot Kadaster Berdigit C3' : 'Lot Kadaster Berdigit'}`;
          }
          countNode.textContent = formatNumber(estimate.lotCount, 0);
          areaNode.textContent = `${formatNumber(estimate.drawnAreaM2, 2)} m2`;
          sheetNode.textContent = formatNumber(estimate.sheetCount, 0);
          ratioNode.textContent = `${formatNumber(Number(estimate.areaRatio || 0) * 100, 2)}%`;
          const ratioPercent = Number(estimate.areaRatio || 0) * 100;
          const adjustedMapAmount = userAdjustedAmount(estimate.amount);
          priceNode.textContent = estimate.variant === 'FULL_SHEET'
            ? `${formatNumber(ratioPercent, 2)}% - Harga 1 Syit RM${formatNumber(userAdjustedAmount(50), 2).replace(/\.00$/, '')}`
            : `${formatNumber(ratioPercent, 2)}% - RM${formatNumber(adjustedMapAmount, 2).replace(/\.00$/, '')}`;
          addButton.disabled = false;
          const stateNotice = activeStateCode !== previousStateCode
            ? ` Negeri dikesan secara automatik: ${activeStateName}.`
            : '';
          const sourceNotice = source === 'reference'
            ? ` Pemilihan menggunakan ${referenceShape === 'square' ? 'petak' : 'bulatan'} pilihan.`
            : source === 'corridor' ? ' Pemilihan mengikut kawasan laluan.'
            : source === 'imported-area' ? ' Pemilihan mengikut kawasan yang diimport.' : '';
          const processingTiming = getLotProcessingTiming(estimate.lotCount);
          estimateDone = true;
          const timingLabel = processingTiming.learned ? 'Purata proses berdasarkan rekod sebelum ini' : 'Anggaran awal proses';
          setStatus(status, `${formatNumber(estimate.lotCount, 0)} lot disahkan.${stateNotice}${sourceNotice} Harga berdasarkan saiz kawasan pilihan. ${timingLabel}: ${lotProcessingRangeText(processingTiming)}.`, 'success');
        } catch (error) {
          if (estimateController !== controller || error?.name === 'AbortError') return;
          // Preserve geometry and source; the explicit retry does not redraw anything.
          estimate = null;
          addButton.disabled = true;
          retryEstimateButton.hidden = false;
          let message = error.message || 'Kawasan pilihan tidak dapat disemak.';
          if (source === 'corridor' || source === 'imported-area') {
            message = message.replace(/Sila tekan semula (?:Sediakan & Tambah ke Troli|butang pilihan lot)\./i, `Tekan ${routeApplyButton.textContent} untuk cuba lagi.`);
            if (/^failed to execute query\.?$/i.test(message.trim())) {
              message = `Pelayan kadaster gagal menyemak kawasan ini. Tekan ${routeApplyButton.textContent} untuk cuba lagi.`;
            }
          }
          setStatus(status, message + (error.diagnosticId ? ` (Rujukan: ${error.diagnosticId})` : ''), 'error');
        } finally {
          estimateMeter.stop(estimateDone);
          if (estimateController === controller) estimateController = null;
        }
      }

      async function estimateLayer(layer) {
        return estimateGeometry(geometryFromLayer(layer), 'manual');
      }

      function clearRouteArea() {
        if (routeAreaLayer) map.removeLayer(routeAreaLayer);
        routeAreaLayer = null;
        if (selectionSource === 'corridor' || selectionSource === 'imported-area') clearSummary();
      }

      function clearRoutePreview() {
        routeRequest += 1;
        clearRouteArea();
        if (routePreviewLayer) map.removeLayer(routePreviewLayer);
        routePreviewLayer = null;
        routeSelection = null;
        routeFields.hidden = true;
      }

      function clearLotRoute() {
        clearRoutePreview();
        importedShapes = [];
        routeSelect.replaceChildren();
        routePicker.hidden = true;
      }

      function routePreview(lines) {
        const paths = lines.map((line) => line.map(([lng, lat]) => [lat, lng]));
        const centerline = window.L.polyline(paths, {
          color: '#f97316', weight: 4, opacity: 0.95, interactive: false
        });
        const layer = window.L.featureGroup([centerline]);
        if (paths.length === 1) {
          const path = paths[0];
          [[path[0], 'Mula'], [path[path.length - 1], 'Tamat']].forEach(([point, label]) => {
            window.L.circleMarker(point, {
              color: '#7c2d12', weight: 2, fillColor: '#fdba74', fillOpacity: 1, radius: 5, interactive: false
            }).bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -3] }).addTo(layer);
          });
        }
        return layer;
      }

      function showRouteSelection(type, coordinates, fit) {
        clearRoutePreview();
        clearRadiusReference(true);
        referenceShape = '';
        updateReferenceShapeButtons();
        drawnItems.clearLayers();
        clearSummary();
        const isArea = type === 'area';
        routeSelection = { type, coordinates };
        routePreviewLayer = (isArea
          ? window.L.geoJSON({ type: 'MultiPolygon', coordinates }, {
            interactive: false, style: { color: '#f97316', weight: 2, fillOpacity: 0.12 }
          })
          : routePreview(coordinates)).addTo(map);
        routeOffsets.hidden = isArea;
        routeApplyButton.textContent = isArea ? 'Pilih Lot Kawasan' : 'Pilih Lot Laluan';
        routeFields.hidden = false;
        if (fit) {
          clearCadastreFocus();
          map.fitBounds(routePreviewLayer.getBounds(), { padding: [42, 42], maxZoom: 18, animate: false });
        }
        const count = formatNumber(coordinates.length, 0);
        setStatus(status, isArea
          ? `${count} poligon dipaparkan. Tekan Pilih Lot Kawasan untuk kira lot.`
          : `${count} laluan dipaparkan. Tetapkan offset, kemudian tekan Pilih Lot Laluan.`, '');
      }

      function showImportedSelection() {
        const choice = routeSelect.value;
        if (!choice) {
          clearRoutePreview();
          setStatus(status, 'Pilih garisan atau poligon daripada senarai.', '');
          return;
        }
        const shapes = choice === 'line' || choice === 'area'
          ? importedShapes.filter((shape) => shape.type === choice)
          : [importedShapes[Number(choice)]];
        showRouteSelection(shapes[0].type, shapes.map((shape) => shape.coordinates), true);
      }

      function showImportedShapes(result) {
        clearLotRoute();
        clearRadiusReference(true);
        referenceShape = '';
        updateReferenceShapeButtons();
        drawnItems.clearLayers();
        clearSummary();
        importedShapes = result.shapes;
        const groups = { line: [], area: [] };
        importedShapes.forEach((shape, index) => groups[shape.type].push({ shape, index }));
        const options = [new Option('Pilih garisan atau poligon', '')];
        let initialChoice = '';
        for (const [type, label] of [['line', 'Garisan'], ['area', 'Poligon']]) {
          const entries = groups[type];
          if (!entries.length) continue;
          const points = entries.reduce((total, { shape }) => total + (type === 'line' ? shape.coordinates.length
            : shape.coordinates.reduce((sum, ring) => sum + ring.length, 0)), 0);
          if (entries.length > 1 && points <= 10000) options.push(new Option(`Semua ${label.toLowerCase()} (${entries.length})`, type));
          if (!initialChoice && entries.length === 1 && points <= 10000) initialChoice = String(entries[0].index);
          if (!initialChoice && entries.length > 1 && points <= 1000) initialChoice = type;
          const group = document.createElement('optgroup');
          group.label = label;
          group.append(...entries.map(({ shape, index }, i) => new Option(
            shape.label ? `${i + 1}. ${shape.label}` : `${label} ${i + 1}`, String(index)
          )));
          options.push(group);
        }
        routeSelect.replaceChildren(...options);
        routeSelect.value = initialChoice;
        routePicker.hidden = importedShapes.length === 1 && !!initialChoice;
        showImportedSelection();
        if (!initialChoice || result.skipped) {
          const summary = `${formatNumber(groups.line.length, 0)} garisan dan ${formatNumber(groups.area.length, 0)} poligon ditemui.`;
          const skipped = result.skipped ? ` ${formatNumber(result.skipped, 0)} bentuk dengan koordinat tidak sah diabaikan.` : '';
          setStatus(status, `${summary}${skipped} ${status.textContent}`, '');
        }
      }

      async function applyLotRoute() {
        if (!routeSelection || operationController) return;
        clearRouteArea();
        const request = ++routeRequest;
        try {
          const { buildLotArea, buildLotCorridor } = await import(CORRIDOR_MODULE);
          if (settled || request !== routeRequest || operationController) return;
          const { type, coordinates } = routeSelection;
          const isArea = type === 'area';
          const { polygons, geometry } = isArea ? buildLotArea(coordinates)
            : buildLotCorridor(coordinates, routeLeft.valueAsNumber, routeRight.valueAsNumber);
          routeAreaLayer = window.L.geoJSON({ type: 'MultiPolygon', coordinates: polygons }, {
            style: { color: '#0369a1', weight: 2, fillColor: '#38bdf8', fillOpacity: 0.26, interactive: false }
          }).addTo(map);
          if (!isArea) routePreviewLayer.bringToFront();
          if (!map.getBounds().contains(routeAreaLayer.getBounds())) {
            map.fitBounds(routeAreaLayer.getBounds(), { padding: [42, 42], maxZoom: 18, animate: false });
          }
          await estimateGeometry(geometry, isArea ? 'imported-area' : 'corridor');
        } catch (error) {
          if (settled || request !== routeRequest) return;
          setStatus(status, error.message || 'Kawasan pilihan tidak dapat dibina.', 'error');
        }
      }

      try {
        map = window.L.map(canvas, { zoomControl: true, preferCanvas: true });
        streetLayer = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 20,
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);
        // v1118: request ONE composite JUPEM tile (lot + sheet) for the active
        // state. Previously the browser requested separate lot/sheet tiles and
        // the lot URL used scope=all, multiplying ArcGIS export work during zoom.
        jupemLotsLayer = window.L.tileLayer(cadastralTileUrl(productCode, stateCode), {
          minZoom: Number(config.minSelectionZoom || 13),
          maxZoom: 20,
          opacity: 1,
          referrerPolicy: 'origin',
          updateWhenIdle: true,
          updateWhenZooming: false,
          updateInterval: 250,
          keepBuffer: 1,
          attribution: 'Data Kadaster'
        });
        jupemSheetsLayer = null;
        jupemLotsLayer.on('tileerror', retryFailedJupemTile);
        jupemLotsLayer.on('tileload', markJupemTileLoaded);
        trackPrimaryCadastralTiles(jupemLotsLayer);
        jupemLayer = window.L.layerGroup([jupemLotsLayer]).addTo(map);
        window.L.control.layers(null, { 'Lot Kadaster & Garisan Syit': jupemLayer }, { collapsed: false, position: 'bottomleft' }).addTo(map);

        // v1108: Lot Kadaster / C3 gets the same Earth experience as BM/SBM.
        // Keep the current cadastral product and add the complementary NDCDB/C3
        // lot overlay above satellite imagery. No undocumented MyLot tiles are hot-linked.
        try {
          if (window.L.DomEvent && earthSwitch) {
            window.L.DomEvent.disableClickPropagation(earthSwitch);
            window.L.DomEvent.disableScrollPropagation(earthSwitch);
          }
        } catch (_) {}
        const setEarthMode = (enabled) => {
          earthMode = Boolean(enabled);
          if (earthMode) {
            if (streetLayer && map.hasLayer(streetLayer)) map.removeLayer(streetLayer);
            if (!earthLayer) earthLayer = window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom:20, attribution:'Tiles &copy; Esri &mdash; Earth imagery' });
            if (!map.hasLayer(earthLayer)) earthLayer.addTo(map);
            if (typeof earthLayer.bringToBack === 'function') earthLayer.bringToBack();
            if (!earthSecondaryLayer) {
              earthSecondaryLayer = window.L.tileLayer(cadastralTileUrl(earthSecondaryProduct, activeStateCode, 'lots'), { referrerPolicy: 'origin', minZoom:Number(config.minSelectionZoom || 13), maxZoom:20, opacity:0.7, updateWhenIdle:true, updateWhenZooming:false, updateInterval:250, keepBuffer:1, attribution:'Data Kadaster' });
              earthSecondaryLayer.on('tileerror', retryFailedJupemTile);
              earthSecondaryLayer.on('tileload', markJupemTileLoaded);
            }
            if (!map.hasLayer(earthSecondaryLayer)) earthSecondaryLayer.addTo(map);
            if (earthButton) { earthButton.classList.add('is-earth'); earthButton.setAttribute('aria-pressed','true'); earthButton.innerHTML='&#128506; Map'; }
            if (earthLegend) earthLegend.classList.add('is-visible');
          } else {
            if (earthLayer && map.hasLayer(earthLayer)) map.removeLayer(earthLayer);
            if (earthSecondaryLayer && map.hasLayer(earthSecondaryLayer)) map.removeLayer(earthSecondaryLayer);
            if (streetLayer && !map.hasLayer(streetLayer)) streetLayer.addTo(map);
            if (streetLayer && typeof streetLayer.bringToBack === 'function') streetLayer.bringToBack();
            if (earthButton) { earthButton.classList.remove('is-earth'); earthButton.setAttribute('aria-pressed','false'); earthButton.innerHTML='&#127758; Earth'; }
            if (earthLegend) earthLegend.classList.remove('is-visible');
          }
          refreshJupemOverlay(80, false);
        };
        earthButton?.addEventListener('click', () => setEarthMode(!earthMode));

        drawnItems.addTo(map);
        map.addControl(new window.L.Control.Draw({
          position: 'topleft',
          draw: {
            polyline: { shapeOptions: { color: '#f97316', weight: 4, opacity: 0.95 } },
            circle: false,
            circlemarker: false,
            marker: false,
            polygon: { allowIntersection: false, showArea: true, shapeOptions: { color: '#ef4444', weight: 2, fillColor: '#facc15', fillOpacity: 0.22 } },
            rectangle: { shapeOptions: { color: '#ef4444', weight: 2, fillColor: '#facc15', fillOpacity: 0.22 } }
          },
          edit: { featureGroup: drawnItems, edit: true, remove: true }
        }));
        const bounds = Array.isArray(config.bounds) ? config.bounds : [[1, 99], [7, 120]];
        const initialExactBounds = initialResolvedFocus && Array.isArray(initialResolvedFocus.bounds) && initialResolvedFocus.bounds.length === 2
          ? initialResolvedFocus.bounds
          : null;
        if (isDirectLotFocus && initialExactBounds) {
          // Start at the requested lot immediately. Do not first fly to the whole
          // state, because that initial movement can overwrite the first focus.
          map.fitBounds(initialExactBounds, { padding: [70, 70], maxZoom: 19, animate: false, duration: 0 });
        } else {
          map.fitBounds(bounds, { padding: [16, 16], animate: false, duration: 0 });
        }
        map.on('click', handleRadiusMapClick);
        map.on('mousemove', handleRadiusMouseMove);
        map.on(window.L.Draw.Event.DRAWSTART, (event) => {
          activeDrawType = event.layerType;
          if (activeDrawType === 'polyline') {
            routeDrawButton.disabled = true;
            routeImportButton.disabled = true;
            routeSelect.disabled = true;
            routeApplyButton.disabled = true;
            if (radiusReferenceMode) clearRadiusReference(true);
            if (!operationController) setStatus(status, 'Klik titik laluan pada peta. Klik titik terakhir sekali lagi atau tekan Finish untuk tamat.', '');
            return;
          }
          if (radiusReferenceMode || radiusReferenceFinalized) clearRadiusReference(true);
          if (selectionSource === 'reference') clearSummary();
          setStatus(status, 'Alat pilihan manual aktif. Polygon atau segi empat yang dilukis akan menjadi pilihan lot.', '');
        });
        map.on(window.L.Draw.Event.DRAWSTOP, () => {
          if (activeDrawType === 'polyline' && status.textContent.startsWith('Klik titik laluan')) {
            setStatus(status, 'Lukisan laluan dibatalkan.', '');
          }
          activeDrawType = '';
          routeDrawButton.disabled = false;
          routeImportButton.disabled = false;
          routeSelect.disabled = false;
          routeApplyButton.disabled = false;
        });
        map.on(window.L.Draw.Event.CREATED, (event) => {
          if (event.layerType === 'polyline') {
            if (operationController) return;
            const line = event.layer.getLatLngs().map(({ lng, lat }) => [lng, lat]);
            clearLotRoute();
            showRouteSelection('line', [line], false);
            return;
          }
          clearLotRoute();
          drawnItems.clearLayers();
          drawnItems.addLayer(event.layer);
          estimateLayer(event.layer);
        });
        map.on(window.L.Draw.Event.EDITED, (event) => {
          const layers = [];
          event.layers.eachLayer((layer) => layers.push(layer));
          if (layers[0]) estimateLayer(layers[0]);
        });
        map.on(window.L.Draw.Event.DELETED, () => {
          clearSummary();
          setStatus(status, 'Pilihan dipadam. Lukis kawasan baharu.', '');
        });
        map.on('overlayadd', (event) => {
          if (event && event.layer === jupemLayer) { refreshJupemOverlay(80, false); scheduleCadastralTileStatus(); }
        });
        map.on('overlayremove', scheduleCadastralTileStatus);
        map.on('zoomend moveend', () => { settleJupemViewport(220); scheduleCadastralTileStatus(); });
        cadastralReloadButton?.addEventListener('click', () => {
          if (!map || settled || !jupemLayer) return;
          cadastralReloadSerial = Date.now();
          cadastralReloadButton.disabled = true;
          window.setTimeout(() => { if (!settled) cadastralReloadButton.disabled = false; }, 3500);
          if (!map.hasLayer(jupemLayer)) map.addLayer(jupemLayer);
          refreshJupemOverlay(0, true);
        });
        window.setTimeout(() => {
          map.invalidateSize();
          refreshJupemOverlay(80, false);
        }, 100);
        if (isDirectLotFocus) {
          const launchInitialFocus = () => {
            if (!map || settled) return;
            try { map.stop(); } catch (_) {}
            try { map.invalidateSize({ pan: false }); } catch (_) {}
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
              if (!map || settled) return;
              focusCadastreSuggestion({
                ...initialFocus,
                resolvedFocus: initialResolvedFocus,
                stateCode: String(initialFocus.stateCode || stateCode).padStart(2, '0'),
                stateName: String(initialFocus.stateName || stateName || config.negeri || '').trim(),
                productCode
              }, true);
            }));
          };
          map.whenReady(() => window.setTimeout(launchInitialFocus, 60));
        }
      } catch (error) {
        cleanup();
        settled = true;
        reject(error);
        return;
      }

      modal.querySelector('.az-lot-map-close').addEventListener('click', close);
      coordinateForm.addEventListener('submit', (event) => {
        event.preventDefault();
        findCoordinateOrLocation();
      });
      coordinateInput.addEventListener('input', scheduleLocationSuggestions);
      coordinateInput.addEventListener('focus', () => {
        if (locationSuggestions.length) {
          locationResultsNode.hidden = false;
          coordinateInput.setAttribute('aria-expanded', 'true');
        }
      });
      coordinateInput.addEventListener('blur', () => {
        window.setTimeout(() => hideLocationSuggestions(false), 140);
      });
      coordinateInput.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' && locationSuggestions.length) {
          event.preventDefault();
          setActiveLocationIndex(activeLocationIndex + 1);
          return;
        }
        if (event.key === 'ArrowUp' && locationSuggestions.length) {
          event.preventDefault();
          setActiveLocationIndex(activeLocationIndex < 0 ? locationSuggestions.length - 1 : activeLocationIndex - 1);
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          hideLocationSuggestions(false);
          setCoordinateFeedback('Cadangan carian ditutup. Tekan Cari untuk mencari semula.', 'info');
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          findCoordinateOrLocation();
        }
      });
      modal.addEventListener('pointerdown', (event) => {
        if (!event.target.closest('.az-lot-coordinate-search')) hideLocationSuggestions(false);
      });
      routeDrawButton.addEventListener('click', () => {
        const drawControl = canvas.querySelector('.leaflet-draw-draw-polyline');
        drawControl?.click();
        if (window.matchMedia('(max-width: 760px)').matches) canvas.scrollIntoView({ block: 'start' });
      });
      routeImportButton.addEventListener('click', () => routeFile.click());
      routeSelect.addEventListener('change', showImportedSelection);
      routeFile.addEventListener('change', async () => {
        const file = routeFile.files[0];
        routeFile.value = '';
        if (!file || operationController) return;
        const request = ++routeRequest;
        setStatus(status, 'Membaca fail laluan...', 'loading');
        try {
          const { importLotShapes } = await import(CORRIDOR_MODULE);
          const imported = await importLotShapes(file);
          if (settled || request !== routeRequest || operationController) return;
          showImportedShapes(imported);
        } catch (error) {
          if (settled || request !== routeRequest) return;
          setStatus(status, error.message || 'Fail laluan tidak dapat dibaca.', 'error');
        }
      });
      [routeLeft, routeRight].forEach((input) => input.addEventListener('input', () => {
        routeRequest += 1;
        clearRouteArea();
        setStatus(status, 'Offset diubah. Tekan Pilih Lot Laluan untuk mengira semula.', '');
      }));
      routeApplyButton.addEventListener('click', applyLotRoute);
      canvas.addEventListener('click', insertReferenceVertex, true);
      [circleShapeButton, squareShapeButton].forEach((button) => {
        if (!button) return;
        button.addEventListener('click', () => {
          if (activeDrawType || operationController) return;
          referenceShape = button.dataset.referenceShape === 'square' ? 'square' : 'circle';
          updateReferenceShapeButtons();
          updateReferenceSelectionUi();
          startRadiusReference();
        });
      });
      resetButton.addEventListener('click', () => {
        if (activeDrawType || operationController) return;
        clearLotRoute();
        drawnItems.clearLayers();
        clearRadiusReference(true);
        referenceShape = '';
        updateReferenceShapeButtons();
        clearCadastreFocus();
        if (coordinateMarker && map) {
          try { map.removeLayer(coordinateMarker); } catch (_) {}
          coordinateMarker = null;
        }
        coordinateInput.value = '';
        hideLocationSuggestions(true);
        setCoordinateFeedback('');
        clearSummary();
        setStatus(status, 'Pilihan dipadam. Cari lot lain atau lukis kawasan baharu.', '');
      });
      addButton.addEventListener('click', async () => {
        if (addButton.classList.contains('is-cart-success')) {
          focusCartPanel();
          return;
        }
        if (!selectedGeometry || !estimate || addButton.disabled) return;
        const preparedGeometry = selectedGeometry;
        const preparedStateCode = estimate.requestedStateCode || activeStateCode;
        if (!prepareRequestId) prepareRequestId = crypto.randomUUID();
        const preparedMode = selectionSource === 'reference' && !referenceVertices ? 'reference' : 'manual';
        routeTools.disabled = true;
        const referenceHandles = [...referenceResizeHandles, ...referenceVertexHandles];
        referenceHandles.forEach((marker) => marker.dragging.disable());
        addButton.disabled = true;
        addButton.classList.remove('is-cart-success');
        addButton.textContent = 'Mendapatkan lot pilihan...';
        setStatus(status, '', '');
        let processingUiTimer = 0, fileMeter;
        try {
          operationController = new AbortController();
          const signal = operationController.signal;
          signal.addEventListener('abort', () => window.clearInterval(processingUiTimer), { once:true });
          const resumed = Boolean(resumablePreparation);
          if (!resumed || !fileStartedAt) fileStartedAt = Date.now();
          const processingStartedAt = fileStartedAt;
          fileMeter = beginMeter(signal, 'Penyediaan fail', 0, fileStartedAt);
          let zipChecks = 0;
          const processingLotCount = Math.max(1, Number(estimate.lotCount || 1));
          const processingTiming = getLotProcessingTiming(processingLotCount);
          let prepared = resumablePreparation;
          let processingJobStatus = prepared?.jobStatus || '';
          let reconnecting = Boolean(prepared?.transient);
          let submitting = !prepared;
          const updateProcessingUi = () => {
            if (signal.aborted) return;
            const elapsedSeconds = Math.max(0, Math.floor((Date.now() - processingStartedAt) / 1000));
            const elapsedText = elapsedSeconds >= 60
              ? `${Math.floor(elapsedSeconds / 60)}m ${String(elapsedSeconds % 60).padStart(2, '0')}s`
              : `${elapsedSeconds}s`;
            const currentJobStatus = submitting ? 'Menyemak pilihan' : (String(processingJobStatus || '').replace(/^esriJob/i, '') || 'Status belum tersedia');
            const stage = submitting ? 'Mengesahkan lot pilihan…' : prepared?.ready
              ? 'Menambah lot ke troli…'
              : lotJobSucceeded(processingJobStatus) ? 'Menyemak fail ZIP…' : '';
            const zipStep = prepared?.zipStep;
            const progress = fileMeter.update(prepared?.ready ? 99 : lotJobSucceeded(processingJobStatus) ? (zipStep === 'zip_publish' || zipStep === 'zip_connection' ? 97 : 95) :
              submitting ? Math.min(18, 2 + elapsedSeconds) : Math.max(20, lotProcessingProgress(processingJobStatus, elapsedSeconds, processingTiming)));
            const remainingText = lotProcessingRemainingText(elapsedSeconds, processingTiming);
            setAddButtonProcessing({
              lotCount: processingLotCount,
              progress, elapsedSeconds,
              timing: processingTiming,
              jobStatus: processingJobStatus,
              stage,
              reconnecting
            });
            if (stage) {
              const zipInfo = {
                registration: 'Menunggu pengesahan pendaftaran lot daripada server peta.',
                zip_connection: 'Lot didaftarkan. Menyambung semula ke server peta untuk mengesahkan ZIP.',
                zip_publish: 'Lot didaftarkan. Menunggu fail ZIP yang sah daripada server peta.'
              };
              const detail = submitting ? 'Belum menerima pengesahan kerja daripada server.' : prepared?.ready ? 'Fail ZIP disahkan.' :
                (zipInfo[zipStep] || 'Pemprosesan peta selesai. Menunggu fail ZIP disahkan.') +
                ' Semakan ' + Math.max(1,zipChecks) + '. Troli belum dikemas kini.';
              const retryText = reconnecting && !prepared?.ready ? ' • Cuba semula automatik, kerja yang sama' : '';
              setStatus(status, `${stage} ${processingLotCount.toLocaleString('ms-MY')} lot.\n${detail} • Berlalu ${elapsedText}${retryText}`, 'loading');
              return;
            }
            const estimateSource = processingTiming.learned
              ? `Purata ${processingTiming.sampleCount} proses sebelum ini`
              : 'Anggaran awal';
            const routeLabel = prepared && prepared.fastExactFeatureSet
              ? ' • Laluan pantas lot terpilih'
              : '';
            setStatus(
              status,
              `Sedang menyediakan ${processingLotCount.toLocaleString('ms-MY')} lot...\nStatus: ${currentJobStatus} • Progress anggaran ${progress}%${routeLabel}\n${estimateSource}: ${lotProcessingRangeText(processingTiming)} • Berlalu ${elapsedText} • ${remainingText}`,
              'loading'
            );
          };
          updateProcessingUi();
          processingUiTimer = (typeof window.azobssLongSessionInterval === 'function' ? window.azobssLongSessionInterval : window.setInterval)(updateProcessingUi, 1000);
          await window.AZOBSSRenderWake?.wait(status, { signal });
          if (signal.aborted) throw new DOMException('Operasi dibatalkan.', 'AbortError');
          const token = typeof options.getAuthToken === 'function' ? await options.getAuthToken() : '';
          if (!token) throw new Error('Sesi log masuk tidak tersedia. Sila log masuk semula.');
          if (!prepared) {
            const lotCapabilities = await getJson('/api/jupem-lot-selection/capabilities', token, signal);
            if (Number(lotCapabilities.release || 0) < 1750) {
              throw new Error('Backend peta belum dikemas kini. Admin perlu deploy Render v1750 atau lebih baharu.');
            }
            if (Number(lotCapabilities.version || 0) < 7 || String(lotCapabilities.exportMode || '') !== 'natural-exact-aoi-line-selected-lots-v928' || !lotCapabilities.naturalLotGeometry || !lotCapabilities.strictReferenceIntersection || !lotCapabilities.positiveAreaReferenceIntersection || !lotCapabilities.excludesBoundaryOnlyTouches || (!Number.isFinite(Number(lotCapabilities.referenceInsetToleranceM)) || Number(lotCapabilities.referenceInsetToleranceM) < 0.5) || !lotCapabilities.exactVisibleLineCrossing || !lotCapabilities.exactSelectedFeatureSetExport || !lotCapabilities.exactSelectedLotAoi || !lotCapabilities.envelopeAoiDisabled) {
              throw new Error('Backend Lot Kadaster masih versi lama. Redeploy Render menggunakan v928 supaya lot luar hanya dipilih apabila garisan rujukan benar-benar melintasinya dan AOI eksport tidak lagi menarik lot jiran.');
            }
            const preparePayload = {
              productCode,
              stateCode: preparedStateCode,
              geometry: preparedGeometry,
              selectionMode: preparedMode,
              requestId: prepareRequestId
            };
            for (let attempt = 0; ; attempt += 1) {
              try {
                prepared = await postJson('/api/jupem-lot-selection/prepare', preparePayload, token, signal);
                break;
              } catch (error) {
                // Only retry automatically when the server confirms failure in the read stage.
                // A missing response is ambiguous; keep the same request ID for manual recovery.
                const delay = ESTIMATE_RETRY_DELAYS_MS[attempt];
                if (signal.aborted || error.stage !== 'estimate' || !error.retryable || error.submissionUncertain || delay === undefined) throw error;
                reconnecting = true;
                updateProcessingUi();
                await new Promise(resolveDelay => window.setTimeout(resolveDelay, delay));
                if (signal.aborted) throw new DOMException('Operasi dibatalkan.', 'AbortError');
              }
            }
            if (String(prepared.exportMode || '') !== 'natural-exact-aoi-line-selected-lots-v928' || !prepared.naturalLotGeometry || !prepared.positiveAreaReferenceIntersection || !prepared.excludesBoundaryOnlyTouches || (!Number.isFinite(Number(prepared.referenceInsetToleranceM)) || Number(prepared.referenceInsetToleranceM) < 0.5) || !prepared.exactVisibleLineCrossing || !prepared.exactSelectedLotAoi || !prepared.envelopeAoiDisabled) {
              throw new Error('Kaedah eksport Lot Kadaster belum menggunakan pemilihan garisan tepat + AOI lot terpilih natural v928.');
            }
            if (!prepared.jobId || !prepared.selectionToken) {
              throw new Error('ID pilihan Lot Kadaster tidak berjaya diperoleh. Sila cuba semula.');
            }

            resumablePreparation = prepared;
          }
          submitting = false;
          processingJobStatus = prepared.jobStatus || processingJobStatus;
          updateProcessingUi();
          const deadline = Date.now() + LOT_STATUS_WAIT_MS;
          let consecutiveErrors = 0;
          let pollDelay = resumed ? 0 : 2000;
          while (!prepared.ready) {
            if (Date.now() + pollDelay >= deadline) {
              throw new Error('Semakan mengambil masa lebih lama. Tekan Sambung Semakan untuk meneruskan kerja yang sama.');
            }
            if (pollDelay) await new Promise((resolveDelay) => window.setTimeout(resolveDelay, pollDelay));
            if (signal.aborted) throw new DOMException('Operasi dibatalkan.', 'AbortError');
            const remainingMs = deadline - Date.now();
            if (remainingMs <= 0) {
              throw new Error('Semakan mengambil masa lebih lama. Tekan Sambung Semakan untuk meneruskan kerja yang sama.');
            }
            const previousPrepared = prepared;
            if (lotJobSucceeded(processingJobStatus)) zipChecks++;
            let statusUpdate;
            try {
              const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.min(55000, remainingMs))]);
              statusUpdate = await postJson('/api/jupem-lot-selection/status', {
                selectionToken: previousPrepared.selectionToken
              }, token, requestSignal);
            } catch (error) {
              if (signal.aborted) throw error;
              if (error.terminal || error.status === 400) {
                resumablePreparation = null;
                // Only a confirmed terminal job failure permits a new submission.
                if (error.terminal) prepareRequestId = null;
                throw error;
              }
              if (error.name !== 'TimeoutError' && error.name !== 'TypeError' && !error.retryable && !(error.status >= 500)) throw error;
              const retryDelay = LOT_STATUS_RETRY_DELAYS_MS[consecutiveErrors++];
              if (retryDelay === undefined) {
                throw new Error('Semakan belum dapat diselesaikan. Tekan Sambung Semakan untuk mencuba semula kerja yang sama.');
              }
              reconnecting = true;
              pollDelay = retryDelay;
              updateProcessingUi();
              continue;
            }
            consecutiveErrors = 0;
            reconnecting = statusUpdate.transient === true;
            if (!reconnecting) statusUpdate.zipStep = undefined;
            // 570: A temporary 202 response may contain only status fields. Merge it
            // instead of replacing the signed token and trusted selection metadata.
            prepared = {
              ...previousPrepared,
              ...statusUpdate,
              selectionToken: String(statusUpdate.selectionToken || previousPrepared.selectionToken || '').trim(),
              jobId: String(statusUpdate.jobId || previousPrepared.jobId || '').trim(),
              productCode: String(statusUpdate.productCode || previousPrepared.productCode || productCode || '').trim(),
              stateCode: String(statusUpdate.stateCode || previousPrepared.stateCode || activeStateCode || '').trim()
            };
            resumablePreparation = prepared;
            if (!prepared.selectionToken) {
              throw new Error('Token pilihan Lot Kadaster hilang semasa semakan status. Sila cuba semula.');
            }
            if (!lotJobSucceeded(processingJobStatus)) processingJobStatus = prepared.jobStatus || processingJobStatus;
            pollDelay = reconnecting ? 8000 : lotJobSucceeded(processingJobStatus) ? 5000 : 2000;
            updateProcessingUi();
          }

          if (signal.aborted) throw new DOMException('Operasi dibatalkan.', 'AbortError');
          if (!/^esriJobSucceeded$/i.test(String(prepared.jobStatus || '')) || !prepared.downloadUrl) {
            throw new Error('Fail Lot Kadaster belum berjaya disediakan. Sila tunggu dan cuba semula.');
          }
          let confirmationMessage = 'Fail Lot Kadaster berjaya disediakan.';
          if (typeof inputOptions.onPrepared === 'function') {
            const confirmation = await inputOptions.onPrepared(prepared);
            confirmationMessage = String(
              confirmation && typeof confirmation === 'object'
                ? (confirmation.message || confirmation.confirmationMessage || '')
                : (confirmation || '')
            ).trim() || confirmationMessage;
          }
          if (!resumed) rememberLotProcessingDuration(processingLotCount, (Date.now() - processingStartedAt) / 1000);
          resumablePreparation = null;
          fileMeter.stop(true);
          setAddButtonSuccess();
          setStatus(status, `✓ ${confirmationMessage} Sila cek di Troli anda. Tekan X apabila selesai.`, 'success');
          // Resolve the caller after the cart is updated, but keep the Leaflet
          // modal alive. The close button will perform cleanup later.
          resolve(prepared);
        } catch (error) {
          fileMeter?.stop(false);
          addButton.disabled = false;
          setAddButtonDefault();
          if (resumablePreparation) addButton.textContent = 'Sambung Semakan';
          else if (error.submissionUncertain) {
            addButton.disabled = true;
            addButton.textContent = 'Status penghantaran belum disahkan';
          }
          if (!settled) {
            const stageLabel = error.stage === 'estimate' ? 'Semakan lot: ' : error.stage === 'gp_submit' ? 'Penyediaan fail: ' : '';
            setStatus(status, stageLabel + (error.message || 'Server peta tidak dapat menyediakan pilihan ini.') + (error.diagnosticId ? ` (Rujukan: ${error.diagnosticId})` : ''), 'error');
          }
        } finally {
          if (processingUiTimer) window.clearInterval(processingUiTimer);
          operationController = null;
          routeTools.disabled = false;
          if (!settled) referenceHandles.forEach((marker) => {
            if (map.hasLayer(marker)) marker.dragging.enable();
          });
        }
      });
    });
  };

  window.azobssOpenLotFocusMap = async function (options) {
    const input = options && typeof options === 'object' ? options : {};
    const openSerial = ++lotFocusOpenSerial;
    if (lotFocusPrefetchController) {
      try { lotFocusPrefetchController.abort(); } catch (_) {}
    }
    // Close any previous map before resolving the next target. This prevents an
    // old modal or old moveend event from shifting the newly requested lot.
    if (typeof window.azobssCloseLotSelectionMap === 'function') {
      try { window.azobssCloseLotSelectionMap(); } catch (_) {}
    }

    let stateCode = String(input.stateCode || '').trim();
    const mapUrl = String(input.mapUrl || input.url || '').trim();
    if (!stateCode && mapUrl) {
      try {
        const parsed = new URL(mapUrl, 'https://ebiz.jupem.gov.my/');
        stateCode = String(parsed.searchParams.get('neg') || parsed.searchParams.get('negeri') || parsed.searchParams.get('state') || '').trim();
        if (!stateCode) {
          const typeMatch = String(parsed.searchParams.get('type') || '').match(/^(\d{2})lot/i);
          stateCode = typeMatch ? typeMatch[1] : '';
        }
      } catch (_) {}
    }
    stateCode = stateCode ? stateCode.padStart(2, '0') : '';
    const productCode = String(input.productCode || '1') === '2' ? '2' : '1';
    const lotNo = String(input.lotNo || input.lot || '').trim();
    const paNo = String(input.paNo || input.pa || '').trim();
    const focusInput = {
      mapUrl,
      objectId: String(input.objectId || '').trim(),
      lotNo,
      paNo,
      stateCode,
      stateName: String(input.stateName || input.negeri || '').trim(),
      productCode,
      daerah: String(input.daerah || input.district || '').trim(),
      mukim: String(input.mukim || '').trim(),
      seksyen: String(input.seksyen || input.section || '').trim()
    };

    lotFocusPrefetchController = new AbortController();
    const prefetchController = lotFocusPrefetchController;
    try {
      // Resolve and verify the exact JUPEM geometry before creating Leaflet.
      // Therefore the very first visible map position is already the chosen lot.
      await window.AZOBSSRenderWake?.wait(null, { anchor: input.wakeAnchor, signal: prefetchController.signal });
      const resolvedFocus = await fetchExactLotFocus(focusInput, productCode, stateCode, prefetchController.signal);
      if (openSerial !== lotFocusOpenSerial) return null;

      const prepared = await window.azobssOpenLotSelectionMap({
        productCode,
        stateCode: String(resolvedFocus.stateCode || stateCode).padStart(2, '0'),
        stateName: String(resolvedFocus.negeri || focusInput.stateName || '').trim(),
        initialFocus: {
          ...focusInput,
          stateCode: String(resolvedFocus.stateCode || stateCode).padStart(2, '0'),
          stateName: String(resolvedFocus.negeri || focusInput.stateName || '').trim(),
          lotNo: String(resolvedFocus.lotNo || lotNo || '').trim(),
          paNo: String(resolvedFocus.paNo || paNo || '').trim(),
          objectId: String(resolvedFocus.objectId || focusInput.objectId || '').trim(),
          resolvedFocus
        },
        getAuthToken: async () => {
          try {
            // PA/BM uses Firebase modular auth. Use the token bridge exposed by
            // the storefront first; the compat global is only a fallback.
            if (typeof window.azobssGetPaBmAuthToken === 'function') {
              const token = await window.azobssGetPaBmAuthToken(false);
              if (token) return token;
            }
            if (window.firebase && typeof window.firebase.auth === 'function') {
              const currentUser = window.firebase.auth().currentUser;
              return currentUser ? await currentUser.getIdToken() : '';
            }
          } catch (_) {}
          return '';
        },
        onPrepared: async (readySelection) => {
          if (typeof window.azobssAddPreparedLotSelectionToCart !== 'function') {
            throw new Error('Fungsi Troli AZOBSS belum tersedia. Muat semula halaman dan cuba lagi.');
          }
          return window.azobssAddPreparedLotSelectionToCart(
            readySelection,
            String(resolvedFocus.negeri || focusInput.stateName || '').trim()
          );
        }
      });
      if (openSerial !== lotFocusOpenSerial) return null;
      return prepared;
    } catch (error) {
      if (error && (error.name === 'AbortError' || error.code === 'MAP_CLOSED')) return null;
      const message = publicMapMessage(error && error.message ? error.message : 'Peta lot tidak dapat dibuka.');
      try {
        if (typeof window.azShowToast === 'function') window.azShowToast(message);
      } catch (_) {}
      console.error('[AZOBSS lot map]', error);
      return null;
    } finally {
      if (lotFocusPrefetchController === prefetchController) lotFocusPrefetchController = null;
    }
  };

})();
