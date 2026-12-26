
(() => {
  const form = document.getElementById('azpa-custom-form');
  if (!form) return;
  const services = [...form.querySelectorAll('[data-custom-choice]')].map(control => {
    const label = control.closest('label');
    const rate = label.querySelector('data');
    return { control, name: label.querySelector('[data-custom-name]').textContent, price: rate ? Number(rate.value) : null };
  });
  const printFields = form.querySelector('[data-custom-print]');
  const paper = form.querySelector('#azpa-custom-paper');
  const scale = form.querySelector('#azpa-custom-scale');
  const amount = form.querySelector('#azpa-custom-total');
  const quoteNote = form.querySelector('[data-custom-quote-note]');
  const draft = form.elements.namedItem('text');
  const submit = form.querySelector('button[type="submit"]');
  const format = new Intl.NumberFormat('ms-MY');
  const money = value => 'RM' + format.format(value);

  function update() {
    const chosen = services.filter(({ control }) => control.checked);
    const priced = chosen.filter(({ price }) => price !== null);
    const hasPdf = chosen.some(({ price }) => price === null);
    const subtotal = priced.reduce((sum, { price }) => sum + price, 0);

    printFields.hidden = !hasPdf;
    printFields.disabled = !hasPdf;
    quoteNote.hidden = !hasPdf;
    amount.value = priced.length ? money(subtotal) : hasPdf ? 'Sebut harga' : '—';
    submit.disabled = chosen.length === 0;
    if (!chosen.length) {
      draft.value = '';
      return false;
    }

    const lines = chosen.map(({ name, price }) => price === null
      ? '- ' + name + ' (' + paper.value + ', skala: ' + scale.value + ') — sebut harga'
      : '- ' + name + ' — dari ' + money(price));
    let estimate = priced.length ? money(subtotal) : 'Sebut harga untuk PDF berbingkai';
    if (hasPdf && priced.length) estimate += ' + sebut harga PDF berbingkai';
    draft.value = [
      'Salam AZOBSS, saya berminat dengan Pakej Custom.',
      '',
      'Pilihan saya:',
      ...lines,
      '',
      'Jumlah anggaran: ' + estimate,
      '',
      'Negeri:',
      'Daerah / mukim atau pin Google Maps:',
      'No. Lot / No. PA (jika ada):',
      '',
      'Mohon semak data, harga akhir dan anggaran tempoh siap. Terima kasih.'
    ].join('\n');
    return true;
  }

  form.addEventListener('change', update);
  form.addEventListener('submit', event => {
    if (!update()) event.preventDefault();
  });
  window.addEventListener('pageshow', update);
  update();
})();

