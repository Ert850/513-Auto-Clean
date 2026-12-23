/* Service pages: "What does yours look like?" and the photo wall
   (web/scripts/work-wall.mjs writes both). */
(function () {
  var all = function (sel, el) { return [].slice.call((el || document).querySelectorAll(sel)); };

  var tabs = all('.wk-tile');
  function pick(i, focus) {
    tabs.forEach(function (t, k) {
      t.setAttribute('aria-selected', String(k === i));
      t.tabIndex = k === i ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = k !== i;
    });
    if (focus) tabs[i].focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () {
      pick(i);
      var box = document.getElementById(t.getAttribute('aria-controls')).getBoundingClientRect();
      if (box.top > window.innerHeight * 0.6) t.closest('.wk-tiles').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    t.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      pick((i + d + tabs.length) % tabs.length, true);
    });
  });

  var grid = document.querySelector('.wk-grid');
  if (!grid) return;
  var step = Number(grid.getAttribute('data-first')) || 12;
  var cards = all('.wk-card', grid), more = document.querySelector('.wk-more');
  var chips = all('.wk-chips button'), group = '', limit = step;
  function matching() { return cards.filter(function (c) { return !group || c.getAttribute('data-g') === group; }); }
  function draw() {
    var on = matching();
    cards.forEach(function (c) { var k = on.indexOf(c); c.hidden = k < 0 || k >= limit; });
    more.hidden = on.length <= limit;
  }
  chips.forEach(function (b) {
    b.addEventListener('click', function () {
      group = b.getAttribute('data-wk'); limit = step;
      chips.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      draw();
    });
  });
  more.addEventListener('click', function () {
    var first = matching()[limit];
    limit += step * 2; draw();
    if (first) first.focus({ preventScroll: true });
  });

  var big = document.querySelector('.wk-big'), at = 0;
  if (!big || !big.showModal) return;
  var imgs = all('img', big);
  function show(i) {
    var on = matching(); at = (i + on.length) % on.length;
    var c = on[at], id = c.getAttribute('data-id'), small = all('img', c);
    ['before', 'after'].forEach(function (side, k) {
      imgs[k].src = 'images/work-' + id + '-' + side + '-900.webp';
      imgs[k].alt = small[k].alt;
    });
  }
  cards.forEach(function (c) { c.addEventListener('click', function () { show(matching().indexOf(c)); big.showModal(); }); });
  big.querySelector('.wk-x').addEventListener('click', function () { big.close(); });
  big.querySelector('.wk-prev').addEventListener('click', function () { show(at - 1); });
  big.querySelector('.wk-next').addEventListener('click', function () { show(at + 1); });
  big.addEventListener('click', function (e) { if (e.target === big) big.close(); });
  big.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') show(at - 1); if (e.key === 'ArrowRight') show(at + 1); });
})();
