(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./azobss-pc-model-v1537'), require('./azobss-pc-compatibility'), require('./azobss-custom-pc-v1824'));
  } else {
    root.AZOBSSPcBuildGuide = factory(root.AZOBSSPcModel, root.AZOBSSPcCompatibility, root.AZOBSSCustomPC1707);
  }
})(typeof window === 'undefined' ? globalThis : window, function (models, compatibility, custom) {
  'use strict';

  const software = [
    { name: 'Microsoft Office 2024', use: 'Word, Excel dan PowerPoint', min: [2, 4, 0], target: [2, 8, 0], url: 'https://support.microsoft.com/en-us/office/system-requirements/office-suites-for-individuals-and-families' },
    { name: 'Microsoft Teams', use: 'Mesyuarat dan kolaborasi', min: [2, 4, 0], target: [4, 8, 0], url: 'https://learn.microsoft.com/en-us/microsoftteams/teams-client-system-requirements' },
    { name: 'AutoCAD 2026', use: 'Lukisan 2D dan model 3D', min: [0, 8, 2], target: [0, 32, 8], threads: 8, url: 'https://www.autodesk.com/support/technical/article/caas/sfdcarticles/sfdcarticles/System-requirements-for-AutoCAD-2026-including-Specialized-Toolsets.html' },
    { name: 'Adobe Photoshop', use: 'Suntingan foto dan reka bentuk', min: [0, 8, 1.5], target: [0, 16, 2], url: 'https://helpx.adobe.com/photoshop/desktop/get-started/technical-requirements-installation/adobe-photoshop-on-desktop-technical-requirements.html' },
    { name: 'Lightroom Classic', use: 'Foto RAW dan katalog gambar', min: [0, 8, 2], target: [0, 16, 8], url: 'https://helpx.adobe.com/lightroom-classic/desktop/introduction-to-lightroom-classic/system-requirements.html' },
    { name: 'Blender', use: 'Pemodelan dan rendering 3D', min: [4, 8, 2], target: [8, 32, 8], url: 'https://www.blender.org/download/requirements/' },
    { name: 'Adobe Premiere', use: 'Suntingan HD dan 4K', min: [0, 8, 4], target: [0, 32, 8], ssd: true, url: 'https://helpx.adobe.com/premiere/desktop/get-started/technical-requirements/adobe-premiere-pro-technical-requirements.html' }
  ];

  function field(product, label) {
    const prefix = label.toLowerCase() + ':';
    return product?.specs?.find(spec => String(spec).toLowerCase().startsWith(prefix))?.slice(prefix.length).trim() || '';
  }

  function storageGB(product) {
    const capacity = field(product, 'Capacity') || product.label?.split(' — ').at(-1) || '';
    const match = capacity.match(/\b(\d+(?:\.\d+)?)\s*(TB|GB)\b/i);
    return match ? Number(match[1]) * (match[2].toUpperCase() === 'TB' ? 1000 : 1) : 0;
  }

  function hardware(entries) {
    const cpu = entries.find(entry => entry.cat.endsWith('-cpu'))?.p;
    const gpu = entries.find(entry => entry.cat === 'gpu')?.p;
    const integrated = !gpu && cpu ? models.integratedGraphics(cpu.label, cpu.specs) : '';
    const ram = entries.filter(entry => entry.cat === 'ram');
    const ssd = entries.filter(entry => entry.cat === 'ssd' && !compatibility.metadata(entry.cat, entry.p).external);
    return {
      cpu, gpu, integrated,
      graphics: gpu?.label || integrated || '',
      cores: Number.parseInt(field(cpu, 'Cores'), 10) || 0,
      threads: Number.parseInt(field(cpu, 'Threads'), 10) || 0,
      ram: ram.reduce((sum, entry) => sum + (compatibility.metadata(entry.cat, entry.p).ramGB || 0) * entry.qty, 0),
      modules: ram.reduce((sum, entry) => sum + compatibility.metadata(entry.cat, entry.p).modules * entry.qty, 0),
      vram: Number(field(gpu, 'Graphics memory').match(/(\d+(?:\.\d+)?)\s*GB\b/i)?.[1]) || 0,
      ssd: ssd.length > 0,
      ssdGB: ssd.reduce((sum, entry) => sum + storageGB(entry.p) * entry.qty, 0)
    };
  }

  function applicationFit(app, spec) {
    const [cores, ram, vram] = app.min;
    const [targetCores, targetRam, targetVram] = app.target;
    const requirements = [];
    if (spec.ram < ram) requirements.push(`${ram} GB RAM minimum`);
    if (cores && spec.cores && spec.cores < cores) requirements.push(`${cores} teras CPU minimum`);
    if (app.threads && spec.threads && spec.threads < app.threads) requirements.push(`${app.threads} thread CPU minimum`);
    if (vram && spec.vram && spec.vram < vram) requirements.push(`${vram} GB VRAM minimum`);
    if (requirements.length) return { level: 'low', label: 'Bawah minimum', detail: requirements.join(' · ') };
    if (!spec.graphics) return { level: 'check', label: 'Semak grafik', detail: 'Pilih GPU atau CPU dengan grafik terbina dalam yang dikenal pasti.' };
    if (vram && !spec.vram) return { level: 'check', label: 'Semak memori GPU', detail: spec.integrated ? 'Grafik terbina dalam berkongsi RAM. Semak syarat GPU aplikasi.' : 'Kapasiti VRAM belum dikenal pasti.' };
    if (cores && !spec.cores || app.threads && !spec.threads) return { level: 'check', label: 'Semak spesifikasi CPU', detail: 'Data teras atau thread untuk model ini belum lengkap.' };
    const target = spec.cores >= targetCores && spec.ram >= targetRam && spec.vram >= targetVram && (!app.ssd || spec.ssd);
    if (target) return { level: 'good', label: 'Sesuai untuk sasaran', detail: app.use };
    const suggested = [`${targetRam} GB RAM`];
    if (targetVram) suggested.push(`${targetVram} GB VRAM`);
    if (targetCores > cores) suggested.push(`${targetCores} teras CPU`);
    if (app.ssd) suggested.push('SSD dalaman');
    return { level: 'basic', label: 'Capai minimum dinilai', detail: `Sasaran · ${suggested.join(' · ')}` };
  }

  function assess(entries, incompatible = false) {
    const spec = hardware(entries);
    const ready = !incompatible && !!spec.cpu && spec.ram > 0;
    const canBenchmark = ready && !!spec.graphics;
    const gaming = custom.benchmarkGuidance(entries, canBenchmark ? spec.ram : 0, spec.modules, true);
    return {
      spec, ready, incompatible,
      software: software.map(app => ({ ...app, fit: ready ? applicationFit(app, spec) : null })),
      ...gaming
    };
  }

  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const link = (url, label) => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;

  function softwareRows(apps) {
    return apps.map(app => `<li><div>${link(app.url, app.name)}<small>${escape(app.fit?.detail || app.use)}</small></div>${app.fit ? `<span class="build-guide-fit" data-level="${app.fit.level}">${escape(app.fit.label)}</span>` : ''}</li>`).join('');
  }

  function quotePerformance(entries, incompatible) {
    const view = assess(entries, incompatible);
    const resolutions = ['1080p', '1440p', '4K'];
    const games = view.recommendedGames.filter(game => resolutions.some(resolution => game.benchmarks[resolution]));
    const note = view.incompatible ? 'Semak keserasian komponen.' : 'Pilih CPU dan RAM untuk semak prestasi.';
    const rows = games.map(game => {
      const cells = resolutions.map(resolution => {
        const result = game.benchmarks[resolution];
        if (!result) return '<td aria-label="Tiada data">—</td>';
        const source = [result.source.name, result.source.rig, result.preset].filter(Boolean).join(' · ');
        return `<td title="${escape(source)}">${link(result.source.url, `≈ ${result.value} FPS`)}</td>`;
      }).join('');
      return `<tr><th scope="row">${link(game.url, game.label)}</th>${cells}</tr>`;
    }).join('');
    return `<section aria-labelledby="quoteSoftwareHeading">
      <h4 id="quoteSoftwareHeading">Software</h4>
      ${view.ready ? `<ul>${softwareRows(view.software)}</ul>` : `<p>${note}</p>`}
    </section>
    <section aria-labelledby="quoteFpsHeading">
      <h4 id="quoteFpsHeading">Anggaran FPS</h4>
      ${games.length ? `<p>FPS berdasarkan benchmark rujukan. Pilih angka FPS untuk melihat sumber. — bermaksud tiada data.</p>
        <table class="quote-fps-table" aria-labelledby="quoteFpsHeading">
          <thead><tr><th scope="col">Game</th>${resolutions.map(resolution => `<th scope="col">${resolution}</th>`).join('')}</tr></thead>
          <tbody>${rows}</tbody>
        </table>` : `<p>${view.ready ? 'Tiada benchmark sepadan untuk 1080p, 1440p atau 4K.' : note}</p>`}
    </section>`;
  }

  function mount(panel) {
    const summary = panel.querySelector('[data-guide-spec]');
    const softwareView = panel.querySelector('[data-guide-apps]');
    const gameView = panel.querySelector('[data-guide-games]');
    const resolutionSelect = panel.querySelector('[data-guide-resolution]');
    const gameList = panel.querySelector('[data-guide-game-list]');
    const more = panel.querySelector('[data-guide-more]');
    let view, expanded = false, preferredResolution = '1080p';

    function renderGames() {
      const resolution = view.resolutions.includes(preferredResolution) ? preferredResolution : view.resolutions[0];
      resolutionSelect.closest('label').hidden = !resolution;
      for (const option of resolutionSelect.options) option.disabled = !view.resolutions.includes(option.value);
      if (resolution) resolutionSelect.value = resolution;
      const games = [...view.recommendedGames].sort((a, b) => Number(!!b.benchmarks[resolution]) - Number(!!a.benchmarks[resolution]));
      const message = !view.ready ? 'Pilih CPU dan RAM untuk menyemak benchmark.' : !resolution ? 'Tiada benchmark sepadan dengan konfigurasi ini.' : 'FPS rujukan. Keputusan sebenar bergantung pada CPU, RAM, driver dan tetapan.';
      gameView.querySelector('[data-guide-game-note]').textContent = view.incompatible ? 'Selesaikan masalah keserasian untuk melihat anggaran.' : message;
      gameList.innerHTML = games.slice(0, expanded ? games.length : 5).map(game => {
        const result = game.benchmarks[resolution];
        const detail = result ? [result.preset, result.source.rig].filter(Boolean).join(' · ') : game.fit;
        return `<li><div>${link(game.url, game.label)}${detail ? `<small>${escape(detail)}</small>` : ''}</div><div class="build-guide-result">${result ? `${link(result.source.url, `≈ ${result.value} FPS`)}<small>${escape(result.source.name)}</small>` : '<span>Tiada data</span>'}</div></li>`;
      }).join('');
      more.hidden = games.length <= 5;
      more.textContent = expanded ? 'Tunjuk kurang' : 'Lihat semua game';
      more.setAttribute('aria-expanded', String(expanded));
    }

    panel.querySelectorAll('[data-guide-view]').forEach(button => button.addEventListener('click', () => {
      const games = button.dataset.guideView === 'games';
      softwareView.hidden = games;
      gameView.hidden = !games;
      panel.querySelectorAll('[data-guide-view]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    }));
    resolutionSelect.addEventListener('change', () => { preferredResolution = resolutionSelect.value; renderGames(); });
    more.addEventListener('click', () => { expanded = !expanded; renderGames(); });

    return (entries, incompatible) => {
      view = assess(entries, incompatible);
      const { spec } = view;
      const selected = [spec.cpu?.label, spec.graphics, spec.ram && `${spec.ram} GB RAM`, spec.ssdGB && `${spec.ssdGB.toLocaleString('ms-MY')} GB SSD`].filter(Boolean);
      summary.textContent = selected.join(' · ') || 'Pilih komponen untuk menilai build.';
      softwareView.querySelector('[data-guide-app-note]').textContent = view.incompatible ? 'Selesaikan masalah keserasian dahulu.' : view.ready ? 'Semakan perkakasan untuk Windows. Syarat versi OS, driver dan ruang kosong masih perlu disemak.' : 'Pilih CPU dan RAM untuk semak keperluan aplikasi.';
      softwareView.querySelector('ul').innerHTML = softwareRows(view.software);
      renderGames();
    };
  }

  return { assess, mount, quotePerformance };
});
