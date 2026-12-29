(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const store = get('laptopParts');
  const hub = window.AZOBSSCustomerHub1538;
  if (!store || !hub) return;

  const cartDialog = get('partsList');
  const specDialog = get('partsSpecDialog');
  const legacyKey = 'azobss-service-parts-list-v1';
  const perPage = 12;
  const maxQuantity = 20;
  const maxOrderItems = 24;
  const currency = new Intl.NumberFormat('en-MY', {style:'currency', currency:'MYR'});
  const money = value => currency.format(value).replace(/^RM\s+/, 'RM');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
  const searchKey = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
  const priced = part => Number.isFinite(part.price) && part.price > 0;
  const referencePrice = part => priced(part) ? 'Harga rujukan ' + money(part.price) : 'Minta harga';
  const referenceDate = part => {
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(part.priceCheckedAt || '');
    return iso ? iso[3] + '/' + iso[2] + '/' + iso[1] : '';
  };
  const stockMessage = part => {
    const date = priced(part) && referenceDate(part);
    if (date) return 'Rujukan ' + date + ' · Sahkan harga dan stok';
    return 'Harga dan stok perlu disahkan';
  };
  const unitPrice = item => Number(item.unitPrice) || 0;
  const isPart = item => item.productId.startsWith('ITPART-');
  const quantity = item => Math.max(1, Number(item.qty) || 1);
  const title = part => part.name.replace(/^REPLACEMENT\s*(?:LAPTOP\/?NOTEBOOK)?\s*/i, '');
  const allBrands = ['ACER','ASUS','DELL','HP','LENOVO','MSI','APPLE','HUAWEI','SAMSUNG','TOSHIBA','SONY','MICROSOFT','FUJITSU','AVITA','LG','RAZER','HONOR','MEDION','SCHENKER','TONGFANG','PACKARD BELL','GATEWAY','DYNABOOK'];
  let catalog = [];
  let parts = new Map();
  let page = 1;
  let selectedPart = null;
  let cartOwner = '';

  function itemForCart(part, qty) {
    return {
      productId:'ITPART-' + part.id, name:part.name, qty,
      category:part.category, itemType:'service-part', image:part.image,
      unitPrice:priced(part) ? part.price : 0, priceStatus:'snapshot',
      requiresConfirmation:true
    };
  }

  function cartItems() {
    return hub.readTech().flatMap(item => {
      const productId = String(item.productId || item.id || '');
      return productId ? [{...item, productId}] : [];
    });
  }

  function legacyItems() {
    try {
      const saved = JSON.parse(localStorage.getItem(legacyKey) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch (_) {
      return [];
    }
  }

  function restoreLegacy() {
    const previous = legacyItems();
    if (!previous.length) return;
    const current = new Map(cartItems().map(item => [item.productId, item]));
    const remaining = [];
    let moved = false;
    for (const line of previous) {
      const part = parts.get(line?.id);
      if (!part || !Number.isInteger(line.qty) || line.qty < 1 || line.qty > 99) {
        remaining.push(line);
        continue;
      }
      const item = itemForCart(part, line.qty);
      if (current.has(item.productId)) {
        const existing = current.get(item.productId);
        existing.qty = Math.max(quantity(existing), line.qty);
      } else if (current.size < 40) {
        current.set(item.productId, item);
      } else {
        remaining.push(line);
        continue;
      }
      moved = true;
    }
    if (moved) {
      hub.saveTech([...current.values()]);
      if (remaining.length) localStorage.setItem(legacyKey, JSON.stringify(remaining));
      else localStorage.removeItem(legacyKey);
    }
  }

  function renderCatalog() {
    const query = searchKey(get('partsSearch').value);
    const category = get('partsCategory').value;
    const brandFilter = get('partsBrand');
    const chosenBrand = brandFilter.value;
    const filters = catalog.filter(part => !category || part.category === category);
    const brands = [...new Set(filters.flatMap(part => part.brands))].sort();

    if (filters.some(part => !part.brands.length)) brands.push('Perlu semak model');
    brandFilter.replaceChildren(new Option('Semua jenama laptop',''), ...brands.map(brand => new Option(brand, brand)));
    brandFilter.value = brands.includes(chosenBrand) ? chosenBrand : '';

    const matches = filters.filter(part => (!query || part.search.includes(query)) && (!brandFilter.value ||
      (brandFilter.value === 'Perlu semak model' ? !part.brands.length : part.brands.includes(brandFilter.value))));

    const order = get('partsSort').value;
    if (order !== 'featured') {
      const direction = order === 'price-asc' ? 1 : -1;
      matches.sort((left, right) => Number(priced(right)) - Number(priced(left)) ||
        (priced(left) && priced(right) ? direction * (left.price - right.price) : 0));
    }

    const pages = Math.max(1, Math.ceil(matches.length / perPage));
    page = Math.min(page, pages);
    get('partsCount').textContent = matches.length + ' alat ganti';
    get('partsGrid').innerHTML = matches.slice((page - 1) * perPage, page * perPage).map(part => {
      const id = esc(part.id);
      const name = esc(title(part));
      const detailButton = ' data-spec-part="' + id + '"';
      return '<article class="part-card">' +
        '<button class="part-photo" type="button"' + detailButton + ' aria-label="Lihat ' + name + '">' +
          '<img loading="lazy" src="' + esc(part.image) + '" alt=""></button>' +
        '<div class="part-copy"><small>' + esc(part.category) + '</small>' +
          '<h3><button class="part-name" type="button"' + detailButton + '>' + name + '</button></h3>' +
          '<strong class="part-price">' + esc(referencePrice(part)) + '</strong>' +
          '<small class="part-availability">' + esc(stockMessage(part)) + '</small>' +
          '<div class="part-actions"><button class="btn primary" type="button" data-add-part="' + id + '">＋ Add to Cart</button>' +
          '<button class="btn secondary" type="button"' + detailButton + '>Lihat spesifikasi</button></div></div></article>';
    }).join('') || '<div class="parts-empty"><h3>Tiada padanan</h3><p>Cuba nombor alat ganti, atau tempah pemeriksaan jika anda kurang pasti.</p>' +
      '<button class="btn secondary" type="button" data-open-service>Tempah pemeriksaan</button></div>';

    const first = Math.floor((page - 1) / 10) * 10 + 1;
    const last = Math.min(first + 9, pages);
    get('partsPage').innerHTML = Array.from({length:last - first + 1}, (_, index) => {
      const n = first + index;
      return '<button type="button" class="btn secondary" data-parts-page="' + n + '" aria-label="Halaman ' + n + '"' +
        (n === page ? ' aria-current="page"' : '') + '>' + n + '</button>';
    }).join('');
    get('partsFirst').disabled = get('partsPrev').disabled = page === 1;
    get('partsLast').disabled = get('partsNext').disabled = page === pages;
    get('partsLast').dataset.partsPage = pages;
    get('partsPageStatus').textContent = 'Halaman ' + page + ' daripada ' + pages;
    store.querySelector('.parts-pager').hidden = pages === 1;
  }

  function renderCart() {
    const cart = cartItems();
    const hasParts = cart.some(isPart);
    get('partsListCount').textContent = cart.reduce((total, item) => total + quantity(item), 0);
    get('partsListCheckout').hidden = !cart.length;
    get('partsFit').hidden = !hasParts;
    get('partsRestore').hidden = !legacyItems().some(line => parts.has(line?.id));
    get('partsListTotal').textContent = money(cart.reduce((total, item) => total + unitPrice(item) * quantity(item), 0));
    document.querySelector('.parts-cart-total').classList.toggle('has-unpriced', cart.some(item => !unitPrice(item)));

    if (!cartDialog.open) return;
    get('partsListRows').innerHTML = cart.map(item => {
      const id = esc(item.productId);
      const name = esc(item.name || item.productName || 'Barang');
      const count = quantity(item);
      const image = /^(?:https:\/\/|\/(?!\/))/.test(item.image || '') ? '<img loading="lazy" src="' + esc(item.image) + '" alt="">' : '<span class="parts-cart-image"></span>';
      return '<article class="part-list-row">' + image +
        '<div class="parts-line-details"><strong>' + name + '</strong>' +
        '<div class="parts-line-controls" role="group" aria-label="Kuantiti ' + name + '">' +
          '<button type="button" data-cart-id="' + id + '" data-cart-action="minus" aria-label="Kurangkan kuantiti"' + (count <= 1 ? ' disabled' : '') + '>−</button>' +
          '<output>' + count + '</output>' +
          '<button type="button" data-cart-id="' + id + '" data-cart-action="plus" aria-label="Tambah kuantiti"' + (count >= maxQuantity ? ' disabled' : '') + '>+</button>' +
        '</div></div><div class="parts-line-end"><b>' + (unitPrice(item) ? money(unitPrice(item) * count) : 'Semak harga') + '</b>' +
        '<button type="button" data-cart-id="' + id + '" data-cart-action="remove" aria-label="Buang ' + name + '">Buang</button></div></article>';
    }).join('') || '<p class="parts-note">Troli masih kosong.</p>';
  }

  function openCart(message = '') {
    const pending = cartItems().find(item => isPart(item) && item.requestNote);
    cartOwner = hub.techKey();
    const fit = /^Alat ganti · (.*?)(?: · Model \/ part number: (.*))?$/.exec(pending?.requestNote || '');
    get('partsNeed').value = fit?.[1] || 'Alat ganti sahaja';
    get('partsLaptop').value = fit?.[2] || '';
    get('partsFit').open = false;
    get('partsCartStatus').textContent = message;
    if (!cartDialog.open) cartDialog.showModal();
    renderCart();
  }

  function addToCart(part) {
    if (!part) return;
    const cart = cartItems();
    const item = itemForCart(part, 1);
    const existing = cart.find(row => row.productId === item.productId);
    if (existing && quantity(existing) >= maxQuantity) {
      openCart('Kuantiti maksimum untuk model ini ialah 20 unit.');
      return;
    }
    if (!existing && cart.length >= maxOrderItems) {
      openCart('Troli ini sudah mengandungi 24 model. Semak troli untuk teruskan.');
      return;
    }
    if (existing) existing.qty = quantity(existing) + 1;
    else cart.push(item);
    hub.saveTech(cart);
    openCart('Ditambah ke troli · ' + title(part));
  }

  function showDetails(part) {
    if (!part) return;
    selectedPart = part;
    get('partsSpecTitle').textContent = title(part);
    const details = part.specs.length ? '<dl>' + part.specs.map(([key, val]) => '<dt>' + esc(key) + '</dt><dd>' + esc(val) + '</dd>').join('') + '</dl>' : '';
    const models = part.laptopModels.length ? '<ul>' + part.laptopModels.map(model => '<li>' + esc(model) + '</li>').join('') + '</ul>' : '<p class="parts-note">Padanan model perlu disahkan oleh AZOBSS.</p>';
    const fit = {
      Skrin:'Semak nombor panel, bilangan pin dan kedudukan connector, resolusi, refresh rate, fungsi touch dan mounting.',
      Bateri:'Semak kod bateri, voltan, bentuk dan connector.',
      Adapter:'Semak voltan, watt, connector dan polariti.'
    }[part.category] || 'Semak model penuh, nombor alat ganti, jenis pemasangan dan connector.';
    get('partsSpecBody').innerHTML = '<div class="part-detail"><img class="part-spec-image" src="' +
      esc(part.image) + '" alt="' + esc(title(part)) + '"><div><strong class="part-price">' +
      esc(referencePrice(part)) + '</strong><p class="parts-note">' + esc(stockMessage(part)) + '. Harga alat ganti sahaja. Pilih penghantaran atau ambil sendiri semasa checkout.</p>' +
      '<button type="button" class="btn primary" id="partsSpecAdd">＋ Add to Cart</button>' +
      '<a href="https://wa.me/'+(window.AZStore?.digits||'601135600723')+'?text=' + encodeURIComponent('Salam AZOBSS, saya ingin semak harga, stok dan keserasian ' + part.name) +
      '" target="_blank" rel="noopener noreferrer" class="part-help">Tanya melalui WhatsApp ↗</a></div></div>' +
      '<div class="part-spec-content">' + details + '<h4>' + (part.deviceScope === 'accessory' ? 'Peranti rujukan' : 'Model laptop rujukan') + '</h4>' +
      models + '<p class="parts-note">' + esc(fit) + (part.specReview ? ' ' + esc(part.specReview) : '') + '</p></div>';
    specDialog.showModal();
  }

  function updateFit() {
    const model = get('partsLaptop').value.trim();
    const note = 'Alat ganti · ' + get('partsNeed').value + (model ? ' · Model / part number: ' + model : '');
    hub.saveTech(cartItems().map(item => isPart(item) ? {...item, requestNote:note} : item));
  }

  store.addEventListener('click', event => {
    const details = event.target.closest('[data-spec-part]');
    const add = event.target.closest('[data-add-part]');
    if (details) showDetails(parts.get(details.dataset.specPart));
    if (add) addToCart(parts.get(add.dataset.addPart));
  });
  specDialog.addEventListener('click', event => {
    if (event.target.id === 'partsSpecAdd') {
      specDialog.close();
      addToCart(selectedPart);
    }
    if (event.target === specDialog || event.target.id === 'partsSpecClose') specDialog.close();
  });
  cartDialog.addEventListener('click', event => {
    if (event.target === cartDialog) return cartDialog.close();
    const button = event.target.closest('[data-cart-action]');
    if (!button) return;
    const {cartId, cartAction} = button.dataset;
    const cart = cartItems();
    const index = cart.findIndex(item => item.productId === cartId);
    if (index < 0) return;
    if (cartAction === 'remove') cart.splice(index, 1);
    else cart[index].qty = Math.max(1, Math.min(maxQuantity, quantity(cart[index]) + (cartAction === 'plus' ? 1 : -1)));
    hub.saveTech(cart);
    const controls = [...cartDialog.querySelectorAll('[data-cart-id]:not(:disabled)')];
    (controls.find(control => control.dataset.cartId === cartId && control.dataset.cartAction === cartAction) ||
      controls.find(control => control.dataset.cartId === cartId) || get('partsCartClose')).focus({preventScroll:true});
  });
  get('partsListCheckout').addEventListener('click', event => {
    const cart = cartItems();
    if (cart.length > maxOrderItems || cart.some(item => quantity(item) > maxQuantity)) {
      event.preventDefault();
      get('partsCartStatus').textContent = 'Semak kuantiti. Setiap pesanan menerima sehingga 24 model dan 20 unit bagi setiap model.';
      return;
    }
    if (cart.some(isPart) && (get('partsLaptop').value.trim() || get('partsNeed').value !== 'Alat ganti sahaja')) updateFit();
  });
  get('partsRestore').onclick = () => {restoreLegacy(); renderCart();};
  get('partsOpenCart').onclick = () => openCart();
  get('partsCartClose').onclick = get('partsContinue').onclick = () => cartDialog.close();
  get('partsLaptop').addEventListener('change', updateFit);
  get('partsNeed').addEventListener('change', updateFit);

  for (const id of ['partsSearch','partsCategory','partsBrand','partsSort']) {
    get(id).addEventListener(id === 'partsSearch' ? 'input' : 'change', () => {page = 1; renderCatalog();});
  }
  store.querySelector('[data-parts-clear]').onclick = () => {
    get('partsSearch').value = '';
    page = 1;
    renderCatalog();
    get('partsSearch').focus();
  };
  store.querySelector('.parts-pager').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const next = button.id === 'partsPrev' ? page - 1 : button.id === 'partsNext' ? page + 1 : Number(button.dataset.partsPage);
    if (!Number.isInteger(next) || next < 1) return;
    page = next;
    renderCatalog();
    store.scrollIntoView({block:'start'});
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-open-service]')) return;
    const booking = get('serviceBooking');
    booking.open = true;
    booking.scrollIntoView({block:'start', behavior:'smooth'});
  });
  for (const event of ['azobss-pc-list-updated','azobss:auth-state-ready','storage']) {
    window.addEventListener(event, () => {
      renderCart();
      if (cartDialog.open && cartOwner !== hub.techKey()) cartDialog.close();
    });
  }

  async function load() {
    try {
      const response = await fetch('/Tempah-Servis-IT/laptop-parts.json?v=1817');
      if (!response.ok) throw Error('Katalog belum tersedia');
      const data = await response.json();
      catalog = data.products.map(part => {
        const specs = part.specs || [];
        const laptopModels = part.laptopModels || [];
        const aliases = /Alienware/i.test(laptopModels.join(' ')) ? ' DELL' : '';
        const modelText = part.name + ' ' + laptopModels.join(' ') + aliases;
        return {...part, specs, laptopModels, search:searchKey(modelText + ' ' + specs.flat().join(' ')),
          brands:allBrands.filter(brand => new RegExp('\\b' + brand + '\\b','i').test(modelText))};
      });
      parts = new Map(catalog.map(part => [part.id, part]));
      get('partsCategory').replaceChildren(new Option('Semua alat ganti',''), ...data.categories.map(category => new Option(category, category)));
      restoreLegacy();
      renderCatalog();
      renderCart();
      const linked = parts.get(new URL(location.href).searchParams.get('part'));
      if (linked) showDetails(linked);
      else if (location.hash === '#partsList') openCart();
    } catch (_) {
      get('partsCount').textContent = 'Katalog belum dapat dimuatkan.';
      get('partsGrid').innerHTML = '<button class="btn secondary" id="partsRetry" type="button">Cuba lagi</button>';
      get('partsRetry').onclick = load;
    }
  }
  load();
})();
