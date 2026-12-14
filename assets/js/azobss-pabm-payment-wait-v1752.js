/* v1752 UI candidate: payment status display only; existing storefront owns payment. */
(function (w,d) {
  'use strict';
  if (w.__azPaBmPaymentWait1752) return;
  w.__azPaBmPaymentWait1752 = true;
  const WAIT_MS = 10000;
  const busyPattern = /menyemak|memproses|processing|checking|connecting|menghubung|menyediakan|preparing|please wait|sila tunggu|waking|wake up|sedang diproses/i;
  const terminalPattern = /berjaya|success|completed|dibatalkan|cancelled|canceled|ditolak|declined|gagal|failed|tidak berjaya/i;
  const ambiguousPattern = /belum disahkan|terganggu|timeout|timed out|unknown|pending|belum selesai|tidak dapat|unable|error/i;
  const pay = d.getElementById('payPaBmToyyibButton');
  const status = d.getElementById('paBmToyyibStatus');
  const retry = d.getElementById('paBmVerifyAgainButton');
  const help = d.getElementById('azPaBmWaitHelp1752');
  const reload = d.getElementById('azPaBmReload1752');
  if (!pay || !status || !help || !reload) return;
  let start = null, clickedAt = null;
  let clickStatus = '';
  function setData(name,value) {
    if(pay.getAttribute(name)!==value) pay.setAttribute(name,value);
  }
  function reset() {
    start = null; clickedAt = null;
    pay.removeAttribute('data-az-pay-wait1752');
    pay.removeAttribute('data-az-pay-count1752');
    help.hidden=true; reload.hidden=true;
  }
  function tick() {
    const now = Date.now();
    const label = (pay.textContent || '').trim();
    const message = (status.textContent || '').trim();
    const busy = busyPattern.test(label) ||
      (pay.disabled && busyPattern.test(message));
    const terminal = terminalPattern.test(message) &&
      !ambiguousPattern.test(message) && !busy;
    const changedTerminal = terminal && (clickedAt===null || message!==clickStatus);
    const intent = clickedAt!==null && now-clickedAt<WAIT_MS && !changedTerminal;
    if (changedTerminal || (!busy && !intent)) {
      reset(); return;
    }
    if (start===null) start=clickedAt===null?now:clickedAt;
    const left=Math.max(0,Math.ceil((WAIT_MS-(now-start))/1000));
    setData('data-az-pay-wait1752','1');
    setData('data-az-pay-count1752',left>0?'('+left+'s)':'');
    // 10 s is a UI estimate, not a payment verification deadline.
    help.hidden=left>0 || !busy;
    // Use native retry if exposed by the payment owner; otherwise offer a safe reload.
    reload.hidden=help.hidden || !!(retry && !retry.hidden && !retry.disabled && w.getComputedStyle(retry).display!=='none');
  }
  pay.addEventListener('click',function(){
    if(pay.disabled || busyPattern.test(pay.textContent||'')) return;
    clickedAt=Date.now(); start=clickedAt; clickStatus=(status.textContent||'').trim();
    tick();
  },true);
  if(retry) retry.addEventListener('click',function(){
    if(retry.disabled || retry.hidden) return;
    clickedAt=Date.now(); start=clickedAt; clickStatus=(status.textContent||'').trim();
    tick();
  },true);
  reload.addEventListener('click',function(){w.location.reload();});
  const observer=new MutationObserver(tick);
  observer.observe(pay,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['disabled','aria-busy']});
  observer.observe(status,{childList:true,characterData:true,subtree:true});
  if(retry) observer.observe(retry,{attributes:true,attributeFilter:['hidden','disabled','style','class']});
  w.setInterval(tick,250);
  w.addEventListener('pageshow',tick);
  tick();
})(window,document);
