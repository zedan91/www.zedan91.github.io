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
  const previous = preview.querySelector('[data-preview-previous]');
  const next = preview.querySelector('[data-preview-next]');
  const position = preview.querySelector('[data-preview-position]');
  const planImage = {
    url: '/assets/images/land-packages/contoh-pelan-rujukan-pa3884.webp',
    alt: 'Lakaran tidak rasmi Lot 621 dengan rujukan PA 3884, sempadan, nombor lot jiran dan jadual bering serta jarak.',
    width: 1160,
    height: 1640
  };
  let opener;
  let slides = [];
  let activeIndex = 0;

  function exampleFrom(link) {
    const thumbnail = link.querySelector('img');
    return {
      url: link.href,
      alt: thumbnail.alt,
      width: Number(thumbnail.getAttribute('width')),
      height: Number(thumbnail.getAttribute('height'))
    };
  }

  const examples = new Map([['pa', planImage]]);
  const galleries = new Map();
  const galleryCards = packs.querySelectorAll('.azpa-manual-card');

  for (const card of galleryCards) {
    const link = card.querySelector('[data-preview-example]');
    if (link) examples.set(link.dataset.previewExample, exampleFrom(link));
  }

  for (const card of galleryCards) {
    const cover = card.querySelector('[data-preview-example]');
    if (!cover) continue;
    const cardSlides = [{ example: examples.get(cover.dataset.previewExample) }];
    const triggers = card.querySelectorAll('[data-package-detail]');
    for (const trigger of triggers) {
      const content = document.getElementById('azpa-detail-' + trigger.dataset.packageDetail);
      const example = examples.get(content?.dataset.example);
      if (!example) continue;
      cardSlides.push({ example, content, trigger });
      trigger.disabled = false;
    }
    galleries.set(card, { cover, slides: cardSlides });
  }

  function setZoom(expanded) {
    area.toggleAttribute('data-zoomed', expanded);
    zoom.setAttribute('aria-pressed', String(expanded));
    zoom.textContent = expanded ? 'Muat skrin' : 'Zum';
    area.scrollLeft = 0;
  }

  function showSlide(index) {
    if (index < 0 || index >= slides.length) return;
    activeIndex = index;
    const { example, content } = slides[index];
    copy.replaceChildren();
    if (content) copy.append(content.content.cloneNode(true));
    copy.hidden = !content;
    body.toggleAttribute('data-detail', Boolean(content));
    image.alt = example.alt;
    image.width = example.width;
    image.height = example.height;
    area.style.setProperty('--azpa-preview-zoom-width', Math.max(1200, example.width) + 'px');
    image.src = example.url;
    position.textContent = (index + 1) + ' / ' + slides.length;
    previous.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index === slides.length - 1));
    setZoom(false);
    body.scrollTop = 0;
  }

  packs.addEventListener('click', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const trigger = event.target.closest('[data-preview-example], [data-package-detail]');
    const gallery = trigger && galleries.get(trigger.closest('.azpa-manual-card'));
    if (!gallery) return;

    const index = trigger === gallery.cover ? 0 : gallery.slides.findIndex(slide => slide.trigger === trigger);
    if (index < 0) return;
    event.preventDefault();
    opener = trigger;
    slides = gallery.slides;
    title.textContent = 'Contoh hasil · ' + gallery.cover.dataset.previewTitle;
    showSlide(index);
    preview.showModal();
    body.scrollTop = 0;
  });

  previous.addEventListener('click', () => showSlide(activeIndex - 1));
  next.addEventListener('click', () => showSlide(activeIndex + 1));
  zoom.addEventListener('click', () => {
    const expanded = !area.hasAttribute('data-zoomed');
    setZoom(expanded);
    if (expanded && area.offsetTop > body.scrollTop) body.scrollTop = area.offsetTop;
  });
  preview.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || area.hasAttribute('data-zoomed')) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showSlide(activeIndex + (event.key === 'ArrowRight' ? 1 : -1));
  });
  preview.querySelector('[data-preview-close]').addEventListener('click', () => preview.close());
  preview.addEventListener('close', () => {
    if (preview.open) return;
    opener?.focus({ preventScroll: true });
    opener = null;
  });
})();

