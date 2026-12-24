/* The customer's page behind the detailer's code (pay.html,
   netlify/functions/crew-pay.mjs). The server owns the amount, the tip and the
   order of the ways to pay, and decides when it's paid. This shows what it
   says, sends them to Stripe's own page, and shows PayPal's own buttons. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const q = new URLSearchParams(location.search), t = q.get('t') || '';
  let from = q.get('r') || ''; // Stripe sent them back. Only ever a hint: the server is asked.
  const usd = (c) => '$' + (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',').replace(/\.00$/, '');
  const icon = { ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', no: '<path d="M12 7.5v6M12 17v.01"/>', hold: '<path d="M12 7v5.5l3.5 2"/>' };
  const SAY = {
    paid: ['ok', 'Paid. Thank you!', ''],
    pending: ['hold', 'Payment pending', 'PayPal is still clearing it. You don’t need to pay again.'],
    closed: ['no', 'This code was turned off', 'You weren’t charged. Ask your detailer for a new one.'],
    expired: ['no', 'This code has expired', 'Ask your detailer for a new one.'],
    gone: ['no', 'This link doesn’t work', 'Scan the code on your detailer’s phone again.'],
    off: ['no', 'Paying online is off right now', 'Ask your detailer for another way to pay.'],
    problem: ['no', 'Something went wrong', 'Check with your detailer before you pay again.']
  };
  const DONE = Object.keys(SAY);
  const BY = { card: 'by card', paypal: 'with PayPal', venmo: 'with Venmo' };
  let state = '', loading = false, timer = 0, busy = false, now = null, ownOpen = false, saving = null, offered = false;
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const note = (x) => { $('payNote').textContent = x || ''; };

  function ask(body) {
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 25000);
    return fetch('/api/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ t }, body)), keepalive: true, signal: stop.signal })
      .then((r) => r.json().then((x) => Object.assign(x, { _status: r.status }))).then((r) => (r.error === 'off' ? { state: 'off' } : r)).catch(() => ({ error: 'network' })).finally(() => clearTimeout(limit));
  }

  function draw(r) {
    if (!r.state) return;
    const before = state;
    state = r.state;
    now = r;
    $('payTest').hidden = !r.test;
    if (r.amountCents + r.tipCents > 0 && state !== 'paid') {
      $('payMoney').hidden = false;
      $('payTotal').textContent = usd(r.amountCents + r.tipCents);
      $('paySplit').textContent = !r.amountCents ? 'Tip for your detailer' : ((r.what || []).join(', ') || 'Your detail') + (r.ofCents ? '. Part of ' + usd(r.ofCents) + '.' : '');
      const tax = (r.tax && r.tax.cents) || 0, rate = tax ? (r.tax.rateBp / 100).toFixed(2) + '%' : '';
      const rows = [['Price', r.amountCents - tax], ['Sales tax, ' + rate, tax], ['Tip', r.tipCents], ['Total', r.amountCents + r.tipCents]].filter((x) => x[1]);
      $('payBill').hidden = rows.length < 3;
      $('payBill').innerHTML = rows.map((x, i) => '<div' + (i === rows.length - 1 ? ' class="sum"' : '') + '><dt>' + x[0] + '</dt><dd>' + usd(x[1]) + '</dd></div>').join('');
    } else $('payMoney').hidden = $('payBill').hidden = true;
    const open = state === 'open';
    $('payTip').hidden = !open;
    $('payWays').hidden = !open || r.amountCents + r.tipCents < 50;
    if (open) {
      $('payStatus').innerHTML = !r.amountCents && r.tipSet && !r.tipCents ? '<p>Nothing to pay. Thank you!</p>' : '';
      tips(r);
      $('payCard').hidden = !r.methods.includes('card');
      if (r.clientId) buttons(r.clientId);
      return;
    }
    note('');
    const x = SAY[state];
    if (state === 'paid') after(r);
    if (before === state) return;
    $('payStatus').innerHTML = x ? '<div class="tick ' + x[0] + '"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon[x[0]] + '</svg></div><h2 id="payDone" tabindex="-1">' + x[1] + '</h2><p>' + (state === 'paid' ? 'You paid ' + usd(r.amountCents + r.tipCents) + (BY[r.method] ? ' ' + BY[r.method] : '') + '.' : x[2]) + '</p>'
      : '<p class="wait"><span class="spin"></span>Finishing your payment. Keep this page open.</p>';
    if (x) { $('payDone').focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }

  // ---- the tip ---------------------------------------------------------------
  function tips(r) {
    const box = $('tipPicks');
    if (!box.children.length) {
      box.innerHTML = r.tips.map((x) => '<button type="button" data-pct="' + x.pct + '">' + (x.pct ? '<b>' + x.pct + '%</b><small></small>' : '<b>No tip</b>') + '</button>').join('') + '<button type="button" data-pct="own" aria-expanded="false" aria-controls="tipOwn"><b>Custom</b><small></small></button>';
      $('tipOwn').innerHTML = '<label for="tipBox">Your tip</label><div class="own"><span aria-hidden="true">$</span><input id="tipBox" inputmode="decimal" autocomplete="off" maxlength="7" placeholder="0" /><button type="button" class="btn side" id="tipAdd">Add</button></div>';
      box.addEventListener('click', pick);
      $('tipAdd').addEventListener('click', () => own());
      $('tipBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); own(); } });
    }
    const hit = r.tipSet && !ownOpen ? r.tips.find((x) => x.cents === r.tipCents) : null, mine = r.tipSet && !hit;
    [...box.children].forEach((b) => {
      const x = r.tips.find((y) => String(y.pct) === b.dataset.pct), s = b.querySelector('small');
      if (s) s.textContent = x ? usd(x.cents) : mine && r.tipCents ? usd(r.tipCents) : 'You choose';
      b.setAttribute('aria-pressed', x ? hit === x : Boolean(mine));
      if (!x) b.setAttribute('aria-expanded', ownOpen);
    });
    $('tipOwn').hidden = !ownOpen;
  }
  function pick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    ownOpen = b.dataset.pct === 'own';
    if (ownOpen) { tips(now); $('tipBox').focus(); return; }
    $('tipBox').value = '';
    save({ pct: Number(b.dataset.pct) });
  }
  const typed = () => (ownOpen ? $('tipBox').value.trim().replace(/^\$|,/g, '') : '');
  /** What's in the box, if it isn't on the total yet. True when there's nothing left to save. */
  async function own() {
    const v = typed();
    if (!v) return true;
    if (!/^\d{0,4}(\.\d{1,2})?$/.test(v) || !(Number(v) >= 0)) { note('Type the tip as dollars, like 20.'); return false; }
    return now.tipSet && Math.round(Number(v) * 100) === now.tipCents ? true : save({ tip: String(Number(v)) });
  }
  function save(what) {
    note('');
    $('tipPicks').setAttribute('aria-busy', 'true');
    const mine = saving = (saving || Promise.resolve()).then(() => ask(Object.assign({ action: 'tip' }, what))).then((r) => {
      if (saving === mine) { saving = null; $('tipPicks').removeAttribute('aria-busy'); }
      if (r.error) { note(r.error === 'bad_tip' ? 'That tip is over ' + usd(now.tipMax) + '. Check the amount.' : 'That tip didn’t save. Try again.'); return false; }
      draw(r);
      if (r.state === 'open' && r._status === 409) { note('A payment is already open. Finish it, or try again in a minute.'); return false; }
      return r.state === 'open';
    });
    return mine;
  }
  /** The total they saw is the total they pay: any tip still being saved goes first. */
  const ready = async () => { while (saving) await saving; return own(); };

  // ---- Stripe ----------------------------------------------------------------
  async function card() {
    const b = $('payCard');
    b.disabled = true;
    b.textContent = 'One moment';
    note('');
    let r = {};
    if (await ready()) r = await ask({ action: 'card' });
    if (r.url && /^https:\/\/checkout\.stripe\.com\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(r.url)) { clearTimeout(timer); location.assign(r.url); return; }
    b.disabled = false;
    b.textContent = CARD;
    draw(r);
    if (r.error) note('That didn’t open, and you weren’t charged. Try again, or pick another way to pay.');
  }

  // ---- once it's paid --------------------------------------------------------
  function after(r) {
    if (offered) return;
    offered = true;
    if (r.receipt && r.receipt.left > 0) {
      const box = $('payReceipt');
      box.innerHTML = '<h2 id="receiptHead">Want a receipt?</h2>' + (r.receipt.to ? '<button type="button" class="btn side" id="receiptMine">Send to ' + esc(r.receipt.to) + '</button>' : '')
        + '<form id="receiptForm" novalidate><label for="receiptTo">' + (r.receipt.to ? 'Or another email' : 'Email') + '</label><div class="own"><input id="receiptTo" type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="you@example.com" /><button class="btn side">Send</button></div></form><p class="hint" id="receiptSaid" role="status">Only used to send this receipt.</p>';
      box.hidden = false;
      const send = async (what, b) => {
        const said = $('receiptSaid');
        said.className = 'hint';
        b.disabled = true;
        said.textContent = 'Sending';
        const x = await ask(Object.assign({ action: 'receipt' }, what));
        b.disabled = false;
        if (x.ok) { box.innerHTML = '<h2 id="receiptHead">Receipt sent</h2><p class="hint" role="status">Check your email in a minute.</p>'; return; }
        said.className = 'msg';
        said.textContent = x.error === 'bad_email' ? 'Check that email address.' : x.error === 'slow_down' ? 'Wait a minute, then try again.' : 'That didn’t send. Try again.';
      };
      if ($('receiptMine')) $('receiptMine').addEventListener('click', (e) => send({ booking: true }, e.currentTarget));
      $('receiptForm').addEventListener('submit', (e) => { e.preventDefault(); send({ email: $('receiptTo').value }, e.target.querySelector('button')); });
    }
    // First thing under "Paid" (Elijah, December 24). A no gets one popup, and a second no clears it for good.
    // The same words for everyone, whatever they paid or tipped. Never a question about how it went first.
    if (r.review && /^https:\/\//.test(r.review)) {
      const box = $('payReview'), more = $('reviewAsk');
      const go = (id, on) => '<a class="btn go" id="' + id + '" target="_blank" rel="noopener noreferrer" href="' + esc(r.review) + '"' + on + '>Leave a Google review</a>';
      const clear = () => { if (more.open) more.close(); more.remove(); box.hidden = true; };
      const opened = () => { ask({ action: 'review' }); clear(); };
      box.innerHTML = '<h2 id="reviewHead">One last thing: leave us a review?</h2><p>It takes about a minute, and it helps people nearby find us.</p>' + go('reviewGo', '') + '<button type="button" class="link plain" id="reviewNo">Not now</button>';
      more.innerHTML = '<button type="button" class="x" id="askX" aria-label="Close">&times;</button><h2 id="askHead">Are you sure?</h2><p>Even one sentence helps us a lot.</p>' + go('askGo', ' autofocus') + '<button type="button" class="link plain" id="askNo">No thanks</button>';
      box.hidden = false;
      $('reviewGo').addEventListener('click', opened);
      $('askGo').addEventListener('click', opened);
      $('reviewNo').addEventListener('click', () => { if (more.showModal) more.showModal(); else clear(); });
      $('askX').addEventListener('click', clear);
      $('askNo').addEventListener('click', clear);
      more.addEventListener('click', (e) => { if (e.target === more) clear(); }); // the dark part around it
      more.addEventListener('cancel', clear); // Escape, or the phone's back button
    }
  }

  let waited = 0;
  /** Asks again until it's settled: quickly while money is moving, slowly while the buttons are up. */
  async function look() {
    clearTimeout(timer);
    if (busy || saving) { timer = setTimeout(look, 3000); return; }
    busy = true;
    const back = from === 'back', r = await ask({ action: 'look', back });
    busy = false;
    if (saving) { timer = setTimeout(look, 3000); return; } // an answer from before the new tip
    if (from && !r.error) {
      // Stripe can take a second to say so itself.
      if (from === 'ok' && r.state === 'open' && ++waited < 5) { timer = setTimeout(look, 1500); return; }
      if (r.state === 'open') note(back ? 'You weren’t charged. Pick a way to pay when you’re ready.' : 'We can’t see your payment yet. Wait a minute before you pay again.');
      from = '';
    }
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
    // No cards and no Pay Later: cards are Stripe's, and Pay Later costs more.
    s.src = 'https://www.paypal.com/sdk/js?client-id=' + encodeURIComponent(clientId) + '&currency=USD&intent=capture&components=buttons&enable-funding=venmo&disable-funding=card,credit,paylater';
    s.onload = () => {
      if (/^PayPal didn/.test($('payNote').textContent)) note('');
      const show = (source, box) => {
        const b = window.paypal.Buttons({
          fundingSource: source,
          style: { height: 52, shape: 'rect', borderRadius: 14, label: 'pay' },
          createOrder: async () => {
            note('');
            if (!(await ready())) throw new Error('tip');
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
  // The back button from Stripe can bring the page back as it was left.
  window.addEventListener('pageshow', (e) => { if (e.persisted && state === 'open') { from = 'back'; $('payCard').disabled = false; $('payCard').textContent = CARD; look(); } });
  const CARD = $('payCard').textContent;
  $('payCard').addEventListener('click', card);
  if (from) try { history.replaceState(null, '', location.pathname + '?t=' + encodeURIComponent(t)); } catch (e) { /* the address stays as it is */ }
  if (/^[\w-]{22}$/.test(t)) look(); else draw({ state: 'gone' });
})();
