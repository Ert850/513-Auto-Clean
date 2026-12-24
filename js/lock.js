/* Unlocking the owner's pages (docs/OWNER-LOCK.md, netlify/functions/lock.mjs):
   an authenticator code, a texted code, a password and a face check on the
   phone, every time.
   Drawn with js/crew.js's own pieces (`k`). The server says which step is next;
   nothing here decides anything, and nothing typed here is kept. */
window.TeamLock = (k) => {
  'use strict';
  const { btn, link, field, icon } = k;
  let quickly = null, quickDone = null;
  let until = 0, opening = null, answer = null, timer = 0;
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  /** Runs a request. If the server says the page is locked, unlocks it and asks once more. */
  const guard = (fn) => async (...a) => {
    const r = await fn(...a);
    if (r.error === 'quick') return (await quick()) ? fn(...a) : r;
    if (r.error !== 'unlock') return r;
    return (await open()) ? fn(...a) : r;
  };
  /** One sheet at a time: a second request waits for the same answer. */
  function open(mode) {
    if (!opening) {
      opening = new Promise((done) => { answer = done; });
      const s = k.openSheet('lock', {});
      begin(s, mode);
    }
    return opening;
  }
  function settle(ok) { const done = answer; opening = answer = null; if (done) done(ok); }
  async function begin(s, mode) {
    s.st = null; s.bad = ''; s.wait = false; k.drawSheet(s);
    next(s, await k.call({ action: 'start', mode: mode || 'open' }));
  }
  function next(s, r) {
    if (k.top() !== s) return;
    s.wait = false;
    if (r.error) {
      if (r.error === 'start_over') { k.toast(k.words(r), true); return begin(s, s.st && s.st.mode); }
      s.bad = k.words(r); s.password = s.again = s.code = '';
      if (/face|use_phone/.test(r.error)) ready(s);
      return k.drawSheet(s);
    }
    if (r.open) {
      until = r.until; watch();
      s.done = true;
      return k.close(1, () => settle(true));
    }
    Object.assign(s, { st: r, bad: '', password: '', again: '', code: '', sent: false, face: null, moved: true });
    k.drawSheet(s);
    if (r.step === 'text') text(s);
    if (/face/.test(r.step)) ready(s);
    const box = s.node.querySelector('input:not([hidden])'); if (box) box.focus();
  }
  async function text(s) {
    s.sent = false; k.drawSheet(s);
    const r = await k.call({ action: 'text_send' });
    if (r.error) return next(s, r);
    s.sent = true; k.drawSheet(s);
  }
  /** Asked for before the button is tapped, because Safari only allows the face check right after a tap. */
  async function ready(s) {
    s.face = null;
    const r = await k.call({ action: 'face_options' });
    if (k.top() !== s) return;
    if (r.error) { s.bad = k.words(r); return k.drawSheet(s); }
    s.face = r; k.drawSheet(s);
  }
  async function check(s) {
    if (!window.PublicKeyCredential) { s.bad = 'This browser can’t do a face check. Use Safari on an iPhone, or Chrome.'; return k.drawSheet(s); }
    s.wait = true; s.bad = ''; k.drawSheet(s);
    let response;
    try { response = await askPhone(s.face.options, s.face.create); } catch (e) {
      s.wait = false;
      s.bad = e.name === 'InvalidStateError' ? 'This phone is already set up. Go back and unlock with it.' : STOPPED;
      k.drawSheet(s); return ready(s);
    }
    next(s, await k.call({ action: 'face', response }));
  }
  const STOPPED = 'That was stopped or timed out. Try again.';
  /** The phone's own face check. Gives back what it signed. */
  async function askPhone(o, create) {
    const ids = (l) => (l || []).map((c) => Object.assign({}, c, { id: bytes(c.id) }));
    const publicKey = Object.assign({}, o, { challenge: bytes(o.challenge) }, create ? { user: Object.assign({}, o.user, { id: bytes(o.user.id) }), excludeCredentials: ids(o.excludeCredentials) } : { allowCredentials: ids(o.allowCredentials) });
    const c = await navigator.credentials[create ? 'create' : 'get']({ publicKey }), a = c.response, response = { clientDataJSON: b64(a.clientDataJSON) };
    if (create) { response.attestationObject = b64(a.attestationObject); response.transports = a.getTransports ? a.getTransports() : []; } else { response.authenticatorData = b64(a.authenticatorData); response.signature = b64(a.signature); if (a.userHandle) response.userHandle = b64(a.userHandle); }
    return { id: c.id, rawId: b64(c.rawId), type: c.type, response, clientExtensionResults: {}, authenticatorAttachment: c.authenticatorAttachment || undefined };
  }

  // ---- the one quick check before the day's work, for everyone -------------------
  /** Asks for it once, however many things are waiting on it. */
  function quick() {
    if (!quickly) {
      quickly = new Promise((done) => { quickDone = done; });
      const s = k.openSheet('quick', {});
      startQuick(s);
    }
    return quickly;
  }
  function quickEnd(ok) { const done = quickDone; quickly = quickDone = null; if (done) done(ok); if (ok) k.checked(); }
  async function startQuick(s, silent) {
    Object.assign(s, { way: '', bad: silent || '', wait: false }); k.drawSheet(s);
    const r = await k.call({ action: 'quick' });
    if (k.top() !== s) return;
    if (r.error) { s.bad = k.words(r); return k.drawSheet(s); }
    if (r.open) return quickOpen(s);
    s.way = window.PublicKeyCredential ? r.way : 'code'; s.options = r.options; s.moved = true; k.drawSheet(s);
    // Most phones let it start by itself. One that wants a tap first says no, and the button is there.
    if (s.way === 'face' && !silent) look(s, true);
  }
  function quickOpen(s) { s.done = true; k.close(1, () => quickEnd(true)); }
  async function look(s, first) {
    s.wait = true; s.bad = ''; k.drawSheet(s);
    let response;
    try { response = await askPhone(s.options); } catch (e) { s.wait = false; s.bad = first ? '' : STOPPED; if (k.top() === s) k.drawSheet(s); return; }
    const r = await k.call({ action: 'quick_face', response });
    if (k.top() !== s) return;
    if (r.error) return startQuick(s, k.words(r));
    quickOpen(s);
  }

  // ---- shut again --------------------------------------------------------------
  function shut() { until = 0; clearTimeout(timer); }
  /** When the half hour is up the numbers leave the screen, unless something is half typed. */
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(() => { if (k.top()) return void (timer = setTimeout(watch, 60000)); until = 0; k.locked(); }, Math.max(1000, until - Date.now()));
  }

  const secret = (label, name, s, how, note) => '<label class="f"><span>' + label + '</span><input type="password" id="f-' + name + '" data-in="' + name + '" autocomplete="' + how + '" maxlength="200" value="' + k.esc(s[name] || '') + '">' + (note ? '<small>' + note + '</small>' : '') + '</label>';
  const digits = (s) => '<input class="code" id="f-code" data-in="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" aria-label="6-digit code" value="' + k.esc(s.code || '') + '">';
  const say = (t) => '<p class="hint" style="margin:4px 4px 0">' + t + '</p>';
  const DRAW = {
    app: () => ['Authenticator code', say('The 6 digits in your authenticator app for 513 Auto Clean. Use a new one, not the one you signed in with.') + '{code}', 'Continue'],
    text: (s) => ['Code by text', say(s.sent ? 'We texted 6 digits to your phone ending in ' + k.esc(s.st.phone) + '.' : 'Texting your phone ending in ' + k.esc(s.st.phone) + '.') + '{code}' + link('Send another', 'lock_text'), 'Continue'],
    pw: (s) => ['Your password', '<input type="text" autocomplete="username" value="' + k.esc(k.me().email) + '" hidden>' + secret('Password', 'password', s, 'current-password') + (s.st.mode === 'open' ? link('Forgot it', 'lock_mode', 'newpw', 'plain') : ''), 'Continue'],
    newpw: (s) => ['Choose a password', say('Only for these pages. Make it different from your Google password.') + '<input type="text" autocomplete="username" value="' + k.esc(k.me().email) + '" hidden>' + secret('Password', 'password', s, 'new-password', 'At least 12 characters. Four random words work well.') + secret('Type it again', 'again', s, 'new-password'), 'Save it'],
    newface: (s) => ['Add your phone’s face check', '<div class="lockface">' + icon('face', 54) + '</div>' + (s.st.mode === 'addkey' ? say('This takes the place of your old phone, which stops working here.') : '') + say(s.st.here ? 'Your phone will ask to save a passkey. Say yes, then look at it. Your face stays on the phone and is never sent here.' : 'Your computer will show a code. Scan it with your phone’s camera and the phone checks your face. Bluetooth has to be on for both.'), s.st.here ? 'Set it up' : 'Show the code'],
    face: (s) => ['Check your face', '<div class="lockface">' + icon('face', 54) + '</div>' + say(s.st.here ? 'Tap the button, then look at your phone.' : 'Your computer will show a code. Scan it with your phone’s camera and the phone checks your face. Bluetooth has to be on for both.') + (s.st.mode === 'open' ? link('Using a new phone', 'lock_mode', 'addkey', 'plain') : ''), s.st.here ? 'Check my face' : 'Show the code']
  };
  const sheets = {
    lock: {
      draw(s) {
        if (!s.st) return { title: 'Locked', body: s.bad ? '<div class="card empty">' + icon('lock') + '<b>Can’t unlock yet</b><p>' + s.bad + '</p></div>' : '<div class="sk" style="height:120px"></div>', act: s.bad ? btn('Try again', 'lock_mode', { v: 'open' }) : '' };
        const [title, body, go] = DRAW[s.st.step](s), face = /face/.test(s.st.step);
        return { title, body: '<p class="lockstep">Step ' + s.st.n + ' of ' + s.st.of + '</p>' + body.replace('{code}', digits(s)) + '<p class="msg bad" role="alert">' + (s.bad || '') + '</p>', act: btn(go, 'lock_go', { cls: 'go', wait: s.wait, off: s.wait || (face && !s.face) }) };
      },
      closed(s) { if (!s.done) settle(false); }
    },
    quick: {
      draw(s) {
        const bad = '<p class="msg bad" role="alert">' + (s.bad || '') + '</p>', eye = '<div class="lockface">' + icon('face', 54) + '</div>';
        if (!s.way) return { title: 'Quick check', body: s.bad ? bad : '<div class="sk" style="height:120px"></div>', act: s.bad ? btn('Try again', 'quick_again') : '' };
        if (s.way === 'add') return { title: 'Use your face next time?', body: eye + say('It takes a second, once a day. Your phone will ask to save a passkey. Your face stays on the phone and never reaches us.') + bad + link('Not now', 'quick_skip', '', 'plain'), act: btn('Set it up', 'quick_go', { cls: 'go', wait: s.wait, off: s.wait }) };
        if (s.way === 'face') return { title: 'Check your face', body: eye + say('Once a day, before you clock in or take a payment.') + bad + link('Use a code instead', 'quick_code', '', 'plain'), act: btn('Check my face', 'quick_go', { cls: 'go', wait: s.wait, off: s.wait }) };
        return { title: 'Quick check', body: say('The 6 digits in your authenticator app for 513 Auto Clean. If you just signed in, wait for the next one.') + digits(s) + bad, act: btn('Continue', 'quick_go', { cls: 'go', wait: s.wait, off: s.wait }) };
      },
      // Closing the offer to add a face check is a "not now": the code already opened it.
      closed(s) { if (!s.done) quickEnd(s.way === 'add'); }
    }
  };
  const actions = {
    quick_open() { quick(); },
    quick_again() { startQuick(k.top()); },
    quick_code() { const s = k.top(); s.way = 'code'; s.bad = ''; s.wait = false; s.moved = true; k.drawSheet(s); },
    quick_skip() { quickOpen(k.top()); },
    async quick_go() {
      const s = k.top();
      if (s.wait) return;
      if (s.way === 'face') return look(s);
      s.wait = true; s.bad = ''; k.drawSheet(s);
      if (s.way === 'add') {
        let response;
        try { response = await askPhone(s.options, true); } catch (e) { s.wait = false; s.bad = STOPPED; return k.drawSheet(s); }
        const r = await k.call({ action: 'quick_add', response });
        if (r.error) k.toast(k.words(r), true);
        return quickOpen(s); // the code already opened it, so a face check that won't save never holds anyone up
      }
      const r = await k.call({ action: 'quick_code', code: s.code || '' });
      if (k.top() !== s) return;
      s.wait = false; s.code = '';
      if (r.error) { s.bad = k.words(r); return k.drawSheet(s); }
      if (!r.add || !window.PublicKeyCredential) return quickOpen(s);
      s.way = 'add'; s.options = r.add; s.moved = true; k.drawSheet(s);
    },
    lock_mode(v) { begin(k.top(), v); },
    lock_text() { const s = k.top(); s.bad = ''; text(s); },
    lock_open() { open().then((ok) => { if (ok) k.opened(); }); },
    async lock_now() { await k.call({ action: 'close' }); shut(); k.locked(); },
    async lock_go() {
      const s = k.top(), step = s.st && s.st.step;
      if (!step || s.wait) return;
      if (/face/.test(step)) return s.face && check(s);
      if (step === 'newpw' && s.password !== s.again) { s.bad = 'Those two don’t match.'; return k.drawSheet(s); }
      s.wait = true; s.bad = ''; k.drawSheet(s);
      next(s, await k.call(/pw/.test(step) ? { action: step, password: s.password || '' } : { action: step, code: s.code || '' }));
    }
  };
  return { guard, quick, sheets, actions, shut };
};
