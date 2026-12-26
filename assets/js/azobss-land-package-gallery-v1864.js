(() => {
  const preview = document.getElementById('azpa-package-preview');
  const packs = document.getElementById('azpa-manual-packages');
  if (!preview || !packs || typeof preview.showModal !== 'function') return;

  const title = document.getElementById('azpa-package-preview-title');
  const body = preview.querySelector('.azpa-preview-body');
  const area = preview.querySelector('.azpa-preview-area');
  const image = area.querySelector('img');
  const copy = preview.querySelector('.azpa-preview-copy');
  const zoom = preview.querySelector('[data-preview-zoom]');
  const back = preview.querySelector('[data-preview-back]');
  const previous = preview.querySelector('[data-preview-previous]');
  const next = preview.querySelector('[data-preview-next]');
  const position = preview.querySelector('[data-preview-position]');
  const modalPanels = preview.querySelector('[data-composite-targets]');
  const panelTemplate = document.getElementById('azpa-composite-panel-buttons');
  const planImage = {
    url: '/assets/images/land-packages/contoh-pelan-rujukan-pa3884-landskap.webp',
    alt: 'Lakaran landskap tidak rasmi Lot 621 dengan rujukan PA 3884, sempadan, nombor lot jiran dan jadual bering serta jarak.',
    width: 1684,
    height: 1191
  };
  let opener;
  let activeGallery;
  let activeIndex = 0;
  let panelView = false;
  let scrollBeforeZoom = 0;

  function exampleFrom(link) {
    const thumbnail = link.querySelector('img');
    return {
      url: link.href,
      alt: thumbnail.alt,
      width: Number(thumbnail.getAttribute('width')),
      height: Number(thumbnail.getAttribute('height'))
    };
  }

  const examples = new Map([
    ['pa', planImage],
    ['lokasi-wgs84', {
      url: '/assets/images/land-packages/contoh-lokasi-lot-621-wgs84.webp',
      alt: 'Peta Lot 621 dengan titik rujukan WGS84 di dalam lot, latitud 2.43740 dan longitud 102.18237.',
      width: 1600,
      height: 1000
    }],
    ['csv', {
      url: '/assets/images/land-packages/contoh-csv-lot-621-wgs84.webp',
      alt: 'Jadual CSV Lot 621 yang menyenaraikan latitud dan longitud WGS84 bagi sembilan batu bucu P1 hingga P9.',
      width: 1600,
      height: 1000
    }],
    ['grid', {
      url: '/assets/images/land-packages/contoh-sistem-koordinat-grid.webp',
      alt: 'Contoh sistem koordinat GDM2000 bagi grid Negeri Sembilan dan Melaka, unjuran Cassini-Soldner dan paksi Easting serta Northing dalam meter.',
      width: 1200,
      height: 750
    }]
  ]);
  const galleries = new Map();
  const galleryCards = packs.querySelectorAll('.azpa-manual-card');

  for (const card of galleryCards) {
    const link = card.querySelector('[data-preview-example]');
    if (link) examples.set(link.dataset.previewExample, exampleFrom(link));
  }

  const panels = [...panelTemplate.content.querySelectorAll('[data-composite-panel]')].map(button => ({
    key: button.dataset.compositePanel,
    label: button.dataset.panelLabel,
    example: examples.get(button.dataset.panelExample || button.dataset.compositePanel)
  }));
  const canShowPanels = panels.length === 4 && panels.every(panel => panel.example);
  if (canShowPanels) modalPanels.append(panelTemplate.content.cloneNode(true));

  for (const card of galleryCards) {
    const cover = card.querySelector('[data-preview-example]');
    if (!cover) continue;
    const slides = [{ example: examples.get(cover.dataset.previewExample) }];
    for (const trigger of card.querySelectorAll('[data-package-detail]')) {
      const content = document.getElementById('azpa-detail-' + trigger.dataset.packageDetail);
      const example = examples.get(content?.dataset.example);
      if (!example) continue;
      slides.push({ example, content, trigger });
      trigger.disabled = false;
    }
    const cardPanels = card.querySelector('[data-composite-targets]');
    const hasPanels = Boolean(cardPanels && canShowPanels);
    if (hasPanels) {
      cardPanels.append(panelTemplate.content.cloneNode(true));
      for (const button of cardPanels.querySelectorAll('button')) button.setAttribute('aria-haspopup', 'dialog');
      cardPanels.hidden = false;
    }
    galleries.set(card, { cover, slides, hasPanels });
  }

  function setZoom(expanded) {
    area.toggleAttribute('data-zoomed', expanded);
    zoom.setAttribute('aria-pressed', String(expanded));
    zoom.title = expanded ? 'Kembali ke saiz asal' : 'Besarkan gambar';
    modalPanels.hidden = expanded || panelView || activeIndex !== 0 || !activeGallery.hasPanels;
    area.scrollLeft = 0;
  }

  function showSlide(index, showPanel) {
    const items = showPanel ? panels : activeGallery.slides;
    if (index < 0 || index >= items.length) return;
    activeIndex = index;
    panelView = showPanel;
    const { example, content, label } = items[index];
    copy.replaceChildren();
    if (content) copy.append(content.content.cloneNode(true));
    copy.hidden = !content;
    body.toggleAttribute('data-detail', Boolean(content));
    preview.toggleAttribute('data-panel-view', panelView);
    back.hidden = !panelView;
    area.toggleAttribute('data-plan', example === planImage);
    image.alt = example.alt;
    image.width = example.width;
    image.height = example.height;
    area.style.setProperty('--azpa-preview-zoom-width', Math.max(1200, example.width) + 'px');
    image.src = example.url;
    const counter = (index + 1) + ' / ' + items.length;
    position.textContent = label ? label + ' · ' + counter : counter;
    previous.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index === items.length - 1));
    setZoom(false);
    body.scrollTop = 0;
  }

  packs.addEventListener('click', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const trigger = event.target.closest('[data-preview-example], [data-package-detail], [data-composite-panel]');
    const gallery = trigger && galleries.get(trigger.closest('.azpa-manual-card'));
    if (!gallery) return;

    const panel = gallery.hasPanels && trigger.hasAttribute('data-composite-panel');
    let index = 0;
    if (panel) index = panels.findIndex(item => item.key === trigger.dataset.compositePanel);
    else if (trigger !== gallery.cover) index = gallery.slides.findIndex(slide => slide.trigger === trigger);
    if (index < 0) return;
    event.preventDefault();
    opener = trigger;
    activeGallery = gallery;
    title.textContent = 'Contoh hasil · ' + gallery.cover.dataset.previewTitle;
    showSlide(index, panel);
    preview.showModal();
    if (panel) back.focus({ preventScroll: true });
    body.scrollTop = 0;
  });

  modalPanels.addEventListener('click', event => {
    const trigger = event.target.closest('[data-composite-panel]');
    if (!trigger) return;
    showSlide(panels.findIndex(item => item.key === trigger.dataset.compositePanel), true);
    back.focus({ preventScroll: true });
  });

  back.addEventListener('click', () => {
    if (!panelView) return;
    const lastPanel = activeIndex;
    showSlide(0, false);
    modalPanels.querySelectorAll('button')[lastPanel]?.focus({ preventScroll: true });
  });

  previous.addEventListener('click', () => showSlide(activeIndex - 1, panelView));
  next.addEventListener('click', () => showSlide(activeIndex + 1, panelView));
  zoom.addEventListener('click', event => {
    if (area.hasAttribute('data-zoomed')) {
      setZoom(false);
      body.scrollTop = scrollBeforeZoom;
      return;
    }

    const bounds = image.getBoundingClientRect();
    const view = body.getBoundingClientRect();
    // Keyboard activation uses the visible image centre. A click or tap keeps
    // the selected part of the plan in view when its size changes.
    const x = event.detail ? event.clientX : (Math.max(bounds.left, view.left) + Math.min(bounds.right, view.right)) / 2;
    const y = event.detail ? event.clientY : (Math.max(bounds.top, view.top) + Math.min(bounds.bottom, view.bottom)) / 2;
    const relativeX = Math.max(0, Math.min(1, (x - bounds.left) / bounds.width));
    const relativeY = Math.max(0, Math.min(1, (y - bounds.top) / bounds.height));

    scrollBeforeZoom = body.scrollTop;
    setZoom(true);
    const enlarged = image.getBoundingClientRect();
    area.scrollLeft += enlarged.left + relativeX * enlarged.width - x;
    body.scrollTop += enlarged.top + relativeY * enlarged.height - y;
  });
  preview.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || area.hasAttribute('data-zoomed')) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showSlide(activeIndex + (event.key === 'ArrowRight' ? 1 : -1), panelView);
  });
  preview.querySelector('[data-preview-close]').addEventListener('click', () => preview.close());
  preview.addEventListener('close', () => {
    if (preview.open) return;
    opener?.focus({ preventScroll: true });
    opener = null;
  });
})();

