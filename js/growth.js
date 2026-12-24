/* The owner's Growth page (docs/GROWTH.md): the change log, a chart of the
   months it happened in, and Claude's read of all of it. Drawn with
   js/crew.js's own pieces (`k`). Nothing is kept in the browser or on the site:
   leave the page and Claude's answers are gone, unless they're copied. */
window.TeamGrowth = (k) => {
  'use strict';
  const { esc, icon, chev, btn, empty, field } = k;
  let G = null, bad = null, busy = false, asked = 0;
  let q = '', area = '', status = '', month = '', what = 'all', question = '', shown = 12;
  let answers = {}, on = '', waiting = '';
  const usd = (c) => (c < 0 ? '−' : '') + k.usd(Math.round(Math.abs(c) / 100) * 100);
  const mName = k.fmt({ month: 'long' }), mShort = k.fmt({ month: 'short' }), at = (m) => k.noon(m + '-15');
  const date = (d) => (d ? k.shortDate(k.noon(d)) + (d.slice(0, 4) === G.today.slice(0, 4) ? '' : ', ' + d.slice(0, 4)) : 'No date');
  const thisMonth = () => G.today.slice(0, 7);

  async function load() {
    const n = ++asked; busy = true; bad = null; k.draw();
    const r = await k.call({ action: 'load' });
    if (n !== asked) return;
    busy = false;
    if (r.error) bad = r; else G = r;
    k.draw();
  }
  function clear() { asked++; G = bad = null; busy = false; answers = {}; on = waiting = q = area = status = month = question = ''; what = 'all'; shown = 12; }

  // ---- the log, searched -------------------------------------------------------
  const all = () => G.entries.map((e) => Object.assign({ kind: 'log' }, e)).concat(G.decisions.map((e) => Object.assign({ kind: 'fact', status: '' }, e))).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const text = (e) => [e.title, e.what, e.why, e.after, e.area, e.status, e.by, e.date, e.date && mName(at(e.date.slice(0, 7)))].join(' ').toLowerCase();
  /** Every word typed has to be in it somewhere. `skip` leaves one filter out, to count what it would show. */
  function hits(skip) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all().filter((e) => (skip === 'what' || what === 'all' || e.kind === what) && (skip === 'area' || !area || e.area === area) && (skip === 'status' || !status || e.status === status) && (skip === 'month' || !month || (e.date || '').startsWith(month)) && words.every((w) => text(e).includes(w)));
  }
  const count = (list, key) => list.reduce((n, e) => { const v = key(e); if (v) n[v] = (n[v] || 0) + 1; return n; }, {});
  const mark = (t) => { let s = esc(t); for (const w of q.split(/\s+/).filter((x) => x.length > 1)) s = s.replace(new RegExp('(' + esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![^<]*>)(?![a-z0-9#]*;)', 'gi'), '<mark>$1</mark>'); return s; };
  const TAG = { Live: 'ok', Testing: 'warn' };
  const row = (e) => '<button type="button" class="row" data-do="grow_entry" data-v="' + esc(e.kind + ':' + e.id) + '"><div><b>' + mark(e.title) + '</b><span>' + date(e.date) + (e.area ? ', ' + esc(e.area) : '') + '</span>' + (e.what ? '<span class="cut2">' + mark(e.what) + '</span>' : '') + (e.status ? '<span class="tag ' + (TAG[e.status] || '') + '">' + esc(e.status) + '</span>' : '<span class="tag">Decision</span>') + '</div>' + chev + '</button>';
  function results() {
    const list = hits();
    if (!list.length) return empty('find', 'Nothing matches', 'Try fewer words, or clear the filters.');
    return '<p class="hint" role="status" style="margin:0 4px 10px">' + k.plural(list.length, 'entry').replace('entrys', 'entries') + '</p><div class="list">' + list.slice(0, shown).map(row).join('') + '</div>' + (list.length > shown ? k.link('Show ' + (list.length - shown) + ' more', 'grow_more') : '');
  }
  const pick = (name, label, value, options) => '<label class="gsel"><span class="vh">' + label + '</span><select data-grow="' + name + '"><option value="">' + label + '</option>' + options.map(([v, t]) => '<option value="' + esc(v) + '"' + (v === value ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>';
  function filters() {
    const a = count(hits('area'), (e) => e.area), s = count(hits('status'), (e) => e.status), m = count(hits('month'), (e) => (e.date || '').slice(0, 7));
    return '<div class="gsels">' + pick('area', 'All areas', area, [...new Set(G.areas.concat(Object.keys(a)))].filter((x) => a[x] || x === area).map((x) => [x, x + ' (' + (a[x] || 0) + ')'])) +
      pick('status', 'Any status', status, G.statuses.filter((x) => s[x] || x === status).map((x) => [x, x + ' (' + (s[x] || 0) + ')'])) +
      pick('month', 'Any month', month, Object.keys(m).concat(month && !m[month] ? [month] : []).sort().reverse().map((x) => [x, mName(at(x)) + ' ' + x.slice(0, 4) + ' (' + (m[x] || 0) + ')'])) +
      pick('what', 'Changes and decisions', what === 'all' ? '' : what, [['log', 'Changes only'], ['fact', 'Decisions only']]) + '</div>';
  }
  /** Only the list and the counts are drawn again, never the box being typed in. */
  function again() { const f = document.getElementById('grow-filters'), l = document.getElementById('grow-list'); if (f) f.innerHTML = filters(); if (l) l.innerHTML = results(); }

  // ---- the months --------------------------------------------------------------
  function months() {
    const ms = G.months; if (!ms.length) return '';
    const top = Math.max(1, ...ms.map((m) => m.salesCents)), n = count(G.entries, (e) => (e.date || '').slice(0, 7)), cur = ms.find((m) => m.month === month) || ms[ms.length - 1];
    return '<section class="card gmonths"><h3><span>Work by month</span></h3><p class="read"><b>' + mName(at(cur.month)) + (cur.month === thisMonth() ? ' so far' : '') + '</b><span class="bk-n"><b class="num">' + usd(cur.salesCents) + '</b></span><span class="bk-n"><b class="num">' + cur.jobs + '</b> ' + (cur.jobs === 1 ? 'job' : 'jobs') + '</span><span class="bk-n">Profit <b class="num">' + usd(cur.profitCents) + '</b></span><span class="bk-n"><b class="num">' + (n[cur.month] || 0) + '</b> ' + (n[cur.month] === 1 ? 'change' : 'changes') + '</span></p><div class="gbars" style="--n:' + ms.length + '">' +
      ms.map((m) => '<button type="button" data-do="grow_month" data-v="' + m.month + '" aria-pressed="' + (m.month === month) + '" aria-label="' + mName(at(m.month)) + ' ' + m.month.slice(0, 4) + ', ' + usd(m.salesCents) + ', ' + m.jobs + ' jobs, ' + (n[m.month] || 0) + ' changes"><span class="gbar"><i style="height:' + Math.max(2, Math.max(0, m.salesCents) / top * 100).toFixed(1) + '%"' + (m.month === thisMonth() ? ' class="part"' : '') + '></i></span><em class="' + (n[m.month] ? 'has' : '') + '">' + (n[m.month] || '') + '</em><span>' + mShort(at(m.month))[0] + '</span></button>').join('') + '</div><p class="by">Bars are the work paid for. The small number is how many changes were logged. Tap a month to see them.</p></section>';
  }

  // ---- what Claude makes of it ---------------------------------------------------
  const money = (r, unit) => (r[0] === r[1] ? '$' + r[0].toLocaleString('en-US') : '$' + r[0].toLocaleString('en-US') + ' to $' + r[1].toLocaleString('en-US')) + (unit || '');
  const HARD = { easy: 'Easy', medium: 'Some work', hard: 'Hard' }, SURE = { low: 'A guess', medium: 'Fairly sure', high: 'Strong evidence' };
  const proof = (list, facts) => '<details class="gproof"><summary>What this is based on</summary><ul>' + list.map((id) => '<li>' + esc(facts[id]) + '</li>').join('') + '</ul></details>';
  const FROM = { stage: 'General advice for this stage', both: 'Your numbers and this stage', faded: 'Done less than before' };
  function item(x, i, a) {
    const cells = [['Difficulty', HARD[x.difficulty] + (x.time ? '<small>' + esc(x.time) + '</small>' : '')], ['Cost', x.cost ? (x.cost[1] === 0 ? 'Free' : money(x.cost)) : 'Not known'], ['More revenue', x.revenue ? (x.revenue[1] === 0 ? 'None by itself' : money(x.revenue, '<small>a month</small>')) : 'Can’t say yet'], ['More leads', x.leads ? (x.leads[0] === x.leads[1] ? x.leads[0] : x.leads[0] + ' to ' + x.leads[1]) + '<small>a month</small>' : 'Can’t say yet']];
    return '<li class="card gitem"><h4><i>' + (i + 1) + '</i><span>' + esc(x.title) + '</span></h4>' + (FROM[x.from] ? '<span class="tag" style="margin:0 0 8px">' + FROM[x.from] + '</span>' : '') + '<p>' + esc(x.why) + '</p><dl>' + cells.map((c) => '<div><dt>' + c[0] + '</dt><dd>' + c[1] + '</dd></div>').join('') + '</dl>' + (x.big ? '<p class="gwarn">That gain is bigger than a normal month. Don’t count on it.</p>' : '') + (x.next ? '<p class="gnext"><b>First step:</b> ' + esc(x.next) + '</p>' : '') + '<p class="hint" style="margin:8px 0 0">' + (SURE[x.confidence] || SURE.low) + (x.basis ? '. How the numbers were made: ' + esc(x.basis) : '') + '</p>' + proof(x.evidence, a.facts) + '<div class="center"><button type="button" class="link" data-do="grow_mean" data-v="' + i + '">What does this mean?</button></div></li>';
  }
  function reply(a) {
    const name = a.list ? (G.lists.find((l) => l.id === a.list) || {}).name : a.question;
    const body = a.list ? (a.items.length ? '<ol class="gitems">' + a.items.map((x, i) => item(x, i, a)).join('') + '</ol>' : empty('find', 'Not enough to go on', 'The facts here don’t support a list yet.')) :
      '<div class="card gitem"><p>' + esc(a.answer) + '</p>' + (a.points.length ? '<ul class="gpoints">' + a.points.map((x) => '<li>' + esc(x.text) + proof(x.evidence, a.facts) + '</li>').join('') + '</ul>' : '') + (a.next ? '<p class="gnext"><b>Next step:</b> ' + esc(a.next) + '</p>' : '') + '<p class="hint" style="margin:8px 0 0">' + (SURE[a.confidence] || SURE.low) + '</p></div>';
    return '<h2 class="sec" id="grow-answer" tabindex="-1">' + esc(name) + '</h2>' + body + '<p class="hint">' + (a.items && a.items.length < 5 && a.items.length ? 'Only ' + a.items.length + ' had enough behind them. ' : '') + (a.missing ? 'Would help: ' + esc(a.missing) + ' ' : '') + (a.without.length ? 'Not included, because it isn’t connected: ' + esc(a.without.join(', ').toLowerCase()) + '. ' : '') + 'Written by Claude. Money and leads are estimates. This one cost about ' + a.cents + '¢ and isn’t saved.</p>' + k.link('Copy it', 'grow_copy');
  }
  function plain(a) {
    const n = (r, u) => (r ? '$' + r[0] + ' to $' + r[1] + (u || '') : 'not known');
    return a.list ? (G.lists.find((l) => l.id === a.list) || {}).name + '\n\n' + a.items.map((x, i) => (i + 1) + '. ' + x.title + '\n' + x.why + '\nDifficulty: ' + HARD[x.difficulty] + (x.time ? ', ' + x.time : '') + '. Cost: ' + n(x.cost) + '. More revenue: ' + n(x.revenue, ' a month') + '. More leads: ' + (x.leads ? x.leads[0] + ' to ' + x.leads[1] + ' a month' : 'not known') + '.\nFirst step: ' + x.next).join('\n\n') : a.question + '\n\n' + a.answer + a.points.map((x) => '\n- ' + x.text).join('') + (a.next ? '\nNext step: ' + a.next : '');
  }
  async function ask(key, body) {
    if (waiting) return;
    waiting = key; on = key; k.draw();
    const n = asked, r = await k.call(Object.assign({ action: 'ask' }, body));
    if (n !== asked) return;
    waiting = '';
    if (r.error) { on = answers[key] ? key : ''; k.draw(); return k.toast(k.words(r), true); }
    answers[key] = r; k.draw();
    const h = document.getElementById('grow-answer'); if (h) { h.scrollIntoView({ behavior: 'smooth', block: 'start' }); h.focus({ preventScroll: true }); }
  }
  function insights() {
    const a = answers[on];
    if (!G.claude) return '<h2 class="sec">Ask Claude</h2>' + empty('spark', 'Not switched on yet', 'It needs a Claude API key in Netlify. The change log works without it.');
    return '<h2 class="sec">Top 5 lists</h2><div class="glists">' + G.lists.map((l) => '<button type="button" data-do="grow_list" data-v="' + l.id + '" aria-pressed="' + (on === l.id) + '"' + (waiting ? ' disabled' : '') + '>' + (waiting === l.id ? '<span class="spin"></span>' : '') + '<span>' + esc(l.name) + '</span></button>').join('') + '</div>' +
      '<h2 class="sec">Ask anything</h2><div class="card gask"><textarea data-grow="question" maxlength="700" aria-label="Your question" placeholder="Why was October slower than September?">' + esc(question) + '</textarea>' + btn('Ask Claude', 'grow_ask', { cls: 'go', wait: waiting === 'q', off: !!waiting }) + '</div>' +
      (waiting ? '<p class="hint" role="status">Claude is reading your books, calendar, website and change log. Up to a minute.</p>' : '') + (a && !waiting ? reply(a) : '');
  }

  const OFF = { off: 'Not connected yet', key: 'Needs the Google key in Netlify', share: 'Google says it isn’t shared with the site', api: 'Turn on this Google API first', wrong: 'The tab or its top row was changed', down: 'Didn’t answer just now' };
  const SHUT = { unlock: ['Locked', 'Four quick checks open it: your authenticator, a text, your password and your phone.'], lock_off: ['Finish the lock first', 'This page stays shut until your phone number is in Netlify. That turns on the password, text and face check.'] };
  function draw() {
    const h = k.head('Owner only', 'Growth', G ? '<button type="button" class="round" data-do="lock_now" aria-label="Lock">' + icon('lock') + '</button>' : '');
    if (!G) return h + (busy ? k.skeleton() : bad ? empty(SHUT[bad.error] ? 'lock' : 'help', ...(SHUT[bad.error] || ['Couldn’t open it', k.words(bad)])) + (bad.error === 'lock_off' ? '' : '<div style="height:12px"></div>' + btn(bad.error === 'unlock' ? 'Unlock' : 'Try again', 'grow_load', { cls: 'go' })) : k.skeleton());
    const log = G.sources.find((s) => s.id === 'C');
    return h + months() + insights() + '<h2 class="sec">Change log' + (G.sheet && log.ok ? '<small><button type="button" class="link" style="min-height:0;padding:0" data-do="grow_new">Add a change</button></small>' : '') + '</h2>' +
      (log.ok ? '<label class="find"><span class="vh">Search the change log</span>' + icon('find', 20) + '<input type="search" data-grow="q" enterkeyhint="search" autocomplete="off" placeholder="Search changes and decisions" value="' + esc(q) + '"></label><div id="grow-filters">' + filters() + '</div><div id="grow-list">' + results() + '</div>' : empty('all', 'The change log isn’t connected', OFF[log.why] + '.')) +
      '<h2 class="sec">Where it comes from</h2><div class="list">' + G.sources.map((s) => '<div class="row"><div><b>' + esc(s.name) + '</b><span>' + (s.ok ? k.plural(s.n, 'fact') : OFF[s.why] || OFF.down) + '</span></div><span class="tag ' + (s.ok ? 'ok' : '') + '">' + (s.ok ? 'On' : 'Off') + '</span></div>').join('') + '</div>' +
      '<p class="hint">Read fresh each time you open this. The change log is a private Google Sheet, and this page keeps no copy.' + (G.sheet ? ' <a href="' + esc(G.sheet) + '" target="_blank" rel="noopener noreferrer">Open the sheet</a>' : '') + '</p>';
  }

  const find = (v) => { const [kind, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)]; return all().find((e) => e.kind === kind && e.id === id); };
  const choose = (label, name, s, list) => '<label class="f"><span>' + label + '</span><select id="f-' + name + '" data-in="' + name + '"><option value="">Pick one</option>' + list.map((x) => '<option' + (s[name] === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>';
  const sheets = {
    growEntry: { tall: true, draw(s) {
      const e = G && find(s.v); if (!e) return null;
      const part = (h, t) => (t ? '<h2 class="sec">' + h + '</h2><div class="card"><p>' + esc(t) + '</p></div>' : '');
      return { title: esc(e.title), body: '<p class="hint" style="margin:0 4px;text-align:center">' + [date(e.date), esc(e.area), esc(e.status)].filter(Boolean).join(', ') + '</p>' + part('What changed', e.what) + part('Why', e.why) + part('Since then', e.after) + (e.by ? '<p class="hint">Added by ' + esc(e.by) + '</p>' : ''),
        act: (G.claude ? btn('What does this mean?', 'grow_about', { v: s.v, cls: 'go' }) : '') + (e.kind === 'log' ? btn('Change it', 'grow_edit', { v: e.id }) : '') };
    } },
    growEdit: { tall: true, draw: (s) => ({ title: s.id ? 'Change this entry' : 'Add a change', body: field('What changed, in a few words', 'title', s, { max: 120 }) + field('Date', 'date', s, { type: 'date' }) + choose('Area', 'area', s, G ? G.areas : []) + choose('Status', 'status', s, G ? G.statuses : []) + field('Details', 'what', s, { area: 1, max: 600 }) + field('Why', 'why', s, { area: 1, max: 400, note: 'Your reason. Leave it empty if you’re not sure.' }) + field('What happened since', 'after', s, { area: 1, max: 400 }) + '<p class="hint">Saved to your Google Sheet. No customer names.</p>', act: btn('Save', 'grow_save', { cls: 'go', wait: s.wait, off: s.wait }) }) }
  };
  const actions = {
    grow_load: load, grow_more() { shown += 30; again(); },
    grow_month(v) { month = month === v ? '' : v; k.draw(); },
    grow_list(v) { ask(v, { list: v }); },
    grow_ask() { if (question.trim().length < 3) return k.toast('Type a question first.', true); ask('q', { question }); },
    grow_mean(v) { const x = answers[on].items[Number(v)]; question = 'You said: "' + x.title + '. ' + x.why + '" What does that mean for me, and what should I do about it?'; ask('q', { question }); },
    grow_about(v) { const e = find(v); question = 'What does this change mean for the business, and did it seem to help? "' + e.title + '", ' + date(e.date) + '.'; k.close(1, () => ask('q', { question })); },
    async grow_copy() { try { await navigator.clipboard.writeText(plain(answers[on])); k.toast('Copied'); } catch (e) { k.toast('Couldn’t copy it.', true); } },
    grow_entry(v) { k.openSheet('growEntry', { v }); },
    grow_new() { k.openSheet('growEdit', { date: G.today, status: 'Live' }); },
    grow_edit(v) { const e = G.entries.find((x) => x.id === v); k.openSheet('growEdit', Object.assign({ back: 2 }, e)); },
    async grow_save() {
      const s = k.top(), entry = {}; for (const f of ['id', 'date', 'area', 'status', 'title', 'what', 'why', 'after', 'by']) entry[f] = s[f] || '';
      s.wait = true; k.drawSheet(s);
      const r = await k.call({ action: 'save', entry });
      s.wait = false;
      if (r.error) { k.toast(k.words(r), true); return k.drawSheet(s); }
      G.entries = r.entries; G.decisions = r.decisions;
      k.close(s.back || 1, () => { k.toast('Saved'); k.draw(); });
    }
  };
  document.addEventListener('input', (e) => {
    const n = e.target.dataset && e.target.dataset.grow; if (!n || !G) return;
    const v = e.target.value;
    if (n === 'question') { question = v; return; }
    shown = 12;
    if (n === 'q') q = v; else if (n === 'area') area = v; else if (n === 'status') status = v; else if (n === 'month') { month = v; return k.draw(); } else if (n === 'what') what = v || 'all';
    again();
  });
  return { draw, load, clear, sheets, actions, has: () => !!G };
};
