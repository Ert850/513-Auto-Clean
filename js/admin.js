/* The team portal (admin.html, netlify/functions/admin.mjs).
   Sign-in is two steps: Google says who you are, then a 6-digit code from an
   authenticator app. The first sign-in sets the app up with a QR code. The
   owner adds people in the Team section; each gets an invite email. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var STEPS = ['admLoading', 'admSignin', 'admEnroll', 'admCode', 'admHome'];
  var MSGS = {
    google_failed: 'Google sign-in didn’t go through. Try again.',
    not_on_list: 'That Gmail address isn’t on the team list. Ask the owner to add it.',
    start_over: 'That took too long. Sign in with Google again.',
    wrong_code: 'That code didn’t match. Check the app and try the newest code.',
    locked: 'Too many wrong codes. Wait 15 minutes, then try again.',
    fill_all: 'Fill in the name, a Gmail address and a role.',
    already_on_list: 'That address is already on the team list.',
    owner_fixed: 'The owner account can’t be changed here.',
    slow_down: 'Too many tries. Wait a minute.',
    unconfigured: 'The portal isn’t switched on yet (Netlify settings missing).'
  };

  function show(id) { STEPS.forEach(function (s) { $(s).hidden = s !== id && !(id === 'admCode' && s === 'admEnroll' && enrolling); }); }
  function say(text, bad) { var m = $('admMsg'); m.textContent = text || ''; m.style.color = bad ? 'var(--red)' : ''; }
  var enrolling = false;

  function api(body) {
    return fetch('/api/admin', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
    }, function () { return { error: 'network', _status: 0 }; });
  }
  function failed(j) { say(MSGS[j.error] || 'Something went wrong. Try again.', true); }

  // ---- step 1: Google ----
  function startSignin() {
    show('admSignin');
    api({ action: 'config' }).then(function (j) {
      if (!j.clientId) return failed(j);
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = function () {
        google.accounts.id.initialize({ client_id: j.clientId, callback: onGoogle, ux_mode: 'popup' });
        google.accounts.id.renderButton($('admGoogle'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: 280 });
      };
      document.head.appendChild(s);
    });
  }

  function onGoogle(resp) {
    say('');
    api({ action: 'google', credential: resp.credential }).then(function (j) {
      if (j.step === 'enroll') {
        enrolling = true;
        drawQr(j.uri);
        $('admKey').textContent = j.key;
        $('admCodeLabel').textContent = '6-digit code from your authenticator app';
        show('admCode');
        say('Welcome, ' + (j.name || 'there') + '. One-time setup below.');
      } else if (j.step === 'code') {
        enrolling = false;
        show('admCode');
        say('');
      } else failed(j);
      if (j.step) $('admCodeIn').focus();
    });
  }

  function drawQr(uri) {
    var box = $('admQr');
    if (typeof window.qrcode !== 'function') { box.textContent = ''; return; }
    var qr = window.qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 12, scalable: true, alt: 'QR code to set up your authenticator app' });
  }

  // ---- step 2: the code ----
  $('admCode').addEventListener('submit', function (e) {
    e.preventDefault();
    api({ action: 'verify', code: $('admCodeIn').value }).then(function (j) {
      $('admCodeIn').value = '';
      if (!j.ok) {
        if (j.error === 'start_over') startSignin();
        return failed(j);
      }
      enrolling = false;
      $('admQr').innerHTML = '';
      $('admKey').textContent = '';
      say('');
      home(j.me);
    });
  });

  // ---- signed in ----
  var myEmail = '';
  function home(me) {
    myEmail = me.email;
    show('admHome');
    $('admWho').textContent = (me.name || me.email) + ' · ' + (me.role === 'owner' ? 'Owner' : 'Detailer');
    var owner = me.role === 'owner';
    $('admTools').hidden = !owner;
    $('admTeam').hidden = !owner;
    $('admDetailer').hidden = owner;
    if (owner) api({ action: 'list' }).then(function (j) { if (j.people) people(j.people); });
  }

  function people(list) {
    var ul = $('admPeople');
    ul.innerHTML = '';
    list.forEach(function (p) {
      var li = document.createElement('li');
      var who = document.createElement('div');
      var name = document.createElement('b'); name.textContent = p.name || p.email;
      var sub = document.createElement('span');
      sub.className = 'gca-note';
      sub.textContent = p.email + ' · ' + (p.role === 'owner' ? 'Owner' : 'Detailer') + ' · ' + (p.status === 'active' ? 'Set up' : 'Invited, not set up yet');
      who.appendChild(name); who.appendChild(sub);
      li.appendChild(who);
      var acts = document.createElement('div');
      acts.className = 'adm-acts';
      if (p.status !== 'active') acts.appendChild(btn('Resend invite', 'resend', p));
      else if (p.email !== myEmail) acts.appendChild(btn('Reset code', 'reset', p));
      if (!p.fixed && p.email !== myEmail) acts.appendChild(btn('Remove', 'remove', p));
      li.appendChild(acts);
      ul.appendChild(li);
    });
  }

  var CONFIRM = {
    remove: function (p) { return 'Remove ' + (p.name || p.email) + '? They are signed out right away.'; },
    reset: function (p) { return 'Reset ' + (p.name || p.email) + '’s code? Their next sign-in sets up the authenticator app again (use this for a lost phone).'; }
  };
  function btn(label, action, p) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'adm-link' + (action === 'remove' ? ' gca-danger' : '');
    b.textContent = label;
    b.addEventListener('click', function () {
      if (CONFIRM[action] && !window.confirm(CONFIRM[action](p))) return;
      api({ action: action, email: p.email }).then(function (j) {
        if (!j.ok) return failed(j);
        people(j.people);
        if (action === 'resend') say(j.emailed ? 'Invite sent again to ' + p.email + '.' : 'Couldn’t email. Send them this link yourself: ' + location.origin + '/admin', !j.emailed);
        else say(action === 'remove' ? 'Removed.' : 'Code reset. They set it up again at their next sign-in.');
      });
    });
    return b;
  }

  $('admAdd').addEventListener('submit', function (e) {
    e.preventDefault();
    var role = document.querySelector('input[name="admRole"]:checked');
    var email = $('admEmail').value.trim();
    api({ action: 'invite', name: $('admName').value, email: email, role: role ? role.value : '' }).then(function (j) {
      if (!j.ok) return failed(j);
      people(j.people);
      $('admAdd').reset();
      say(j.emailed ? 'Added. Invite sent to ' + email + '.' : 'Added, but the email didn’t send. Send them this link yourself: ' + location.origin + '/admin', !j.emailed);
    });
  });

  $('admOut').addEventListener('click', function () {
    api({ action: 'logout' }).then(function () {
      if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
      say('Signed out.');
      startSignin();
    });
  });

  api({ action: 'me' }).then(function (j) {
    if (j.me) home(j.me);
    else if (j.error === 'unconfigured') { show('admSignin'); failed(j); }
    else startSignin();
  });
})();
