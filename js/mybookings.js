/*
 * Your bookings (my-bookings.html; docs/CUSTOMER-SIGNIN.md). The emailed
 * link's token arrives after the # and is taken out of the address bar at
 * once. It is used only when the customer presses the button: mail scanners
 * open links too, and it works once.
 *
 * Every word from the server goes in as text, never as HTML.
 */
(function () {
  'use strict';
  var P = window.ACPricing;
  var $ = function (id) { return document.getElementById(id); };
  if (!$('mbAsk') || !P) return;
  var CALL = 'Please call or text (513) 279-2915.';
  var TROUBLE = 'Something went wrong on our end. Try again in a minute, or call or text (513) 279-2915.';

  var token = (/^#t=([A-Za-z0-9_.-]+)$/.exec(location.hash) || [])[1];
  if (token) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* it stays in the address; it works once */ } }

  function show(id, err) {
    ['mbLoading', 'mbAsk', 'mbSent', 'mbOpen', 'mbIn'].forEach(function (x) { $(x).hidden = x !== id; });
    $('mbErr').textContent = err || '';
    $('mbErr').hidden = !err;
  }
  function call(body) {
    return fetch('/api/my-bookings', body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); });
  }
  /** Runs a button's request once at a time. */
  function busy(btn, work) {
    if (btn.disabled) return;
    btn.disabled = true;
    var done = function () { btn.disabled = false; };
    work().then(done, function () { done(); $('mbErr').textContent = TROUBLE; $('mbErr').hidden = false; });
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function when(ms, past) {
    var d = new Date(ms), tz = 'America/New_York';
    var day = d.toLocaleDateString('en-US', past
      ? { timeZone: tz, month: 'long', day: 'numeric', year: 'numeric' }
      : { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' });
    if (past) return day;
    return day + ' at ' + d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })
      .replace(':00', '').replace(/\s?AM/, 'am').replace(/\s?PM/, 'pm');
  }
  /**
   * "Book same detail": the picks go to the booking form in this tab's own
   * storage (js/funnel.js startAgain), read once and deleted. Never in the
   * address: that ends up in histories and logs.
   */
  function bookSame(b, latest) {
    try {
      sessionStorage.setItem('ac-again', JSON.stringify({
        email: $('mbWho').textContent, vs: b.again.vs, gone: b.again.gone, promo: b.again.promo,
        total: b.total, on: latest ? '' : when(b.startMs, true)
      }));
    } catch (e) { /* storage blocked: the booking page, to start from scratch */ }
    location.href = '/book';
  }
  function card(b, past, latest) {
    var c = el('div', 'mb-job');
    c.appendChild(el('h3', '', when(b.startMs, past)));
    if (b.requested) c.appendChild(el('p', 'mb-req', 'Requested. It isn\u2019t confirmed until you hear from us.'));
    b.vehicles.forEach(function (v) {
      c.appendChild(el('p', 'mb-what', [v.packages.join(' + ') || 'Package to decide together', v.size && v.size.toLowerCase() + ' vehicle'].filter(Boolean).join(', ')));
      if (v.extras.length) c.appendChild(el('p', 'mb-extras', 'Extras: ' + v.extras.join('; ')));
    });
    var foot = el('div', 'mb-foot');
    foot.appendChild(el('span', 'mb-total', b.total));
    if (past) {
      var again = el('button', 'btn ' + (latest ? 'btn-primary btn-block' : 'btn-ghost'), 'Book same detail');
      again.type = 'button';
      again.addEventListener('click', function () { bookSame(b, latest); });
      foot.appendChild(again);
      if (latest) foot.className += ' mb-latest';
    }
    c.appendChild(foot);
    if (b.id && b.canChange) {
      var change = c.appendChild(el('div'));
      P.changeForm(change, { who: { id: b.id }, startMs: b.startMs, change: b.change, help: function () { location.href = 'sms:+15132792915'; } });
    }
    return c;
  }
  function draw(d) {
    $('mbWho').textContent = d.email;
    var list = $('mbList');
    list.textContent = '';
    list.appendChild(el('h2', '', 'Upcoming'));
    if (!d.upcoming.length) list.appendChild(el('p', 'mb-note', 'Nothing booked right now.'));
    d.upcoming.forEach(function (b) { list.appendChild(card(b, false)); });
    if (d.past.length) list.appendChild(el('h2', '', 'Past'));
    d.past.forEach(function (b, i) { list.appendChild(card(b, true, i === 0)); });
    show('mbIn');
  }
  function load() {
    return call().then(function (r) {
      if (r.ok) return draw(r.body);
      if (r.status === 401) return show('mbAsk');
      show('mbLoading', 'We couldn\u2019t load your bookings just now. Try again in a minute, or call or text (513) 279-2915.');
      $('mbLoading').hidden = true;
    });
  }

  $('mbMinutes').textContent = P.SIGNIN.linkMinutes;
  $('mbAsk').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('mbEmail').value.trim();
    busy(e.target.querySelector('button'), function () {
      return call({ action: 'link', email: email }).then(function (r) {
        if (r.ok) { $('mbSentTo').textContent = email; show('mbSent'); return $('mbSent').focus(); }
        show('mbAsk', r.status === 400 ? 'That email address doesn\u2019t look right.'
          : r.status === 429 ? 'That\u2019s a lot of tries for one day. ' + CALL
          : TROUBLE);
      });
    });
  });
  $('mbAgain').addEventListener('click', function () { show('mbAsk'); $('mbEmail').focus(); });
  $('mbGo').addEventListener('click', function (e) {
    busy(e.target, function () {
      return call({ action: 'open', token: token }).then(function (r) {
        if (r.ok) return load();
        // Used already, but perhaps by this same browser: then they are signed in.
        return call().then(function (mine) {
          if (mine.ok) return draw(mine.body);
          show('mbAsk', r.status === 400 ? 'That link has expired or was already used. We can send you a new one.' : TROUBLE);
        });
      });
    });
  });
  $('mbOut').addEventListener('click', function (e) {
    busy(e.target, function () {
      return call({ action: 'out' }).then(function (r) {
        if (!r.ok) throw new Error('sign out');
        $('mbList').textContent = '';
        $('mbWho').textContent = '';
        show('mbAsk');
      });
    });
  });

  if (token) show('mbOpen');
  else load().catch(function () { show('mbAsk', TROUBLE); });
})();
