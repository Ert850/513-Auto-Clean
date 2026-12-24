/* The owner's Books (docs/BOOKS.md): the numbers, the charts and what needs a
   look. Drawn with js/crew.js's own pieces (`k`). The maths is all on the
   server (netlify/functions/_books.mjs); this shows it and never adds up money
   that the server didn't. Charts are plain SVG: tap, hover or use the arrow
   keys for the exact number, and each has a table. */
window.TeamBooks = (k) => {
  'use strict';
  const { esc, icon, chev, btn, link, empty, field, bill } = k;
  let B = null, year = '', month = '', bad = null, busy = false, asked = 0;
  let pick = {}, tables = {};

  const usd = (c) => (c < 0 ? '−' : '') + k.usd(Math.abs(c));
  const pct = (bp) => (bp / 100).toFixed(1).replace(/\.0$/, '').replace('-', '−') + '%';
  const rate = (m) => (m / 10).toFixed(1).replace(/\.0$/, '') + ' cents a mile';
  const mName = k.fmt({ month: 'long' }), mShort = k.fmt({ month: 'short' }), noon = k.noon;
  const nameOf = (m, f) => (f || mName)(noon(m + '-15'));
  const date = (d) => k.shortDate(noon(d)) + (d.slice(0, 4) === B.today.slice(0, 4) ? '' : ', ' + d.slice(0, 4));
  const label = () => (month ? nameOf(month) + ' ' + year : year);
  const now = () => (month ? B.months.find((m) => m.month === month) : B.total);
  const inTime = (e) => !month || e.day.slice(0, 7) === month;
  /** The months there's anything to say about: none after this one. */
  const months = () => B.months.filter((m) => m.month <= B.today.slice(0, 7));

  // ---- getting it ------------------------------------------------------------
  const got = (r) => { if (r.year === (year || r.year)) { B = r; year = r.year; bad = null; } };
  /** What's stored shows at once; then the server looks at the calendars, the payments and the sheet. */
  async function load(force) {
    const n = ++asked, want = year || undefined;
    busy = true; k.draw();
    if (!B || B.year !== year) { const r = await k.call({ action: 'view', year: want }); if (n !== asked) return; if (r.error) bad = r; else got(r); k.draw(); }
    const r = await k.call({ action: 'refresh', year: want, force: !!force });
    if (n !== asked) return;
    busy = false;
    if (!r.error) got(r); else if (!B) bad = r; else if (force) k.toast(k.words(r), true);
    k.draw();
  }
  function clear() { asked++; B = bad = null; year = month = ''; pick = {}; tables = {}; busy = false; }
  function go(v) { const y = v.slice(0, 4), other = y !== year; month = v.length > 4 ? v : ''; year = y; pick = {}; if (other) { B = null; load(); } else k.draw(); }

  // ---- charts ----------------------------------------------------------------
  // One color per thing, the same everywhere. Four of the light ones are pale, so every chart also has its words and a table.
  const HUES = { cogs: 1, equipment: 2, marketing: 3, office: 4, miles: 5, payroll: 6, fees: 7, repairs: 8 };
  const hue = (c) => 'var(--c' + (HUES[c] || 0) + ')';
  const H = 196, L = 46, R = 10, T = 12, BOT = 24;
  let W = 320, full = 320, half = 320;
  const short = (c) => { const d = Math.abs(c) / 100, s = d >= 10000 ? Math.round(d / 1000) + 'K' : d >= 1000 ? (d / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : Math.round(d); return (c < 0 ? '−' : '') + '$' + s; };
  /** Round steps that hold the lowest and the highest, with zero always in it. */
  function scale(vals, fmt) {
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), raw = (hi - lo || 100) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw);
    const a = Math.floor(lo / step + 1e-9) * step, b = Math.max(a + step, Math.ceil(hi / step - 1e-9) * step), y = (v) => T + (b - v) / (b - a) * (H - T - BOT), ticks = [];
    for (let v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v));
    return { y, grid: ticks.map((v) => '<line class="' + (v === 0 ? 'zero' : 'grid') + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text x="' + (L - 7) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + fmt(v) + '</text>').join('') };
  }
  const slot = (n) => (W - L - R) / n, mid = (i, n) => L + slot(n) * (i + .5);
  /** A bar from zero, round only at its far end. */
  function bar(x, w, y0, y1, cls) {
    const up = y1 <= y0, h = Math.abs(y1 - y0), r = Math.min(4, w / 2, h);
    if (h < .5) return '<rect class="' + cls + '" x="' + (x - w / 2).toFixed(1) + '" y="' + (y0 - 1).toFixed(1) + '" width="' + w.toFixed(1) + '" height="2"/>';
    const s = up ? 1 : -1, l = x - w / 2, e = x + w / 2;
    return '<path class="' + cls + '" d="M' + l.toFixed(1) + ' ' + y0.toFixed(1) + 'V' + (y1 + s * r).toFixed(1) + 'Q' + l.toFixed(1) + ' ' + y1.toFixed(1) + ' ' + (l + r).toFixed(1) + ' ' + y1.toFixed(1) + 'H' + (e - r).toFixed(1) + 'Q' + e.toFixed(1) + ' ' + y1.toFixed(1) + ' ' + e.toFixed(1) + ' ' + (y1 + s * r).toFixed(1) + 'V' + y0.toFixed(1) + 'Z"/>';
  }
  const svg = (name, inner) => '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(name) + '">' + inner + '</svg>';
  const xNames = (ms, at) => B.months.map((m, i) => '<text x="' + mid(i, 12).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle"' + (i === at ? ' class="on"' : '') + '>' + (W > 430 ? nameOf(m.month, mShort) : nameOf(m.month, mShort)[0]) + '</text>').join('');
  const band = (i, n) => '<rect class="band" x="' + (mid(i, n) - slot(n) / 2).toFixed(1) + '" width="' + slot(n).toFixed(1) + '" y="' + T + '" height="' + (H - T - BOT) + '"/>';
  const key = (c, name, v, line) => '<span class="bk-n"><i style="background:' + c + '"' + (line ? ' class="line"' : '') + '></i>' + name + ' <b class="num">' + v + '</b></span>';
  const dots = (pts, i, c) => '<path fill="none" stroke="' + c + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="' + pts.map((p, j) => (j ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('') + '"/>' + (pts[i] ? '<circle class="ring" cx="' + pts[i][0].toFixed(1) + '" cy="' + pts[i][1].toFixed(1) + '" r="5" fill="' + c + '"/>' : '');
  /** The month a chart by month talks about: the one tapped, the one the page is on, or the newest. */
  const at = (id, n) => { const w = month ? Number(month.slice(5)) - 1 : n - 1; return Math.min(n - 1, pick[id] === undefined ? w : pick[id]); };

  /** The waterfall's steps. One per entry while they fit, then one per day, week or month. */
  function steps() {
    const list = B.entries.filter((e) => inTime(e) && e.inCents - e.outCents), most = Math.floor((W - L - R) / 7);
    const week = (d) => new Date(noon(d) - new Date(noon(d)).getUTCDay() * 86400000).toISOString().slice(0, 10);
    const by = [['entry', (e) => e.id, (e) => date(e.day) + ', ' + title(e)], ['day', (e) => e.day, (e) => date(e.day)], ['week', (e) => week(e.day), (e) => 'Week of ' + date(week(e.day))], ['month', (e) => e.day.slice(0, 7), (e) => nameOf(e.day.slice(0, 7))]];
    for (const [size, id, name] of by) {
      const m = new Map();
      for (const e of list) { const g = m.get(id(e)) || { name: name(e), day: e.day }; g.to = e.runCents; m.set(id(e), g); }
      if (m.size > most && size !== 'month') continue;
      // A year goes on from the one before. A month on its own starts from nothing, or its steps would be too small to see.
      const start = list.length ? list[0].runCents - (list[0].inCents - list[0].outCents) : 0, zero = month ? start : 0;
      let run = start - zero;
      return { size, list: [...m.values()].map((g) => { const x = Object.assign(g, { from: run, change: g.to - zero - run, to: g.to - zero }); run = x.to; return x; }) };
    }
  }
  const CHARTS = {
    lines: { title: 'Money in and costs', by: 'By month', count: () => months().length,
      draw(i) {
        const ms = months(), s = scale(ms.flatMap((m) => [m.inCents, m.costCents]), short), pts = (f) => ms.map((m, j) => [mid(j, 12), s.y(f(m))]);
        return { read: '<b>' + nameOf(ms[i].month) + '</b>' + key(hue('cogs'), 'In', usd(ms[i].inCents), 1) + key(hue('equipment'), 'Costs', usd(ms[i].costCents), 1), body: band(i, 12) + s.grid + dots(pts((m) => m.costCents), i, hue('equipment')) + dots(pts((m) => m.inCents), i, hue('cogs')) + xNames(ms, i) };
      }, table: () => [['Month', 'In', 'Costs'], ...months().map((m) => [nameOf(m.month), usd(m.inCents), usd(m.costCents)])] },
    profit: { title: 'Profit', by: 'By month', count: () => months().length,
      draw(i) { const ms = months(), s = scale(ms.map((m) => m.profitCents), short); return { read: '<b>' + nameOf(ms[i].month) + '</b><span class="bk-n"><b class="num">' + usd(ms[i].profitCents) + '</b></span>', body: band(i, 12) + s.grid + ms.map((m, j) => bar(mid(j, 12), Math.min(24, slot(12) - 6), s.y(0), s.y(m.profitCents), 'ink')).join('') + xNames(ms, i) }; },
      table: () => [['Month', 'Profit'], ...months().map((m) => [nameOf(m.month), usd(m.profitCents)])] },
    costs: { title: 'Where costs went', by: '', count: () => slices().length, table: () => [['Kind', 'Costs', 'Share'], ...slices().map((x) => [x.name, usd(x.cents), pct(x.bp)])] },
    margin: { title: 'Gross margin', by: 'What’s left of each dollar of work after job supplies', count: () => months().length,
      draw(i) { const ms = months(), s = scale(ms.map((m) => m.marginBp || 0), (v) => Math.round(v / 100).toString().replace('-', '−') + '%'); return { read: '<b>' + nameOf(ms[i].month) + '</b><span class="bk-n"><b class="num">' + (ms[i].marginBp === null ? 'No work' : pct(ms[i].marginBp)) + '</b></span>', body: band(i, 12) + s.grid + ms.map((m, j) => (m.marginBp === null ? '' : bar(mid(j, 12), Math.min(24, slot(12) - 6), s.y(0), s.y(m.marginBp), 'ink'))).join('') + xNames(ms, i) }; },
      table: () => [['Month', 'Gross margin'], ...months().map((m) => [nameOf(m.month), m.marginBp === null ? 'No work' : pct(m.marginBp)])] },
    total: { title: 'Profit so far', by: 'Everything added up since the books begin', count: () => months().length,
      draw(i) { const ms = months(), s = scale(ms.map((m) => m.runCents), short); return { read: '<b>End of ' + nameOf(ms[i].month) + '</b><span class="bk-n"><b class="num">' + usd(ms[i].runCents) + '</b></span>', body: band(i, 12) + s.grid + dots(ms.map((m, j) => [mid(j, 12), s.y(m.runCents)]), i, 'var(--ink)') + xNames(ms, i) }; },
      table: () => [['End of', 'Profit so far'], ...months().map((m) => [nameOf(m.month), usd(m.runCents)])] },
    flow: { title: 'Money in and out', by: '', count: () => steps().list.length,
      draw(i) {
        const { list } = steps(), n = list.length, s = scale(list.flatMap((x) => [x.from, x.to]), short), w = Math.max(2, Math.min(24, slot(n) - 2)), x = list[i], names = [0, Math.floor((n - 1) / 2), n - 1].filter((v, j, a) => a.indexOf(v) === j);
        return { read: '<b>' + esc(x.name) + '</b>' + key(x.change < 0 ? hue('equipment') : hue('cogs'), x.change < 0 ? 'Out' : 'In', usd(Math.abs(x.change))) + '<span class="bk-n">Total after <b class="num">' + usd(x.to) + '</b></span>',
          body: band(i, n) + s.grid + list.map((g, j) => { const y = Math.min(s.y(g.from), s.y(g.to)), h = Math.max(1.5, Math.abs(s.y(g.from) - s.y(g.to))); return '<rect x="' + (mid(j, n) - w / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(2, w / 3).toFixed(1) + '" fill="' + (g.change < 0 ? hue('equipment') : hue('cogs')) + '"/>'; }).join('') + (n > 2 ? names : []).map((j) => '<text x="' + (j === 0 ? L : j === n - 1 ? W - R : mid(j, n)).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (j === 0 ? 'start' : j === n - 1 ? 'end' : 'middle') + '">' + k.shortDate(noon(list[j].day)) + '</text>').join('') };
      }, table: () => [['When', 'In or out', 'Total after'], ...steps().list.map((x) => [x.name, (x.change > 0 ? '+' : '') + usd(x.change), usd(x.to)])] }
  };
  /** Costs by kind, in the same order and color every time. The ones with no color of their own are gray. */
  function slices() {
    const t = now(), all = Object.values(t.costs).reduce((n, c) => n + Math.max(0, c), 0);
    return Object.keys(HUES).concat(Object.keys(B.cats).filter((c) => !HUES[c])).filter((c) => t.costs[c] > 0).map((c) => ({ c, name: B.cats[c], cents: t.costs[c], bp: Math.round(t.costs[c] * 10000 / all), part: t.costs[c] / all }));
  }
  function pie() {
    const list = slices(), i = pick.costs, S = 184, r = 88, hole = 54;
    let a = -Math.PI / 2;
    const p = (rad, t) => (S / 2 + rad * Math.cos(t)).toFixed(2) + ' ' + (S / 2 + rad * Math.sin(t)).toFixed(2);
    const cuts = list.map((x, j) => {
      const b = a + Math.min(x.part, .9999) * 2 * Math.PI, big = x.part > .5 ? 1 : 0, d = 'M' + p(r, a) + 'A' + r + ' ' + r + ' 0 ' + big + ' 1 ' + p(r, b) + 'L' + p(hole, b) + 'A' + hole + ' ' + hole + ' 0 ' + big + ' 0 ' + p(hole, a) + 'Z';
      a = b;
      return '<path data-slice="' + j + '" class="cut' + (i !== undefined && i !== j ? ' dim' : '') + '" fill="' + hue(x.c) + '" d="' + d + '"/>';
    }).join('');
    const on = list[i];
    return '<div class="pie"><div class="ringed"><svg viewBox="0 0 ' + S + ' ' + S + '" width="' + S + '" height="' + S + '" role="img" aria-label="Costs by kind">' + cuts + '</svg><p aria-live="polite"><b class="num">' + (on ? usd(on.cents) : usd(now().costCents)) + '</b><span>' + (on ? esc(on.name) : 'All costs') + '</span></p></div>' +
      '<ul>' + list.map((x, j) => '<li><button type="button" data-do="book_list" data-v="cat:' + x.c + '"' + (i === j ? ' class="on"' : '') + '><i style="background:' + hue(x.c) + '"></i><span>' + esc(x.name) + '</span><b class="num">' + usd(x.cents) + '</b><small class="num">' + pct(x.bp) + '</small></button></li>').join('') + '</ul></div>';
  }
  function inside(id) {
    W = id === 'flow' ? full : half;
    const c = CHARTS[id], n = c.count(), t = tables[id];
    const top = '<h3><span>' + c.title + '</span>' + (n ? '<button type="button" class="link plain" data-do="book_table" data-v="' + id + '" aria-label="' + c.title + ', ' + (t ? 'show the chart' : 'show a table') + '">' + (t ? 'Chart' : 'Table') + '</button>' : '') + '</h3>';
    if (!n) return top + '<p class="none">Nothing in ' + label() + ' yet.</p>';
    if (t) { const rows = c.table(); return top + '<div class="tbl"><table class="ways-tax num"><thead><tr>' + rows[0].map((x) => '<th scope="col">' + x + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(1).map((r) => '<tr>' + r.map((x) => '<td>' + esc(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'; }
    if (id === 'costs') return top + pie();
    const d = c.draw(id === 'flow' ? Math.min(n - 1, pick.flow === undefined ? n - 1 : pick.flow) : at(id, n));
    const by = id === 'flow' ? { entry: 'Each entry', day: 'Each day', week: 'Each week', month: 'Each month' }[steps().size] + (month ? ', adding up from $0' : ', with the running total') : c.by;
    return top + '<p class="by">' + by + '</p><p class="read" aria-live="polite">' + d.read + '</p><div class="plot" tabindex="0" role="group" aria-label="' + c.title + '. Left and right arrow keys move along it.">' + svg(c.title, d.body) + '</div>';
  }
  const chart = (id) => '<section class="card chart" data-chart="' + id + '">' + inside(id) + '</section>';
  function choose(id, i) {
    const box = document.querySelector('[data-chart="' + id + '"]'); if (!box || pick[id] === i) return;
    const had = document.activeElement && box.contains(document.activeElement);
    pick[id] = i; box.innerHTML = inside(id);
    if (had) { const p = box.querySelector('.plot'); if (p) p.focus({ preventScroll: true }); }
  }
  const spot = (e) => {
    if (!B || !e.target.closest) return;
    const box = e.target.closest('[data-chart]'); if (!box) return;
    const id = box.dataset.chart, cut = e.target.dataset && e.target.dataset.slice;
    if (cut !== undefined) return choose(id, Number(cut));
    const p = e.target.closest('.plot'); if (!p) return;
    W = id === 'flow' ? full : half;
    const n = CHARTS[id].count(), r = p.firstChild.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width, by = id === 'flow' ? n : 12;
    choose(id, Math.max(0, Math.min(n - 1, Math.floor((x - L) / slot(by)))));
  };
  document.addEventListener('click', spot);
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') spot(e); });
  document.addEventListener('keydown', (e) => {
    const p = B && e.target.closest && e.target.closest('.plot'), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!p || !step) return;
    e.preventDefault();
    const id = p.closest('[data-chart]').dataset.chart;
    W = id === 'flow' ? full : half;
    const n = CHARTS[id].count(), was = id === 'flow' ? (pick.flow === undefined ? n - 1 : pick.flow) : at(id, n);
    choose(id, Math.max(0, Math.min(n - 1, was + step)));
  });
  let sized = 0;
  addEventListener('resize', () => { clearTimeout(sized); sized = setTimeout(() => { if (B && document.querySelector('[data-chart]')) k.draw(); }, 150); });

  // ---- one entry, in words ---------------------------------------------------
  const from = (e) => ({ app: 'Team app', sheet: 'Sheet row ' + e.row, hand: 'Typed in', bill: 'Repeating bill' })[e.src];
  const title = (e) => (e.kind === 'miles' ? (e.team ? 'Helper’s drive' : 'Drive') + ', ' + e.miles + ' miles' : e.customer || e.note) || (e.kind === 'cost' ? B.cats[e.cat] || B.cats.none : e.kind === 'refund' ? 'Refund' : e.priceCents ? 'Job' : 'Tip');
  const tipsOf = (e) => (e.tipOwnerCents || 0) + (e.tipTeamCents || 0) + (e.tipCashCents || 0);
  const row = (e, end) => '<button type="button" class="row" data-do="book_entry" data-v="' + esc(e.id) + '"><div><b>' + esc(title(e)) + '</b><span>' + date(e.day) + ', ' + (e.kind === 'refund' ? 'refund' : e.kind === 'cost' && title(e) !== B.cats[e.cat] ? esc(B.cats[e.cat] || B.cats.none).toLowerCase() : from(e).replace(/^./, (x) => x.toLowerCase())) + '</span></div><span class="end num">' + end + '</span>' + chev + '</button>';

  // ---- what needs a look -----------------------------------------------------
  const ODD = { business: 'It has no business picked.', day: 'It has no date.', amount: 'It has no amount, or words where a number goes.', type: 'It isn’t marked as income, an expense or mileage.' };
  /** Each one: its name on the list, what it says when it's opened, and the answers. */
  function asks(l) {
    const e = l.row, answer = (t, v, o) => btn(t, 'book_answer', Object.assign({ v }, o));
    const card = (h, x, amount) => '<div class="card"><h3><span>' + h + '</span><span class="num">' + amount + '</span></h3><p>' + esc(title(x)) + '<br><span class="soft">' + date(x.day) + '</span></p></div>';
    const size = (x) => (x.kind === 'cost' ? usd(x.costCents) : x.kind === 'miles' ? x.miles + ' miles' : usd((x.priceCents || 0) + (x.taxCents || 0) + (x.tipCents || tipsOf(x))));
    if (l.what === 'same') return { icon: 'all', title: 'Same thing twice?', sub: size(e) + ', ' + date(l.day), body: '<p class="hint" style="margin:4px 4px 12px">One is on your sheet and one is in this app. Only the app’s counts until you say.</p>' + card('Sheet row ' + e.row, e, size(e)) + card('Team app', Object.assign({ customer: l.other.note }, l.other), size(l.other)), act: answer('Same one, count it once', 'same', { cls: 'go' }) + answer('Two different ones, count both', 'different') };
    if (l.what === 'twin') return { icon: 'all', title: 'Two rows look alike', sub: size(e) + ', ' + date(l.day), body: '<p class="hint" style="margin:4px 4px 12px">Same day, same amount, both on your sheet. Both count now.</p>' + card('Sheet row ' + l.other.row, l.other, size(l.other)) + card('Sheet row ' + e.row, e, size(e)), act: answer('They’re two, count both', 'keep', { cls: 'go' }) + answer('Count it once', 'drop') };
    if (l.what === 'cat') return { icon: 'gear', title: 'What was this cost for?', sub: usd(e.costCents) + ', ' + date(l.day), body: card(from(e), e, usd(e.costCents)) + '<div class="ways" style="margin-top:14px">' + B.pick.map((c) => '<button type="button" class="sm" data-do="book_answer" data-v="' + c + '">' + B.cats[c] + '</button>').join('') + '</div>', act: '' };
    if (l.what === 'tip') return { icon: 'cash', title: 'Whose tip was this?', sub: usd(tipsOf(e)) + ', ' + esc(e.customer), body: '<p class="hint" style="margin:4px 4px 12px">You and a helper both worked this job.</p>' + card(from(e), e, usd(tipsOf(e))), act: answer('Mine', 'mine') + answer('Half each', 'split') + answer('Theirs', 'theirs') };
    if (l.what === 'unpaid') return { icon: 'cash', title: 'No payment for ' + esc(k.first(e.customer)) + '’s job', sub: usd(e.allCents) + ', ' + date(l.day), body: card('Job', e, usd(e.allCents)) + '<p class="hint">If they paid, open the job and add the payment. It lands in the books by itself.</p>', act: btn('Open the job', 'job', { v: e.ref, cls: 'go' }) + answer('They didn’t pay', 'yes') };
    if (l.what === 'gap') return { icon: 'days', title: 'Was there one in ' + nameOf(l.day.slice(0, 7)) + '?', sub: usd(e.costCents) + ', ' + esc(B.cats[e.cat] || B.cats.none).toLowerCase(), body: '<p class="hint" style="margin-top:4px">A ' + usd(e.costCents) + ' cost is in ' + l.times + ' other months, but not in ' + nameOf(l.day.slice(0, 7)) + '. Check your bank, then add it here or on your sheet.</p>' + card('Last one before it', e, usd(e.costCents)), act: btn('Add it', 'book_gap', { cls: 'go' }) + answer('There wasn’t one', 'no') };
    if (l.what === 'rate') return l.milli ? { icon: 'road', title: 'The mileage rate changed', sub: rate(l.milli) + ' from ' + date(l.from), body: '<p class="hint" style="margin-top:4px">The IRS rate for business miles went to ' + rate(l.milli) + ' on ' + date(l.from) + '. Your books use ' + rate(l.nowMilli) + '. <a href="https://www.irs.gov/tax-professionals/standard-mileage-rates" target="_blank" rel="noopener">See it on irs.gov</a></p>', act: btn('Use it from ' + date(l.from), 'book_rate_yes', { cls: 'go' }) + answer('Keep ' + rate(l.nowMilli), 'no') }
      : { icon: 'road', title: 'Check the ' + l.from.slice(0, 4) + ' mileage rate', sub: 'Still ' + rate(l.nowMilli), body: '<p class="hint" style="margin-top:4px">A new year often has a new rate. Look it up on <a href="https://www.irs.gov/tax-professionals/standard-mileage-rates" target="_blank" rel="noopener">irs.gov</a> and type it here.</p>' + field('Cents a mile from ' + date(l.from), 'rate', k.top() || {}, { mode: 'decimal', max: 5, hint: String(l.nowMilli / 10) }), act: btn('Save', 'book_rate_yes', { cls: 'go' }) + answer('It’s still ' + rate(l.nowMilli), 'no') };
    if (l.what === 'drive') return { icon: 'road', title: l.drive.miles + ' miles for ' + (l.drive.team ? 'a helper' : 'you'), sub: date(l.day) + ', ' + esc(l.drive.names.map(k.first).join(', ')), body: '<p class="hint" style="margin-top:4px">Worked out from where the jobs were on ' + date(l.day) + ': ' + esc(l.drive.names.join(', then ')) + '. ' + (l.drive.home ? 'It has the drive there and back in it.' : 'It’s only the drives between jobs.') + (l.drive.team ? ' A helper’s miles are kept here but aren’t a cost: that’s in payroll.' : '') + '</p>' + field('Miles', 'miles', k.top() || {}, { mode: 'decimal', max: 6, hint: String(l.drive.miles) }), act: btn('Yes, that’s right', 'book_drive', { v: 'yes', cls: 'go' }) + btn('Don’t count it', 'book_drive', { v: '' }) };
    const o = l.odd, sum = o.why === 'total', tip = o.why === 'tip';
    return { icon: 'warn', title: sum ? 'Row ' + o.row + ' doesn’t add up' : tip ? 'Row ' + o.row + ' has a big tip' : 'Row ' + o.row + ' isn’t counted', sub: sum ? usd(o.gotCents) + ' received, the parts make ' + usd(o.addsCents) : tip ? usd(o.gotCents) + ' on a ' + usd(o.addsCents) + ' job' : ODD[o.why], body: '<p class="hint" style="margin-top:4px">' + (sum ? 'On your sheet, row ' + o.row + (o.day ? ' (' + date(o.day) + ')' : '') + ' says ' + usd(o.gotCents) + ' was received. The price, tax, tip and card fee on it make ' + usd(o.addsCents) + '. It’s counted by its parts.' : tip ? 'On your sheet, row ' + o.row + ' (' + date(o.day) + ') has a ' + usd(o.gotCents) + ' tip on a ' + usd(o.addsCents) + ' job. Was some of it the price? It’s counted as a tip.' : 'On your sheet, row ' + o.row + '. ' + ODD[o.why]) + ' Fix it on the sheet and it updates here.</p>', act: answer(sum || tip ? 'It’s right as it is' : 'Leave it out', 'yes') };
  }
  const lookRow = (l) => { const a = asks(l); return '<button type="button" class="row" data-do="book_ask" data-v="' + esc(l.key) + '"><span class="dot warn">' + icon(a.icon, 22) + '</span><div><b>' + a.title + '</b><span>' + a.sub + '</span></div>' + chev + '</button>'; };

  // ---- the page --------------------------------------------------------------
  const SHEET = { sheet_key: 'The site has no Google service account to read your sheet with.', sheet_share: 'Google won’t let us open your sheet. Share it with the service account as a Viewer.', sheet_api: 'The Google Sheets API isn’t switched on for the service account’s project.', wrong_tab: 'That isn’t the “Form Responses 1” tab, or its columns have moved.', sheet_down: 'Google didn’t answer about your sheet.' };
  const FIX = { through: () => { const t = B.sheet.through, x = [['money in', t.income], ['costs', t.cost], ['miles', t.miles]].filter((y) => y[1]); return x.length ? 'Your sheet goes up to: ' + x.map((y) => y[0] + ' ' + date(y[1])).join(', ') + '.' : ''; } };
  function draw() {
    const wide = document.getElementById('app'), st = getComputedStyle(wide), room = Math.min(wide.clientWidth, innerWidth) - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
    full = Math.max(240, Math.floor(room - 32)); half = room >= 720 ? Math.floor((room - 14) / 2 - 32) : full;
    const h = k.head('What came in and what it cost', 'Books', busy ? '<span class="spin" role="status" aria-label="Checking for anything new"></span>' : '');
    if (!B && !bad && !busy) setTimeout(load); // however the page was reached
    if (!B) return h + (bad ? empty('cloud', 'Couldn’t load the books', k.words(bad)) + link('Try again', 'book_load') : k.skeleton());
    const t = now(), all = B.years.flatMap((y) => [y].concat(Array.from({ length: 12 }, (_, i) => y + '-' + String(12 - i).padStart(2, '0')).filter((m) => m <= B.today.slice(0, 7)))), list = B.years.slice().reverse().flatMap((y) => all.filter((x) => x.slice(0, 4) === y));
    const cur = month || year, line = list.filter((x) => (x.length > 4) === !!month).sort(), i = line.indexOf(cur), arrow = (n, ic, name) => '<button type="button" class="round" data-do="book_go" data-v="' + (line[i + n] || '') + '" aria-label="' + name + '"' + (line[i + n] ? '' : ' style="visibility:hidden"') + '>' + icon(ic) + '</button>';
    let b = '<div class="weeknav">' + arrow(-1, 'back', 'Earlier') + '<label class="when"><span class="vh">Month or year</span><select id="b-when">' + list.map((x) => '<option value="' + x + '"' + (x === cur ? ' selected' : '') + '>' + (x.length > 4 ? nameOf(x) + ' ' + x.slice(0, 4) : 'All of ' + x) + '</option>').join('') + '</select>' + icon('chev') + '</label>' + arrow(1, 'chev', 'Later') + '</div>';
    if (B.sheet.error) b += '<button type="button" class="note" data-do="book_set">' + icon('warn') + '<span>' + SHEET[B.sheet.error] + (B.sheet.rows ? ' Showing it as it was ' + date(k.isoDay(B.sheet.at)) + '.' : '') + '</span></button>';
    if (!B.calendar) b += '<button type="button" class="note" data-do="book_load">' + icon('warn') + '<span>A calendar didn’t answer, so jobs may be missing. Tap to try again.</span></button>';
    const tile = (what, v, name, sub) => '<button type="button" data-do="book_list" data-v="' + what + '"><b class="num">' + v + '</b><span>' + name + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</button>';
    b += '<div class="stats four tiles">' + tile('profit', usd(t.profitCents), 'Profit', t.costs.equipment ? usd(t.profitCents + t.costs.equipment) + ' before equipment' : '') + tile('in', usd(t.inCents), 'Money in', k.plural(t.jobs, 'job')) + tile('cost', usd(t.costCents), 'Costs') + tile('tax', usd(t.taxCents), 'Sales tax held', 'Not in profit') + tile('tips', usd(t.tipsCents), 'Your tips', t.passCents ? usd(t.passCents) + ' more was helpers’' : '') + '</div>';
    if (B.look.length) b += '<h2 class="sec">Needs a look<small>' + B.look.length + '</small></h2><div class="list">' + B.look.slice(0, 3).map(lookRow).join('') + (B.look.length > 3 ? '<button type="button" class="row" data-do="book_looks"><div><b>See all ' + B.look.length + '</b></div>' + chev + '</button>' : '') + '</div>';
    b += '<div class="add2">' + btn('Add a cost', 'book_cost', { icon: 'add' }) + btn('Monthly bills', 'book_bills', { icon: 'days' }) + '</div>';
    if (!B.entries.length) b += '<div style="height:14px"></div>' + empty('week', 'Nothing in ' + year + ' yet', 'Payments marked in this app and paid on the website show up by themselves.');
    else b += '<h2 class="sec">Charts</h2><div class="charts">' + ['flow', 'lines', 'profit', 'costs', 'margin', 'total'].map(chart).join('') + '</div>';
    b += '<h2 class="sec">More</h2><div class="list"><button type="button" class="row" data-do="taxes" data-v="' + (month || (year === B.today.slice(0, 4) ? '' : year + '-12')) + '"><div><b>Sales tax report</b><span>Each month, by county</span></div>' + chev + '</button><button type="button" class="row" data-do="book_set"><div><b>Sheet, miles and answers</b><span>' + (B.sheet.rows ? k.plural(B.sheet.rows, 'row') + ' from your sheet' : 'Your sheet isn’t in here yet') + '</span></div>' + chev + '</button></div>' +
      '<h2 class="sec">Spreadsheets</h2><div class="csvs two2">' + btn(month ? nameOf(month) : 'This month', 'book_csv', { v: month || (year === B.today.slice(0, 4) ? B.today.slice(0, 7) : year + '-12') }) + btn('All of ' + year, 'book_csv', { v: '' }) + '</div>' +
      '<p class="hint">Estimates, not a tax return. Miles are a cost worked out from a rate, not cash you spent. ' + FIX.through() + '</p>';
    return h + b;
  }

  // ---- sheets ----------------------------------------------------------------
  const LISTS = {
    in: ['Money in', (e) => e.inCents, () => { const t = now(); return [['Work', t.salesCents], t.compCents && ['Card fees customers paid', t.compCents], ['Your tips', t.tipsCents], t.passCents && ['Helpers’ tips, paid out in payroll', t.passCents], ['Money in', t.inCents, 1]]; }, (t) => (t.refundCents ? usd(t.refundCents) + ' of refunds is already taken off. ' : '') + 'Sales tax isn’t in it. Gift cards count when they’re used on a job.'],
    cost: ['Costs', (e) => e.outCents, () => slices().map((x) => [x.name, x.cents]).concat([['Costs', now().costCents, 1]]), () => ''],
    profit: ['Profit', (e) => e.inCents - e.outCents, () => [['Money in', now().inCents], ['Costs', -now().costCents], ['Profit', now().profitCents, 1]], () => 'Sales tax isn’t on either side.'],
    tax: ['Sales tax held', (e) => e.taxCents || 0, () => [['Sales tax held', now().taxCents, 1]], () => 'Collected for the state, so it isn’t yours to count. Nothing here says if it’s been sent in.'],
    tips: ['Tips', tipsOf, () => { const t = now(); return [['Yours', t.tipsCents], ['Helpers’, paid out in payroll', t.passCents], ['Helpers’ cash tips, kept by them', t.teamCashCents]]; }, () => 'Helpers’ cash tips aren’t counted as money in.']
  };
  const sheets = {
    bookList: { tall: true, draw(s) {
      if (!B) return null;
      const cat = s.what.startsWith('cat:') && s.what.slice(4), x = cat ? [B.cats[cat], (e) => (cat === 'fees' ? (e.feeCents || 0) + (e.kind === 'cost' && e.cat === 'fees' ? e.costCents : 0) : cat === 'miles' ? (e.kind === 'miles' ? e.outCents : 0) : e.kind === 'cost' && (B.cats[e.cat] ? e.cat : 'none') === cat ? e.costCents : 0), () => [[B.cats[cat], now().costs[cat] || 0, 1]], () => (cat === 'miles' ? k.plural(now().miles, 'mile') + ', ' + B.rates.map((r) => rate(r.milli)).join(', then ') + '.' : '')] : LISTS[s.what];
      const list = B.entries.filter((e) => inTime(e) && x[1](e)).reverse(), more = x[3](now());
      return { title: x[0] + ', ' + label(), body: '<div class="card">' + bill(x[2]().filter(Boolean)) + '</div>' + (more ? '<p class="hint">' + more + '</p>' : '') + '<h2 class="sec">Behind it<small>' + list.length + '</small></h2>' + (list.length ? '<div class="list">' + list.map((e) => row(e, usd(x[1](e)))).join('') + '</div>' : empty('ok', 'Nothing here', 'No entries in ' + label() + '.')) };
    } },
    bookEntry: { draw(s) {
      const e = B && B.entries.find((x) => x.id === s.id); if (!e) return null;
      const mine = e.src === 'hand' || e.src === 'bill', rows = [e.priceCents && ['Job', e.priceCents], e.compCents && ['Card fee they paid', e.compCents], e.taxCents && ['Sales tax, held', e.taxCents], e.tipOwnerCents && ['Your tip', e.tipOwnerCents], e.tipTeamCents && ['Helper’s tip', e.tipTeamCents], e.tipCashCents && ['Helper’s cash tip', e.tipCashCents], e.feeCents && ['Card fee', -e.feeCents], e.kind === 'cost' && ['Cost', e.costCents], e.kind === 'miles' && ['Miles at the rate', e.outCents]].filter(Boolean);
      const old = (e.log || []).slice().reverse().map((l) => '<div class="row"><div><b>' + date(k.isoDay(l.at)) + (l.by ? ', ' + esc(k.first(l.by)) : '') + '</b><span>Was: ' + Object.keys(l.was).map((w) => (/Cents$/.test(w) ? ({ priceCents: 'price', costCents: 'cost', taxCents: 'tax', feeCents: 'fee' }[w] || 'tip') + ' ' + usd(l.was[w] || 0) : w === 'cat' ? esc(B.cats[l.was[w]] || 'no category') : w === 'day' ? date(l.was[w]) : w === 'miles' ? l.was[w] + ' miles' : w === 'void' ? 'taken out' : w === 'note' ? '“' + esc(l.was[w] || 'no note') + '”' : '')).filter(Boolean).join(', ') + '</span></div></div>').join('');
      return { title: esc(title(e)), body: '<p class="hint" style="margin:0 4px 12px;text-align:center">' + date(e.day) + ', ' + from(e) + '</p><div class="card">' + bill(rows) + '</div>' + (e.kind === 'miles' && e.customer ? '<p class="hint">' + esc(e.customer) + '</p>' : '') + (e.note && title(e) !== e.note ? '<p class="hint">' + esc(e.note) + '</p>' : '') + (s.pic ? '<img class="shot" src="' + s.pic + '" alt="Receipt">' : e.photo ? link('See the receipt', 'book_receipt', e.id) : '') + (old ? '<h2 class="sec">Changed</h2><div class="list">' + old + '</div>' : '') + (mine ? '' : '<p class="hint">' + (e.src === 'sheet' ? 'Change it on your sheet and it updates here.' : e.kind === 'miles' ? '' : 'Change it on the job and it updates here.') + '</p>'),
        act: mine ? btn('Change it', 'book_cost', { v: e.id, cls: 'go' }) + btn('Take it out', 'book_remove', { v: e.id }) : e.ref ? btn('Open the job', 'job', { v: e.ref }) : '' };
    } },
    bookCost: { draw(s) {
      const cats = '<label class="f"><span>What kind</span><select id="f-cat" data-in="cat"><option value="">Pick one</option>' + B.pick.map((c) => '<option value="' + c + '"' + (s.cat === c ? ' selected' : '') + '>' + B.cats[c] + '</option>').join('') + '</select></label>', every = s.monthly;
      return { title: s.id ? (every ? 'Change this bill' : 'Change this cost') : every ? 'New monthly bill' : 'Add a cost', body: field('Amount', 'amount', s, { mode: 'decimal', max: 10, hint: '0.00' }) + cats + field('What for', 'note', s, { max: 120, hint: every ? 'Insurance' : 'Towels' }) +
        (every ? field('Day of the month', 'dayOfMonth', s, { mode: 'numeric', max: 2, hint: '1 to 31', note: s.id ? 'Changes count from the next one. Past ones stay as they are.' : 'It adds itself on that day, or on the last day of a shorter month.' }) : field('Date', 'day', s, { type: 'date' }) + '<label class="f"><span>Receipt photo, if you have one</span><span class="btn pickfile">' + icon('camera', 22) + '<span id="b-shot">' + (s.photo || s.had ? 'Photo added' : 'Add a photo') + '</span><input type="file" accept="image/*" data-file="photo" class="vh"></span></label>'),
        act: btn('Save', 'book_save', { cls: 'go', wait: s.wait, off: s.wait || !k.cents(s.amount || '') || !s.cat || (every && !(String(s.note || '').trim() && s.dayOfMonth)) }) + (every && s.id ? btn(s.paused ? 'Start it again' : 'Pause it', 'book_pause', { off: s.wait }) : '') };
    } },
    bookBills: { draw: () => ({ title: 'Monthly bills', body: '<p class="hint" style="margin:4px 4px 12px">These add themselves every month.</p>' + (B.bills.length ? '<div class="list">' + B.bills.map((b) => '<button type="button" class="row" data-do="book_bill" data-v="' + b.id + '"><div><b>' + esc(b.note) + '</b><span>' + (b.paused ? 'Paused' : 'Day ' + b.dayOfMonth + ', next in ' + nameOf(b.next)) + '</span></div><span class="end num">' + usd(b.costCents) + '</span>' + chev + '</button>').join('') + '</div>' : empty('days', 'No monthly bills yet', 'Insurance, software, phone: add each one once.')), act: btn('Add a bill', 'book_bill', { cls: 'go' }) }) },
    bookLooks: { tall: true, draw: () => (B ? { title: 'Needs a look', body: B.look.length ? '<div class="list">' + B.look.map(lookRow).join('') + '</div>' : empty('ok', 'All done', 'Nothing needs a look.') } : null) },
    bookAsk: { draw(s) { const l = B && B.look.find((x) => x.key === s.key); if (!l) return null; const a = asks(l); return { title: a.title, body: a.body, act: a.act }; } },
    bookSet: { tall: true, draw(s) {
      if (!B) return null;
      const x = B.sheet, said = { same: 'Same one', different: 'Two different ones', keep: 'Count both', drop: 'Count once', mine: 'Mine', split: 'Half each', theirs: 'Theirs', no: 'No' };
      return { title: 'Sheet, miles and answers', body: '<h2 class="sec" style="margin-top:6px">Your accounting sheet</h2><div class="card"><p>' + (x.on ? (x.error ? SHEET[x.error] : 'Read from Google by itself. This app can’t change it.') : 'Not connected to Google. You can bring it in as a file.') + (x.rows ? ' ' + k.plural(x.rows, 'row') + (x.at ? ', read ' + date(k.isoDay(x.at)) : '') + '.' : '') + (B.aside ? ' ' + k.plural(B.aside, 'row') + ' in ' + year + ' matched the app and counted once.' : '') + '</p></div><label class="btn pickfile" style="margin-top:10px">' + (s.wait === 'csv' ? '<span class="spin"></span>' : icon('add', 22)) + '<span>Bring in a CSV file</span><input type="file" accept=".csv,text/csv" data-file="csv" class="vh"></label><p class="hint">On the sheet: open the Form Responses 1 tab, then File, Download, Comma Separated Values. A new file replaces the last one.</p>' +
        '<h2 class="sec">Mileage rate</h2><div class="list">' + B.rates.map((r) => '<div class="row"><div><b>' + rate(r.milli) + '</b><span>From ' + date(r.from) + '</span></div></div>').join('') + '</div>' + field('New rate, in cents', 'rate', s, { mode: 'decimal', max: 5, hint: '72.5' }) + field('From', 'rateFrom', s, { type: 'date' }) + '<div style="height:10px"></div>' + btn('Save the rate', 'book_rate', { off: s.wait }) +
        '<h2 class="sec">Drives to count</h2><div class="seg" role="group" aria-label="Drives to count">' + [['', 'Between jobs'], ['yes', 'Home and back too']].map((o) => '<button type="button" data-do="book_home" data-v="' + o[0] + '" aria-pressed="' + (B.home === !!o[0]) + '">' + o[1] + '</button>').join('') + '</div><p class="hint">' + (B.routes ? 'Miles are worked out from the jobs’ addresses. You only say yes.' : 'Google Maps isn’t set up here, so miles aren’t worked out yet.') + ' Whether the drive from home counts depends on where your business is based. Ask a tax person if you’re not sure.</p>' +
        (B.answers.length ? '<h2 class="sec">Your answers</h2><div class="list">' + B.answers.map((a) => '<div class="row"><div><b>' + esc(a.label || 'An answer') + '</b><span>' + esc(said[a.v] || B.cats[a.v] || 'Looked at') + ', ' + date(k.isoDay(a.at)) + '</span></div><button type="button" class="link" data-do="book_undo" data-v="' + esc(a.key) + '">Undo</button></div>').join('') + '</div>' : '') };
    } }
  };

  // ---- buttons ---------------------------------------------------------------
  /** Sends one change. The answer is the whole page again, so every number moves together. */
  async function send(s, body, then, wait) {
    s.wait = wait || true; k.drawSheet(s);
    const r = await k.call(Object.assign({ year }, body));
    s.wait = false;
    if (r.error) { k.toast(k.words(r), true); k.drawSheet(s); return false; }
    got(r);
    if (then) done(s.back || 1, then); else { k.draw(); k.drawSheet(s); }
    return true;
  }
  /** Closes what's finished and shows the new numbers on the page and on the sheet that's left. */
  const done = (n, t) => k.close(n, () => { k.toast(t); k.draw(); if (k.top()) k.drawSheet(k.top()); });
  const plain = (c) => (c / 100).toFixed(2);
  const look = (s) => B.look.find((l) => l.key === s.key);
  const actions = {
    book_load() { load(true); }, book_go: go,
    book_table(v) { tables[v] = !tables[v]; k.draw(); },
    book_list(v) { k.openSheet('bookList', { what: v }); }, book_entry(v) { k.openSheet('bookEntry', { id: v }); },
    book_looks() { k.openSheet('bookLooks'); }, book_ask(v) { k.openSheet('bookAsk', { key: v }); }, book_bills() { k.openSheet('bookBills'); },
    book_set() { k.openSheet('bookSet', { rateFrom: B.today }); },
    book_answer(v) { const s = k.top(), l = look(s), a = asks(l); return send(s, { action: 'answer', key: l.key, value: v, label: (a.title + ' ' + a.sub).replace(/<[^>]*>/g, '') }, 'Saved'); },
    book_undo(v) { return send(k.top(), { action: 'answer', key: v, value: '' }); },
    book_drive(v) { const s = k.top(), l = look(s); return send(s, { action: 'drive', id: l.drive.id, yes: !!v, miles: s.miles ? Number(s.miles) : undefined }, v ? 'Miles added' : 'Not counted'); },
    book_rate_yes() { const s = k.top(), l = look(s); return send(s, { action: 'settings_save', rate: l.milli ? l.milli / 10 : Number(s.rate), from: l.from }, 'Saved'); },
    async book_rate() { const s = k.top(); if (await send(s, { action: 'settings_save', rate: Number(s.rate), from: s.rateFrom })) { s.rate = ''; k.toast('Saved'); k.drawSheet(s); } },
    book_home(v) { return send(k.top(), { action: 'settings_save', home: !!v }); },
    book_cost(v) {
      const e = v && B.entries.find((x) => x.id === v), o = e ? { id: e.id, amount: plain(e.costCents), cat: e.cat, note: e.note, day: e.day, had: e.photo } : { tap: k.newId(), day: B.today };
      k.openSheet('bookCost', o);
    },
    book_gap() { const l = look(k.top()); k.openSheet('bookCost', { tap: k.newId(), day: l.day, amount: plain(l.row.costCents), cat: l.row.cat, note: l.row.note || '', back: 2 }); },
    book_bill(v) { const b = B.bills.find((x) => x.id === v); k.openSheet('bookCost', b ? { monthly: true, id: b.id, amount: plain(b.costCents), cat: b.cat, note: b.note, dayOfMonth: String(b.dayOfMonth), paused: b.paused } : { monthly: true, tap: k.newId() }); },
    book_save() {
      const s = k.top(), same = { id: s.id, tap: s.tap, amount: s.amount, cat: s.cat, note: s.note };
      return send(s, Object.assign(same, s.monthly ? { action: 'bill_save', dayOfMonth: s.dayOfMonth, paused: !!s.paused } : { action: 'cost_save', day: s.day, photo: s.photo }), 'Saved');
    },
    book_pause() { const s = k.top(); s.paused = !s.paused; return actions.book_save(); },
    book_remove(v) { k.openSheet('sure', { title: 'Take this cost out?', text: 'It leaves every total. A note that it was here is kept.', button: 'Take it out', yes: async (s) => { const r = await k.call({ action: 'cost_remove', id: v, year }); if (r.error) { s.wait = false; k.drawSheet(s); return k.toast(k.words(r), true); } got(r); done(2, 'Taken out'); } }); },
    async book_receipt(v) { const s = k.top(), r = await k.call({ action: 'receipt', id: v }); if (r.error) return k.toast(k.words(r), true); s.pic = 'data:' + r.mime + ';base64,' + r.data; k.drawSheet(s); },
    async book_csv(v) { k.save(await k.call({ action: 'export', year, month: v })); }
  };
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'b-when') return go(e.target.value);
    const what = e.target.dataset && e.target.dataset.file, f = what && e.target.files[0], s = k.top();
    if (!f || !s) return;
    e.target.value = '';
    if (what === 'photo') { try { s.photo = await k.shrink(f); k.drawSheet(s); } catch (x) { k.toast('That photo couldn’t be read.', true); } return; }
    if (f.size > 4000000) return k.toast(k.words({ error: 'too_big' }), true);
    if (await send(s, { action: 'sheet_csv', csv: await f.text() }, '', 'csv')) k.toast(k.plural(B.sheet.rows, 'row') + ' read');
  });
  return { draw, load, clear, sheets, actions, count: () => (B ? B.look.length : 0) };
};
