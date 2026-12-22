/* Signing in to the team app (admin.html, netlify/functions/admin.mjs).
   Google says who you are, then a 6-digit code from an authenticator app. The
   first sign-in sets that app up. Everything after is js/crew.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const STEPS = ['stepLoading', 'stepSignin', 'stepEnroll', 'stepCode'];
  const MSGS = {
    google_failed: 'Google sign-in didn’t go through. Try again.',
    not_on_list: 'That Gmail address isn’t on the team list. Ask the owner to add it.',
    start_over: 'That took too long. Sign in with Google again.',
    wrong_code: 'That code didn’t match. Try the newest one in the app.',
    locked: 'Too many wrong codes. Wait 15 minutes, then try again.',
    slow_down: 'Too many tries. Wait a minute.',
    network: 'No connection. Check your signal and try again.',
    unconfigured: 'The team app isn’t switched on yet.'
  };
  const show = (...ids) => { for (const s of STEPS) $(s).hidden = !ids.includes(s); };
  const say = (text, bad) => { $('signMsg').textContent = text || ''; $('signMsg').classList.toggle('bad', !!bad); };
  const failed = (j) => say(MSGS[j.error] || 'Something went wrong. Try again.', true);

  function api(body) {
    return fetch('/api/admin', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then((r) => r.json().catch(() => ({})).then((j) => { j._status = r.status; return j; }), () => ({ error: 'network', _status: 0 }));
  }

  let google = null;
  function startSignin(message, bad) {
    $('team').hidden = true;
    $('sign').hidden = false;
    show('stepSignin');
    say(message, bad);
    google = google || api({ action: 'config' }).then((j) => {
      $('signRetry').hidden = !!j.clientId;
      if (!j.clientId) { google = null; return failed(j); }
      return new Promise((done) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => {
          window.google.accounts.id.initialize({ client_id: j.clientId, callback: onGoogle, ux_mode: 'popup' });
          window.google.accounts.id.renderButton($('signGoogle'), { theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'pill', width: 300 });
          done();
        };
        s.onerror = () => { google = null; $('signRetry').hidden = false; say(MSGS.network, true); done(); };
        document.head.appendChild(s);
      });
    });
  }

  // Started with no signal: carry on by itself when there is some.
  const again = () => location.reload();
  $('signRetry').addEventListener('click', again);
  addEventListener('online', () => { if (!$('sign').hidden && !$('signRetry').hidden) again(); });

  function onGoogle(resp) {
    say('');
    api({ action: 'google', credential: resp.credential }).then((j) => {
      if (!j.step) return failed(j);
      const first = j.step === 'enroll';
      $('codeHead').hidden = first;
      if (first) {
        $('enrollHi').textContent = 'Welcome' + (j.name ? ', ' + j.name.split(' ')[0] : '');
        $('enrollKey').textContent = j.key;
        drawQr(j.uri);
        show('stepEnroll', 'stepCode');
        window.scrollTo(0, 0);
      } else {
        show('stepCode');
        $('signCode').focus();
      }
    });
  }

  function drawQr(uri) {
    if (typeof window.qrcode !== 'function') return;
    const qr = window.qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    $('enrollQr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'QR code to set up your authenticator app' });
  }

  $('enrollCopy').addEventListener('click', () => {
    navigator.clipboard.writeText($('enrollKey').textContent.replace(/\s/g, '')).then(() => { $('enrollCopy').textContent = 'Copied'; }, () => {});
  });
  $('codeBack').addEventListener('click', () => startSignin());

  let checking = false;
  function verify() {
    if (checking) return;
    checking = true;
    api({ action: 'verify', code: $('signCode').value }).then((j) => {
      checking = false;
      if (!j.ok) {
        if (j.error !== 'network') $('signCode').value = '';
        if (j.error === 'start_over') return startSignin(MSGS.start_over, true);
        return failed(j);
      }
      $('signCode').value = '';
      $('enrollQr').innerHTML = '';
      $('enrollKey').textContent = '';
      say('');
      open(j.me);
    });
  }
  $('stepCode').addEventListener('submit', (e) => { e.preventDefault(); verify(); });
  // The last digit sends it.
  $('signCode').addEventListener('input', () => { if (/^\d{6}$/.test($('signCode').value.replace(/\s/g, ''))) verify(); });

  function open(me) {
    $('sign').hidden = true;
    $('team').hidden = false;
    window.Team.start(me, {
      api,
      signedOut: () => startSignin('You were signed out. Sign in again. Nothing you saved is lost.'),
      signOut: () => api({ action: 'logout' }).then((j) => {
        if (j.error) return false;
        if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
        startSignin('Signed out.');
        return true;
      })
    });
  }

  // Open straight away on what this phone saved last time, then check the sign-in behind it.
  // With no signal it just stays open; signed out, the saved day is closed again.
  const saved = window.Team.saved();
  if (saved) open(saved);
  api({ action: 'me' }).then((j) => {
    if (j.me) { if (!saved || saved.email !== j.me.email || saved.role !== j.me.role) open(j.me); return; }
    if (saved && j._status !== 401) return;
    startSignin(saved ? 'You were signed out. Sign in again. Nothing you saved is lost.' : '');
    if (j.error !== 'signed_out') failed(j);
  });
})();
