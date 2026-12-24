/* The customer's page behind a PayPal or Venmo code (pay.html,
   netlify/functions/crew-pay.mjs). The server owns the amount and decides when
   it's paid; this only shows PayPal's own buttons and what the server says. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const t = new URLSearchParams(location.search).get('t') || '';
  const usd = (c) => '$' + (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/\.00$/, '');
  const icon = { ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', no: '<path d="M12 7.5v6M12 17v.01"/>', hold: '<path d="M12 7v5.5l3.5 2"/>' };
  const SAY = {
    paid: ['ok', 'Paid. Thank you!', 'You can close this page.'],
    pending: ['hold', 'Payment pending', 'PayPal is still clearing it. You don’t need to pay again.'],
    closed: ['no', 'This code was turned off', 'You weren’t charged. Ask your detailer for a new one.'],
    expired: ['no', 'This code has expired', 'Ask your detailer for a new one.'],
    gone: ['no', 'This link doesn’t work', 'Scan the code on your detailer’s phone again.'],
    off: ['no', 'PayPal isn’t available right now', 'Ask your detailer for another way to pay.'],
    problem: ['no', 'Something went wrong', 'Check with your detailer before you pay again.']
  };
  const DONE = Object.keys(SAY);
  let state = '', loading = false, timer = 0, busy = false;
  const note = (x) => { $('payNote').textContent = x || ''; };

  function ask(body) {
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 25000);
    return fetch('/api/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ t }, body)), signal: stop.signal })
      .then((r) => r.json()).then((r) => (r.error === 'off' ? { state: 'off' } : r)).catch(() => ({ error: 'network' })).finally(() => clearTimeout(limit));
  }

  function draw(r) {
    if (r.error) return;
    state = r.state;
    if (r.amountCents + r.tipCents > 0) {
      $('payMoney').hidden = false;
      $('payTotal').textContent = usd(r.amountCents + r.tipCents);
      $('paySplit').textContent = r.amountCents ? 'For your detail' : 'Tip for your detailer';
      const tax = (r.tax && r.tax.cents) || 0, rate = tax ? (r.tax.rateBp / 100).toFixed(2) + '%' : '';
      const rows = [['Price', r.amountCents - tax], ['Sales tax, ' + rate, tax], ['Tip', r.tipCents], ['Total', r.amountCents + r.tipCents]].filter((x) => x[1]);
      $('payBill').hidden = rows.length < 3;
      $('payBill').innerHTML = rows.map((x, i) => '<div' + (i === rows.length - 1 ? ' class="sum"' : '') + '><dt>' + x[0] + '</dt><dd>' + usd(x[1]) + '</dd></div>').join('');
    }
    const open = state === 'open';
    $('payWays').hidden = !open;
    if (open) { $('payStatus').innerHTML = ''; buttons(r.clientId); return; }
    note('');
    const x = SAY[state];
    $('payStatus').innerHTML = x ? '<div class="tick ' + x[0] + '"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon[x[0]] + '</svg></div><h2>' + x[1] + '</h2><p>' + x[2] + '</p>'
      : '<p class="wait"><span class="spin"></span>Finishing your payment. Keep this page open.</p>';
  }

  /** Asks again until it's settled: quickly while money is moving, slowly while the buttons are up. */
  async function look() {
    clearTimeout(timer);
    if (busy) return;
    busy = true;
    const r = await ask({ action: 'look' });
    busy = false;
    if (r.error) note(state === 'open' ? 'No connection. This page keeps trying.' : 'Still trying to reach us. Don’t pay again yet.');
    else { if (/^(No conn|Still try)/.test($('payNote').textContent)) note(''); draw(r); }
    if (!DONE.includes(state) || state === 'pending') timer = setTimeout(look, r.error || state !== 'open' ? 3000 : state === 'pending' ? 30000 : 10000);
    return r;
  }

  /** They said yes at PayPal. The server takes the money, or says why not. */
  async function finish(data, actions) {
    clearTimeout(timer);
    note('');
    $('payWays').hidden = true;
    $('payStatus').innerHTML = '<p class="wait"><span class="spin"></span>Finishing your payment. Keep this page open.</p>';
    for (let i = 0; i < 40; i++) {
      const r = await ask({ action: 'look', approved: true });
      if (r.error) { note('No connection. Keep this page open and don’t pay again yet.'); await new Promise((ok) => setTimeout(ok, 3000)); continue; }
      note('');
      if (r.state === 'open' && !r.declined && i < 5) { await new Promise((ok) => setTimeout(ok, 1500)); continue; } // PayPal hasn't caught up with itself yet
      if (r.state === 'working') { await new Promise((ok) => setTimeout(ok, 2500)); continue; }
      draw(r);
      if (r.state === 'open') {
        note(r.declined ? 'That payment was declined and you weren’t charged. Try another way to pay.' : 'That didn’t go through and you weren’t charged. Try again.');
        timer = setTimeout(look, 10000);
        if (r.declined && actions && actions.restart && data.paymentSource !== 'venmo') return actions.restart();
      } else if (r.state === 'pending') timer = setTimeout(look, 30000);
      return;
    }
    look();
  }

  function buttons(clientId) {
    if (loading) return;
    loading = true;
    const s = document.createElement('script');
    // No cards and no Pay Later: those go through Stripe, or cost more.
    s.src = 'https://www.paypal.com/sdk/js?client-id=' + encodeURIComponent(clientId) + '&currency=USD&intent=capture&components=buttons&enable-funding=venmo&disable-funding=card,credit,paylater';
    s.onload = () => {
      note('');
      const show = (source, box) => {
        const b = window.paypal.Buttons({
          fundingSource: source,
          style: { height: 52, shape: 'rect', borderRadius: 14, label: 'pay' },
          createOrder: async () => {
            note('');
            const r = await ask({ action: 'order', source });
            if (r.id) return r.id;
            if (r.state) draw(r);
            throw new Error(r.state || r.error);
          },
          onApprove: finish,
          onCancel: () => note('You weren’t charged. Pick a way to pay when you’re ready.'),
          onError: async () => { const r = await look(); if (!r || r.error || state === 'open') note('That didn’t work. Try again, or ask your detailer for another way to pay.'); }
        });
        if (!b.isEligible()) return false;
        b.render(box);
        return true;
      };
      show('paypal', '#payPaypal');
      $('payHint').hidden = show('venmo', '#payVenmo');
    };
    s.onerror = () => { s.remove(); loading = false; note('PayPal didn’t load. Check your connection. This page keeps trying.'); };
    document.head.appendChild(s);
  }

  // Coming back from the Venmo or PayPal app, or back in signal.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state && !DONE.includes(state)) look(); });
  window.addEventListener('online', look);
  if (/^[\w-]{22}$/.test(t)) look(); else draw({ state: 'gone' });
})();
