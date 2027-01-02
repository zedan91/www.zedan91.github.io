(function (global) {
  'use strict';

  const API = 'https://azobss-backend.onrender.com';
  const providers = { chip: 'Pay securely via CHIP', 'bank-transfer': 'DuitNow QR / Bank Transfer', bank: 'ToyyibPay (Backup)', stripe: 'Stripe (Backup)' };
  const checkoutHosts = { chip: 'gate.chip-in.asia', stripe: 'checkout.stripe.com', bank: 'toyyibpay.com' };
  const make = (tag, text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  const amount = sen => 'RM ' + (sen / 100).toFixed(2);

  async function request(path, options = {}) {
    const response = await fetch(API + path, { cache: 'no-store', signal: AbortSignal.timeout(18000), ...options });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      if (document.getElementById('azCheckoutStage')) {
        if (response.status === 401) throw Error('Your session has expired. Please sign in again.');
        throw Error('Unable to confirm payment status. Check My Requests & Orders before trying again.');
      }
      throw Error(result.error || 'Could not start payment. Please try again.');
    }
    return result;
  }

  function options(section) {
    return request('/api/site/checkout-options' + (section ? '?section=' + encodeURIComponent(section) : ''));
  }

  const methodPreviews = new WeakMap();
  async function showChipMethods(container, amountSen, getAuth) {
    if (!container) return;
    const preview = {};
    methodPreviews.set(container, preview);
    container.hidden = true;
    container.replaceChildren();
    if (!Number.isSafeInteger(amountSen) || amountSen <= 0) return;
    try {
      const data = await request('/api/site/checkout-options?section=pc-build&amountSen=' + amountSen, {
        headers: await getAuth(), signal: AbortSignal.timeout(10000)
      });
      if (!container.isConnected || methodPreviews.get(container) !== preview || !Array.isArray(data.chipMethods)) return;
      const logos = [
        [['fpx'], 'FPX', 'fpx'], [['dnqr', 'duitnow_qr'], 'DuitNow QR', 'duitnow-qr'],
        [['visa'], 'Visa', 'visa'], [['mastercard'], 'Mastercard', 'mastercard'],
        [['razer_tng'], "Touch ’n Go eWallet"], [['razer_grabpay'], 'GrabPay'],
        [['razer_shopeepay'], 'ShopeePay'], [['razer_atome'], 'Atome'],
        [['shopee_pay'], 'ShopeePay / SPayLater'], [['razer_maybankqr'], 'Maybank QRPay'],
        [['fpx_b2b1'], 'FPX B2B'], [['maestro'], 'Maestro'],
        [['mpgs_apple_pay'], 'Apple Pay'], [['mpgs_google_pay'], 'Google Pay']
      ];
      for (const [codes, label, file] of logos) {
        if (!codes.some(code => data.chipMethods.includes(code))) continue;
        const badge = make('span');
        badge.title = label;
        const fallback = () => {
          badge.className = 'az-checkout-method-text';
          badge.textContent = label;
          badge.style.cssText = 'color:#102238;font-size:11px;font-weight:700;white-space:nowrap;padding:3px 7px';
        };
        const providerLogo = codes.map(code => data.chipLogos?.[code]).find(value => {
          try {
            const u = new URL(value);
            return u.origin === 'https://gate.chip-in.asia' && !u.username && !u.password && !u.search && !u.hash &&
              /^\/static\/images\/[A-Za-z0-9_./-]+\.(?:svg|png|jpe?g|webp)$/i.test(u.pathname);
          } catch (_) { return false; }
        });
        if (file || providerLogo) {
          const img = make('img');
          img.alt = label;
          img.referrerPolicy = 'no-referrer';
          img.addEventListener('error', fallback, {once:true});
          img.src = file ? '/assets/images/checkout-' + file + '.svg' : providerLogo;
          badge.append(img);
        } else fallback();
        container.append(badge);
      }
      container.hidden = !container.childElementCount;
    } catch (_) {}
  }

  let cancelRequest;
  function cancelReturn() {
    if (cancelRequest) return cancelRequest;
    const url = new URL(location.href);
    if (url.searchParams.get('payment') !== 'chip_cancelled') return Promise.resolve(null);
    const orderId = url.searchParams.get('orderId');
    const cancelToken = new URLSearchParams(url.hash.slice(1)).get('chipCancel');
    if (!orderId || !cancelToken) return Promise.resolve(null);
    cancelRequest = (async () => {
      const status = make('p', 'Confirming cancellation with CHIP…');
      status.setAttribute('role','status');
      status.style.cssText = 'max-width:720px;margin:16px auto;padding:12px;color:#fff;background:#174272;text-align:center';
      document.body.prepend(status);
      try {
        const result = await request('/api/chip/digital-checkout/cancel', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({orderId,cancelToken}), signal:AbortSignal.timeout(40000)
        });
        if (result.status === 'cancelled') {
          for (const key of ['azobss_pending_payment_checkout','azobssEbookGeneratorPendingV1351']) {
            try {
              if (JSON.parse(localStorage.getItem(key) || 'null')?.orderId === orderId) localStorage.removeItem(key);
            } catch (_) {}
          }
          url.searchParams.delete('payment');
          url.searchParams.delete('orderId');
          status.textContent = 'CHIP confirmed cancellation. You can start a new checkout.';
        } else if (result.status === 'paid') {
          status.textContent = 'This payment has already been completed.';
        } else {
          status.textContent = 'CHIP has not confirmed cancellation. Reload to check again before starting a new checkout.';
          return result;
        }
        url.hash = '';
        history.replaceState(history.state,'',url.href);
        return result;
      } catch (error) {
        status.textContent = error.message + ' Reload to try again.';
        return null;
      }
    })();
    return cancelRequest;
  }

  function available(settings) {
    return Object.keys(providers).filter(key => key === 'bank-transfer' ? settings.bank : key === 'bank' ? settings.toyyibpay : settings[key]);
  }

  function redirect(value, provider) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || (url.hostname !== checkoutHosts[provider] && !(provider === 'bank' && url.hostname === 'dev.toyyibpay.com')) || url.port || url.username || url.password) {
      throw Error('The payment link is invalid.');
    }
    location.assign(url.href);
  }

  function showBank(container, order, report) {
    const details = make('section');
    details.append(make('h4', 'DuitNow QR / Bank Transfer'));
    const payee = make('p');
    payee.append(make('strong', order.bank.holder), document.createElement('br'), document.createTextNode(order.bank.bank + ' account number · ' + order.bank.account));
    const qr = make('img');
    if (order.bank.qrUrl === '/assets/images/azobss-enterprise-duitnow-qr.jpg') qr.src = order.bank.qrUrl;
    qr.alt = 'AZOBSS ENTERPRISE DuitNow QR';
    qr.width = 320;
    qr.style.position = 'absolute';
    qr.style.width = '161.295%';
    qr.style.setProperty('max-width','none','important');
    qr.style.left = '-31.175%';
    qr.style.top = '-48.494%';
    qr.style.height = 'auto';
    const qrLink = make('a');
    qrLink.href = qr.src;
    qrLink.target = '_blank';
    qrLink.rel = 'noopener';
    qrLink.style.cssText = 'display:block;width:min(100%,320px);aspect-ratio:1;position:relative;overflow:hidden;background:#fff';
    const crop = make('span');
    crop.style.cssText = 'position:absolute;inset:8.333%;overflow:hidden';
    crop.append(qr);
    qrLink.append(crop);
    details.append(payee, make('p', 'Amount due ' + amount(order.amountSen) + ' · Reference ' + order.reference), qrLink);
    details.append(make('p', 'Scan with a supported banking app or transfer to the Maybank account above. Verify the recipient and amount before paying.'));
    if (report) {
      const form = make('form');
      const label = make('label', 'Bank transaction reference ');
      const input = make('input');
      input.required = true;
      input.maxLength = 120;
      input.autocomplete = 'off';
      label.append(input);
      const submit = make('button', 'Submit for review');
      submit.type = 'submit';
      const status = make('p');
      status.setAttribute('role', 'status');
      form.append(label, submit, status);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = true;
        status.textContent = 'Submitting…';
        try {
          await report(input.value.trim());
          input.disabled = true;
          status.textContent = 'Reference received. AZOBSS will verify your payment before issuing a receipt.';
        } catch (error) {
          submit.disabled = false;
          status.textContent = error.message;
        }
      });
      details.append(form);
    }
    container.replaceChildren(details);
    container.hidden = false;
  }

  async function digitalBankRequest(container, order) {
    showBank(container, order, reference => request('/api/site/bank-transfer/report', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: order.orderId, reportToken: order.reportToken, reference })
    }));
  }

  async function payInvoice(order, getAuth, method = 'chip') {
    const response = await request('/api/pc-shop/orders/' + encodeURIComponent(order.orderId) + '/online-payment', {
      method:'POST', headers:{ ...await getAuth(), 'Content-Type':'application/json' },
      body:JSON.stringify({ provider:method === 'bank' ? 'toyyibpay' : method })
    });
    redirect(response.paymentUrl, method);
  }

  async function mountInvoice(container, order, getAuth) {
    if (!container) return;
    const status = make('p');
    status.setAttribute('role', 'status');
    container.replaceChildren(status);
    try {
      await window.AZOBSSRenderWake?.wait(status);
      if (!container.isConnected) return;
      const settings = await options();
      if (!container.isConnected) return;
      const methods = order.chipOnly ? (settings.chip ? ['chip'] : []) : available(settings);
      status.textContent = methods.length ? '' : (order.chipOnly ? 'CHIP is unavailable. Please try again shortly.' : 'No payment methods are currently available.');
      for (const method of methods) {
        if (method === 'bank-transfer') {
          const panel = make('details');
          panel.append(make('summary', providers[method]));
          const details = make('div');
          panel.append(details);
          showBank(details, { bank:settings.bank, amountSen:Math.round(Number(order.confirmedTotal)*100), reference:order.invoiceNo });
          container.append(panel);
          continue;
        }
        const chipInvoice = method === 'chip' && order.chipOnly;
        const button = make('button', chipInvoice ? 'Pay Now' : method === 'chip' ? providers[method] : 'Pay with ' + providers[method]);
        button.type = 'button';
        button.className = 'az-pc-shop-btn' + (method === 'chip' ? ' primary' : '');
        button.addEventListener('click', async () => {
          button.disabled = true;
          status.textContent = '';
          try {
            await window.AZOBSSRenderWake?.wait(status);
            if (!container.isConnected) return;
            await payInvoice(order, getAuth, method);
          } catch (error) {
            status.textContent = error.message;
            button.disabled = false;
          }
        });
        if (chipInvoice) {
          const row = make('div'), marks = make('div');
          row.className = 'az-checkout-invoice-pay';
          marks.className = 'az-checkout-methods';
          marks.setAttribute('aria-label', 'CHIP payment methods');
          row.append(button, marks);
          container.append(row);
          showChipMethods(marks, Math.round(Number(order.confirmedTotal) * 100), getAuth);
        } else {
          container.append(button);
        }
      }
    } catch (error) {
      status.textContent = error.message;
    }
  }

  async function choose(title, createOrder, onOrder, section) {
    const methods = available(await options(section));
    if (!methods.length) throw Error('No payment methods are currently available.');
    const dialog = make('dialog');
    dialog.style.cssText = 'width:min(92vw,420px);max-height:85vh;padding:20px;border-radius:14px;border:1px solid #52667f;background:#101a2d;color:#f4f7ff;overflow:auto';
    const heading = make('h3', title);
    heading.id = 'azBusinessPaymentTitle';
    dialog.setAttribute('aria-labelledby', heading.id);
    const controls = make('div');
    controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    const details = make('div');
    const status = make('p');
    status.setAttribute('role','status');
    const close = make('button','Close');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    for (const method of methods) {
      const button = make('button', providers[method]);
      button.type = 'button';
      button.className = 'btn';
      button.addEventListener('click', async () => {
        for (const item of controls.querySelectorAll('button')) item.disabled = true;
        status.textContent = '';
        try {
          await window.AZOBSSRenderWake?.wait(status);
          if (!dialog.open) return;
          const order = await createOrder(method === 'bank' ? 'toyyibpay' : method);
          if (onOrder && await onOrder(order, method) === false) { dialog.close(); return; }
          if (method === 'bank-transfer') {
            status.textContent = '';
            await digitalBankRequest(details, order);
          } else redirect(order.paymentUrl, method);
        } catch (error) {
          status.textContent = error.message;
          for (const item of controls.querySelectorAll('button')) item.disabled = false;
        }
      });
      controls.append(button);
    }
    dialog.append(heading, controls, status, details, close);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once:true });
    dialog.showModal();
  }

  global.AZOBSSBusinessCheckout = { API, request, options, available, providers, redirect, showBank, digitalBankRequest, payInvoice, mountInvoice, showChipMethods, choose, cancelReturn };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cancelReturn, {once:true});
  else cancelReturn();
})(window);
