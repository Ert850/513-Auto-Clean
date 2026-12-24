/* The team app after sign-in (admin.html, docs/DETAILER-APP.md): the day, the
   jobs, payments, photos, the week, and the owner's screens. The rules live on
   the server (netlify/functions/crew.mjs); this draws them.

   How it holds together:
   - Every tap that records something goes through tap(). It shows at once,
     is kept on the phone (IndexedDB), and is sent as soon as there's signal,
     with the time it was made. What's on screen is always the server's last
     answer plus the taps still waiting.
   - Screens are strings. paint() swaps one in only when it changed.
   - Buttons carry data-do="name"; ACTIONS has the function. */
window.Team = (function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const TZ = 'America/New_York';
  const DAY = 86400000;
  let me = null, host = null, tab = '', day = null, over = null, team = null, weekData = null, weekAt = '';
  let offset = 0, stale = false, loaded = {};
  let past = {}, pics = {};

  // ---- words, times and money -------------------------------------------------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const now = () => Date.now() + offset;
  const fmt = (o) => { const f = new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: TZ }, o)); return (ms) => f.format(ms).replace(/\u202f/g, ' '); };
  const clockTime = fmt({ hour: 'numeric', minute: '2-digit' });
  const longDay = fmt({ weekday: 'long', month: 'long', day: 'numeric' });
  const weekday = fmt({ weekday: 'long' });
  const shortDate = fmt({ month: 'short', day: 'numeric' });
  const isoDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
  const noon = (iso) => Date.parse(iso + 'T17:00:00Z');
  const addDays = (iso, n) => new Date(noon(iso) + n * DAY).toISOString().slice(0, 10);
  const today = () => isoDay(now());
  const dayName = (iso) => (iso === today() ? 'Today' : iso === addDays(today(), 1) ? 'Tomorrow' : weekday(noon(iso)));
  const usd = (c) => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const plain = (c) => (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
  const cents = (v) => { const m = String(v).trim().replace(/[$,\s]/g, ''); return m === '' ? 0 : /^\d{1,5}(\.\d{0,2})?$/.test(m) ? Math.round(Number(m) * 100) : null; };
  const span = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''); };
  const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'this customer';
  const phone = (p) => (p && p.length === 10 ? '(' + p.slice(0, 3) + ') ' + p.slice(3, 6) + '-' + p.slice(6) : p || '');
  const car = (v) => String(v.label || '').replace(/\s*\[[^\]]*\]/g, '').trim();
  const size = (v) => (String(v.label || '').match(/\[([^\]]+)\]/) || [])[1] || '';
  const what = (j) => (j.vehicles.length ? j.vehicles.map((v) => car(v) || 'Vehicle').join(' + ') : j.title);
  const work = (j) => (j.vehicles.length ? j.vehicles.map((v) => v.work[0]).filter(Boolean).join(' + ') : '');
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  const owner = () => me && me.role === 'owner';
  const buzz = () => { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* not allowed */ } };
  /** "2026-12-22T18:05", read as Cincinnati time. */
  const fromLocal = (s) => { const g = Date.parse(s + ':00Z'); if (!g) return NaN; const t = g + 5 * 3600000; return toLocal(t) === s ? t : g + 4 * 3600000; };
  const toLocal = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T');

  // ---- icons (24px, 2px line) ------------------------------------------------
  const PATHS = {
    phone: '<path d="M5 3h3.5l1.7 4.6-2.2 1.6a12 12 0 0 0 6.8 6.8l1.6-2.2L21 15.500V19a2 2 0 0 1-2.200 2A17 17 0 0 1 3 5.200 2 2 0 0 1 5 3z"/>',
    text: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
    go: '<path d="M20.500 3.500 3.500 10.700l7.200 2.600 2.600 7.200z"/>',
    today: '<path d="M12 7v5l3.200 2"/><circle cx="12" cy="12" r="9"/>',
    days: '<rect x="3.500" y="5" width="17" height="15.500" rx="3"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
    week: '<path d="M5 20v-6M12 20V5M19 20v-9"/>', books: '<path d="M4 4v16h16M8 15l3.500-4.500 3 2.500L20 7"/>',
    spark: '<path d="M12 3.500l1.900 5.100a2 2 0 0 0 1.200 1.200l5.100 1.900-5.100 1.900a2 2 0 0 0-1.200 1.200L12 19.900l-1.900-5.100a2 2 0 0 0-1.200-1.200l-5.100-1.900 5.100-1.900a2 2 0 0 0 1.200-1.200z"/>',
    lock: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3"/>',
    face: '<path d="M4 8.500V7a3 3 0 0 1 3-3h1.500M15.500 4H17a3 3 0 0 1 3 3v1.500M20 15.500V17a3 3 0 0 1-3 3h-1.500M8.500 20H7a3 3 0 0 1-3-3v-1.500M9 9.500v1M15 9.500v1M12 9.500v3.500h-.7M9 15.300a4.300 4.300 0 0 0 6 0"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.300 9.300a2.800 2.800 0 1 1 4 2.500c-.9.5-1.300 1-1.300 2M12 17v.01"/>',
    all: '<path d="M4 7h16M4 12h16M4 17h10"/>',
    gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    camera: '<path d="M4 8h3l1.600-2.500h6.800L17 8h3a1 1 0 0 1 1 1v9.500a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.300" r="3.600"/>',
    images: '<rect x="3" y="6.500" width="14.500" height="13.500" rx="2.500"/><path d="M7.500 3.500H18a3 3 0 0 1 3 3V16M3.500 17l4-4 5 5.500"/>',
    chev: '<path d="m9 5 7 7-7 7"/>', back: '<path d="m15 5-7 7 7 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', ok: '<path d="m5 12.500 4.700 4.700L19 7.500"/>',
    cash: '<rect x="2.500" y="6" width="19" height="12" rx="2.500"/><circle cx="12" cy="12" r="2.800"/><path d="M6 12v.01M18 12v.01"/>',
    venmo: '<rect x="3.500" y="3.500" width="17" height="17" rx="4.500"/><path d="m8.500 8.500 2.600 7.500h.4C13.500 13.500 15.300 11 15.300 8.300"/>',
    tap: '<path d="M7 9.500a5 5 0 0 1 0 5M11 7a9 9 0 0 1 0 10M15 4.500a13 13 0 0 1 0 15"/>',
    qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.500v2.500M20 14v.01M20 20h-3M14 20v-1.500M20 17.500v.01"/>',
    more: '<path d="M6 12v.01M12 12v.01M18 12v.01" stroke-width="3.200"/>',
    pause: '<path d="M8.500 5.500v13M15.500 5.500v13"/>', play: '<path d="M7.500 5v14l11-7z"/>',
    warn: '<path d="M12 4 2.800 19.500h18.400zM12 10v4.200M12 17v.01"/>',
    cloud: '<path d="M7 18.500a4.500 4.500 0 0 1-.500-9 6 6 0 0 1 11.500 1.300 3.900 3.900 0 0 1-.500 7.700zM12 11.500v3.500M12 17v.01"/>',
    note: '<path d="M4.500 19.500 5.500 15 16 4.500l3.500 3.500L9 18.500z"/>', star: '<path d="m12 3.500 2.600 5.500 6 .800-4.400 4.200 1.100 6L12 17.100 6.700 20l1.100-6L3.400 9.800l6-.800z"/>',
    out: '<path d="M14 4h-8v16h8M10 12h11M17.500 8.500 21 12l-3.500 3.500"/>', add: '<path d="M12 5v14M5 12h14"/>', gift: '<rect x="4" y="11" width="16" height="9.500" rx="1.500"/><path d="M3 7.500h18V11H3zM12 7.500v13M12 7.500C9 7.500 7.500 6.500 7.500 5S10.500 2.500 12 7.500c1.500-5 4.500-4 4.500-2.500S15 7.500 12 7.500z"/>',
    book: '<path d="M12 6.500C10 5 7 4.500 3.500 5v13.500c3.500-.5 6.500 0 8.500 1.500 2-1.500 5-2 8.500-1.500V5C17 4.500 14 5 12 6.500zM12 6.500V20"/>',
    road: '<path d="M6 20 9 4M18 20 15 4M12 5v2M12 11v2M12 17v2"/>', person: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.8-4 3.800-6 7.500-6s6.700 2 7.500 6"/>',
    find: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>'
  };
  const icon = (n, s) => '<svg viewBox="0 0 24 24" width="' + (s || 24) + '" height="' + (s || 24) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PATHS[n] + '</svg>';
  const chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PATHS.chev + '</svg>';

  // ---- talking to the server -------------------------------------------------
  const WORDS = {
    test_over: 'That test already ended.',
    change_gone: 'They changed or took back that request. Pull up the newest one.', change_moved: 'That booking was moved or changed since they asked. Say no, or fix it on the calendar.', time_taken: 'That time isn’t free any more. Say no and offer them another.',
    network: 'No connection. Try again when you have signal.', slow_down: 'Too many taps at once. Wait a few seconds.', calendar_down: 'Couldn’t read the calendar just now. Try again in a minute.',
    finish_job_first: 'Finish the job you have open first.', end_break_first: 'End your break first.', clock_in_first: 'Clock in first.', start_job_first: 'Start this job first.', job_closed: 'That job is already finished.',
    jobs_left: 'There’s still a job open today.', not_paid: 'This job isn’t paid yet.', say_why: 'Add a few words first.', bad_amount: 'Check the amount.', no_job: 'That job isn’t on the calendar any more.', not_yours: 'That job isn’t on your calendar.',
    fill_all: 'Fill in every box.', bad_photo: 'That photo couldn’t be read.', too_many_photos: 'This job already has 40 photos.', bad_times: 'Check those times. The end has to be after the start, and not in the future.',
    bad_handle: 'That username has a character it can’t have.', bad_review_link: 'Use the review link from your Google profile. It starts with https://g.page or https://search.google.com.', no_stripe: 'Card payments aren’t switched on yet.', stripe_payment: 'A card payment can only be refunded in Stripe.',
    paypal_payment: 'A PayPal or Venmo payment can only be refunded in PayPal.', no_paypal: 'PayPal isn’t switched on yet.', no_online: 'Paying on their phone isn’t switched on yet. Pick another way.', bad_tip: 'That tip is more than the job. Check the amount.', paypal_pending: 'PayPal is still clearing their payment. It shows as paid here by itself when it’s done. Don’t take it again.', code_old: 'That code ran out. Make a new one.', paypal_problem: 'PayPal has a payment here that doesn’t count yet. Ask the owner to look in PayPal before you take more.',
    busy: 'Still checking the last payment. Try again in a few seconds.',
    tax_not_ready: 'Answer every question first.', tax_pick: 'Pick where the work is done first.', tax_booked: 'This booking already has its tax.', tax_paid: 'They’ve already paid, so the price can’t change. You can say the tax was already in it.', tax_off: 'Turn on that state in Settings first.',
    bad_code: 'That doesn’t look like a gift card code.', card_not_found: 'No gift card with that code.', card_not_active: 'That card is used up, expired or cancelled.', card_too_low: 'There isn’t that much left on the card.', no_gift: 'Gift cards aren’t set up yet.',
    pick_category: 'Pick what kind of cost it was.', bad_day: 'Check the date.', bad_miles: 'Check the miles.', bad_rate: 'Check the rate and the date.', no_photo: 'That photo isn’t here any more.', wrong_tab: 'That file isn’t the “Form Responses 1” tab, or its columns have moved.',
    already_on_list: 'That address is already on the team.', not_yourself: 'You can’t do that to your own account.', too_big: 'That’s too big to send.',
    ghl_off: 'GoHighLevel isn’t switched on.', not_in_yet: 'GoHighLevel hasn’t got this one yet. Try again in a minute.', no_contact: 'GoHighLevel has nobody with that number.', test_list: 'They’re not on the test list, so nothing can go to them yet.', bad_phone: 'Type a 10 digit phone number.',
    unlock: 'This page is locked.', quick: 'Check your face first.', locked: 'Too many wrong tries. Wait 15 minutes.', start_over: 'That took too long. Start again.', wrong_code: 'That code didn’t match. Wait for the next one in the app.', wrong_text: 'That code didn’t match, or it ran out.', wrong_password: 'That’s not the password.',
    weak_password: 'Pick a longer one: at least 12 characters, without your name or “513 Auto Clean” in it.', texts_out: 'That’s enough texts for now. Wait 15 minutes.', no_phone: 'Your phone number isn’t in Netlify yet (ADMIN_PHONES).', text_off: 'Texting isn’t connected yet.', text_contact: 'Add your own phone number as a contact in GoHighLevel first.', text_failed: 'GoHighLevel couldn’t send the text.',
    face_failed: 'That face check didn’t go through. Try again.', use_phone: 'Use your phone for this, not the computer’s own sign-in or a security key.',
    claude_off: 'Claude isn’t switched on yet.', claude_key: 'Netlify’s Claude key didn’t work. Check it in the Claude Console.', claude_money: 'The Claude account is out of credit or at its limit.', claude_slow: 'Claude took too long. Try again.', claude_busy: 'Claude is busy. Try again in a minute.', claude_no: 'Claude wouldn’t answer that one. Ask it another way.', claude_failed: 'Claude’s answer didn’t come through. Try again.',
    names_off: 'The calendar didn’t answer, so customers’ names can’t be blanked out first. Try again in a minute.', no_facts: 'There isn’t enough connected yet to answer from.', need_question: 'Type a question first.', need_title: 'Say what changed first.', log_off: 'The change log sheet isn’t connected yet.', log_share: 'The site can read that sheet but not change it. Share it as Editor.',
    maybe_sent: 'It may have gone already: GoHighLevel didn’t answer. Look at their messages there before you do anything else.',
    no_offers: 'They didn’t say yes to offers by text, so this can’t go.', asked_lately: 'They got an offer from us lately. Leave it for now.', already_sent: 'That’s already done.', two_jobs: 'They have two jobs booked, and the text could name the wrong day. Call or text them yourself.', not_confirmed: 'Their booking isn’t confirmed yet.', has_job: 'They already have a job booked.', not_found: 'That one is already dealt with.'
  };
  const words = (r) => WORDS[r.error] || 'That didn’t work. Try again.';

  /** One request. A connection that hangs counts as no signal, so it can't hold up everything behind it. */
  let call = callOnce;
  function callOnce(body, url) {
    const who = me, stop = new AbortController(), t = setTimeout(() => stop.abort(), body.action === 'photo_add' || body.action === 'ask' ? 60000 : 20000);
    return fetch(url || '/api/crew', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ who: who && who.email }, body)), signal: stop.signal })
      .then((r) => r.text().then((x) => {
        let j; try { j = JSON.parse(x); } catch (e) { j = { error: 'failed', _odd: true }; }
        j._status = r.status;
        if (who === me && r.status === 401) lost();
        if (who === me && j.error === 'wrong_person') { try { localStorage.removeItem(CACHE); } catch (e) { /* private mode */ } location.reload(); } // someone else signed in here: drop the saved day first, or it reloads forever
        return j;
      })).catch(() => ({ error: 'network', _status: 0 })).finally(() => clearTimeout(t));
  }
  /** Signed out: nothing about a customer stays behind. Taps still waiting do. */
  function forget() {
    try { localStorage.removeItem(CACHE); } catch (e) { /* private mode */ }
    me = day = over = D = O = team = weekData = asking = null; past = {}; pics = {};
    loaded = {}; stale = false; books.clear(); growth.clear(); lock.shut();
    clearInterval(timer); if (sheets.length) history.go(-sheets.length); closeAll();
    gid = gq = ''; for (const x of ['app', 'foot', 'side']) { $(x).innerHTML = ''; $(x)._was = null; }
  }
  function lost() { if (!me) return; const h = host; forget(); h.signedOut(); }

  // ---- taps kept until they're sent ------------------------------------------
  const RUN = String(Date.now());
  // `queue` goes out in order. `stuck` is what the server said no to: kept and shown until someone deals with it.
  let held = false, giftCode = '';
  let lastTap = 0, queue = [], stuck = [], netDown = false, retry = 0, sentCount = 0, unsaved = false;
  const busy = { taps: false, photos: false };
  const isPhoto = (q) => q.body.action === 'photo_add';
  const idb = (() => {
    let db = null;
    const open = () => (db = db || new Promise((ok, no) => {
      const r = indexedDB.open('513-team', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('taps', { keyPath: 'key' });
      r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { db = null; }; ok(r.result); };
      r.onerror = () => no(r.error);
    }));
    const once = (mode, fn) => open().then((d) => new Promise((ok, no) => { const t = d.transaction('taps', mode); const q = fn(t.objectStore('taps')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }));
    // A phone can drop the connection while the app is in the background: open it again and try once more.
    const run = (mode, fn) => once(mode, fn).catch(() => { db = null; return once(mode, fn); }).catch(() => { db = null; return false; });
    return { put: (x) => run('readwrite', (s) => s.put(x)), del: (k) => run('readwrite', (s) => s.delete(k)), all: () => run('readonly', (s) => s.getAll()).then((x) => x || []) };
  })();

  /** Records something: on screen now, on the server as soon as it can be. */
  function tap(body) {
    const q = { key: String(now()).padStart(15, '0') + newId(), who: me.email, at: now(), tries: 0, body: Object.assign({ id: newId() }, body) };
    queue.push(q);
    idb.put(q).then((ok) => { if ((ok === false) !== unsaved) { unsaved = ok === false; draw(); } });
    buzz();
    lastTap = Date.now();
    draw();
    send();
    return q.body.id;
  }
  // The server says "already so" when an earlier try got through and its answer didn't.
  const FINE = { clock_in: 'already_in', break_start: 'on_break', break_end: 'not_on_break', clock_out: 'clock_in_first' };
  function send() { lane('taps', (q) => !isPhoto(q)); lane('photos', isPhoto); }
  const mineNow = () => queue.filter((q) => me && q.who === me.email);
  const stuckNow = () => stuck.filter((q) => me && q.who === me.email);
  async function lane(name, mine) {
    if (busy[name]) return;
    busy[name] = true;
    clearTimeout(retry);
    let sent = false;
    for (let q; me && (q = queue.find((x) => mine(x) && x.who === me.email));) {
      const r = await callOnce(Object.assign({ at: Math.round(q.at) }, q.body));
      if (!me) break;
      if (r._status === 401) break;
      // Kept, with the time it was made, until they check their face. Asked for right after a tap, never by itself.
      if (r.error === 'quick') { held = true; if (Date.now() - lastTap < 15000) lock.quick(); break; }
      // Trouble that passes: wait and try again. Only a clear no, or half an hour of failing on this one tap, sets it aside.
      const later = r._status === 0 || r._status === 429 || r._status >= 500 || r._odd || ['calendar_down', 'busy', 'slow_down', 'unconfigured'].includes(r.error);
      if (later && r._status !== 0) { q.tries++; q.first = q.first || Date.now(); }
      if (later && (r._status === 0 || q.tries < 40 || Date.now() - q.first < 1800000)) {
        netDown = r._status === 0;
        retry = setTimeout(send, r._status === 0 ? 5000 : 3000 * Math.min(8, q.tries));
        break;
      }
      netDown = false;
      sent = true;
      sentCount++;
      queue = queue.filter((x) => x !== q);
      if (r.error && FINE[q.body.action] !== r.error) { q.no = r.error; stuck.push(q); idb.put(q); toast('That didn’t go through: ' + words(r), true); }
      else { idb.del(q.key); keep(q, r); }
    }
    busy[name] = false;
    draw();
    if (sent && !queue.some(mine)) refresh();
  }
  /** Folds a tap that got through into the last answer, so nothing flickers. */
  function keep(q, r) {
    sentCount++;
    for (const d of [day, over]) if (d) {
      if (r.job) d.jobs = d.jobs.map((j) => (j.ref === r.job.ref ? Object.assign({}, r.job, { who: j.who }) : j));
      else applyTo(d, q);
    }
    if (day && r.shift !== undefined) day.shift = r.shift;
  }

  const live = (j) => j.payments.filter((p) => !p.void);
  const taxOn = (c, bp) => Math.round(c * bp / 10000); // the server's own rule (web/lib/pricing/tax.ts)
  function recount(j) {
    const m = j.money;
    m.paid = live(j).reduce((n, p) => n + p.amountCents, 0);
    m.tips = live(j).reduce((n, p) => n + p.tipCents, 0);
    m.due = j.paidOnline ? 0 : m.total === null ? null : Math.max(0, m.total - m.paid);
  }
  /** What a tap does to the day, the same way the server will. */
  function applyTo(d, q) {
    const b = q.body, s = d.shift, j = b.ref && d.jobs.find((x) => x.ref === b.ref);
    const open = s && s.jobs.find((x) => !x.end);
    const rest = s && s.breaks.find((x) => !x.end);
    const A = b.action;
    if ('finished' in d) {
      if (A === 'clock_in' && !s) d.shift = { day: isoDay(q.at), in: q.at, breaks: [], jobs: [] };
      if (A === 'break_start' && s && !rest) s.breaks.push({ start: q.at });
      if (A === 'break_end' && rest) rest.end = q.at;
      if (A === 'job_start' && s && !open) s.jobs.push({ ref: b.ref, start: q.at });
      if ((A === 'job_complete' || A === 'job_cant') && open && open.ref === b.ref) open.end = q.at;
      if (A === 'clock_out' && s) { s.out = q.at; s.minutes = minutes(s); d.finished = d.finished.concat(s); d.shift = null; }
    }
    if (!j) return;
    if (A === 'job_complete' || A === 'job_cant' || A === 'job_close') { j.status = 'closed'; j.outcome = A === 'job_cant' ? 'cant' : 'done'; }
    if (A === 'pay' && !j.payments.some((p) => p.id === b.id)) j.payments.push({ id: b.id, method: b.method, amountCents: cents(b.amount), tipCents: cents(b.tip), at: q.at, proof: 'by hand' });
    if (A === 'pay_void') j.payments.forEach((p) => { if (p.id === b.id) p.void = {}; });
    if (A === 'set_total') { const r = j.tax.next.rateBp, c = cents(b.total), t = taxOn(c, r); j.money.total = c + t; j.tax = Object.assign({}, j.tax, { kind: r ? 'app' : 'none', cents: t, rateBp: r, priceCents: c, check: j.tax.next.why }); }
    if (A === 'note') j.note = b.note;
    if (A === 'review_asked') j.asked = j.asked || 'crew';
    if (A === 'photo_add' && !j.photos.some((p) => p.id === b.id)) { j.photos.push({ id: b.id, kind: b.kind, at: q.at, waiting: true }); pics[b.id] = 'data:image/jpeg;base64,' + b.data; }
    recount(j);
  }
  const minutes = (s, t) => { const end = s.out || t || now(); return { total: Math.round((end - s.in) / 60000), breaks: Math.round(s.breaks.reduce((n, b) => n + Math.max(0, (b.end || end) - b.start), 0) / 60000) }; };

  const withTaps = (d) => {
    if (!d) return null;
    const c = JSON.parse(JSON.stringify(d));
    for (const q of queue) if (q.who === me.email) applyTo(c, q);
    return c;
  };
  let D = null, O = null; // what's drawn: the last answer plus the waiting taps
  const job = (ref) => (D && D.jobs.find((j) => j.ref === ref)) || (O && O.jobs.find((j) => j.ref === ref)) || null;

  // ---- keeping up to date ----------------------------------------------------
  const CACHE = '513-team-day';
  function remember() { try { localStorage.setItem(CACHE, JSON.stringify({ me, day, on: today() })); } catch (e) { /* full or private */ } }
  /** Who was signed in, and their jobs. Yesterday's copy already has today's jobs in it, so a morning with no signal still works. */
  function recall() {
    try {
      const x = JSON.parse(localStorage.getItem(CACHE)), on = isoDay(Date.now());
      if (!x || !x.me || !x.day || !(noon(on) - noon(x.on) < 7.5 * 86400000)) return null;
      if (x.on !== on) {
        const from = x.day.shift ? x.day.shift.day : on;
        x.day.jobs = x.day.jobs.filter((j) => j.day >= from); x.day.finished = x.day.finished.filter((s) => s.day === on);
      }
      return x;
    } catch (e) { return null; }
  }

  let asking = null;
  function refresh() {
    if (!me || asking) return asking;
    // An answer that was already on its way when a tap got through doesn't know about the tap: ask again.
    const who = me, at = sentCount;
    let old = false;
    const good = () => who === me && (at === sentCount || !(old = true));
    const jobs = [call({ action: 'day' }).then((r) => {
      if (!good()) return;
      if (r.error) { netDown = r._status === 0; if (day) stale = true; else loaded.day = r; return; }
      netDown = false;
      offset = r.now - Date.now();
      // A calendar that didn't answer: keep the jobs already on screen.
      if (!r.calendar && r.linked && day && day.jobs.length) { r.jobs = day.jobs; stale = true; } else stale = !r.calendar && r.linked;
      day = r; loaded.day = null; remember();
    })];
    if (owner()) jobs.push(call({ action: 'overview' }).then((r) => { if (!good()) return; if (!r.error) { over = r; loaded.over = null; } else if (!over) loaded.over = r; }));
    const mine = asking = Promise.all(jobs).then(() => { if (asking !== mine || who !== me) return; asking = null; draw(); if (old) refresh(); if (queue.length) send(); });
    return asking;
  }
  function loadWeek(at) {
    weekAt = at || weekAt || today();
    const want = weekAt;
    return call({ action: 'week', day: want }).then((r) => { if (want === weekAt) { weekData = r.error && weekData && weekData.start ? weekData : r; draw(); } });
  }
  const loadTeam = () => host.api({ action: 'list' }).then((r) => { if (r.people) { team = r; draw(); } });

  // ---- drawing ---------------------------------------------------------------
  function paint(node, html) {
    if (node._was === html) return false;
    node._was = html;
    const a = document.activeElement, inside = a && node.contains(a), id = inside ? a.id : '', act = inside && !id && a.dataset ? [a.dataset.do, a.dataset.v] : null, at = id && 'selectionStart' in a ? a.selectionStart : null;
    node.innerHTML = html;
    if (id && $(id)) { $(id).focus({ preventScroll: true }); if (at !== null) try { $(id).setSelectionRange(at, at); } catch (e) { /* number box */ } }
    // A screen reader keeps its place when the part it's on is drawn again.
    if (act && act[0]) { const b = [...node.querySelectorAll('[data-do="' + act[0] + '"]')].find((x) => x.dataset.v === act[1]); if (b) b.focus({ preventScroll: true }); }
    return true;
  }
  const tabBtn = (k, cls) => '<button type="button"' + (cls ? ' class="' + cls + '"' : '') + ' data-do="tab" data-v="' + k + '"' + (k === tab && !(cls && gid && k === 'guides') ? ' aria-current="page"' : '') + '>' + icon(TABS()[k].icon) + TABS()[k].name + (TABS()[k].count && TABS()[k].count() ? '<b>' + TABS()[k].count() + '</b>' : '') + '</button>';
  /** A gift card scanned with the phone's camera (js/giftadmin.js sends it here). The code leaves the address bar at once. */
  function scanned() {
    const m = /^#gift\/([A-Za-z0-9-]{12,24})$/.exec(location.hash);
    if (m) { giftCode = m[1]; history.replaceState(history.state, '', '#today'); }
  }
  const giftJobs = () => (D ? D.jobs : []).filter((j) => j.day === today() && canWork(j) && !j.paidOnline && (j.money.due || j.money.total === null));
  /** The address says where we are: #today, or #guides/full-interior. */
  function place() {
    const [h, sub] = location.hash.slice(1).split('/');
    if (Object.hasOwn(TABS(), h)) tab = h;
    gid = tab === 'guides' && h === 'guides' && sub && guide(sub) ? sub : '';
  }
  function draw() {
    if (!me) return;
    D = withTaps(day); O = withTaps(over);
    const had = gid;
    place();
    const t = TABS()[tab];
    $('app').classList.toggle('wide', !!t.wide);
    paint($('app'), notices() + t.draw());
    if (had && !gid && tab === 'guides') scrollTo(0, homeY);
    if (wide.matches) paint($('side'), drawSide());
    const low = dock() + (wide.matches ? '' : '<nav class="tabs" aria-label="Sections">' + Object.keys(TABS()).map((k) => tabBtn(k)).join('') + '</nav>');
    paint($('foot'), low); $('foot').hidden = !low;
    document.documentElement.style.setProperty('--foot', $('foot').offsetHeight + 'px');
    sheets.forEach(drawSheet);
    if (giftCode && D && !sheets.length) { const code = giftCode; giftCode = ''; setTimeout(() => (giftJobs().length === 1 ? ACTIONS.gift_job(giftJobs()[0].ref + '|' + code) : openSheet('gift', { code }))); }
    stayOn(!!document.querySelector('#sheets .on .qr'));
    tick();
    fetchPics();
  }
  function tick() {
    document.querySelectorAll('[data-since]').forEach((e) => { e.textContent = span(now() - Number(e.dataset.since) - Number(e.dataset.less || 0)); });
    document.querySelectorAll('[data-meter]').forEach((e) => { const [s, l] = e.dataset.meter.split(',').map(Number); const at = 'scaleX(' + Math.min(1, Math.max(.02, (now() - s) / l)) + ')'; if (!e.style.transform) { e.style.transition = 'none'; e.style.transform = at; void e.offsetWidth; e.style.transition = ''; } else e.style.transform = at; });
  }
  const since = (ms, less) => '<span class="num" data-since="' + ms + '" data-less="' + (less || 0) + '">' + span(now() - ms - (less || 0)) + '</span>';

  let toasting = 0;
  function toast(text, bad) {
    const t = $('toast');
    t.innerHTML = icon(bad ? 'warn' : 'ok') + '<span>' + esc(text) + '</span>';
    t.className = 'toast on' + (bad ? ' bad' : ' good');
    clearTimeout(toasting);
    toasting = setTimeout(() => { t.className = 'toast' + (bad ? ' bad' : ' good'); }, bad ? 5200 : 2600);
  }

  // ---- pieces ----------------------------------------------------------------
  const btn = (label, act, o) => { o = o || {}; return '<button type="button" class="btn ' + (o.cls || '') + '" data-do="' + act + '"' + (o.v !== undefined ? ' data-v="' + esc(o.v) + '"' : '') + (o.off ? ' disabled' : '') + '>' + (o.wait ? '<span class="spin"></span>' : o.icon ? icon(o.icon, 22) : '') + (label ? '<span>' + label + '</span>' : '') + '</button>'; };
  const link = (label, act, v, cls) => '<div class="center"><button type="button" class="link ' + (cls || '') + '" data-do="' + act + '" data-v="' + esc(v || '') + '">' + label + '</button></div>';
  const head = (small, title, right) => '<div class="top"><div><p>' + small + '</p><h1>' + title + '</h1></div>' + (right || '') + '</div>';
  const empty = (i, t, p) => '<div class="card empty' + (i === 'ok' ? ' ok' : '') + '">' + icon(i) + '<b>' + t + '</b><p>' + p + '</p></div>';
  const skeleton = () => '<div class="sk" style="height:52px;width:60%"></div><div class="sk" style="height:250px"></div><div class="sk" style="height:76px"></div>';
  const initials = (n) => esc(String(n || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase());

  function notices() {
    const wait = mineNow(), no = stuckNow();
    let h = '';
    if (held && wait.length) h += '<button class="note" data-do="quick_open">' + icon('face') + '<span><b>Tap for a quick check</b> to send ' + (wait.length === 1 ? 'what you tapped' : 'the ' + wait.length + ' things you tapped') + '. The times are saved.</span></button>';
    if (no.length) h += '<button class="note bad" data-do="stuck">' + icon('warn') + '<span><b>' + plural(no.length, 'thing') + ' didn’t go through.</b> Tap to see ' + (no.length === 1 ? 'it' : 'them') + '.</span></button>';
    if (unsaved && wait.length) h += '<div class="note bad">' + icon('warn') + '<span>This phone couldn’t save your last tap. Keep the app open until you have signal.</span></div>';
    if (netDown && !(unsaved && wait.length)) h += '<button class="note" data-do="retry">' + icon('cloud') + '<span>No signal. Keep going: ' + (wait.length ? plural(wait.length, 'thing') + ' saved on this phone will send when you’re back.' : 'what you tap is saved and sent when you’re back.') + '</span></button>';
    else if (stale) h += '<button class="note" data-do="retry">' + icon('warn') + '<span>Couldn’t read the calendar just now. Tap to try again.</span></button>';
    return h;
  }

  function dueTag(j) {
    if (j.outcome === 'cant') return '<span class="tag warn">Not finished</span>';
    if (j.outcome === 'owner') return '<span class="tag">Closed</span>';
    const m = j.money, days = j.part ? 'Day ' + j.part[0] + ' of ' + j.part[1] : '';
    if (days && j.part[0] < j.part[1]) return j.status === 'closed' ? '<span class="tag ok">Day ' + j.part[0] + ' done</span>' : '<span class="tag">' + days + '</span>';
    if (days && j.status !== 'closed') return '<span class="tag">' + days + '</span>';
    if (m.due === 0) return j.status === 'closed' ? '<span class="tag ok">Done, paid</span>' : '<span class="tag ok">Paid' + (j.paidOnline ? ' online' : '') + '</span>';
    if (j.status === 'closed') return m.due === null ? '<span class="tag ok">Done</span>' : '<span class="tag warn">Done, ' + usd(m.due) + ' not paid</span>';
    return '';
  }
  function jobRow(j, o) {
    o = o || {};
    const t = clockTime(j.startMs).split(' ');
    const on = O && O.team.some((p) => p.shift && p.shift.jobs.some((x) => x.ref === j.ref && !x.end));
    return '<li><button type="button" class="row' + (j.status === 'closed' ? ' done' : '') + '" data-do="job" data-v="' + esc(j.ref) + '"><span class="when num">' + t[0] + '<small>' + t[1] + '</small></span><div><b>' + esc(j.name) + '</b><span>' + esc(what(j)) + '</span>' +
      (o.who && j.who ? '<span class="tag">' + esc(first(j.who)) + '</span>' : '') + (on && j.status !== 'closed' ? '<span class="tag ok">Working now</span>' : '') + dueTag(j) + '</div>' +
      (j.status !== 'closed' && j.money.due ? '<span class="end num">' + usd(j.money.due) + '</span>' : '') + chev + '</button></li>';
  }
  const jobList = (l, o) => '<ul class="list">' + l.map((j) => jobRow(j, o)).join('') + '</ul>';

  const maps = (a) => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(a);
  function contact(j) {
    return '<div class="acts">' +
      (j.address ? '<a href="' + esc(maps(j.address)) + '" target="_blank" rel="noopener">' + icon('go') + 'Directions</a>' : '') +
      (j.phone ? '<a href="tel:+1' + j.phone + '">' + icon('phone') + 'Call</a><a href="sms:+1' + j.phone + '">' + icon('text') + 'Text</a>' : '') + '</div>';
  }
  function hero(j, active) {
    const s = active && D.shift.jobs.find((x) => x.ref === j.ref && !x.end);
    const plan = Math.max(1800000, j.endMs - j.startMs);
    const rest = s ? D.shift.breaks.filter((b) => (b.end || now()) > s.start).reduce((n, b) => n + (b.end || now()) - Math.max(b.start, s.start), 0) : 0;
    return '<div class="card job' + (active ? ' live' : '') + '"><p class="at"><span>' + (active ? (resting() ? 'On a break' : 'Working now') : 'Arrive about ' + clockTime(j.startMs)) + '</span><span>' + (active ? 'Booked ' + clockTime(j.startMs) : span(plan) + ' job') + '</span></p>' +
      '<h2>' + esc(j.name) + '</h2>' + (j.part ? '<p class="place"><b>Day ' + j.part[0] + ' of ' + j.part[1] + '</b></p>' : '') + (j.address ? '<p class="place">' + esc(j.address).replace(/,\s*/, '<br>') + '</p>' : '') + contact(j) +
      (s ? '<p class="clock"><b>' + (now() - s.start < 60000 ? 'Just started' : since(s.start, rest) + ' on this job') + '</b><span>Planned ' + span(plan) + '</span></p><div class="meter"><i data-meter="' + (s.start + rest) + ',' + plan + '"></i></div>' : '') + '</div>';
  }
  const cars = (j) => (j.vehicles.length ? '<div class="card">' + j.vehicles.map((v) => '<div class="car"><b>' + esc(car(v) || 'Vehicle') + '</b>' + (size(v) ? ' <span class="soft">' + esc(size(v)) + '</span>' : '') + '<ul>' + v.work.map((w) => (w[0] === '+' ? '<li class="add">' + esc(w.slice(1).trim()) : '<li>' + esc(w)) + '</li>').join('') + '</ul></div>').join('') + '</div>' : '') +
    (j.notes ? '<div class="card"><h3>From the calendar</h3><p class="pre">' + esc(j.notes) + '</p></div>' : '') +
    (j.arrival.length ? '<div class="card"><h3>When you arrive</h3><ul class="lines">' + j.arrival.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '');

  /** Price, tax, tip and total, one to a line. The last one with a third item is the total. */
  const bill = (rows) => '<dl class="bill num">' + rows.map((r) => '<div' + (r[2] ? ' class="sum"' : '') + '><dt>' + r[0] + '</dt><dd>' + (r[1] < 0 ? '−' + usd(-r[1]) : usd(r[1])) + '</dd></div>').join('') + '</dl>';
  const pct = (bp) => (bp / 100).toFixed(2) + '%';
  const taxName = (bp) => 'Sales tax, ' + pct(bp);
  const WHY_TAX = { split_zip: 'This ZIP crosses a county line, so the rate isn’t certain.', no_zip: 'There’s no ZIP in the address.', unknown_zip: 'We don’t have a rate for this ZIP yet.', outside: 'This address is outside Ohio, Kentucky and Indiana.', state_mismatch: 'The state and the ZIP don’t match.', mixed: 'Only part of this work is taxed here.', no_tax_line: 'This price has no tax on it.', price_changed: 'The price was changed after booking.' };
  const placed = (t) => (t.county ? cap(t.county) + ' County' : { OH: 'Ohio', KY: 'Kentucky', IN: 'Indiana' }[t.state] || '');

  function moneyCard(j, can) {
    const m = j.money, pays = live(j);
    const right = m.due === 0 ? '<span class="tag ok" style="margin:0!important">Paid' + (j.paidOnline ? ' online' : '') + '</span>' : '';
    let h = '<div class="list"><' + (can && m.due !== 0 ? 'button type="button" data-do="pay" data-v="' + esc(j.ref) + '"' : 'div') + ' class="row"><div><b>' + (m.due === 0 ? 'Payment' : 'To collect') + '</b><span>' + (m.total === null ? (j.paidOnline ? 'On the website' : 'No price on this booking') : m.paid && m.due ? usd(m.paid) + ' of ' + usd(m.total) + ' paid' : m.due ? 'Nothing paid yet' : 'Job total ' + usd(m.total)) + '</span></div>' +
      (m.due === 0 ? right : '<span class="end num" style="font-size:19px">' + (m.due === null ? 'Set price' : usd(m.due)) + '</span>' + (can ? chev : '')) + '</' + (can && m.due !== 0 ? 'button' : 'div') + '>';
    h += pays.map((p) => '<button type="button" class="row" data-do="payment" data-v="' + esc(j.ref + '|' + p.id) + '"><div><b>' + usd(p.amountCents + p.tipCents) + ' ' + esc(method(p.method)) + '</b><span>' + clockTime(p.at) + (p.tipCents ? ', ' + usd(p.tipCents) + ' tip' : '') + '</span></div>' + chev + '</button>').join('');
    if (j.tax.cents) h += '<div class="row">' + bill([['Price', j.tax.priceCents], [taxName(j.tax.rateBp), j.tax.cents], ['Total', m.total, 1]]) + '</div>';
    if (j.tax.check && m.total !== null) h += '<' + (owner() ? 'button type="button" data-do="tax_ask" data-v="' + esc(j.ref) + '"' : 'div') + ' class="row"><div><b>Sales tax isn’t added</b><span>' + WHY_TAX[j.tax.check] + (owner() ? '' : ' Ask the owner before you collect.') + '</span></div>' + (owner() ? chev : '') + '</' + (owner() ? 'button' : 'div') + '>';
    if (j.pendingCents) h += '<div class="row"><div><b>' + usd(j.pendingCents) + ' PayPal</b><span>Pending. Not paid until it clears, and it updates here by itself.</span></div><span class="tag warn">Pending</span></div>';
    if (can && m.due === 0) h += '<button type="button" class="row" data-do="pay" data-v="' + esc(j.ref) + '"><div><b>Add a tip</b></div>' + icon('add', 20) + '</button>';
    return h + '</div>';
  }
  const method = (k) => ({ tap: 'tap to pay', card: 'card', cash: 'cash', other: 'other', check: 'check', gift: 'gift card', phone: 'on their phone' })[k] || ((D && D.methods[k]) || k);

  function photoCard(j) {
    const ps = j.photos;
    return '<div class="card"><h3>Photos' + (ps.length ? '<span class="num">' + ps.length + '</span>' : '') + '</h3>' +
      (ps.length ? '<div class="photos">' + ps.map((p) => '<button type="button" data-do="photo" data-v="' + esc(j.ref + '|' + p.id) + '" aria-label="' + p.kind + ' photo">' + (pics[p.id] ? '<img src="' + pics[p.id] + '" alt="">' : '<span data-pic="' + esc(j.ref + '|' + p.id) + '">' + icon('camera') + '</span>') + '<em>' + p.kind[0].toUpperCase() + p.kind.slice(1) + '</em>' + (p.waiting ? '<span class="spin"></span>' : '') + '</button>').join('') + '</div>' : '') +
      '<div class="shoot">' + btn('Before', 'shoot', { v: j.ref + '|before', icon: 'camera' }) + btn('After', 'shoot', { v: j.ref + '|after', icon: 'camera' }) + '</div></div>';
  }
  function extras(j) {
    const h = past[j.ref];
    return '<div class="list"><button type="button" class="row" data-do="note" data-v="' + esc(j.ref) + '">' + icon('note', 22) + '<div><b>' + (j.note ? 'Your note' : 'Add a note for next time') + '</b>' + (j.note ? '<span>' + esc(j.note) + '</span>' : '') + '</div>' + chev + '</button>' +
      (h && h.length ? '<button type="button" class="row" data-do="past" data-v="' + esc(j.ref) + '">' + icon('today', 22) + '<div><b>' + plural(h.length, 'past visit') + '</b><span>Last ' + shortDate(noon(h[0].day)) + (h[0].by ? ', ' + esc(first(h[0].by)) : '') + '</span></div>' + chev + '</button>' : '') + '</div>';
  }
  /** The customer's earlier jobs, asked for once per job. */
  function askPast(ref) {
    if (past[ref] || !ref) return;
    past[ref] = [];
    call({ action: 'history', ref }).then((r) => { if (r.error) { delete past[ref]; return; } past[ref] = r.jobs; if (r.jobs.length) draw(); });
  }
  let picking = 0;
  function fetchPics() {
    document.querySelectorAll('[data-pic]').forEach((e) => {
      const [ref, id] = e.dataset.pic.split('|');
      if (pics[id] !== undefined || picking > 3) return;
      picking++; pics[id] = '';
      call({ action: 'photo', ref, id }).then((r) => {
        picking--;
        if (r.data) pics[id] = 'data:image/jpeg;base64,' + r.data; else if (!r._status) delete pics[id];
        if (r._status) draw();
      });
    });
  }

  // ---- today -----------------------------------------------------------------
  const openJob = () => { const o = D && D.shift && D.shift.jobs.find((x) => !x.end); return o ? job(o.ref) : null; };
  const resting = () => (D && D.shift && D.shift.breaks.find((b) => !b.end)) || null;
  const mineToday = () => D.jobs.filter((j) => j.day <= today());
  const nextJob = () => mineToday().find((j) => j.status !== 'closed') || null;
  const overnight = () => D.shift && D.shift.day < today();

  function statusPill() {
    const s = D.shift, b = resting();
    if (!s) return '';
    return b ? '<button type="button" class="pill break" data-do="clock"><i></i>Break ' + since(b.start) + '</button>' : '<button type="button" class="pill on" data-do="clock"><i></i>' + since(s.in, minutes(s).breaks * 60000) + '</button>';
  }
  function drawToday() {
    if (!D) return loaded.day ? head(longDay(now()), 'Today') + empty('cloud', 'Couldn’t load your day', words(loaded.day)) + link('Try again', 'retry') : skeleton();
    const s = D.shift, all = mineToday(), open = openJob(), next = nextJob();
    let h = head(longDay(now()), owner() ? 'My day' : 'Today', statusPill());
    if (overnight()) h += '<button type="button" class="note" data-do="overnight">' + icon('warn') + '<span>You’re still clocked in from ' + weekday(noon(s.day)) + '. Tap to fix it.</span></button>';
    if (!D.linked && !owner()) return h + empty('link', 'No calendar yet', 'Your jobs show up here once the owner connects your calendar. You can still clock in.');
    if (open) {
      askPast(open.ref);
      h += (open.gone ? '<div class="note">' + icon('warn') + '<span>This job was taken off the calendar. If it’s cancelled, tap “Can’t finish this job” below.</span></div>' : '') +
        '<div class="job">' + hero(open, true) + '</div><h2 class="sec">The work</h2>' + cars(open) + jobGuides(open, true) + '<h2 class="sec">Photos and payment</h2>' + photoCard(open) + '<div style="height:12px"></div>' + moneyCard(open, true) + '<div style="height:12px"></div>' + extras(open) +
        link('Can’t finish this job', 'cant', open.ref, 'plain');
    } else if (next) {
      askPast(next.ref);
      h += '<div class="job">' + hero(next) + '</div><div style="height:12px"></div>' + cars(next) + '<div style="height:12px"></div>' + (next.money.due !== null || next.money.total !== null ? moneyCard(next, false) : '') + jobGuides(next, false) + ((past[next.ref] || []).length ? '<div style="height:12px"></div>' + extras(next) : '');
    } else if (D.finished.length && !s) h += dayDone();
    else if (all.length) h += empty('ok', 'All jobs done', s ? 'Clock out when you’re finished for the day.' : 'Nothing left today.');
    else h += empty('days', 'No jobs today', D.jobs.length ? 'Next up: ' + esc(D.jobs[0].name) + ', ' + dayName(D.jobs[0].day) + ' at ' + clockTime(D.jobs[0].startMs) + '.' : 'Nothing booked for the next week.');
    const rest = all.filter((j) => j !== open && j !== next);
    if (rest.length) h += '<h2 class="sec">' + (open || next ? 'Also today' : 'Today’s jobs') + '</h2>' + jobList(rest);
    return h;
  }
  function dayDone() {
    const m = D.finished.reduce((n, s) => n + s.minutes.total - s.minutes.breaks, 0), js = mineToday();
    const tips = js.reduce((n, j) => n + j.money.tips, 0);
    return '<div class="card" style="text-align:center;padding:26px 18px"><div class="tick" style="margin-top:0">' + icon('ok') + '</div><p class="say">Done for today</p><p class="soft" style="margin-top:5px">Clocked out at ' + clockTime(D.finished[D.finished.length - 1].out) + '</p></div><div style="height:12px"></div><div class="stats"><div><b class="num">' + span(m * 60000) + '</b><span>Worked</span></div><div><b class="num">' + js.filter((j) => /done$/.test(j.outcome)).length + '</b><span>Jobs done</span></div><div><b class="num">' + usd(tips) + '</b><span>Tips</span></div></div>';
  }
  const told = {}; // jobs we already said "on the way" for
  /** One clear next thing, at the bottom, always. */
  function dock() {
    if (tab !== 'today' || !D) return '';
    const s = D.shift, open = openJob(), next = nextJob(), rest = resting();
    let a = '';
    if (!s) a = next || !D.jobs.length || !D.linked || !D.finished.length ? btn(D.finished.length ? 'Clock back in' : 'Clock in', 'clock_in', { cls: next && !D.finished.length ? 'go' : '', icon: 'today' }) : '';
    else if (rest) a = btn('Back to work', 'break_end', { cls: 'go', icon: 'play' });
    else if (open) a = btn('', 'break_start', { cls: 'side brk', icon: 'pause' }) + btn('Finish up', 'finish', { v: open.ref, cls: 'go' });
    else if (next) a = btn('', 'break_start', { cls: 'side brk', icon: 'pause' }) + btn('Start ' + esc(first(next.name)) + '’s job', 'job_start', { v: next.ref, cls: 'go' });
    else a = btn('Clock out', 'clock_out_ask', { cls: 'go', icon: 'out' });
    const way = !open && !rest && next && next.phone && D.texts && next.texts !== false && !told[next.ref] ? link('Text ' + esc(first(next.name)) + ' that you’re on the way', 'on_way', next.ref) : '';
    const tip = !s && next && !D.finished.length ? way + '<p class="cap">Clock in when you get to the job</p>' : s ? way : '';
    return a ? '<div class="dock">' + tip + a.replace('data-do="break_start"', 'data-do="break_start" aria-label="Start a break"') + '</div>' : '';
  }

  // ---- coming up -------------------------------------------------------------
  function drawSoon() {
    if (!D) return drawToday();
    const l = D.jobs.filter((j) => j.day > today()), days = [...new Set(l.map((j) => j.day))];
    return head('Next 7 days', 'Coming up') + (days.length ? days.map((d) => '<h2 class="sec">' + dayName(d) + '<small>' + shortDate(noon(d)) + '</small></h2>' + jobList(l.filter((j) => j.day === d))).join('') : empty('days', 'Nothing booked yet', 'New bookings show up here on their own.'));
  }

  // ---- the week --------------------------------------------------------------
  const net = (s) => s.minutes.total - s.minutes.breaks;
  function drawWeek() {
    const w = weekData, start = w && w.start;
    const nav = '<div class="weeknav"><button type="button" class="round" data-do="week" data-v="-7" aria-label="Earlier week">' + icon('back') + '</button><b>' + (start ? shortDate(noon(start)) + ' to ' + shortDate(noon(addDays(start, 6))) : 'Loading') + '</b><button type="button" class="round" data-do="week" data-v="7" aria-label="Later week"' + (start && addDays(start, 7) > today() ? ' style="visibility:hidden"' : '') + '>' + icon('chev') + '</button></div>';
    const h = head('Sunday to Saturday', owner() ? 'Week' : 'My week') + nav;
    if (!w) return h + skeleton();
    if (w.error) return h + empty('cloud', 'Couldn’t load this week', words(w)) + link('Try again', 'week', '0');
    const nowOn = D && D.shift && !owner() && D.shift.day >= start && D.shift.day <= w.end ? Object.assign({}, D.shift, { minutes: minutes(D.shift), current: true }) : null;
    const shifts = w.shifts.concat(nowOn || []), mins = shifts.reduce((n, s) => n + net(s), 0);
    const miles = Math.round(w.miles.reduce((n, m) => n + m.miles, 0) * 10) / 10;
    const paid = (w.payments || []).reduce((n, p) => n + p.amountCents, 0);
    let b = '<div class="stats' + (owner() ? ' four' : '') + '"><div><b class="num">' + span(mins * 60000) + '</b><span>Worked</span></div>' + (owner() ? '<div><b class="num">' + usd(paid) + '</b><span>Collected</span></div>' : '') + '<div><b class="num">' + usd(w.tipsCents) + '</b><span>Tips</span></div><div><b class="num">' + miles + '</b><span>Miles</span></div></div>';
    const per = [0, 1, 2, 3, 4, 5, 6].map((n) => { const d = addDays(start, n); return { d, m: shifts.filter((s) => s.day === d).reduce((k, s) => k + net(s), 0) }; }), top = Math.max(60, ...per.map((x) => x.m));
    if (mins) b += '<div class="card" style="margin-top:12px"><h3>Hours each day</h3><div class="bars" role="img" aria-label="' + per.map((x) => weekday(noon(x.d)) + ' ' + span(x.m * 60000)).join(', ') + '">' + per.map((x) => '<div class="' + (x.m ? '' : 'off') + (x.d === today() ? ' now' : '') + '"><span class="num">' + (x.m > 2 ? (Math.round(x.m / 6) / 10) : '') + '</span><i style="--h:' + Math.round(100 * x.m / top) + '%"></i><span>' + weekday(noon(x.d)).slice(0, 3) + '</span></div>').join('') + '</div></div>';
    if (owner()) b += weekOwner(w);
    else {
      b += '<h2 class="sec">Clock</h2>' + (shifts.length ? '<div class="list">' + shifts.map(shiftRow).join('') + '</div>' : empty('today', 'No hours this week', 'They add up here once you clock in.')) + link('A time looks wrong', 'report', 'time', 'plain');
      if (w.tips.length) b += '<h2 class="sec">Tips<small>' + usd(w.tipsCents) + '</small></h2><div class="list">' + w.tips.map((t) => '<div class="row"><div><b>' + esc(t.customer) + '</b><span>' + weekday(t.at) + ', ' + esc(method(t.method)) + '</span></div><span class="end num">' + usd(t.tipCents) + '</span></div>').join('') + '</div>';
    }
    b += '<h2 class="sec">Miles' + (w.miles.length ? '<small>' + miles + '</small>' : '') + '</h2><div class="list">' + w.miles.map((m) => '<div class="row"><div><b>' + esc(m.from) + ' to ' + esc(m.to) + '</b><span>' + weekday(noon(m.day)) + (owner() ? ', ' + esc(first(m.name)) : '') + ', ' + esc(m.purpose) + '</span></div><span class="end num">' + m.miles + '</span></div>').join('') + '<button type="button" class="row" data-do="miles">' + icon('road', 22) + '<div><b>Add a drive</b></div>' + icon('add', 20) + '</button></div>';
    return h + b;
  }
  function shiftRow(s) {
    const tags = (s.current ? '<span class="tag ok">On the clock now</span>' : '') + (s.edits && s.edits.length ? '<span class="tag">Fixed by the owner</span>' : '') + (s.late && s.late.length && owner() ? '<span class="tag">Sent late, no signal</span>' : '') + (s.unchecked && owner() ? '<span class="tag warn">Jobs not checked</span>' : '');
    const o = owner() && !s.current;
    return '<' + (o ? 'button type="button" data-do="fix" data-v="' + s.id + '"' : 'div') + ' class="row"><div><b>' + (owner() ? esc(s.name) : weekday(noon(s.day))) + '</b><span class="num">' + (owner() ? weekday(noon(s.day)).slice(0, 3) + ', ' : '') + clockTime(s.in) + ' to ' + (s.out ? clockTime(s.out) : 'now') + (s.minutes.breaks ? ', ' + s.minutes.breaks + 'm break' : '') + '</span>' + tags + '</div><span class="end num">' + span(net(s) * 60000) + '</span>' + (o ? chev : '') + '</' + (o ? 'button' : 'div') + '>';
  }
  function weekOwner(w) {
    const by = {};
    for (const s of w.shifts) (by[s.name] = by[s.name] || { m: 0, t: 0 }).m += net(s);
    for (const p of w.payments) if (p.tipCents) { const n = p.worked || p.by; (by[n] = by[n] || { m: 0, t: 0 }).t += p.tipCents; }
    const ways = {};
    for (const p of w.payments) ways[p.method] = (ways[p.method] || 0) + p.amountCents + p.tipCents;
    const names = Object.keys(by);
    return (names.length ? '<h2 class="sec">People</h2><div class="list">' + names.map((n) => '<div class="row"><span class="dot">' + initials(n) + '</span><div><b>' + esc(n) + '</b><span>' + usd(by[n].t) + ' in tips</span></div><span class="end num">' + span(by[n].m * 60000) + '</span></div>').join('') + '</div>' : '') +
      (w.payments.length ? '<h2 class="sec">How they paid</h2><div class="list">' + Object.keys(ways).sort((a, b) => ways[b] - ways[a]).map((k) => '<div class="row"><div><b>' + esc(cap(method(k))) + '</b></div><span class="end num">' + usd(ways[k]) + '</span></div>').join('') + '</div>' : '') +
      '<h2 class="sec">Clock</h2>' + (w.shifts.length ? '<div class="list">' + w.shifts.map(shiftRow).join('') + '</div>' : empty('today', 'No finished shifts yet', 'Each one shows up here once they clock out.')) +
      '<h2 class="sec">Spreadsheets</h2><div class="csvs">' + btn('Hours', 'csv', { v: 'hours' }) + btn('Payments', 'csv', { v: 'payments' }) + btn('Miles', 'csv', { v: 'miles' }) + '</div>';
  }
  const TAPS = { clock_in: 'Clock in', clock_out: 'Clock out', break_start: 'Start a break', break_end: 'End a break', job_start: 'Start the job', job_complete: 'Complete the job', job_cant: 'Can’t finish', pay_void: 'Undo a payment', set_total: 'Set the price', photo_add: 'A photo', note: 'A note', miles_add: 'A drive', report: 'A message to the owner' };
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  // ---- guides ----------------------------------------------------------------
  // js/guides.js, built from config/detailer-guides.json (docs/DETAILER-GUIDES.md). It loads with the page, so guides open with no signal.
  const G = window.TeamGuides || { groups: [], guides: [], packs: {}, adds: [] };
  const wide = matchMedia('(min-width: 48rem)');
  let gid = '', gq = '', homeY = 0;
  const guide = (id) => G.guides.find((g) => g.id === id && (!g.who || owner()));
  const mine = () => G.guides.filter((g) => !g.who || owner());
  const names = Object.keys(G.packs).sort((a, b) => b.length - a.length); // "full interior + steam" before "full interior"
  /** The guides for each vehicle on a job, from its own lines: the package, then its extras. */
  const guidesFor = (j) => j.vehicles.map((v, i) => {
    const ids = [];
    for (const line of v.work) {
      let l = line.toLowerCase();
      if (l[0] === '+') { const a = G.adds.find((x) => l.includes(x[0])); if (a) ids.push(a[1]); continue; }
      for (const n of names) if (l.includes(n)) { ids.push(G.packs[n]); l = l.replace(n, ''); }
    }
    return { i, car: car(v), ids: [...new Set(ids)] };
  });

  // Ticks stay on this phone: by job when there is one, else by day (or for good, for "Your first week").
  const TICKS = '513-team-ticks';
  let ticks = {};
  try { ticks = JSON.parse(localStorage.getItem(TICKS)) || {}; } catch (e) { /* private mode */ }
  const tickKey = (g, c) => [me.email, g.id, c && c.ref ? c.ref + '#' + (c.v || 0) : ''].join('|');
  function ticked(g, c) { const t = ticks[tickKey(g, c)]; return t && (g.keeps || (c && c.ref) || isoDay(t.at) === today()) ? t.on : []; }
  function saveTicks(g, c, on) {
    if (on.length) ticks[tickKey(g, c)] = { at: now(), on }; else delete ticks[tickKey(g, c)];
    for (const k of Object.keys(ticks)) if (now() - ticks[k].at > 60 * DAY) delete ticks[k];
    try { localStorage.setItem(TICKS, JSON.stringify(ticks)); } catch (e) { /* full or private */ }
  }
  const boxes = (g) => g.parts.flatMap((p) => p.s.filter((x) => !x.w && !x.q && !x.n));
  const progress = (g, c) => { const on = ticked(g, c), all = boxes(g); return { on, n: all.filter((x) => on.includes(x.i)).length, all: all.length, next: (all.find((x) => !on.includes(x.i)) || {}).i }; };
  /** Opened from the library while a job it's for is going: that job's own ticks. */
  function placeOf(g) {
    const j = openJob(); if (!j) return null;
    if (g.phase) return g.id === 'before-you-leave' ? null : { ref: j.ref, v: 0 };
    const hit = guidesFor(j).find((v) => v.ids.includes(g.id));
    return hit ? { ref: j.ref, v: hit.i } : null;
  }
  const at = (g, c) => esc([g.id, (c && c.ref) || '', (c && c.v) || 0].join('~'));
  const fromAt = (v) => { const [id, ref, i] = v.split('~'); return [guide(id), ref ? { ref, v: Number(i) } : null]; };

  function guideRow(g, c, sub) {
    const p = g.list ? progress(g, c) : null;
    return '<button type="button" class="row" data-do="guide" data-v="' + at(g, c) + '">' + icon(g.icon, 22) + '<div><b>' + g.title + '</b><span>' + (sub || (p && p.n ? (p.n === p.all ? 'All done' : p.n + ' of ' + p.all + ' done') : g.sum)) + '</span></div>' + chev + '</button>';
  }
  /** On a job: how to do this package, its extras, and the step before or after. */
  function jobGuides(j, started) {
    const per = guidesFor(j), many = per.length > 1, side = guide(started ? 'finishing' : 'arriving');
    const rows = per.flatMap((v) => v.ids.map(guide).filter(Boolean).map((g) => { const c = { ref: j.ref, v: v.i }, p = g.list && progress(g, c); return guideRow(g, c, many && !(p && p.n) ? esc(v.car || 'Vehicle ' + (v.i + 1)) : p && p.n ? '' : g.sum); }));
    if (side) rows[started ? 'push' : 'unshift'](guideRow(side, { ref: j.ref, v: 0 }));
    return rows.length ? '<h2 class="sec">How to do it</h2><div class="list">' + rows.join('') + '</div>' : '';
  }

  const bare = (h) => h.replace(/<[^>]*>/g, '');
  function search(q) {
    const ws = q.toLowerCase().split(/\s+/).filter(Boolean), has = (t) => ws.every((w) => t.toLowerCase().includes(w));
    return mine().map((g) => {
      const top = bare(g.title + ' ' + g.sum), line = g.parts.flatMap((p) => p.s.map((x) => bare(x.x))).find(has);
      const rest = g.parts.map((p) => p.t + ' ' + p.s.map((x) => bare(x.x)).join(' ')).join(' ');
      return { g, line, n: has(g.title) ? 3 : has(top) ? 2 : line ? 1 : has(top + ' ' + rest) ? .5 : 0 };
    }).filter((x) => x.n).sort((a, b) => b.n - a.n);
  }
  const box = (id) => '<label class="find"><span class="vh">Search the guides</span>' + icon('find', 20) + '<input id="' + id + '" type="search" data-find="1" enterkeyhint="search" autocomplete="off" placeholder="Search the guides" value="' + esc(gq) + '"></label>';
  const nothing = () => '<p class="hint" role="status">No guide says that yet.' + (owner() ? '' : ' Ask the owner, and it can become one.') + '</p>';
  function homeList() {
    if (gq.trim()) { const r = search(gq); return r.length ? '<div class="list">' + r.map((x) => guideRow(x.g, placeOf(x.g), x.n < 3 && x.line ? x.line : x.g.sum)).join('') + '</div>' : nothing(); }
    const j = D && (openJob() || nextJob()), on = openJob();
    const going = mine().filter((g) => { const p = g.list && progress(g, null); return p && p.n && p.n < p.all; });
    return (j ? '<h2 class="sec">For ' + esc(first(j.name)) + '’s job</h2>' + jobGuides(j, !!on).replace(/^<h2.*?<\/h2>/, '') : '') +
      (going.length ? '<h2 class="sec">Carry on</h2><div class="list">' + going.map((g) => guideRow(g, null)).join('') + '</div>' : '') +
      G.groups.map(([k, n]) => { const l = mine().filter((g) => g.group === k); return l.length ? '<h2 class="sec">' + n + '</h2><div class="list">' + l.map((g) => guideRow(g, placeOf(g))).join('') + '</div>' : ''; }).join('');
  }
  function drawGuides() {
    const g = gid && guide(gid);
    if (g) return '<div class="top gtop"><button type="button" class="round" data-do="guide_home" aria-label="All guides">' + icon('back') + '</button><div><p>' + (G.groups.find((x) => x[0] === g.group) || [])[1] + '</p><h1>' + g.title + '</h1></div></div>' + guideBody(g, placeOf(g));
    return head('513 Auto Clean', 'Guides') + '<div class="narrow">' + box('q-main') + '</div><div data-hits="main">' + homeList() + '</div>';
  }
  /** The side bar: the app's sections, then every guide. Computers and tablets only. */
  function sideList() {
    const row = (g) => '<button type="button" class="s-row" data-do="guide" data-v="' + at(g) + '"' + (tab === 'guides' && gid === g.id ? ' aria-current="page"' : '') + '>' + g.title + '</button>';
    if (gq.trim()) { const r = search(gq); return r.length ? r.map((x) => row(x.g)).join('') : nothing(); }
    return G.groups.map(([k, n]) => { const l = mine().filter((g) => g.group === k); return l.length ? '<h2>' + n + '</h2>' + l.map(row).join('') : ''; }).join('');
  }
  const drawSide = () => '<nav aria-label="Sections">' + Object.keys(TABS()).map((k) => tabBtn(k, 's-tab')).join('') + '</nav><nav aria-label="Guides">' + box('q-side') + '<div data-hits="side">' + sideList() + '</div></nav>';

  const pairPic = (slug) => '<div class="pair">' + ['before', 'after'].map((x) => '<figure><img src="images/ba-' + slug + '-' + x + '-420.webp" alt="" width="420" height="315" loading="lazy"><figcaption>' + cap(x) + '</figcaption></figure>').join('') + '</div>';
  const bar = (p) => '<div class="card prog" data-prog><p><b>' + (p.n === p.all ? 'All done' : p.n ? p.n + ' of ' + p.all + ' done' : plural(p.all, 'step')) + '</b>' + (p.n ? '<button type="button" class="link" data-do="tick_clear">Start over</button>' : '') + '</p><div class="meter"><i style="transform:scaleX(' + (p.n / p.all) + ')"></i></div></div>';
  const count = (part, on) => { const l = part.s.filter((x) => !x.w && !x.q && !x.n); return l.length ? l.filter((x) => on.includes(x.i)).length + ' of ' + l.length : ''; };
  function guideBody(g, c) {
    const p = g.list ? progress(g, c) : null, j = c && job(c.ref);
    const extra = (x) => (x.pic ? '<img class="shot" src="images/' + x.pic[0] + '" alt="' + x.pic[1] + '" loading="lazy">' : '') + (x.vid ? '<a class="link" href="' + esc(x.vid[0]) + '" target="_blank" rel="noopener">' + icon('play', 18) + x.vid[1] + '</a>' : '') + (x.url ? '<a class="link" href="' + esc(x.url[0]) + '" target="_blank" rel="noopener">' + x.url[1] + '</a>' : '') + (x.do ? '<button type="button" class="btn mini" data-do="guide_report" data-v="' + x.do[1] + '">' + esc(x.do[2]) + '</button>' : '');
    let n = 0;
    const step = (x) => {
      const e = extra(x);
      if (x.w || x.q) return '<li class="' + (x.w ? 'w' : 'q') + '">' + icon(x.w ? 'warn' : 'help', 21) + '<div><span class="vh">' + (x.w ? 'Careful: ' : 'Not known yet: ') + '</span>' + x.x + e + '</div></li>';
      if (x.n && p) return '<li class="i"><i></i><div>' + x.x + e + '</div></li>';
      if (p) return '<li class="t"><button type="button" role="checkbox" aria-checked="' + p.on.includes(x.i) + '" data-do="tick" data-v="' + x.i + '"' + (p.n && p.next === x.i ? ' class="next"' : '') + '><span class="check">' + icon('ok') + '</span><span>' + x.x + '</span></button>' + e + '</li>';
      return '<li class="n"><i>' + (++n) + '</i><div>' + x.x + e + '</div></li>';
    };
    return '<div class="guide" data-g="' + at(g, c) + '"><p class="lead">' + g.sum + '</p>' + (j ? '<p class="for">' + icon('today', 18) + 'For ' + esc(first(j.name)) + '’s ' + esc((j.vehicles[c.v] && car(j.vehicles[c.v])) || 'job') + '</p>' : '') + (p ? bar(p) : '') + (g.pair ? pairPic(g.pair) : '') +
      g.parts.map((s, i) => { n = 0; return '<h2 class="sec">' + s.t + (p ? '<small class="num" data-n="' + i + '">' + count(s, p.on) + '</small>' : '') + '</h2>' + (s.pair ? pairPic(s.pair) : '') + '<ul class="card steps">' + s.s.map(step).join('') + '</ul>'; }).join('') +
      (g.has ? '<h2 class="sec">What they booked</h2><div class="card"><ul class="lines">' + g.has.map((x) => '<li>' + x + '</li>').join('') + '</ul></div>' : '') +
      (g.see ? '<h2 class="sec">Also helpful</h2><div class="list">' + g.see.map(guide).filter(Boolean).map((x) => guideRow(x, c)).join('') + '</div>' : '') +
      (owner() ? '' : '<div class="gask">' + btn('Ask the owner about this', 'guide_ask', { v: g.id, icon: 'text' }) + '</div>') +
      '<p class="hint" style="text-align:center">Last checked ' + shortDate(noon(g.checked)) + ', ' + g.checked.slice(0, 4) + '</p></div>';
  }
  /** Back where they were: the first step not ticked yet. */
  function resume(root) { const n = root.querySelector('.guide .next'); if (n) n.scrollIntoView({ block: 'center' }); }
  /** A tick changes only what it has to, so the page doesn't jump and pictures don't blink. */
  function afterTick(root, g, c) {
    const p = progress(g, c);
    root.querySelectorAll('[role=checkbox]').forEach((b) => { b.setAttribute('aria-checked', p.on.includes(b.dataset.v)); b.classList.toggle('next', !!p.n && p.next === b.dataset.v); });
    root.querySelectorAll('[data-n]').forEach((x) => { x.textContent = count(g.parts[x.dataset.n], p.on); });
    const b = root.querySelector('[data-prog]'), t = document.createElement('div');
    t.innerHTML = bar(p); b.querySelector('p').innerHTML = t.querySelector('p').innerHTML; b.querySelector('i').style.transform = 'scaleX(' + p.n / p.all + ')';
    keepDrawn();
  }
  /** What's on screen is already right: the next draw has nothing to swap. */
  function keepDrawn() {
    if (tab === 'guides') $('app')._was = notices() + drawGuides();
    if (wide.matches) $('side')._was = drawSide();
    const s = topSheet(); if (s && s.kind === 'guide') s.node.children[1]._was = SHEETS.guide.draw(s).body;
  }
  function find(e) {
    gq = e.target.value;
    document.querySelectorAll('[data-hits]').forEach((x) => { x.innerHTML = x.dataset.hits === 'side' ? sideList() : homeList(); });
    document.querySelectorAll('[data-find]').forEach((x) => { if (x !== e.target) x.value = gq; });
    keepDrawn(); // never the box being typed in: a phone keyboard loses its place
  }

  // ---- help ------------------------------------------------------------------
  function drawHelp() {
    return head('513 Auto Clean', 'Help') + '<div class="list">' + REPORTS.map((r) => '<button type="button" class="row" data-do="report" data-v="' + r[0] + '">' + icon(r[2], 22) + '<div><b>' + r[1] + '</b></div>' + chev + '</button>').join('') + '</div><h2 class="sec">How to</h2><div class="list">' + ['something-breaks', 'someone-hurt', 'cant-finish'].map(guide).filter(Boolean).map((g) => guideRow(g)).join('') + '<button type="button" class="row" data-do="tab" data-v="guides">' + icon('book', 22) + '<div><b>All guides</b></div>' + chev + '</button></div>' + account();
  }
  const account = () => '<h2 class="sec">You</h2><div class="list"><div class="row"><span class="dot">' + initials(me.name || me.email) + '</span><div><b>' + esc(me.name || me.email) + '</b><span>' + esc(me.email) + '</span></div></div>' +
    (install ? '<button type="button" class="row" data-do="install">' + icon('add', 22) + '<div><b>Put this on your home screen</b></div>' + chev + '</button>' : '') +
    '<button type="button" class="row" data-do="sign_out">' + icon('out', 22) + '<div><b>Sign out</b></div></button></div>';
  const REPORTS = [['damage', 'Report damage', 'warn'], ['injury', 'Report an injury', 'person'], ['time', 'Fix a time', 'today'], ['other', 'Tell the owner something', 'text']];

  // ---- the owner -------------------------------------------------------------
  const where = (p) => { const o = p.shift && p.shift.jobs.find((x) => !x.end), j = o && O.jobs.find((x) => x.ref === o.ref); return !p.shift ? 'Not clocked in' : p.onBreak ? 'On a break' : j ? 'At ' + first(j.name) + '’s, ' + (car(j.vehicles[0] || {}) || 'detail') : 'Between jobs'; };
  /** What GoHighLevel is waiting on the owner for (netlify/functions/_ghl.mjs feedState). */
  const feed = () => (O && O.links.ghl.confirm ? O.links.ghl : { mode: 'off', confirm: [], quotes: [], sorry: [], cards: [] });
  function drawOver() {
    if (!O) return loaded.over ? head(longDay(now()), 'Business') + empty('cloud', 'Couldn’t load', words(loaded.over)) + link('Try again', 'retry') : skeleton();
    const t = today(), tm = addDays(t, 1), js = O.jobs.filter((j) => j.day === t), pays = O.jobs.flatMap((j) => live(j)).filter((p) => isoDay(p.at) === t);
    const got = pays.reduce((n, p) => n + p.amountCents, 0), left = js.filter((j) => j.outcome !== 'cant' && j.outcome !== 'owner' && !js.some((x) => j.root && x !== j && (x.ref === j.root || (x.root === j.root && x.day < j.day)))).reduce((n, j) => n + (j.money.due || 0), 0);
    const long = O.team.filter((p) => p.shift && now() - p.shift.in > 14 * 3600000);
    let h = head(longDay(now()), 'Business');
    const G = feed(), row = (what, id, ic, title, sub) => '<button type="button" class="row" data-do="' + what + '" data-v="' + id + '"><span class="dot warn">' + icon(ic, 22) + '</span><div><b>' + title + '</b><span>' + sub + '</span></div>' + chev + '</button>';
    if (G.confirm.length || G.quotes.length || G.sorry.length) h += '<h2 class="sec" style="margin-top:0">Customers waiting</h2><div class="list">' + G.confirm.map((c) => row('text_confirm', c.id, 'days', 'Confirm ' + esc(first(c.name)) + '’s booking', atWhen(c.atMs))).join('') + G.quotes.map((q) => row('quote', q.id, 'text', esc(first(q.name)) + ' wants a quote', ago(q.at))).join('') + G.sorry.map((x) => row('sorry', x.id, 'text', 'We missed ' + esc(first(x.name)) + '’s detail', 'Send an apology? ' + atWhen(x.atMs))).join('') + '</div><div style="height:14px"></div>';
    const asked = O.changes || [];
    const taxAsk = O.jobs.filter((j) => j.tax.check && j.money.total !== null && !j.root);
    h += (O.reports.length || long.length || asked.length || taxAsk.length ? '<h2 class="sec" style="margin-top:0">Needs you</h2><div class="list">' + taxAsk.map((j) => '<button type="button" class="row" data-do="tax_ask" data-v="' + esc(j.ref) + '"><span class="dot warn">' + icon('cash', 22) + '</span><div><b>Sales tax for ' + esc(first(j.name)) + '’s job</b><span>' + WHY_TAX[j.tax.check] + '</span></div>' + chev + '</button>').join('') + asked.map((c) => '<button type="button" class="row" data-do="see_change" data-v="' + c.id + '"><span class="dot warn">' + icon('days', 22) + '</span><div><b>' + esc(first(c.name)) + ' wants another time</b><span>' + atWhen(c.toMs) + '</span></div>' + chev + '</button>').join('') + long.map((p) => '<button type="button" class="row" data-do="fix" data-v="' + p.shift.id + '"><span class="dot warn">' + icon('today', 22) + '</span><div><b>' + esc(first(p.name)) + ' never clocked out</b><span>Clocked in ' + weekday(p.shift.in) + ' at ' + clockTime(p.shift.in) + '</span></div>' + chev + '</button>').join('') +
      O.reports.map((r) => '<button type="button" class="row" data-do="see_report" data-v="' + r.id + '"><span class="dot warn">' + icon(r.type === 'time' ? 'today' : r.type === 'other' ? 'text' : 'warn', 22) + '</span><div><b>' + esc(r.words.length > 84 ? r.words.slice(0, 82) + '…' : r.words) + '</b><span>' + esc(first(r.by)) + ', ' + ago(r.at) + '</span></div>' + chev + '</button>').join('') + '</div><div style="height:14px"></div>' : '');
    h += '<div class="stats"><div><b class="num">' + usd(got) + '</b><span>Collected today</span></div><div><b class="num">' + usd(left) + '</b><span>Still to collect</span></div></div>';
    const people = O.team.filter((p) => p.role === 'detailer' || p.shift);
    if (people.length) h += '<h2 class="sec">Team</h2><div class="list">' + people.map((p) => '<div class="row"><span class="dot ' + (p.shift ? (p.onBreak ? 'warn' : 'ok') : '') + '">' + initials(p.name) + '</span><div><b>' + esc(p.name) + '</b><span>' + esc(where(p)) + '</span></div>' + (p.shift ? '<span class="end">' + since(p.shift.in, minutes(p.shift).breaks * 60000) + '</span>' : '') + '</div>').join('') + '</div>';
    if (!O.calendar) h += '<div style="height:14px"></div><button type="button" class="note" data-do="retry">' + icon('warn') + '<span>A calendar didn’t answer, so jobs may be missing. Tap to try again.</span></button>';
    h += '<h2 class="sec">Today<small>' + plural(js.length, 'job') + '</small></h2>' + (js.length ? jobList(js, { who: true }) : empty('days', 'No jobs today', 'Enjoy it.'));
    const later = O.jobs.filter((j) => j.day > t), days = [...new Set(later.map((j) => j.day))];
    return h + days.map((d) => '<h2 class="sec">' + dayName(d) + '<small>' + (d === tm ? plural(later.filter((j) => j.day === d).length, 'job') : shortDate(noon(d))) + '</small></h2>' + jobList(later.filter((j) => j.day === d), { who: true })).join('') + (G.mode !== 'off' ? link('Text a past customer', 'winback', '', 'plain') : '');
  }
  const atWhen = (ms) => weekday(ms) + ', ' + shortDate(ms) + ' at ' + clockTime(ms);
  const ago = (ms) => { const m = (now() - ms) / 60000; return m < 2 ? 'just now' : m < 60 ? Math.round(m) + ' min ago' : isoDay(ms) === today() ? clockTime(ms) : weekday(ms) + ' ' + clockTime(ms); };

  function drawSettings() {
    const s = (O && O.settings) || {}, k = O && O.links;
    const set = (v, blank) => '<span>' + (v ? esc(v) : blank || 'Not set') + '</span>';
    const state = (x) => (!x.on ? 'Not connected' : x.error ? 'Having trouble. It keeps trying' : x.waiting ? 'Sending ' + x.waiting : x.mode === 'test' ? 'Testing. Only the people on the test list' : 'Connected');
    const takes = (on, mode) => (on ? (k.site === 'live' ? 'Connected' : 'Test mode. No real money') : !mode ? 'Not set up' : mode === 'test' ? 'Test keys only, so it’s off on the live site' : 'Live keys, so it’s off on this test site');
    return head('513 Auto Clean', 'Settings') + '<h2 class="sec" style="margin-top:0">Team</h2>' + (team ? '<div class="list">' + team.people.map((p) => '<button type="button" class="row" data-do="person" data-v="' + esc(p.email) + '"><span class="dot">' + initials(p.name || p.email) + '</span><div><b>' + esc(p.name || p.email) + '</b><span>' + (p.role === 'owner' ? 'Owner' : 'Detailer') + (p.status === 'active' ? '' : ', hasn’t signed in yet') + '</span>' + (p.role === 'detailer' && !p.detailerId ? '<span class="tag warn">Pick their calendar</span>' : '') + '</div>' + chev + '</button>').join('') + '<button type="button" class="row" data-do="add_person">' + icon('add', 22) + '<div><b>Add someone</b></div></button></div>' : '<div class="sk" style="height:120px"></div>') +
      '<h2 class="sec">Website</h2><div class="list"><button type="button" class="row" data-do="tests"><div><b>Website tests</b><span>What people tap more, and what won</span></div>' + chev + '</button></div>' +
      '<h2 class="sec">Getting paid</h2><div class="list"><button type="button" class="row" data-do="settings"><div><b>Venmo</b>' + set(s.venmo && '@' + s.venmo) + '</div>' + chev + '</button><button type="button" class="row" data-do="settings"><div><b>Zelle, Cash App, PayPal</b>' + set([s.zelle && 'Zelle', s.cashapp && 'Cash App', s.paypal && 'PayPal'].filter(Boolean).join(', ')) + '</div>' + chev + '</button><button type="button" class="row" data-do="settings"><div><b>Google review link</b>' + set(s.reviewUrl && 'Set') + '</div>' + chev + '</button><a class="row" href="gift-admin.html">' + icon('gift', 22) + '<div><b>Gift cards</b><span>Look one up, resend or cancel it</span></div>' + chev + '</a></div>' +
      (O && O.taxInfo ? '<h2 class="sec">Sales tax</h2><div class="list"><button type="button" class="row" data-do="taxes"><div><b>Tax report</b><span>Each month, by county and way to pay</span></div>' + chev + '</button>' + Object.keys(O.taxInfo.states).map((k2) => { const t = (s.tax || {})[k2]; return '<button type="button" class="row" data-do="tax_state" data-v="' + k2 + '"><div><b>' + O.taxInfo.states[k2].name + '</b><span>' + (t && t.on ? 'On in this app' : 'Off in this app') + '</span></div>' + chev + '</button>'; }).join('') + '</div>' : '') +
      (k ? '<h2 class="sec">Connections</h2><div class="list"><div class="row"><div><b>Stripe</b><span>Cards, Apple Pay, Google Pay</span><span>' + takes(k.card, k.cardMode) + '</span></div></div><div class="row"><div><b>PayPal and Venmo</b><span>' + takes(k.paypal, k.paypalMode) + '</span></div></div><div class="row"><div><b>GoHighLevel</b><span>' + state(k.ghl) + '</span></div></div><div class="row"><div><b>Google Drive photos</b><span>' + state(k.photos) + '</span></div></div></div>' : '') + account();
  }

  const DETAILER = {
    today: { name: 'Today', icon: 'today', draw: drawToday }, soon: { name: 'Coming up', icon: 'days', draw: drawSoon },
    week: { name: 'My week', icon: 'week', draw: drawWeek }, guides: { name: 'Guides', icon: 'book', draw: drawGuides }, help: { name: 'Help', icon: 'help', draw: drawHelp }
  };
  const OWNER = {
    business: { name: 'Business', icon: 'all', draw: drawOver, count: () => (O ? O.reports.length + (O.changes || []).length + feed().confirm.length + feed().quotes.length + feed().sorry.length : 0) }, today: { name: 'My day', icon: 'today', draw: drawToday },
    week: { name: 'Week', icon: 'week', draw: drawWeek }, books: { name: 'Books', icon: 'books', wide: true, draw: () => books.draw() }, growth: { name: 'Growth', icon: 'spark', wide: true, draw: () => growth.draw() }, guides: { name: 'Guides', icon: 'book', draw: drawGuides }, settings: { name: 'Settings', icon: 'gear', draw: drawSettings }
  };
  const TABS = () => (owner() ? OWNER : DETAILER);

  /** The owner's answer to a new time (change_decide). The page drops the request only once the server has it. */
  async function decide(s, yes) {
    s.wait = yes ? 'yes' : 'no'; drawSheet(s);
    const r = await call({ action: 'change_decide', id: s.id, at: s.at, yes });
    if (r.error) { s.wait = false; toast(words(r), true); if (r.error === 'change_gone') return close(1, () => refresh()); return drawSheet(s); }
    over.changes = over.changes.filter((x) => x.id !== s.id);
    close(1, () => { toast((r.state === 'approved' ? 'Moved' : 'Kept the old time') + (r.mailed ? '. They got an email.' : '. The email didn’t go, so tell them.')); refresh(); });
  }

  // ---- sheets ----------------------------------------------------------------
  // Each open sheet is one step in the browser's history, so the phone's back button closes it.
  const sheets = [];
  let after = null, closing = false;
  const topSheet = () => sheets[sheets.length - 1];
  function openSheet(kind, o) {
    const s = Object.assign({ kind }, o), from = document.activeElement;
    s.opener = from && from !== document.body ? from : null;
    s.shade = document.createElement('div'); s.shade.className = 'shade'; s.shade.dataset.do = 'close';
    s.node = document.createElement('div');
    s.node.className = 'sheet' + (SHEETS[kind].tall ? ' tall' : '');
    s.node.setAttribute('role', 'dialog'); s.node.setAttribute('aria-modal', 'true'); s.node.tabIndex = -1;
    s.node.innerHTML = '<header></header><div class="in"></div><div class="act"></div>';
    $('sheets').append(s.shade, s.node);
    sheets.push(s);
    if ($('toast').classList.contains('good')) $('toast').classList.remove('on');
    history.pushState({ sheet: sheets.length, run: RUN }, '');
    $('team').inert = true;
    sheets.slice(0, -1).forEach((x) => { x.node.inert = true; x.node.classList.add('under'); });
    drawSheet(s);
    document.body.style.overflow = 'hidden';
    s.node.getBoundingClientRect();
    s.shade.classList.add('on'); s.node.classList.add('on');
    s.node.focus({ preventScroll: true });
    fetchPics();
    return s;
  }
  function drawSheet(s) {
    const k = SHEETS[s.kind], b = k.draw(s);
    if (!b) return;
    const [bar, box, act] = s.node.children;
    paint(bar, (b.back ? '<button type="button" class="round" data-do="step_back" aria-label="Back">' + icon('back') + '</button>' : '<span></span>') + '<h2 class="t">' + b.title + '</h2><button type="button" class="round" data-do="close" aria-label="Close">' + icon('x') + '</button>');
    s.node.setAttribute('aria-label', b.title.replace(/<[^>]*>/g, ''));
    if (paint(box, b.body) && s.moved) { box.scrollTop = 0; s.moved = false; }
    paint(act, b.act || '');
    if (k.drawn) k.drawn(s);
  }
  function drop() {
    const s = sheets.pop();
    if (!s) return;
    if (SHEETS[s.kind].closed) SHEETS[s.kind].closed(s);
    s.shade.classList.remove('on'); s.node.classList.remove('on', 'drag'); s.node.style.transform = '';
    s.shade.style.pointerEvents = 'none'; s.node.inert = true;
    setTimeout(() => { s.shade.remove(); s.node.remove(); }, 460);
    if (topSheet()) { topSheet().node.inert = false; topSheet().node.classList.remove('under'); }
    else { $('team').inert = false; document.body.style.overflow = ''; }
    if (s.opener && s.opener.isConnected) s.opener.focus({ preventScroll: true });
  }
  /** Closes the top n sheets, then does the next thing. */
  function close(n, then) {
    if (closing) return;
    if (!sheets.length) { if (then) then(); return; } after = then || null; closing = true; setTimeout(() => { closing = false; }, 900); history.go(-Math.min(n || 1, sheets.length));
  }
  function closeAll() { while (sheets.length) drop(); }
  addEventListener('popstate', (e) => {
    closing = false;
    const want = (e.state && e.state.run === RUN && e.state.sheet) || 0; // a step from before a reload has no sheet
    if (want > sheets.length) { history.go(sheets.length - want); return; } // the Forward button: that sheet is gone
    while (sheets.length > want) drop();
    const f = after; after = null;
    if (f) f(); else draw();
  });
  // Pull a sheet down by its top bar to close it.
  let pull = null;
  document.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest('.sheet header'), s = topSheet();
    if (!bar || !s || e.target.closest('button') || bar.parentNode !== s.node) return;
    pull = { s, y: e.clientY, t: e.timeStamp, d: 0 };
    bar.setPointerCapture(e.pointerId);
    s.node.classList.add('drag');
  });
  document.addEventListener('pointermove', (e) => { if (pull) { pull.d = Math.max(0, e.clientY - pull.y); pull.s.node.style.transform = 'translateY(' + pull.d + 'px)'; } });
  const letGo = (e) => {
    if (!pull) return;
    const { s, d, t } = pull; pull = null;
    s.node.classList.remove('drag'); s.node.style.transform = '';
    if (d > 120 || (d > 30 && d / (e.timeStamp - t) > .6)) close(1);
  };
  document.addEventListener('pointerup', letGo);
  document.addEventListener('pointercancel', letGo);

  // ---- the sheets themselves -------------------------------------------------
  const field = (label, name, s, o) => { o = o || {}; const at = 'id="f-' + name + '" data-in="' + name + '"' + (o.max ? ' maxlength="' + o.max + '"' : '') + (o.mode ? ' inputmode="' + o.mode + '"' : '') + ' placeholder="' + esc(o.hint || '') + '" autocomplete="off"' + (o.raw ? ' autocapitalize="off" spellcheck="false"' : ''); return '<label class="f"><span>' + label + '</span>' + (o.area ? '<textarea ' + at + '>' + esc(s[name] || '') + '</textarea>' : '<input type="' + (o.type || 'text') + '" ' + at + ' value="' + esc(s[name] || '') + '">') + (o.note ? '<small>' + o.note + '</small>' : '') + '</label>'; };
  const qrSvg = (text) => { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return '<div class="qr">' + q.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: 'QR code' }) + '</div>'; };
  const canWork = (j) => owner() || (openJob() && openJob().ref === j.ref);

  const MORE = [['tap', 'Tap to pay'], ['venmo', 'Venmo'], ['zelle', 'Zelle'], ['cashapp', 'Cash App'], ['paypal', 'PayPal'], ['applecash', 'Apple Cash'], ['check', 'Check'], ['gift', 'Gift card'], ['other', 'Something else']];
  /** One code for everything Stripe and PayPal take. It turns green by itself. */
  const phoneOn = () => D.pay.card || D.pay.paypalOn;
  /** With PayPal on that code, these two are only the saved usernames. */
  const more = () => (D.pay.paypalOn ? MORE.map((w) => (w[0] === 'paypal' || w[0] === 'venmo' ? [w[0], w[1] + ' username'] : w)) : MORE);
  /** One number: what they paid. Up to what's due is the job; the rest is the tip. */
  function split(s) {
    const j = job(s.ref), due = j.money.due || 0, total = cents(s.total);
    return total === null ? null : { due, total, amount: Math.min(total, due), tip: Math.max(0, total - due) };
  }
  /** A tip is a share of the job's price before tax, to the nearest cent (half a cent goes up). */
  const tipBase = (j) => j.tax.priceCents || 0;
  const tipOf = (j, p) => Math.round(tipBase(j) * p / 100);
  /** Which tip button is down: none while they're paying less than the job. */
  function tipPick(s, j, x) {
    if (!x || !s.tipSet || x.total < x.due) return ''; // nobody picked one yet: the customer can
    if (s.custom) return 'custom';
    const hit = [0, 15, 20, 25].find((p) => tipOf(j, p) === x.tip && (!p || x.tip));
    return hit === undefined ? 'custom' : String(hit);
  }
  /** Everything in the amount on the screen, with this payment's part of the tax. */
  function payBill(j, x, s) {
    if (!x || !x.total) return '';
    const t = j.tax, rows = [], left = t.cents - live(j).reduce((n, p) => n + ((p.tax && p.tax.cents) || 0), 0);
    if (x.amount) {
      const tax = !t.cents ? 0 : x.amount >= x.due ? Math.max(0, left) : Math.min(x.amount, Math.max(0, Math.round(t.cents * (j.money.paid + x.amount) / j.money.total) - (t.cents - left)));
      rows.push([x.amount < (j.money.total || 0) ? 'Toward the price' : 'Price', x.amount - tax]);
      if (tax) rows.push([taxName(t.rateBp), tax]);
    }
    return bill(rows.concat(s.tipSet ? [['Tip', x.tip]] : [], [['Total', x.total, 1]]));
  }
  function explain(x, s) {
    if (!x) return 'Type an amount, like 255';
    if (!x.total) return 'How much did they pay?';
    if (!x.due) return 'All of it is a tip';
    if (x.total < x.due) return usd(x.due - x.total) + ' will still be due';
    return x.tip ? usd(x.amount) + ' for the job, ' + usd(x.tip) + ' tip' : s.tipSet ? 'The full job, no tip' : 'The full job';
  }
  const payUrl = (m, c) => { const p = D.pay; return m === 'venmo' && p.venmo ? 'https://venmo.com/' + encodeURIComponent(p.venmo) + '?txn=pay&amount=' + (c / 100).toFixed(2) + '&note=' + encodeURIComponent('513 Auto Clean') : m === 'cashapp' && p.cashapp ? 'https://cash.app/$' + encodeURIComponent(p.cashapp) + '/' + (c / 100).toFixed(2) : m === 'paypal' && p.paypal ? 'https://paypal.me/' + encodeURIComponent(p.paypal) + '/' + (c / 100).toFixed(2) : ''; };

  const eventOf = (j) => { const x = j.root || j.ref; return x.slice(x.indexOf(':') + 1); };
  const inGhl = (j) => feed().cards.includes(eventOf(j));
  /** The words first, then Send. Only the owner sees these (netlify/functions/_ownertexts.mjs). */
  async function textSheet(o) {
    openSheet('text', o); const s = topSheet();
    if (o.what !== 'winback') return peek(s);
  }
  async function peek(s) {
    s.wait = 'look'; s.no = ''; drawSheet(s);
    const r = await call({ action: 'owner_text', what: s.what, id: s.id, phone: s.phone });
    s.wait = ''; if (r.error) s.no = words(r); else s.got = r;
    if (topSheet() === s) drawSheet(s);
  }
  const TEXTS = {
    confirm: { title: 'Confirm this booking', send: 'Confirm it', done: 'Confirmed' },
    quote: { title: 'Quote sent', send: 'I sent the quote', done: 'Noted', hint: 'This doesn’t send the quote. If they haven’t answered in 2 days, this goes out once.' },
    second: { title: 'Offer a second vehicle', send: 'Send it', done: 'On its way', hint: '20% off, for that day. Check there’s room first.' },
    gap: { title: 'Offer the open slot', send: 'Send it', done: 'On its way', hint: '25% off. The website won’t take it off by itself, so you do.' },
    sorry: { title: 'We didn’t make it', send: 'Send it', done: 'On its way', hint: 'It offers something off the price. Only you can send it.' },
    winback: { title: 'Text a past customer', send: 'Send it', done: 'On its way' }
  };
  const SHEETS = {
    text: { draw(s) {
      const T = TEXTS[s.what], g = s.got;
      const how = g && (g.by === 'text' ? 'They get this text:' : g.by === 'email' ? 'They didn’t say yes to texts, so this goes by email, in about these words:' : 'We can’t text or email them. Call them yourself.');
      return { title: T.title, body: (T.hint ? '<p class="hint" style="margin-top:4px">' + T.hint + '</p>' : '') + (s.what === 'winback' && !g ? field('Their phone number', 'phone', s, { mode: 'tel', max: 20 }) + '<p class="hint">Only someone who said yes to offers can get this.</p>' : '') + (s.no ? '<div class="note bad">' + icon('warn') + '<span>' + s.no + '</span></div>' : '') + (g ? '<p class="hint">' + (g.name ? esc(g.name) + '. ' : '') + how + '</p>' + (g.by === 'nobody' ? '' : '<div class="card"><p class="pre">' + esc(g.text) + '</p></div>') + (s.what === 'confirm' ? '' : '<p class="hint">Outside texting hours it waits until morning.</p>') : ''),
        act: (g ? btn(T.send, 'text_send', { cls: 'go', wait: s.wait, off: s.wait || (g.by === 'nobody' && s.what !== 'confirm' && s.what !== 'quote') }) : s.what === 'winback' ? btn('See the text', 'text_look', { cls: 'go', wait: s.wait, off: s.wait || String(s.phone || '').replace(/\D/g, '').length < 10 }) : s.no ? btn('Try again', 'text_look', { cls: 'go' }) : btn('Loading', 'text_look', { wait: true, off: true })) + (s.what === 'sorry' ? btn('Don’t send it', 'sorry_close', { v: s.id, off: s.wait }) : '') };
    } },
    quote: { draw(s) {
      const q = feed().quotes.find((x) => x.id === s.id); if (!q) return null;
      return { title: 'Quote for ' + esc(first(q.name)), body: '<div class="card"><h3><span>They asked</span><span>' + ago(q.at) + '</span></h3><p class="pre">' + esc(q.asked || 'No details') + '</p></div><p class="hint">' + [q.phone && '<a href="tel:+1' + q.phone + '">' + phone(q.phone) + '</a>', q.email && '<a href="mailto:' + esc(q.email) + '">' + esc(q.email) + '</a>'].filter(Boolean).join(', ') + '</p>', act: btn('I sent the quote', 'quote_sent', { v: q.id, cls: 'go', off: s.wait }) + btn('No quote needed', 'quote_close', { v: q.id, wait: s.wait, off: s.wait }) };
    } },
    job: { tall: true, draw(s) {
      const j = job(s.ref); if (!j) return null;
      askPast(j.ref);
      const can = canWork(j) && j.status !== 'closed' || owner();
      const start = D && !D.jobs.some((x) => x.ref === j.ref) ? false : j.status !== 'closed' && j.day <= today() && D && D.shift && !openJob() && !resting();
      return { title: dayName(j.day) + ', ' + clockTime(j.startMs), body: '<div class="job">' + hero(j) + '</div>' + (dueTag(j) || j.who ? '<p style="margin:10px 4px 0">' + (j.who ? '<span class="tag">' + esc(j.who) + '</span>' : '') + dueTag(j) + '</p>' : '') + '<div style="height:12px"></div>' + cars(j) + (j.status === 'closed' ? '' : jobGuides(j, !!(openJob() && openJob().ref === j.ref))) + '<div style="height:12px"></div>' + moneyCard(j, can) + '<div style="height:12px"></div>' + photoCard(j) + '<div style="height:12px"></div>' + extras(j) +
        (owner() && j.status !== 'closed' ? (inGhl(j) ? link('Offer a second vehicle', 'offer_second', j.ref) + link('Offer the open slot', 'offer_gap', j.ref) : '') + link('Close without finishing', 'owner_close', j.ref, 'plain') : ''),
        act: owner() && j.status !== 'closed' ? (j.money.due !== 0 ? btn(j.money.due === null ? 'Set the price' : 'Collect ' + usd(j.money.due), 'pay', { v: j.ref, cls: 'go' }) + (start ? link('Start this job', 'job_start', j.ref) : '') : start ? btn('Start this job', 'job_start', { v: j.ref, cls: 'go' }) : btn('Mark complete', 'owner_done', { v: j.ref, cls: 'go' })) : start && j !== nextJob() ? btn('Start this job', 'job_start', { v: j.ref, cls: 'go' }) : '' };
    } },
    finish: { draw(s) {
      const j = job(s.ref); if (!j) return null;
      const m = j.money, more = j.part && j.part[0] < j.part[1], paid = m.due === 0 || (m.due === null && m.paid > 0), n = j.photos.filter((p) => p.kind === 'after').length;
      const row = (ok, t, sub, act) => '<button type="button" class="row" data-do="' + act + '" data-v="' + esc(j.ref + (act === 'shoot' ? '|after' : '')) + '"><span class="check' + (ok ? ' ok' : '') + '">' + icon('ok') + '</span><div><b>' + t + '</b><span>' + sub + '</span></div>' + chev + '</button>';
      return { title: 'Finish up with ' + esc(first(j.name)), body: '<div class="list">' + row(n > 0, 'After photos', n ? plural(n, 'photo') + ' taken' : 'Same spots as your before photos', 'shoot') +
        row(paid, 'Payment', paid ? (j.paidOnline && !live(j).length ? 'Paid online' : usd(m.paid) + ' paid' + (m.tips ? ', ' + usd(m.tips) + ' tip' : '')) : m.due === null ? 'This booking has no price yet' : usd(m.due) + ' to collect' + (m.paid ? ', ' + usd(m.paid) + ' paid so far' : ''), 'pay') +
        (more ? '' : row(j.asked, 'Google review', ASKED[j.asked] || 'Show them the code', 'review')) + '</div>' + (more ? '<p class="hint" style="text-align:center">Day ' + j.part[0] + ' of ' + j.part[1] + '. They can pay on the last day.</p>' : paid ? '' : link('They’re not paying today', 'unpaid', j.ref, 'plain')),
        act: more ? btn('Done for day ' + j.part[0], 'complete', { v: j.ref, cls: 'go', icon: 'ok' }) : paid ? btn('This customer is complete', 'complete', { v: j.ref, cls: 'go', icon: 'ok' }) : btn(m.due === null ? 'Set the price' : 'Collect ' + usd(m.due), 'pay', { v: j.ref, cls: 'go' }) };
    } },
    pay: { draw(s) {
      const j = job(s.ref); if (!j) return null;
      const m = j.money;
      if (s.done) {
        const x = s.done;
        return { title: 'Paid', body: '<div class="tick">' + icon('ok') + '</div><div class="big"><strong class="num">' + usd(x.total) + '</strong><p>' + (x.tip && x.amount ? usd(x.amount) + ' for the job, ' + usd(x.tip) + ' tip' : x.tip ? 'Tip' : esc(cap(method(x.method || s.way)))) + '</p></div>' + (m.due || s.keepTip ? '<p class="say" style="margin-top:14px">' + usd(m.due + (s.keepTip || 0)) + ' still to collect' + (s.keepTip ? (m.due ? ', with the tip' : ' for the tip') : '') + '</p>' : ''), act: m.due || s.keepTip ? btn(m.due ? 'Collect the rest' : 'Collect the tip', 'pay_more', { cls: 'go' }) : btn('Done', 'close', { cls: 'go' }) + (s.way === 'card' || s.way === 'phone' ? '' : '<div class="center" style="margin:0"><button type="button" class="link plain" data-do="pay_undo">Undo</button></div>') };
      }
      if (m.total === null && !j.paidOnline) return { title: 'Set the price', body: '<div class="big"><label>$<input id="f-price" class="num" data-in="price" inputmode="decimal" autocomplete="off" aria-label="Job price" value="' + esc(s.price || '') + '" placeholder="0"></label><p id="split">' + priceNote(j, s) + '</p></div>', act: btn('Continue', 'price', { cls: 'go', off: !cents(s.price || '') }) };
      if (s.total === undefined) s.total = m.due ? plain(m.due) : '';
      const x = split(s), due = m.due || 0;
      const amount = '<div class="big"><label>$<input id="f-total" class="num" data-in="total" inputmode="decimal" autocomplete="off" aria-label="Amount they paid" value="' + esc(s.total) + '" placeholder="0">' + icon('note', 20) + '</label><p id="split">' + explain(x, s) + '</p></div>';
      if (!s.way) {
        const pick = tipPick(s, j, x), base = tipBase(j), tips = base ? [0, 15, 20, 25] : [0], on = phoneOn();
        return { title: due ? 'Collect from ' + esc(first(j.name)) : 'Tip from ' + esc(first(j.name)), body: amount + (j.pendingCents ? '<p class="hint" style="text-align:center;margin-bottom:12px">' + usd(j.pendingCents) + ' from PayPal is still pending. Taking more now could charge them twice.</p>' : '') + '<h3 class="tiph">Tip<small>' + (on ? 'They can ' + (s.tipSet ? 'change' : 'pick') + ' it on their phone' : base ? 'Of the ' + usd(base) + (j.tax.cents ? ' price, before tax' : ' price') : '') + '</small></h3><div class="chips tips" role="group" aria-label="Tip">' + tips.map((t) => '<button type="button" class="num" data-do="tip" data-v="' + t + '" aria-pressed="' + (pick === String(t)) + '">' + (t ? t + '%<small>' + usd(tipOf(j, t)) + '</small>' : 'No tip') + '</button>').join('') + '<button type="button" data-do="tip" data-v="custom" aria-pressed="' + (pick === 'custom') + '">Custom</button></div>' +
          '<div id="tipbox"' + (s.custom ? '' : ' hidden') + '>' + field('Tip in dollars', 'tipc', s, { mode: 'decimal', hint: '0' }) + '</div><div id="bill">' + payBill(j, x, s) + '</div>' + (j.tax.check ? '<p class="hint" style="margin-bottom:14px">Sales tax isn’t added. ' + WHY_TAX[j.tax.check] + (owner() ? '' : ' Ask the owner before you collect.') + '</p>' : '') + (s.more || !on ? '<div class="ways" style="margin-top:14px">' + more().filter((w) => due || w[0] !== 'gift').map((w) => '<button type="button" class="sm" style="min-height:58px" data-do="way" data-v="' + w[0] + '">' + w[1] + '</button>').join('') + '</div>' : link('Other ways to pay', 'more_ways', '', 'plain')),
          act: '<div class="paytwo">' + (on ? btn('Customer pays on their phone', 'way', { v: 'phone', cls: 'go', icon: 'qr' }) + btn('Cash', 'way', { v: 'cash', cls: 'side', icon: 'cash' }) : btn('Cash', 'way', { v: 'cash', cls: 'go', icon: 'cash' })) + '</div>' };
      }
      return payWay(s, j, x);
    }, closed(s) { clearTimeout(s.poll); dropCode(s); }, drawn(s) { const i = s.node.querySelector('.big input'); if (i) fit(i); } },
    gift: { draw(s) {
      const list = giftJobs();
      return { title: 'Gift card', body: (list.length ? '<p class="hint" style="margin:0 4px 10px">Which job is it for?</p><div class="list">' + list.map((j) => '<button type="button" class="row" data-do="gift_job" data-v="' + esc(j.ref + '|' + s.code) + '"><div><b>' + esc(j.name) + '</b><span>' + (j.money.due ? usd(j.money.due) + ' to collect' : 'No price yet') + '</span></div>' + chev + '</button>').join('') + '</div>' : empty('gift', 'No job to use it on yet', owner() ? 'Everything on today’s list is paid.' : 'Start the job first, then scan the card again.')) +
        (owner() ? '<p style="text-align:center;margin-top:14px"><a href="/gift-admin?tools#c=' + esc(encodeURIComponent(s.code)) + '">Look it up instead</a></p>' : '') };
    } },
    payment: { draw(s) {
      const j = job(s.ref), p = j && j.payments.find((x) => x.id === s.id); if (!p) return null;
      const can = canWork(j) && p.proof !== 'stripe' && p.proof !== 'paypal' && !p.void;
      return { title: p.void ? 'Payment undone' : 'Payment', body: '<div class="big"><strong class="num">' + usd(p.amountCents + p.tipCents) + '</strong><p>' + esc(cap(method(p.method))) + ', ' + clockTime(p.at) + (p.by ? ', ' + esc(first(p.by)) : '') + '</p></div><div class="list" style="margin-top:12px"><div class="row"><div><b>Job</b></div><span class="end num">' + usd(p.amountCents - ((p.tax && p.tax.cents) || 0)) + '</span></div>' + (p.tax && p.tax.cents ? '<div class="row"><div><b>' + taxName(p.tax.rateBp) + '</b></div><span class="end num">' + usd(p.tax.cents) + '</span></div>' : '') + '<div class="row"><div><b>Tip</b></div><span class="end num">' + usd(p.tipCents) + '</span></div></div><p class="hint">' + (p.proof === 'stripe' ? 'Stripe confirmed this one. Refunds happen in Stripe.' : p.proof === 'paypal' ? 'PayPal confirmed this one. Refunds happen in PayPal.' : 'Recorded by hand.') + '</p>', act: can ? btn('Undo this payment', 'void') : '' };
    } },
    review: { draw(s) {
      const u = D && D.pay && D.reviewUrl, j = job(s.ref);
      if (j && (j.asked === 'page' || j.asked === 'before')) return { title: 'Google review', body: empty('star', ASKED[j.asked], j.asked === 'page' ? 'The question came up after they paid. No need to ask again.' : 'We ask each customer once in six months at most.'), act: btn('Done', 'close', { cls: 'go' }) };
      return { title: 'Google review', body: u ? '<p class="say" style="margin-top:10px">Would you mind leaving an honest Google review? It really helps a student business.</p>' + qrSvg(u) + '<p class="hint" style="text-align:center">Have them scan it with their camera.</p>' : empty('star', 'No review link yet', owner() ? 'Add your Google review link in Settings.' : 'The owner needs to add the Google review link.'), act: btn('Done', 'close', { cls: 'go' }) };
    } },
    note: { draw: (s) => ({ title: 'Note for next time', body: field('What should we know about this car or customer?', 'note', s, { area: true, max: 1000, hint: 'Hidden third row, dog in the yard, prefers texts' }) + '<p class="hint">Whoever does their next detail will see this.</p>', act: btn('Save', 'note_save', { cls: 'go' }) }) },
    past: { draw(s) { return { title: 'Past visits', body: '<div>' + (past[s.ref] || []).map((v) => '<div class="card"><h3><span>' + shortDate(noon(v.day)) + ', ' + v.day.slice(0, 4) + '</span><span>' + esc(v.by) + '</span></h3>' + v.vehicles.map((c) => '<p><b style="font-weight:650">' + esc(car(c) || 'Vehicle') + '</b><br><span class="soft">' + esc(c.work.join(', ')) + '</span></p>').join('') + (v.vehicles.length ? '' : '<p>' + esc(v.title) + '</p>') + (v.note ? '<p class="pre" style="margin-top:8px">' + esc(v.note) + '</p>' : '') + '</div>').join('') + '</div>' }; } },
    why: { draw: (s) => ({ title: s.title, body: (s.lead ? '<p class="hint" style="margin:4px 4px 0">' + s.lead + '</p>' : '') + (s.quick ? '<div class="ways" style="margin-top:14px">' + s.quick.map((q) => '<button type="button" class="sm" style="min-height:52px;font-size:16px" data-do="quick" data-v="' + esc(q) + '"' + (s.pick === q ? ' aria-pressed="true"' : '') + '>' + esc(q) + '</button>').join('') + '</div>' : '') + field(s.label || 'What happened?', 'words', s, { area: true, max: 500 }) + (s.says ? '<p class="hint">' + (s.says[s.pick] || s.says.other) + '</p>' : ''), act: btn(s.button, 'why_send', { cls: 'go', off: !String(s.words || '').trim() }) }) },
    report: { draw(s) {
      const open = openJob() || (D && D.jobs.find((j) => j.ref === s.ref));
      const t = REPORTS.find((r) => r[0] === s.type);
      const ask = { damage: 'What’s damaged, and was it there before you started?', injury: 'Who’s hurt, and what happened?', time: 'Which day, and what were the real times?', other: 'What should the owner know?' }[s.type];
      return { title: s.about ? 'Ask the owner' : t[1], body: (s.about ? '<p class="hint" style="margin-top:4px">About ' + s.about + '</p>' : '') + (s.type === 'injury' ? '<div class="note bad">' + icon('warn') + '<span>If it’s serious, call 911 first.</span></div>' : '') + (s.type === 'damage' && open ? '<div class="shoot" style="grid-template-columns:1fr">' + btn('Take a damage photo', 'shoot', { v: open.ref + '|damage', icon: 'camera' }) + '</div>' : '') + field(s.about ? 'What’s your question?' : ask, 'words', s, { area: true, max: 1400 }) + '<p class="hint">' + (open && s.type !== 'time' ? 'Goes to the owner with ' + esc(first(open.name)) + '’s job attached.' : 'Goes straight to the owner.') + '</p>', act: btn('Send to the owner', 'report_send', { cls: 'go', off: !String(s.words || '').trim() }) };
    } },
    guide: { tall: true, draw(s) { const g = guide(s.id); return g ? { title: g.title, body: guideBody(g, s.c) } : null; } },
    clock: { draw() {
      const s = D && D.shift; if (!s) return { title: 'Your clock', body: '' };
      const m = minutes(s);
      return { title: 'Your clock', body: '<div class="big"><strong class="num">' + since(s.in, m.breaks * 60000) + '</strong><p>Clocked in at ' + clockTime(s.in) + '</p></div><div class="list" style="margin-top:14px">' + s.jobs.map((x) => { const j = job(x.ref); return '<div class="row"><div><b>' + esc(j ? j.name : 'Job') + '</b><span class="num">' + clockTime(x.start) + ' to ' + (x.end ? clockTime(x.end) : 'now') + '</span></div><span class="end num">' + span((x.end || now()) - x.start) + '</span></div>'; }).join('') + s.breaks.map((b) => '<div class="row"><div><b>Break</b><span class="num">' + clockTime(b.start) + ' to ' + (b.end ? clockTime(b.end) : 'now') + '</span></div><span class="end num">' + span((b.end || now()) - b.start) + '</span></div>').join('') + '</div>' + link('A time looks wrong', 'report', 'time', 'plain') };
    } },
    out: { draw(s) {
      const x = D && D.shift; if (!x) return null;
      const m = minutes(x), js = mineToday(), tips = js.reduce((n, j) => n + j.money.tips, 0);
      return { title: 'Clock out?', body: '<div class="stats" style="margin-top:6px"><div><b class="num">' + span((m.total - m.breaks) * 60000) + '</b><span>Worked</span></div><div><b class="num">' + x.jobs.length + '</b><span>' + (x.jobs.length === 1 ? 'Job' : 'Jobs') + '</span></div><div><b class="num">' + usd(tips) + '</b><span>Tips</span></div></div><p class="hint">In at ' + clockTime(x.in) + (m.breaks ? ', with ' + m.breaks + ' minutes of breaks' : '') + '.</p>', act: btn('Clock out', 'clock_out', { cls: 'go' }) };
    } },
    overnight: { draw(s) {
      const x = D && D.shift; if (!x) return null;
      const left = D.jobs.filter((j) => j.day <= x.day && j.status !== 'closed');
      return { title: 'Still clocked in', body: '<p class="hint" style="margin-top:4px">You clocked in ' + weekday(noon(x.day)) + ' at ' + clockTime(x.in) + ' and didn’t clock out. ' + (left.length ? 'Finish or close ' + esc(first(left[0].name)) + '’s job first, then come back here.' : 'When did you really stop?') + '</p>' + (left.length ? '' : field('The time you stopped', 'stop', s, { type: 'time' })) + '<p class="hint">The owner gets this and fixes the time.</p>', act: btn('Clock out and tell the owner', 'overnight_send', { cls: 'go', off: !!left.length || !s.stop }) };
    } },
    miles: { draw: (s) => ({ title: 'Add a drive', body: '<p class="hint" style="margin-top:4px">Drives for work, like job to job or a supply run. Home to your first job and back doesn’t count.</p>' + field('From', 'from', s, { max: 160, hint: 'Address or place' }) + field('To', 'to', s, { max: 160, hint: 'Address or place' }) + field('What for', 'purpose', s, { max: 200, hint: 'Next job, supplies' }) + '<div class="f2">' + field('Miles', 'miles', s, { mode: 'decimal', hint: '12.4' }) + field('Day', 'day', s, { type: 'date' }) + '</div>', act: btn('Save', 'miles_save', { cls: 'go', off: !(s.from && s.to && s.purpose && Number(s.miles) > 0) }) }) },
    change: { draw(s) {
      const c = O && (O.changes || []).find((x) => x.id === s.id); if (!c) return null;
      return { title: 'New time for ' + esc(first(c.name)), body: '<div class="card"><h3><span>Wants</span></h3><p>' + atWhen(c.toMs) + '</p><h3 style="margin-top:12px"><span>Booked now</span></h3><p>' + atWhen(c.fromMs) + '</p>' + (c.note ? '<h3 style="margin-top:12px"><span>Their note</span></h3><p class="pre">' + esc(c.note) + '</p>' : '') + '</div><p class="hint">' + (c.who ? 'It stays with ' + esc(first(c.who)) + '. ' : '') + 'Yes moves it on the calendar and emails them. Only the time moves: the price and anything in the note are yours to change.</p>', act: btn('Yes, move it', 'change_yes', { cls: 'go', wait: s.wait === 'yes', off: s.wait }) + btn('No, keep the old time', 'change_no', { wait: s.wait === 'no', off: s.wait }) };
    } },
    see: { draw(s) {
      const r = O && O.reports.find((x) => x.id === s.id); if (!r) return null;
      return { title: { damage: 'Damage', injury: 'Injury', time: 'Time correction', other: 'Message' }[r.type], body: '<div class="card"><h3><span>' + esc(r.by) + '</span><span>' + ago(r.at) + '</span></h3><p class="pre">' + esc(r.words) + '</p></div>' + (r.ref && job(r.ref) ? '<div style="height:12px"></div>' + jobList([job(r.ref)]) : r.job ? '<p class="hint">' + esc(r.job) + '</p>' : '') + (r.type === 'time' ? '<p class="hint">Fix the times in Week, then mark this done.</p>' : ''), act: btn('Mark done', 'report_done', { v: r.id, cls: 'go', wait: s.wait, off: s.wait }) };
    } },
    fix: { draw: (s) => ({ title: 'Fix ' + esc(first(s.name)) + '’s times', body: field('Clocked in', 'in', s, { type: 'datetime-local' }) + field('Clocked out', 'out', s, { type: 'datetime-local' }) + field('Why', 'reason', s, { max: 300, hint: 'Forgot to clock out' }) + '<p class="hint">The old times are kept with the shift.</p>', act: btn('Save times', 'fix_save', { cls: 'go', wait: s.wait, off: s.wait || !s.in || !s.out || !String(s.reason || '').trim() }) }) },
    settings: { tall: true, draw: (s) => ({ title: 'Getting paid', body: field('Venmo username', 'venmo', s, { raw: 1, hint: '@your-name', note: 'Your team shows a code that opens Venmo with your name and the amount filled in.' }) + field('Zelle phone or email', 'zelle', s, { raw: 1 }) + field('Cash App $cashtag', 'cashapp', s, { raw: 1 }) + field('PayPal.me name', 'paypal', s, { raw: 1 }) + field('Google review link', 'reviewUrl', s, { raw: 1, mode: 'url', hint: 'https://g.page/r/...', note: 'In your Google Business Profile, tap Ask for reviews and copy the link.' }), act: btn('Save', 'settings_save', { cls: 'go', wait: s.wait, off: s.wait }) }) },
    /** One state: what its own pages say, then the switch. */
    taxState: { tall: true, draw(s) {
      const x = O.taxInfo.states[s.state], t = ((O.settings || {}).tax || {})[s.state], yes = (label, k) => '<h3 class="tiph">' + label + '</h3><div class="seg" role="group" aria-label="' + label + '">' + [['yes', 'Taxed'], ['no', 'Not taxed']].map((o) => '<button type="button" data-do="tax_pick" data-v="' + k + '|' + o[0] + '" aria-pressed="' + (s[k] === o[0]) + '">' + o[1] + '</button>').join('') + '</div>';
      const site = '<p class="hint">' + (x.website ? 'The booking website already charges ' + x.name + ' tax on every booking there. This switch doesn’t change that.' : 'The booking website charges no ' + x.name + ' tax.') + '</p>';
      const src = '<div class="card"><p>' + esc(x.says) + '</p><p class="hint" style="margin:10px 0 0"><a href="' + x.lawSource + '" target="_blank" rel="noopener">Read the source</a>. Not tax advice.</p></div>';
      if (t && t.on) return { title: x.name + ' sales tax', body: src + site + '<div class="list" style="margin-top:14px"><div class="row"><div><b>On since ' + shortDate(t.at) + '</b><span>Inside work ' + (t.interior ? 'taxed' : 'not taxed') + ', outside work ' + (t.exterior ? 'taxed' : 'not taxed') + '</span></div></div></div>', act: btn('Turn it off', 'tax_off', { wait: s.wait, off: s.wait }) };
      return { title: x.name + ' sales tax', body: src + site + '<p class="hint">Once it’s on, a price typed in this app gets the tax for the job’s address added on top.</p>' + yes('Inside work', 'interior') + yes('Outside work', 'exterior') +
        '<h3 class="tiph">Registered with ' + x.name + '?</h3><div class="seg" role="group" aria-label="Registered">' + [['yes', 'Yes'], ['no', 'Not yet']].map((o) => '<button type="button" data-do="tax_pick" data-v="reg|' + o[0] + '" aria-pressed="' + (s.reg === o[0]) + '">' + o[1] + '</button>').join('') + '</div><p class="hint">Register before you collect tax. <a href="' + x.register + '" target="_blank" rel="noopener">Where to register</a></p>',
        act: btn('Turn on ' + x.name, 'tax_on', { cls: 'go', wait: s.wait, off: s.wait || s.reg !== 'yes' || !s.interior || !s.exterior || (s.interior === 'no' && s.exterior === 'no') }) };
    } },
    taxAsk: { tall: true, draw(s) {
      const j = job(s.ref) || s.job; if (!j) return null;
      const t = j.tax, booked = t.kind === 'booked', list = O.taxInfo.counties.map((c) => [c, cap(c.slice(3)) + ' County, Ohio']).concat([['KY:', 'Kentucky'], ['IN:', 'Indiana']]);
      return { title: 'Sales tax', body: '<div class="card"><h3><span>' + esc(j.name) + '</span><span class="num">' + usd(j.money.total || 0) + '</span></h3><p>' + esc(j.address) + '</p></div><p class="hint">' + (WHY_TAX[s.why || t.check] || '') + '</p><label class="f"><span>Where the work is done</span><select id="f-place" data-in="place"><option value="">Pick one</option>' + list.map((o) => '<option value="' + o[0] + '"' + (s.place === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select><small>Ohio’s own lookup goes by address: <a href="https://thefinder.tax.ohio.gov" target="_blank" rel="noopener">The Finder</a></small></label>' +
        (booked ? '<p class="hint">This booking already has ' + usd(t.cents) + ' of tax in it. Picking a county moves it in your report. It doesn’t change what they pay.</p>' : ''),
        act: booked ? btn('Save', 'tax_send', { v: '', cls: 'go', wait: s.wait, off: s.wait || !s.place }) : btn('Add tax to this price', 'tax_send', { v: 'add', cls: 'go', wait: s.wait, off: s.wait || !s.place || j.money.paid > 0 }) + btn('It’s already in the price', 'tax_send', { v: 'included', off: s.wait || !s.place }) + '<div class="center" style="margin:0"><button type="button" class="link plain" data-do="tax_send" data-v="none">No tax on this job</button></div>' };
    } },
    /** A month of tax to copy into a return. Nothing is sent anywhere. */
    taxes: { tall: true, draw(s) {
      const r = s.data, m = s.month, label = fmt({ month: 'long', year: 'numeric' })(noon(m + '-15')), way = (k) => (k === 'online' ? 'Paid online' : cap(method(k)));
      let b = '<div class="weeknav" style="margin-top:4px"><button type="button" class="round" data-do="tax_go" data-v="-1" aria-label="Earlier month">' + icon('back') + '</button><b>' + label + '</b><button type="button" class="round" data-do="tax_go" data-v="1" aria-label="Later month"' + (m >= today().slice(0, 7) ? ' style="visibility:hidden"' : '') + '>' + icon('chev') + '</button></div>';
      if (s.bad) return { title: 'Tax report', body: b + empty('cloud', 'Couldn’t load it', words(s.bad)) + link('Try again', 'tax_go', '0') };
      if (!r) return { title: 'Tax report', body: b + '<div class="sk" style="height:220px"></div>' };
      if (!r.calendar) b += '<button type="button" class="note" data-do="tax_go" data-v="0">' + icon('warn') + '<span>A calendar didn’t answer, so jobs may be missing. Tap to try again.</span></button><div style="height:12px"></div>';
      b += '<div class="stats"><div><b class="num">' + usd(r.taxCents) + '</b><span>Tax collected</span></div><div><b class="num">' + usd(r.salesCents) + '</b><span>Sales before tax</span></div></div><p class="hint">Set the ' + usd(r.taxCents) + ' aside for the state. Tips (' + usd(r.tipsCents) + ') aren’t in sales.</p>';
      if (!r.places.length) b += empty('cash', 'No payments this month', 'Payments marked in this app and paid on the website show here.');
      b += r.places.map((g) => '<h2 class="sec">' + esc(g.name) + (g.county ? ', ' + g.state : '') + '<small>' + g.rates.map(pct).join(', ') + '</small></h2><div class="card">' + bill([['Sales before tax', g.salesCents]].concat(g.untaxedCents ? [['Sales with no tax', g.untaxedCents]] : [], [['Taxed sales', g.taxableCents], ['Tax collected', g.taxCents, 1]])) + '<table class="ways-tax num"><tr><th>Paid by</th><th>Sales</th><th>Tax</th></tr>' + Object.keys(g.methods).map((k) => '<tr><td>' + esc(way(k)) + '</td><td>' + usd(g.methods[k].salesCents) + '</td><td>' + usd(g.methods[k].taxCents) + '</td></tr>').join('') + '</table></div>').join('');
      if (r.look.length) b += '<h2 class="sec">Check the county</h2><div class="list">' + r.look.map((x) => '<button type="button" class="row" data-do="tax_look" data-v="' + esc(x.ref) + '"><div><b>' + esc(x.customer) + ', ' + shortDate(noon(x.day)) + '</b><span>' + WHY_TAX[x.why] + '</span></div>' + chev + '</button>').join('') + '</div>';
      if (r.open.length) b += '<h2 class="sec">No payment marked</h2><p class="hint" style="margin:-4px 4px 10px">Booked this month with nothing marked as paid here, so not counted above. If they paid you, this tax was collected too: <b>' + usd(r.open.reduce((n, x) => n + x.tax.cents, 0)) + '</b>.</p><div class="list">' + r.open.map((x) => '<div class="row"><div><b>' + esc(x.customer) + '</b><span>' + shortDate(noon(x.day)) + ', ' + (x.tax.county ? cap(x.tax.county) + ' County' : x.tax.state || 'place not worked out') + '</span></div><span class="end num">' + usd(x.tax.cents) + '<small>of ' + usd(x.amountCents) + '</small></span></div>').join('') + '</div>';
      b += '<p class="hint">Refunds made in Stripe or PayPal aren’t taken off here. Rates last checked ' + shortDate(noon(r.checked)) + '. Nothing is filed or paid from this app.</p>';
      return { title: 'Tax report', body: b, act: '<div class="csvs" style="grid-template-columns:1fr 1fr">' + btn('Copy for a return', 'tax_copy', { off: !r.places.length }) + btn('Spreadsheet', 'tax_csv') + '</div>' };
    } },
    tests: { tall: true, draw(s) {
      const T = s.data, WHY = { clear: 'Clear winner', lean: 'Best of the two, not certain', same: 'No real difference, so the first one stayed', bookings: 'More taps but fewer bookings, so the first one stayed', uneven: 'The split looked wrong, so the first one stayed', owner: 'You picked it' };
      if (!T) return { title: 'Website tests', body: s.bad ? empty('warn', 'Couldn’t load', words(s.bad)) : '<div class="sk" style="height:180px"></div>' };
      const label = (t, v) => esc(t.labels[v] || cap(v.replace(/-/g, ' ')));
      const rate = (n, of) => (of ? (100 * n / of).toFixed(1).replace(/\.0$/, '') + '%' : '0%');
      const rows = (t) => '<div class="list" style="margin-top:10px">' + t.versions.map((v) => { const c = t.counts[v]; return '<div class="row"><div><b>' + label(t, v) + (t.winner === v ? ' <span class="tag ok">Winner</span>' : '') + '</b><span class="num">' + plural(c.see, 'visitor') + ', ' + plural(c.click, 'tap') + ', ' + plural(c.lead, 'lead') + '</span></div><span class="end num">' + rate(c.click, c.see) + '</span></div>'; }).join('') + '</div>';
      const on = T.tests.filter((t) => t.status === 'on'), next = T.tests.filter((t) => t.status === 'next'), done = T.tests.filter((t) => t.status === 'done').reverse();
      let b = '<p class="hint" style="margin:0 4px 14px">Visitors see one of two versions. The one more people tap stays, and the next test starts by itself. A lead is a booking or a quote request.</p>';
      if (!T.ready) b += '<div class="note bad">' + icon('warn') + '<span>Tests can’t start yet. The build hook in Netlify (GIFT_REBUILD_HOOK) isn’t set.</span></div>';
      b += on.map((t) => '<h2 class="sec">' + (t.held ? (T.paused ? 'Paused' : 'Waiting') : 'Running now') + '</h2><p class="hint">' + esc(t.name) + (t.startedAt ? '. Started ' + shortDate(t.startedAt) : '') + '.</p>' + rows(t) + (t.byHand || !t.startedAt ? '' : '<div class="chips">' + t.versions.map((v) => '<button type="button" data-do="test_pick" data-v="' + t.id + '|' + v + '">Keep ' + label(t, v) + '</button>').join('') + '</div>') + (t.byHand ? '<p class="hint">Started by hand, so the ones below wait until it’s ended.</p>' : '<p class="hint">Runs ' + T.rules.minWeeks + ' to ' + T.rules.maxWeeks + ' weeks. Early numbers jump around, so it’s best left alone.</p>')).join('');
      if (next.length) b += '<h2 class="sec">Up next</h2><div class="list">' + next.map((t) => '<div class="row"><div><b>' + esc(t.name) + '</b></div></div>').join('') + '</div>';
      if (done.length) b += '<h2 class="sec">Finished</h2>' + done.map((t) => '<p class="hint">' + esc(t.name) + '. ' + (WHY[t.why] || 'Ended by hand') + '.</p>' + (t.counts ? rows(t) : '<div class="list"><div class="row"><div><b>' + label(t, t.winner) + ' <span class="tag ok">Winner</span></b></div></div></div>')).join('');
      return { title: 'Website tests', body: b, act: btn(T.paused ? 'Start the queue again' : 'Pause the queue', 'tests_pause', { wait: s.wait, off: s.wait, cls: T.paused ? 'go' : '' }) };
    } },
    person: { draw(s) {
      const p = team && team.people.find((x) => x.email === s.email); if (!p) return null;
      const self = p.email === me.email;
      return { title: esc(p.name || p.email), body: '<p class="hint" style="margin:0 4px;text-align:center">' + esc(p.email) + '<br>' + (p.role === 'owner' ? 'Owner' : 'Detailer') + ', ' + (p.status === 'active' ? 'signed in and set up' : 'invited, not set up yet') + '</p>' +
        (p.role === 'detailer' ? '<label class="f"><span>Bookings calendar</span><select id="f-cal" data-in="cal"><option value="">None yet</option>' + team.calendars.map((c) => '<option value="' + esc(c) + '"' + (c === p.detailerId ? ' selected' : '') + '>' + esc(cap(c)) + '</option>').join('') + '</select><small>Their jobs come from this calendar.' + (team.calendars.length ? '' : ' None are set up in Netlify yet.') + '</small></label>' : '') +
        '<div class="list" style="margin-top:16px">' + (p.status !== 'active' ? '<button type="button" class="row" data-do="team" data-v="resend"><div><b>Send the invite again</b></div></button>' : self ? '' : '<button type="button" class="row" data-do="team" data-v="reset"><div><b>Reset their code</b><span>For a lost or new phone</span></div></button>') + (p.fixed || self ? '' : '<button type="button" class="row" data-do="team" data-v="remove"><div><b style="color:var(--red-ink)">Remove from the team</b></div></button>') + '</div>' };
    } },
    stuck: { draw: () => ({ title: 'Didn’t go through', body: stuckNow().map((q) => {
      const b = q.body, j = b.ref && job(b.ref), money = b.action === 'pay' ? usd(cents(b.amount) + cents(b.tip)) + ' ' + ((D && D.methods && D.methods[b.method]) || b.method) : '';
      return '<div class="card"><h3><span>' + (money || TAPS[b.action] || 'Something you tapped') + (j ? ', ' + esc(first(j.name)) : '') + '</span><span class="num">' + clockTime(q.at) + '</span></h3><p>' + (b.action === 'pay' && q.no === 'start_job_first' ? 'The job was already closed when this got here. Ask the owner to add it.' : esc(WORDS[q.no] || 'The server couldn’t take it.')) + '</p>' + (b.words || b.reason || b.note ? '<p class="hint">' + esc(b.words || b.reason || b.note) + '</p>' : '') +
        '<div class="two">' + btn('Remove', 'stuck_drop', { v: q.key, cls: 'sm' }) + btn('Try again', 'stuck_again', { v: q.key, cls: 'sm' }) + '</div></div>';
    }).join('') + '<p class="hint">Not sure? Leave it here and ask the owner. Nothing is lost until you remove it.</p>' }) },
    sure: { draw: (s) => ({ title: s.title, body: '<p class="say" style="font-weight:500;font-size:17px;margin:8px 8px 4px">' + s.text + '</p>', act: btn(s.button, 'sure_yes', { cls: 'go', wait: s.wait, off: s.wait }) }) },
    add: { draw: (s) => ({ title: 'Add someone', body: '<div class="seg" role="group" aria-label="Role"><button type="button" data-do="role" data-v="detailer" aria-pressed="' + (s.role === 'detailer') + '">Detailer</button><button type="button" data-do="role" data-v="owner" aria-pressed="' + (s.role === 'owner') + '">Owner</button></div><p class="hint">' + (s.role === 'owner' ? 'Owners see everything: every job, all payments, the team and settings.' : 'Detailers see their own jobs, hours, tips and miles.') + '</p>' + field('Name', 'name', s, { max: 60 }) + field('Gmail address', 'email', s, { type: 'email', raw: 1 }) + (s.role === 'detailer' && team && team.calendars.length ? '<label class="f"><span>Bookings calendar</span><select data-in="cal" id="f-cal"><option value="">Pick later</option>' + team.calendars.map((c) => '<option value="' + esc(c) + '"' + (c === s.cal ? ' selected' : '') + '>' + esc(cap(c)) + '</option>').join('') + '</select></label>' : ''), act: btn('Send the invite', 'invite', { cls: 'go', wait: s.wait, off: s.wait || !s.name || !/^\S+@\S+\.\S+$/.test(s.email || '') }) }) }
  };
  const ASKED = { page: 'Asked on their phone', before: 'Already asked lately', crew: 'You asked them' };
  /** What the customer is doing with the code, from the server. */
  const STEPS = { scan: 'Waiting for them to scan', tip: 'They’re choosing a tip', choose: 'They’re choosing how to pay', card: 'They’re paying by card', paypal: 'They’re paying with PayPal', venmo: 'They’re paying with Venmo', declined: 'Declined. They can try another way', working: 'Finishing their payment' };

  function payWay(s, j, x) {
    const w = s.way, total = x ? x.total : 0, off = !total;
    const top = !total ? '' : '<div class="big" style="padding-top:2px"><strong class="num">' + usd(w === 'gift' ? x.amount : total) + '</strong>' + (w === 'phone' && !s.tipSet ? '<p>They add a tip if they want</p>' : '') + '</div>' + (w === 'gift' || w === 'phone' ? '' : payBill(j, x, s));
    const o = { back: true, title: cap(method(w)), body: top };
    const got = (label) => btn(label, 'paid', { cls: 'go', icon: 'ok', off });
    const url = payUrl(w, total);
    if (w === 'phone') {
      if (s.cardErr) { o.body += empty('cloud', s.cardErr.error === 'code_old' ? 'That code ran out' : s.cardErr.error === 'paypal_pending' ? 'Payment pending' : s.cardErr.error === 'paypal_problem' ? 'Check PayPal first' : 'Couldn’t make the code', s.cardErr.error === 'code_old' ? 'Nothing was charged. Make a new one.' : words(s.cardErr)); if (s.cardErr.error !== 'paypal_problem') o.act = btn(s.cardErr.error === 'code_old' ? 'Make a new code' : 'Try again', 'card_again', { cls: 'go' }); }
      else if (!s.url) o.body += '<div class="wait" style="min-height:300px"><span class="spin"></span>Making the code</div>';
      else o.body += '<p class="say">They scan this with their camera</p>' + qrSvg(s.url) + '<p class="wait" role="status"><span class="spin"></span><span id="codeStep">' + STEPS[s.step || 'scan'] + '</span></p><p class="hint" style="text-align:center">This turns green when it’s paid. Going back turns the code off.</p>';
    } else if (w === 'tap') {
      o.body += '<div class="center" style="margin:0 0 8px">' + '<button type="button" class="link" data-do="copy" data-v="' + plain(total) + '">Copy ' + usd(total) + '</button></div><div class="card"><ol class="how"><li>Open the <b>Stripe</b> app on this phone.</li><li>Tap <b>+</b>, enter ' + usd(total) + ', then <b>Tap to Pay</b>.</li><li>They hold their card or phone near the top of yours.</li></ol></div>';
      o.act = got('It went through');
    } else if (url) {
      o.body += '<p class="say">Scan to pay with ' + esc(D.methods[w]) + '</p>' + qrSvg(url) + '<p class="hint" style="text-align:center">To <b>' + esc((w === 'venmo' ? '@' : w === 'cashapp' ? '$' : '') + D.pay[w]) + '</b>. Wait until their screen says it’s sent.</p>';
      o.act = got('They paid');
    } else if (w === 'zelle' && D.pay.zelle) {
      o.body += '<div class="card" style="text-align:center"><h3 style="justify-content:center">Send Zelle to</h3><p class="say" style="overflow-wrap:anywhere">' + esc(D.pay.zelle) + '</p></div>';
      o.act = got('They paid');
    } else if (w === 'gift') {
      o.body += field('Code on the card', 'code', s, { raw: 1, hint: '513-XXXX-XXXX-XXXX' }) + (s.card ? '<p class="hint"><b>' + usd(s.card.balanceCents) + '</b> is on this card.' + (s.card.balanceCents < (j.money.due || 0) ? ' Collect the rest another way.' : '') + '</p>' : '<p class="hint">Gift cards pay for the job, tax included.' + (x && x.tip ? ' You’ll collect the ' + usd(x.tip) + ' tip next.' : ' Take a tip separately.') + '</p>');
      const take = s.card ? Math.min(s.card.balanceCents, j.money.due || 0) : 0;
      o.act = s.card ? btn('Use ' + usd(take) + ' from the card', 'gift_use', { cls: 'go', wait: s.wait, off: s.wait || !take }) : btn('Check the card', 'gift_check', { cls: 'go', wait: s.wait, off: s.wait || String(s.code || '').length < 12 });
    } else {
      const say = { cash: 'Count it before you put it away.', check: 'Made out to 513 Auto Clean.', other: '' }[w];
      o.body += (w === 'venmo' || w === 'cashapp' || w === 'paypal' || w === 'zelle' ? '<p class="hint" style="text-align:center">There’s no ' + esc(D.methods[w]) + ' name saved in the app yet. Give it to them yourself, and wait until it’s sent.</p>' : say ? '<p class="hint" style="text-align:center">' + say + '</p>' : '') + (w === 'other' ? field('What was it?', 'what', s, { max: 200 }) : '');
      o.act = got(w === 'cash' ? 'I have the cash' : w === 'check' ? 'I have the check' : 'They paid');
    }
    return o;
  }
  const fit = (i) => { i.style.width = Math.max(1, (i.value || i.placeholder).length + (/\./.test(i.value) ? -.4 : .15)) + 'ch'; };

  /** A PayPal code nobody paid stops working when it's put away. If the money had already gone through, it says so. */
  async function dropCode(s) {
    if (s.way !== 'phone' || !s.session || s.done) return;
    const session = s.session; s.session = '';
    const r = await call({ action: 'checkout_close', ref: s.ref, session });
    if (r.job) keep({ body: {} }, r);
    if (r.paid) { buzz(); toast('That payment went through'); }
    draw();
  }
  /** What was paid, from the record itself: the amount on this screen may have changed since. */
  const lastPaid = (r) => { const p = r.got || r.job.payments[r.job.payments.length - 1]; return { total: p.amountCents + p.tipCents, amount: p.amountCents, tip: p.tipCents, method: p.method }; };

  const priceNote = (j, s) => { const n = j.tax.next, c = cents(s.price || ''); return n.rateBp ? (c ? usd(c) + ' + ' + usd(taxOn(c, n.rateBp)) + ' tax (' + pct(n.rateBp) + ') = ' + usd(c + taxOn(c, n.rateBp)) : 'What’s the job, before tax?') : n.why ? 'Price before tax. ' + WHY_TAX[n.why] + ' The owner will be asked.' : 'This booking has no price. What’s the job?'; };
  /** Saves a spreadsheet the server wrote. */
  function save(r) { if (r.error) return toast(words(r), true); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + r.csv], { type: 'text/csv' })); a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  async function taxSwitch(s, o) {
    s.wait = true; drawSheet(s);
    const r = await call(Object.assign({ action: 'tax_save', state: s.state }, o)); s.wait = false;
    if (r.error) { toast(words(r), true); return drawSheet(s); }
    over.settings = r.settings; close(1, () => { toast(o.on ? 'Turned on' : 'Turned off'); refresh(); });
  }

  /** The code for their phone. They pick the tip and the way to pay there, and this turns green by itself. */
  async function startCode(s) {
    const x = split(s) || { amount: 0, tip: 0 }, w = s.way;
    s.url = ''; s.session = ''; s.step = ''; s.cardErr = null; drawSheet(s);
    const r = await call({ action: 'checkout_start', ref: s.ref, amount: plain(x.amount), tip: plain(x.tip), tipSet: !!s.tipSet });
    if (s !== topSheet() || s.way !== w) { if (r.session) call({ action: 'checkout_close', ref: s.ref, session: r.session }); return; }
    if (r.error) { s.cardErr = r; return drawSheet(s); }
    // The code from before was paid after all.
    if (r.paid) { keep({ body: {} }, r); s.done = lastPaid(r); s.moved = true; buzz(); return draw(); }
    s.url = r.url; s.session = r.session; drawSheet(s);
    const look = async () => {
      if (!sheets.includes(s) || s.way !== w || s.session !== r.session || s.done) return;
      const c = await call({ action: 'checkout_check', ref: s.ref, session: r.session });
      if (s.session !== r.session && !c.paid) return;
      if (c.paid) { keep({ body: {} }, c); if (sheets.includes(s)) { s.done = lastPaid(c); s.moved = true; } buzz(); draw(); return; }
      if (c.state && c.state !== 'open' && c.state !== 'working') { keep({ body: {} }, c); s.cardErr = { error: c.state === 'pending' ? 'paypal_pending' : c.state === 'problem' ? 'paypal_problem' : 'code_old' }; s.url = s.session = ''; return draw(); }
      const step = c.state === 'working' ? 'working' : c.step || s.step;
      if (step !== s.step) { s.step = step; if (s === topSheet() && $('codeStep')) { $('codeStep').textContent = STEPS[step] || STEPS.scan; s.node.children[1]._was = SHEETS.pay.draw(s).body; } }
      s.poll = setTimeout(look, 3000);
    };
    s.poll = setTimeout(look, 4000);
  }

  // ---- photos ----------------------------------------------------------------
  let shot = null;
  const camera = document.createElement('input');
  camera.type = 'file'; camera.accept = 'image/*'; camera.multiple = true; camera.hidden = true; camera.id = 'camera';
  camera.addEventListener('change', async () => {
    const files = [...camera.files], to = shot; camera.value = '';
    let bad = 0;
    for (const f of files) {
      try { tap({ action: 'photo_add', ref: to.ref, kind: to.kind, data: await shrink(f) }); } catch (e) { bad++; }
    }
    if (bad) toast(bad === 1 ? 'One photo couldn’t be read.' : bad + ' photos couldn’t be read.', true);
    else if (files.length) toast(plural(files.length, 'photo') + ' added');
  });
  /** Turned the right way up, at most 2000px, as a JPEG under the server's limit. */
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      for (const q of [.82, .66, .45]) {
        const d = c.toDataURL('image/jpeg', q).split(',')[1];
        if (d.length < 3200000) return d;
      }
      throw new Error('big');
    } finally { URL.revokeObjectURL(url); }
  }

  // ---- what the buttons do ---------------------------------------------------
  const pair = (v) => { const i = v.lastIndexOf('|'); return [v.slice(0, i), v.slice(i + 1)]; };
  const ask = (o) => openSheet('why', o);
  // Why a job didn't happen: what GoHighLevel is told (crew.mjs missed), and what the customer hears.
  const KINDS = { 'Customer cancelled': 'cancelled', 'Nobody home': 'not_home', 'We didn’t make it': 'our_fault' };
  const SAYS = { 'Customer cancelled': 'Their reminders stop. No message goes to them. Take the job off the calendar too, to free the time.', 'Nobody home': 'They get a message: sorry we missed you, what day works better?', 'We didn’t make it': 'Nothing goes to them yet. The owner reads the apology first and decides whether to send it.' };
  const ACTIONS = {
    tab(v) { if (v === tab && !gid) { scrollTo({ top: 0, behavior: 'smooth' }); return; } tab = v; history.replaceState(history.state, '', '#' + v); scrollTo(0, 0); draw(); if (v === 'week') loadWeek(today()); if (v === 'settings') loadTeam(); if (v === 'books') books.load(); if (v === 'growth' && !growth.has()) growth.load(); },
    retry() { stale = false; refresh(); send(); },
    close() { close(1); },
    step_back() { const s = topSheet(); clearTimeout(s.poll); dropCode(s); s.way = ''; s.card = null; s.moved = true; drawSheet(s); },
    job(v) { openSheet('job', { ref: v }); },
    clock() { openSheet('clock'); },
    clock_in() { tap({ action: 'clock_in' }); toast('Clocked in at ' + clockTime(now())); },
    break_start() { tap({ action: 'break_start' }); toast('Break started'); },
    break_end() { tap({ action: 'break_end' }); toast('Welcome back'); },
    job_start(v) { const go = () => { tap({ action: 'job_start', ref: v }); tab = 'today'; history.replaceState(history.state, '', '#today'); draw(); scrollTo(0, 0); }; if (sheets.length) close(sheets.length, go); else go(); },
    async on_way(v) { const n = first(job(v).name); told[v] = true; draw(); const r = await call({ action: 'on_way', ref: v }); if (r.onWay === 'sent') return toast(n + ' is getting a text'); if (r.error || r.onWay === 'failed') delete told[v]; draw(); toast(r.onWay === 'no texts' ? n + ' didn’t say yes to texts. Give them a call.' : 'That didn’t send. Text or call ' + n + ' yourself.', true); },
    finish(v) { openSheet('finish', { ref: v }); },
    complete(v) { const j = job(v); close(sheets.length, () => { tap({ action: 'job_complete', ref: v }); scrollTo(0, 0); toast(j.part && j.part[0] < j.part[1] ? 'Day ' + j.part[0] + ' is done' : first(j.name) + ' is complete'); }); },
    unpaid(v) { ask({ title: 'Not paid today', lead: 'The owner gets told, and you can still finish the job.', label: 'Why?', quick: ['Owner said it’s fine', 'They’ll pay later'], button: 'Complete without payment', send: (w) => { const j = job(v); close(sheets.length, () => { tap({ action: 'job_complete', ref: v, unpaidReason: w }); scrollTo(0, 0); toast(first(j.name) + ' is complete. The owner knows it’s not paid.'); }); } }); },
    cant(v) {
      const texts = D && D.texts && job(v).texts !== false;
      ask({ title: 'Can’t finish this job', lead: 'This closes the job and tells the owner. You’ll be able to clock out.', quick: ['Customer cancelled', 'Nobody home', 'We didn’t make it', 'Ran out of time', 'Weather'], button: 'Close this job', says: texts && Object.assign({ other: 'No message goes to them. The owner follows up.' }, SAYS),
        send: (w, pick) => close(sheets.length, () => { tap({ action: 'job_cant', ref: v, reason: w, kind: KINDS[pick] || '' }); scrollTo(0, 0); toast('Closed. The owner knows.'); }) });
    },
    quick(v) { const s = topSheet(); s.words = v; s.pick = v; drawSheet(s); },
    why_send() { const s = topSheet(); s.send(String(s.words).trim(), s.pick); },
    clock_out_ask() { openSheet('out'); },
    clock_out() { close(1, () => { tap({ action: 'clock_out' }); scrollTo(0, 0); }); },
    overnight() { openSheet('overnight'); },
    overnight_send() { const s = topSheet(), d = D.shift.day; close(1, () => { tap({ action: 'report', type: 'time', words: 'Forgot to clock out on ' + weekday(noon(d)) + ', ' + shortDate(noon(d)) + '. Really stopped at ' + s.stop + '.' }); tap({ action: 'clock_out' }); toast('Clocked out. The owner will fix the time.'); }); },

    pay(v) { openSheet('pay', { ref: v }); },
    price() { const s = topSheet(); tap({ action: 'set_total', ref: s.ref, total: plain(cents(s.price)) }); s.total = undefined; s.moved = true; draw(); },
    tip(v) {
      const s = topSheet(), j = job(s.ref), due = j.money.due || 0, was = split(s);
      s.custom = v === 'custom'; s.tipSet = true;
      s.tipc = s.custom && was && was.tip ? plain(was.tip) : '';
      s.total = s.custom ? plain(due + ((was && was.tip) || 0)) : plain(due + tipOf(j, Number(v)));
      drawSheet(s);
      if (s.custom) $('f-tipc').focus();
    },
    more_ways() { const s = topSheet(); s.more = true; drawSheet(s); },
    way(v) { const s = topSheet(), x = split(s), only = v === 'phone' && !job(s.ref).money.due && !s.total; if (!only && (!x || !x.total)) { toast('Type how much they’re paying first.', true); $('f-total').focus(); return; } s.way = v; s.moved = true; if (v === 'phone') startCode(s); else drawSheet(s); },
    card_again() { startCode(topSheet()); },
    paid() { const s = topSheet(), x = split(s); s.payId = tap({ action: 'pay', ref: s.ref, method: s.way, amount: plain(x.amount), tip: plain(x.tip), note: s.what || '' }); s.done = x; s.moved = true; drawSheet(s); },
    pay_more() { const s = topSheet(); s.done = null; s.payId = null; s.way = ''; s.total = s.keepTip ? plain((job(s.ref).money.due || 0) + s.keepTip) : undefined; s.tipSet = !!s.keepTip; s.custom = false; s.keepTip = 0; s.card = null; s.moved = true; drawSheet(s); },
    pay_undo() { const s = topSheet(); tap({ action: 'pay_void', ref: s.ref, id: s.payId }); ACTIONS.pay_more(); toast('Undone'); },
    payment(v) { const [ref, id] = pair(v); openSheet('payment', { ref, id }); },
    void() { const s = topSheet(); close(1, () => { tap({ action: 'pay_void', ref: s.ref, id: s.id }); toast('Payment undone'); }); },
    gift_job(v) { const [ref, code] = pair(v), go = () => { openSheet('pay', { ref, code, way: 'gift' }); if (job(ref).money.total !== null) ACTIONS.gift_check(); }; if (sheets.length) close(sheets.length, go); else go(); },
    async gift_check() { const s = topSheet(); s.wait = true; drawSheet(s); const r = await call({ action: 'gift_check', ref: s.ref, code: s.code }); s.wait = false; if (r.error) toast(words(r), true); else s.card = r.card; if (sheets.includes(s)) drawSheet(s); },
    async gift_use() {
      const s = topSheet(), take = Math.min(s.card.balanceCents, job(s.ref).money.due), tip = (split(s) || {}).tip || 0; s.wait = true; s.giftId = s.giftId || newId(); drawSheet(s);
      const r = await call({ action: 'gift_use', ref: s.ref, code: s.code, amount: plain(take), id: s.giftId }); s.wait = false;
      if (r.error) { toast(words(r), true); refresh(); } else { keep({ body: {} }, r); s.done = { total: take, amount: take, tip: 0, method: 'gift' }; s.keepTip = tip; s.way = 'card'; s.giftId = null; s.moved = true; buzz(); }
      draw();
    },
    review(v) { if (D.reviewUrl && !job(v).asked) tap({ action: 'review_asked', ref: v }); openSheet('review', { ref: v }); },
    copy(v, e) { navigator.clipboard.writeText(v).then(() => { e.textContent = 'Copied'; }, () => toast('Couldn’t copy. It’s ' + v + '.', true)); },

    shoot(v) { const [ref, kind] = pair(v); shot = { ref, kind }; camera.click(); },
    photo(v) {
      const id = pair(v)[1], j = job(pair(v)[0]), p = j.photos.find((x) => x.id === id); if (!pics[id]) return;
      const n = document.createElement('div'); n.className = 'view'; n.setAttribute('role', 'dialog'); n.setAttribute('aria-label', 'Photo');
      n.innerHTML = '<button type="button" class="round" aria-label="Close">' + icon('x') + '</button><img src="' + pics[id] + '" alt=""><p>' + cap(p.kind) + ', ' + clockTime(p.at) + '</p>';
      const s = { kind: 'viewer', node: n, shade: document.createElement('div'), opener: document.activeElement };
      sheets.push(s); history.pushState({ sheet: sheets.length }, ''); document.body.append(n); n.firstChild.focus(); n.onclick = () => close(1);
    },
    note(v) { openSheet('note', { ref: v, note: job(v).note }); },
    note_save() { const s = topSheet(); close(1, () => { tap({ action: 'note', ref: s.ref, note: String(s.note || '').trim() }); toast('Note saved'); }); },
    past(v) { openSheet('past', { ref: v }); },
    report(v) { const o = () => openSheet('report', { type: v, ref: openJob() && openJob().ref }); if (sheets.length) close(sheets.length, o); else o(); },
    report_send() { const s = topSheet(); close(1, () => { tap({ action: 'report', type: s.type, words: (s.about ? 'Question about ' + s.about.replace(/&amp;/g, '&') + ': ' : '') + s.words.trim(), ref: s.type === 'time' ? undefined : s.ref || undefined }); toast(netDown ? 'Saved. It sends when you’re back.' : 'Sent to the owner'); }); },
    guide(v) {
      const [g, c] = fromAt(v); if (!g) return;
      if (sheets.length || (c && tab !== 'guides')) { resume(openSheet('guide', { id: g.id, c }).node); return; }
      if (!gid) homeY = scrollY;
      if (location.hash.slice(1).split('/')[0] !== tab) history.replaceState(history.state, '', '#' + tab);
      history.pushState({ guide: 1 }, '', '#guides/' + g.id);
      draw(); scrollTo(0, 0); resume($('app'));
    },
    guide_home() { if (history.state && history.state.guide) history.back(); else { history.replaceState(null, '', '#guides'); draw(); scrollTo(0, 0); } },
    tick(v, el) { const root = el.closest('.guide'), [g, c] = fromAt(root.dataset.g), on = ticked(g, c); saveTicks(g, c, on.includes(v) ? on.filter((x) => x !== v) : on.concat(v)); buzz(); afterTick(root, g, c); },
    tick_clear(v, el) { const root = el.closest('.guide'), [g, c] = fromAt(root.dataset.g); saveTicks(g, c, []); afterTick(root, g, c); },
    guide_ask(v) { openSheet('report', { type: 'other', about: guide(v).title, ref: openJob() && openJob().ref }); },
    guide_report(v) { openSheet('report', { type: v, ref: openJob() && openJob().ref }); },
    miles() { const s = {}; s.day = today(); openSheet('miles', s); },
    miles_save() { const s = topSheet(); close(1, () => { tap({ action: 'miles_add', from: s.from, to: s.to, purpose: s.purpose, miles: s.miles, day: s.day }); toast('Drive saved'); setTimeout(() => loadWeek(), 900); }); },
    week(v) { const base = (weekData && weekData.start) || today(); weekData = null; loadWeek(addDays(base, Number(v))); draw(); },

    see_change(v) { const c = O.changes.find((x) => x.id === v); if (c) openSheet('change', { id: v, at: c.at }); },
    change_yes() { return decide(topSheet(), true); },
    change_no() { return decide(topSheet(), false); },
    see_report(v) { openSheet('see', { id: v }); },
    async report_done(v) { const s = topSheet(); s.wait = true; drawSheet(s); const r = await call({ action: 'report_done', id: v }); if (r.error) { s.wait = false; toast(words(r), true); return drawSheet(s); } over.reports = over.reports.filter((x) => x.id !== v); close(1); },
    owner_done(v) { close(sheets.length, () => { tap({ action: 'job_close', ref: v, done: true }); toast('Marked complete'); }); },
    owner_close(v) { ask({ title: 'Close this job', lead: 'For a job that won’t happen or was handled another way. It stops holding up anyone’s clock-out.', label: 'Why?', quick: ['Customer cancelled', 'Nobody home', 'We didn’t make it'], says: feed().mode !== 'off' && job(v).texts !== false && Object.assign({ other: 'No message goes to them.' }, SAYS), button: 'Close this job', send: (w, pick) => close(sheets.length, () => { tap({ action: 'job_close', ref: v, reason: w, kind: KINDS[pick] || '' }); toast('Closed'); }) }); },
    text_confirm(v) { textSheet({ what: 'confirm', id: v }); },
    offer_second(v) { textSheet({ what: 'second', id: eventOf(job(v)) }); },
    offer_gap(v) { textSheet({ what: 'gap', id: eventOf(job(v)) }); },
    winback() { textSheet({ what: 'winback', phone: '' }); },
    quote(v) { openSheet('quote', { id: v }); },
    quote_sent(v) { textSheet({ what: 'quote', id: v }); },
    async quote_close(v) { const s = topSheet(); s.wait = true; drawSheet(s); const r = await call({ action: 'quote_close', id: v }); if (r.error) { s.wait = false; toast(words(r), true); return drawSheet(s); } over.links.ghl.quotes = over.links.ghl.quotes.filter((x) => x.id !== v); close(1); },
    sorry(v) { textSheet({ what: 'sorry', id: v }); },
    async sorry_close(v) { const s = topSheet(); s.wait = 'close'; drawSheet(s); const r = await call({ action: 'sorry_close', id: v }); if (r.error) { s.wait = ''; toast(words(r), true); return drawSheet(s); } over.links.ghl.sorry = over.links.ghl.sorry.filter((x) => x.id !== v); close(1); },
    text_look() { return peek(topSheet()); },
    async text_send() {
      const s = topSheet(); s.wait = 'send'; drawSheet(s);
      const r = await call({ action: 'owner_text', what: s.what, id: s.id, phone: s.phone, send: true });
      if (r.error) { s.wait = ''; toast(words(r), true); return drawSheet(s); }
      const g = over && over.links.ghl; if (g && g.confirm) { g.confirm = g.confirm.filter((x) => x.id !== s.id); g.quotes = g.quotes.filter((x) => x.id !== s.id); g.sorry = g.sorry.filter((x) => x.id !== s.id); }
      close(sheets.length, () => { toast(TEXTS[s.what].done); refresh(); });
    },
    fix(v) {
      const p = O && O.team.find((x) => x.shift && x.shift.id === v), x = p ? p.shift : weekData && weekData.shifts && weekData.shifts.find((s) => s.id === v);
      if (x) openSheet('fix', { id: x.id, person: p ? p.key : x.person, day: x.day, name: p ? p.name : x.name, in: toLocal(x.in), out: x.out ? toLocal(x.out) : '' });
    },
    async fix_save() { const s = topSheet(); s.wait = true; drawSheet(s); const r = await call({ action: 'shift_fix', person: s.person, id: s.id, day: s.day, in: fromLocal(s.in), out: fromLocal(s.out), reason: s.reason }); s.wait = false; if (r.error) { toast(words(r), true); return drawSheet(s); } close(1, () => { toast('Times fixed'); refresh(); loadWeek(); }); },
    async csv(v) { save(await call({ action: 'export', what: v, day: weekData.start })); },
    settings() { openSheet('settings', Object.assign({}, O && O.settings)); },
    async settings_save() { const s = topSheet(); s.wait = true; drawSheet(s); const r = await call({ action: 'settings_save', venmo: s.venmo, cashapp: s.cashapp, paypal: s.paypal, zelle: s.zelle, reviewUrl: s.reviewUrl }); s.wait = false; if (r.error) { toast(words(r), true); return drawSheet(s); } over.settings = r.settings; close(1, () => { toast('Saved'); refresh(); }); },
    tax_state(v) { openSheet('taxState', { state: v }); },
    tax_pick(v) { const s = topSheet(), [k, x] = pair(v); s[k] = x; drawSheet(s); },
    tax_on() { return taxSwitch(topSheet(), { on: true, registered: true, interior: topSheet().interior === 'yes', exterior: topSheet().exterior === 'yes' }); },
    tax_off() { return taxSwitch(topSheet(), { on: false }); },
    tax_ask(v) { const j = job(v), t = j.tax; openSheet('taxAsk', { ref: v, place: t.state && t.check !== 'split_zip' ? t.state + ':' + (t.county || '') : '' }); },
    async tax_look(v) { const x = topSheet().data.look.find((y) => y.ref === v), l = topSheet().data.lines.concat(topSheet().data.open).find((y) => y.ref === v); openSheet('taxAsk', { ref: v, why: x.why, job: { ref: v, name: x.customer, address: l.title, money: { total: l.amountCents, paid: 1 }, tax: { kind: l.tax.kind, cents: l.tax.cents, check: x.why } } }); },
    async tax_send(v) {
      const s = topSheet(), [state, county] = String(s.place || ':').split(':'); s.wait = true; drawSheet(s);
      const r = await call({ action: 'tax_fix', ref: s.ref, state, county, how: v });
      s.wait = false;
      if (r.error) { toast(words(r), true); return drawSheet(s); }
      keep({ body: {} }, r);
      close(1, () => { toast('Saved'); refresh(); const t = topSheet(); if (t && t.kind === 'taxes') ACTIONS.tax_go('0'); });
    },
    taxes(v) { openSheet('taxes', { month: v || today().slice(0, 7) }); ACTIONS.tax_go('0'); },
    async tax_go(v) {
      const s = topSheet(), d = new Date(noon(s.month + '-15')); d.setUTCMonth(d.getUTCMonth() + Number(v));
      const want = s.month = d.toISOString().slice(0, 7); if (Number(v)) s.data = null; s.bad = null; drawSheet(s);
      const r = await call({ action: 'tax_month', month: want });
      if (s.month !== want || !sheets.includes(s)) return;
      if (r.error) s.bad = r; else s.data = r;
      drawSheet(s);
    },
    tax_copy(v, e) {
      const r = topSheet().data, d = (c) => (c / 100).toFixed(2), rows = [['State', 'County', 'Rate', 'Sales before tax', 'Taxed sales', 'Sales with no tax', 'Tax collected']].concat(r.places.map((g) => [g.state, g.county ? cap(g.county) : 'Whole state', g.rates.map(pct).join(' and '), d(g.salesCents), d(g.taxableCents), d(g.untaxedCents), d(g.taxCents)]));
      navigator.clipboard.writeText(rows.map((x) => x.join('\t')).join('\n')).then(() => { e.textContent = 'Copied'; }, () => toast('Couldn’t copy. Use the spreadsheet.', true));
    },
    async tax_csv() { save(await call({ action: 'export', what: 'tax', month: topSheet().month })); },
    async tests() { const s = openSheet('tests'); const r = await host.api({ action: 'tests' }); if (r.error) s.bad = r; else s.data = r; if (topSheet() === s) drawSheet(s); },
    async tests_pause() { const s = topSheet(); s.wait = true; drawSheet(s); const r = await host.api({ action: 'tests_pause', paused: !s.data.paused }); s.wait = false; if (r.error) toast(words(r), true); else { s.data = r; toast(r.paused ? 'Tests paused' : 'Tests are on'); } drawSheet(s); },
    test_pick(v) {
      const base = topSheet(), [id, winner] = v.split('|'), t = base.data.tests.find((x) => x.id === id), n = esc(t.labels[winner] || winner);
      openSheet('sure', { title: 'Keep ' + n + '?', text: 'This test ends, everyone sees this version, and the next test starts. The site updates in a few minutes.', button: 'Keep ' + n, yes: async (s) => { const r = await host.api({ action: 'tests_end', id, winner }); if (r.error) { s.wait = false; drawSheet(s); return toast(words(r), true); } base.data = r; close(1, () => { drawSheet(base); toast('Saved'); }); } });
    },
    person(v) { openSheet('person', { email: v }); },
    add_person() { openSheet('add', { role: 'detailer' }); },
    role(v) { const s = topSheet(); s.role = v; drawSheet(s); },
    async invite() { const s = topSheet(); s.wait = true; drawSheet(s); const r = await host.api({ action: 'invite', name: s.name, email: s.email.trim(), role: s.role, detailerId: s.cal || undefined }); s.wait = false; if (r.error) { toast(words(r), true); return drawSheet(s); } team.people = r.people; close(1, () => { draw(); toast(r.emailed ? 'Invite sent to ' + first(s.name) : 'Added, but the email didn’t send. Send them ' + location.origin + '/admin', !r.emailed); }); },
    team(v) {
      const p = team.people.find((x) => x.email === topSheet().email), n = esc(first(p.name || p.email));
      const run = async (s, back) => { const r = await host.api({ action: v, email: p.email }); if (r.error) { if (s) { s.wait = false; drawSheet(s); } return toast(words(r), true); } team.people = r.people; close(back, () => { draw(); toast(v === 'remove' ? n + ' is off the team' : v === 'reset' ? 'Code reset. They set it up again next time.' : r.emailed ? 'Invite sent again' : 'The email didn’t send.', v === 'resend' && !r.emailed); }); };
      if (v === 'resend') return run(null, 1);
      openSheet('sure', v === 'remove' ? { title: 'Remove ' + n + '?', text: 'They’re signed out right away. Their past hours and jobs stay.', button: 'Remove ' + n, yes: (s) => run(s, 2) } : { title: 'Reset ' + n + '’s code?', text: 'They’re signed out, and set up a new code the next time they sign in.', button: 'Reset the code', yes: (s) => run(s, 2) });
    },
    stuck() { openSheet('stuck'); },
    stuck_again(k) { const q = stuck.find((x) => x.key === k); stuck = stuck.filter((x) => x !== q); delete q.no; q.tries = 0; q.first = 0; queue.push(q); idb.put(q); if (stuckNow().length) draw(); else close(1); send(); },
    stuck_drop(k) { stuck = stuck.filter((x) => x.key !== k); idb.del(k); if (stuckNow().length) draw(); else close(1); },
    sure_yes() { const s = topSheet(); s.wait = true; drawSheet(s); s.yes(s); },
    install() { if (install) { install.prompt(); install.userChoice.then(() => { install = null; draw(); }); } },
    sign_out() {
      const n = mineNow().length;
      openSheet('sure', { title: 'Sign out?', text: n ? plural(n, 'thing') + ' still waiting to send. ' + (n === 1 ? 'It stays' : 'They stay') + ' on this phone and will send the next time you sign in here.' : 'You’ll need your Google account and a 6-digit code to get back in.', button: 'Sign out', yes: async (s) => {
        if (!await host.signOut()) { s.wait = false; drawSheet(s); return toast(WORDS.network, true); }
        forget();
      } });
    }
  };
  /** The owner's books are in their own file (js/books.js), drawn with the pieces here. */
  const books = window.TeamBooks({ esc, icon, chev, btn, link, head, empty, skeleton, field, bill, usd, cents, fmt, noon, shortDate, isoDay, first, plural, words, newId, toast, save, shrink, openSheet, drawSheet, close, draw, top: topSheet, call: (b) => call(b, '/api/books') });
  /** Growth (js/growth.js), and the lock on the owner's pages (js/lock.js). `call` runs a request again once it's unlocked. */
  const growth = window.TeamGrowth({ esc, icon, chev, btn, link, head, empty, skeleton, field, usd, fmt, noon, shortDate, plural, words, toast, openSheet, drawSheet, close, draw, top: topSheet, call: (b) => call(b, '/api/growth') });
  const owned = { books, growth };
  const opened = () => { if (owned[tab]) owned[tab].load(); };
  const lock = window.TeamLock({ esc, icon, btn, link, field, words, toast, openSheet, drawSheet, close, top: topSheet, me: () => me, call: (b) => callOnce(b, '/api/lock'), opened, checked: () => { held = false; draw(); send(); }, locked: () => { books.clear(); growth.clear(); opened(); } });
  call = lock.guard(callOnce);
  for (const x of [books, growth, lock]) { Object.assign(SHEETS, x.sheets); Object.assign(ACTIONS, x.actions); }
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    // A second tap that lands on whatever just took the first button's place isn't meant.
    if (el && me && ACTIONS[el.dataset.do] && Date.now() - lastTap > 420) ACTIONS[el.dataset.do](el.dataset.v || '', el);
  });
  const typed = (e) => {
    const n = e.target.dataset && e.target.dataset.in, s = topSheet();
    if (!n || !s) return;
    s[n] = e.target.value;
    if (s.kind === 'lock' || s.kind === 'quick') { if (n === 'code' && /^\d{6}$/.test(s.code.replace(/\s/g, ''))) ACTIONS[s.kind + '_go'](); return; }
    if (n === 'code') s.card = null;
    if (n === 'cal' && s.kind === 'person') { host.api({ action: 'calendar', email: s.email, detailerId: s.cal }).then((r) => { if (r.error) return toast(words(r), true); team.people = r.people; draw(); toast('Calendar saved'); }); return; }
    // Only what depends on the box is drawn again, never the box being typed in.
    const b = SHEETS[s.kind].draw(s);
    if (b) paint(s.node.children[2], b.act || '');
    if (n === 'price') $('split').textContent = priceNote(job(s.ref), s);
    if (n === 'total' || n === 'tipc') {
      const j = job(s.ref);
      s.tipSet = n === 'tipc' || cents(s.total) > (j.money.due || 0);
      if (n === 'tipc') { const c = cents(s.tipc); s.total = c === null ? '' : plain((j.money.due || 0) + c); $('f-total').value = s.total; fit($('f-total')); paint(s.node.children[2], SHEETS.pay.draw(s).act || ''); }
      else if (s.custom) { s.custom = false; s.tipc = ''; $('tipbox').hidden = true; }
      const x = split(s), pick = tipPick(s, j, x);
      $('split').textContent = explain(x, s);
      $('bill').innerHTML = payBill(j, x, s);
      s.node.querySelectorAll('.tips button').forEach((c) => c.setAttribute('aria-pressed', c.dataset.v === pick));
    }
    if (e.target.closest('.big')) fit(e.target);
    s.node.children[1]._was = b ? b.body : '';
  };
  document.addEventListener('input', (e) => { if (e.target.dataset && e.target.dataset.find) find(e); else typed(e); });
  document.addEventListener('focusin', (e) => { if (e.target.id === 'f-total') setTimeout(() => e.target.select(), 0); });
  document.addEventListener('keydown', (e) => {
    if (!me) return;
    if (e.key === 'Escape' && sheets.length) close(1);
    if (e.key === 'Enter' && topSheet() && /^(lock|quick)$/.test(topSheet().kind) && e.target.matches('input')) { e.preventDefault(); ACTIONS[topSheet().kind + '_go'](); return; }
    if (e.key === 'Enter' && e.target.matches('.sheet input, [data-find]')) { e.preventDefault(); e.target.blur(); }
  });
  addEventListener('online', () => { if (me) { refresh(); send(); } });
  addEventListener('hashchange', () => { if (me) { scanned(); draw(); } });
  wide.addEventListener('change', () => { if (me) draw(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && me) refresh(); });
  // Lift the sheet above the phone's keyboard, so its button stays in reach.
  if (window.visualViewport) {
    const lift = () => { const v = visualViewport, k = v.scale > 1.05 ? 0 : Math.max(0, innerHeight - v.height - v.offsetTop); document.documentElement.style.setProperty('--kb', (k > 80 ? k : 0) + 'px'); };
    visualViewport.addEventListener('resize', lift); visualViewport.addEventListener('scroll', lift);
  }
  // The screen stays on while a customer is scanning it.
  let awake = null;
  function stayOn(on) { if (!navigator.wakeLock || on === !!awake) return; if (on) { awake = navigator.wakeLock.request('screen').catch(() => (awake = null)); } else { Promise.resolve(awake).then((l) => { if (l) l.release(); }); awake = null; } }

  let install = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e; if (me) draw(); });

  // ---- start -----------------------------------------------------------------
  let timer = 0;
  function start(who, h) {
    scanned();
    me = who; host = Object.assign({}, h, { api: lock.guard(h.api) });
    // Reloaded with a sheet open: that step in the history is an ordinary one now.
    if (history.state && history.state.sheet) history.replaceState(null, '');
    SHEETS.viewer = SHEETS.viewer || { draw: () => null };
    if (!camera.isConnected) document.body.append(camera);
    const old = recall();
    if (old && old.me.email === me.email) { day = old.day; stale = false; } else { day = null; try { localStorage.removeItem(CACHE); } catch (e) { /* private mode */ } }
    over = team = weekData = null; weekAt = '';
    tab = Object.keys(TABS())[0];
    place();
    idb.all().then((all) => { const have = new Set(queue.map((q) => q.key)); stuck = all.filter((q) => q.no); queue = all.filter((q) => !q.no && !have.has(q.key)).concat(queue).sort((a, b) => (a.key < b.key ? -1 : 1)); draw(); send(); });
    draw(); refresh();
    if (tab === 'week') loadWeek(today());
    if (tab === 'settings') loadTeam();
    if (tab === 'books') books.load();
    if (tab === 'growth') growth.load();
    clearInterval(timer);
    let n = 0;
    timer = setInterval(() => { tick(); if (++n % 12 === 0 && !document.hidden) refresh(); }, 5000);
    if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }).catch(() => {});
  }
  return { start, saved: () => { const x = recall(); return x && x.me; } };
})();
