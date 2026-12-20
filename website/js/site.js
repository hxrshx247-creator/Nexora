/* Nexora · page orchestration: hero thread intro, section reveals, How-it-works thread,
   dashboard charts and the ENG-41 star. No libraries. */
(function () {
  var root = document.documentElement;
  var reduce = root.classList.contains('reduce');
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, parent) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  /* ---------------- Intro: the hero thread draws itself (<= 1.2 s) ----------------
     The headline is in the page and visible from first paint; only the thread animates.
     Once per session. Reduced motion, or any failure, shows the thread already drawn. */
  var introT = 0;
  function finishIntro() {
    clearTimeout(introT);
    root.classList.add('intro-done');
    root.classList.remove('intro', 'intro-run');
    removeEventListener('keydown', onKey);
  }
  function onKey(e) { if (e.key === 'Escape') finishIntro(); }
  function runIntro() {
    root.classList.add('intro'); root.classList.remove('intro-run', 'intro-done');
    void document.body.offsetWidth; // commit the undrawn state, then draw
    requestAnimationFrame(function () {
      root.classList.add('intro-run');
      addEventListener('keydown', onKey);
      introT = setTimeout(finishIntro, 1300);
    });
  }
  $('#introSkip').addEventListener('click', finishIntro);
  try { sessionStorage.setItem('nx-intro', '1'); } catch (e) {}
  if (root.classList.contains('intro')) {
    try { runIntro(); } catch (e) { finishIntro(); }
  }
  $('#replayIntro').addEventListener('click', function () {
    if (reduce) return;
    scrollTo({ top: 0, behavior: 'auto' });
    runIntro();
  });

  /* ---------------- Nav ---------------- */
  var nav = $('#nav');
  function navState() { nav.classList.toggle('is-solid', scrollY > 40); }
  addEventListener('scroll', navState, { passive: true }); navState();

  /* ---------------- One reveal on scroll: fade + 10px rise, 500 ms, 60 ms stagger, once ---------------- */
  var REVEAL = '.section-head, .statement__grid > *, .recall, .stage__text, .stage__visual, .ftile, .viz, .evidence .caption, .discover__copy, .star, .ints li, .close__inner';
  $$(REVEAL).forEach(function (el) { el.classList.add('reveal'); });
  $$('.reveal').forEach(function (el) {
    var sib = Array.prototype.filter.call(el.parentNode.children, function (c) { return c.classList.contains('reveal'); });
    el.style.transitionDelay = Math.min(sib.indexOf(el), 4) * 60 + 'ms';
  });
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 }) : null;
  $$('.reveal, .stage').forEach(function (el) { io ? io.observe(el) : el.classList.add('is-in'); });

  /* ---------------- How it works: one thread through the stages ---------------- */
  var track = $('#howTrack');
  var paths = { ghost: $('#howGhost'), line: $('#howLine'), f1: $('#howFray1'), f2: $('#howFray2'), ok: $('#howOk') };
  var segs = [];
  function buildThread() {
    var tr = track.getBoundingClientRect();
    var pts = $$('.stage__node', track).map(function (n) {
      var r = n.getBoundingClientRect();
      return { x: r.left + r.width / 2 - tr.left, y: r.top + r.height / 2 - tr.top };
    });
    if (pts.length < 4) return;
    var compact = innerWidth <= 820;
    var P1 = pts[0], P2 = pts[1], P3 = pts[2], P4 = pts[3];
    var stages = $$('.stage', track).map(function (n) { var r = n.getBoundingClientRect(); return { top: r.top - tr.top, bottom: r.bottom - tr.top }; });
    var S = { x: P1.x, y: P1.y - (compact ? 80 : 160) };
    var E = { x: compact ? P4.x : tr.width / 2, y: tr.height + 10 };
    // Route between stages through the gutter, never across copy: down, across in the gap, down.
    function route(a, b, gapY) {
      var dx = b.x - a.x;
      if (Math.abs(dx) < 2) return ' L ' + b.x + ' ' + b.y;
      var r = Math.min(90, Math.abs(dx) / 2, (gapY - a.y) * .8, (b.y - gapY) * .8), sx = dx > 0 ? 1 : -1;
      return ' L ' + a.x + ' ' + (gapY - r) +
        ' Q ' + a.x + ' ' + gapY + ', ' + (a.x + sx * r) + ' ' + gapY +
        ' L ' + (b.x - sx * r) + ' ' + gapY +
        ' Q ' + b.x + ' ' + gapY + ', ' + b.x + ' ' + (gapY + r) +
        ' L ' + b.x + ' ' + b.y;
    }
    function gap(i) { return (stages[i].bottom + stages[i + 1].top) / 2; }
    // Connect: the thread passes INC-3's stage and loops once (recurrence), then carries on
    var L = compact ? 14 : 34, side = compact ? 1 : -1;
    var loop = ' C ' + P2.x + ' ' + (P2.y + L * 1.6) + ', ' + (P2.x + side * L * 2.2) + ' ' + (P2.y + L * 1.5) + ', ' + (P2.x + side * L * 1.9) + ' ' + (P2.y + L * .4)
             + ' C ' + (P2.x + side * L * 1.6) + ' ' + (P2.y - L * .7) + ', ' + (P2.x + side * L * .1) + ' ' + (P2.y - L * .2) + ', ' + P2.x + ' ' + (P2.y + L * 2.6);
    var P2b = { x: P2.x, y: P2.y + L * 2.6 };
    var main = 'M ' + S.x + ' ' + S.y + ' L ' + P1.x + ' ' + P1.y + route(P1, P2, gap(0)) + loop + route(P2b, P3, gap(1));
    // Assess → Follow through: evidence missing, so the thread frays into two broken strands
    var g2 = gap(2), fray1 = 'M ' + P3.x + ' ' + P3.y + route(P3, P4, g2);
    var o = 4, fray2 = 'M ' + (P3.x + o) + ' ' + (P3.y + 6) + route({ x: P3.x + o, y: P3.y + 6 }, { x: P4.x + o, y: P4.y - 4 }, g2 + o);
    // Verified: the path stabilises and runs straight on
    var ok = 'M ' + P4.x + ' ' + P4.y + (compact ? ' L ' + E.x + ' ' + E.y : route(P4, E, (stages[3].bottom + E.y) / 2));
    paths.ghost.setAttribute('d', main + route(P3, P4, g2).replace(/^/, ' M ' + P3.x + ' ' + P3.y) + ' ' + ok);
    paths.line.setAttribute('d', main); paths.f1.setAttribute('d', fray1); paths.f2.setAttribute('d', fray2); paths.ok.setAttribute('d', ok);
    segs = [
      { el: paths.line, a: S.y, b: P3.y, draw: true },
      { el: paths.f1, a: P3.y, b: P4.y, draw: false },
      { el: paths.f2, a: P3.y, b: P4.y, draw: false },
      { el: paths.ok, a: P4.y, b: E.y, draw: true }
    ];
    segs.forEach(function (s) {
      if (!s.draw) return;
      s.len = s.el.getTotalLength();
      s.el.style.strokeDasharray = s.len + ' ' + s.len;
    });
    drawThread();
  }
  var ticking = false;
  function drawThread() {
    ticking = false;
    var tr = track.getBoundingClientRect(), probe = innerHeight * 0.62 - tr.top;
    segs.forEach(function (s) {
      var p = reduce ? 1 : Math.max(0, Math.min(1, (probe - s.a) / (s.b - s.a)));
      if (s.draw) s.el.style.strokeDashoffset = (s.len * (1 - p)).toFixed(1);
      else s.el.classList.toggle('is-on', p > 0.05);
    });
  }
  if (track) {
    addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(drawThread); } }, { passive: true });
    var rt; addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(buildThread, 120); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(buildThread); else buildThread();
    addEventListener('load', buildThread);
  }

  /* ---------------- Data: incidents by service ---------------- */
  var INCIDENTS = [
    { k: 'INC-1', s: 'auth-service', t: 1, sum: 'Login failures after cert rotation', fx: ['VERIFIED', 'RELEASED'] },
    { k: 'INC-2', s: 'notifications-worker', t: 2, sum: 'Push notifications delayed 2 h', fx: ['MERGED', 'OPEN'] },
    { k: 'INC-3', s: 'payments-api', t: 3, sum: 'Checkout timeouts, DB pool exhausted', fx: ['NEV', 'OVERDUE'] },
    { k: 'INC-4', s: 'payments-api', t: 4, sum: 'Duplicate charge on retry', fx: ['VERIFIED'] },
    { k: 'INC-5', s: 'notifications-worker', t: 5, sum: 'Password reset emails not sent', fx: ['NEV', 'VERIFIED'] },
    { k: 'INC-6', s: 'auth-service', t: 6, sum: 'Session drops on deploy', fx: ['OPEN', 'OVERDUE'] },
    { k: 'INC-7', s: 'payments-api', t: 7.4, sum: 'Checkout requests timing out at peak', fx: [], hot: true }
  ];
  var STAGE = {
    VERIFIED: { c: 'var(--verified)', l: 'Verified' }, RELEASED: { c: 'var(--soft-iris)', l: 'Released' },
    MERGED: { c: 'var(--soft-iris)', l: 'Merged' }, OPEN: { c: 'var(--ash)', l: 'Open' },
    OVERDUE: { c: 'var(--overdue)', l: 'Overdue' }, NEV: { c: 'var(--unverified)', l: 'Closed without evidence' }
  };
  var LANES = ['auth-service', 'notifications-worker', 'payments-api'];
  var tl = $('#timeline');
  function buildTimeline() {
    if (!tl) return;
    tl.innerHTML = '';
    var W = tl.clientWidth, compact = W < 560, H = compact ? 420 : 400;
    tl.style.height = H + 'px';
    var padL = compact ? 8 : 150, padR = compact ? 16 : 40, top = compact ? 84 : 56, laneGap = (H - top - 150) / (LANES.length - 1);
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H }, tl);
    var X = function (t) { return padL + (t - 0.6) / (7.4 - 0.6) * (W - padL - padR); };
    var Y = function (lane) { return top + LANES.indexOf(lane) * laneGap; };
    LANES.forEach(function (ln) {
      svg('line', { x1: padL - (compact ? 0 : 12), x2: W - padR + 16, y1: Y(ln), y2: Y(ln), class: 'tl-lane' }, s);
      var t = svg('text', { x: compact ? padL : 0, y: compact ? Y(ln) - 42 : Y(ln) + 4, class: 'tl-lbl' }, s); t.textContent = ln;
    });
    svg('line', { x1: padL, x2: W - padR + 16, y1: H - 22, y2: H - 22, class: 'tl-grid' }, s);
    var lx = svg('text', { x: padL, y: H - 4, class: 'tl-x' }, s); lx.textContent = 'earlier';
    var rx = svg('text', { x: W - padR + 16, y: H - 4, class: 'tl-x', 'text-anchor': 'end' }, s); rx.textContent = 'now';
    // recurrence arcs: INC-7 loops back to INC-3 (0.90); INC-4 scores 0.47, under the 0.50 threshold
    var a7 = { x: X(7.4), y: Y('payments-api') }, a3 = { x: X(3), y: Y('payments-api') }, a4 = { x: X(4), y: Y('payments-api') };
    var dep = 92;
    var weak = svg('path', { d: 'M ' + a7.x + ' ' + (a7.y + 9) + ' C ' + a7.x + ' ' + (a7.y + dep * .75) + ', ' + a4.x + ' ' + (a4.y + dep * .75) + ', ' + a4.x + ' ' + (a4.y + 30), class: 'tl-arc tl-arc--weak' }, s);
    var arc = svg('path', { d: 'M ' + a7.x + ' ' + (a7.y + 9) + ' C ' + (a7.x + 10) + ' ' + (a7.y + dep * 1.3) + ', ' + a3.x + ' ' + (a3.y + dep * 1.3) + ', ' + a3.x + ' ' + (a3.y + 30), class: 'tl-arc' }, s);
    var al = svg('text', { x: (a7.x + a3.x) / 2 + 5, y: a3.y + dep + 24, class: 'tl-arc-lbl', 'text-anchor': 'middle' }, s); al.textContent = 'recurrence · match 0.90';
    if (!compact) { var al4 = svg('text', { x: a4.x + 16, y: a4.y + 5, class: 'tl-x' }, s); al4.textContent = '0.47, under 0.50'; }
    // nodes, with their fixes as small marks underneath
    var tip = document.createElement('div'); tip.className = 'tip'; tl.appendChild(tip);
    INCIDENTS.forEach(function (inc) {
      var x = X(inc.t), y = Y(inc.s);
      inc.fx.forEach(function (f, i) {
        var mx = x - (inc.fx.length - 1) * 6 + i * 12;
        svg('rect', { x: mx - 3.5, y: y + 16, width: 7, height: 7, transform: 'rotate(45 ' + mx + ' ' + (y + 19.5) + ')', fill: f === 'VERIFIED' ? STAGE[f].c : 'none', stroke: STAGE[f].c, 'stroke-width': 1.2 }, s);
      });
      var n = svg('circle', { cx: x, cy: y, r: inc.hot ? 8 : 6, class: 'tl-node' + (inc.hot ? ' tl-node--hot' : ''), tabindex: 0, role: 'button', 'aria-label': inc.k + ', ' + inc.s + ': ' + inc.sum }, s);
      var below = compact && inc.k === 'INC-4';
      var k = svg('text', { x: x, y: below ? y + 42 : y - 16, class: 'tl-key', 'text-anchor': 'middle' }, s); k.textContent = inc.k;
      function show() {
        var fx = inc.fx.length ? inc.fx.map(function (f) { return STAGE[f].l; }).join(', ') : 'new, matched to INC-3';
        tip.innerHTML = '';
        var b = document.createElement('b'); b.textContent = inc.k + ' · ' + inc.s; tip.appendChild(b);
        tip.appendChild(document.createTextNode(inc.sum));
        var f = document.createElement('div'); f.className = 'mono'; f.style.cssText = 'font-size:12px;color:var(--text-3);margin-top:8px'; f.textContent = 'fixes: ' + fx; tip.appendChild(f);
        tip.style.left = Math.max(110, Math.min(W - 110, x)) + 'px'; tip.style.top = (y - 8) + 'px'; tip.classList.add('is-on');
      }
      function hide() { tip.classList.remove('is-on'); }
      n.addEventListener('mouseenter', show); n.addEventListener('mouseleave', hide);
      n.addEventListener('focus', show); n.addEventListener('blur', hide);
    });
  }
  buildTimeline();
  var rtl; addEventListener('resize', function () { clearTimeout(rtl); rtl = setTimeout(buildTimeline, 150); });

  /* ---------------- Data: fixes by evidence stage ---------------- */
  var bars = $('#stagebars');
  [['Verified', 3, 's-verified', true], ['Released', 1, 's-released'], ['Merged', 1, 's-merged'], ['Open', 2, 's-open'], ['Overdue', 2, 's-overdue'], ['Closed without evidence', 2, 's-nev']].forEach(function (r, i) {
    var li = document.createElement('li');
    var l = document.createElement('span'); l.className = 'lbl'; l.textContent = r[0];
    var cells = document.createElement('span'); cells.className = 'cells ' + r[2]; cells.setAttribute('aria-hidden', 'true');
    for (var j = 0; j < r[1]; j++) { var c = document.createElement('i'); if (r[3]) c.className = 'f'; cells.appendChild(c); }
    var n = document.createElement('span'); n.className = 'n'; n.textContent = r[1];
    li.appendChild(l); li.appendChild(cells); li.appendChild(n); bars.appendChild(li);
  });

  /* ---------------- Star: look past Done ---------------- */
  var star = $('#star'), btn = $('#starBtn'), panel = $('#starPanel'), hideT;
  function setStar(open) {
    clearTimeout(hideT);
    btn.setAttribute('aria-expanded', String(open));
    btn.querySelector('.sr-only').textContent = open ? 'Close the evidence behind ENG-41' : 'Reveal the evidence behind ENG-41';
    if (open) { panel.hidden = false; requestAnimationFrame(function () { star.classList.add('is-open'); }); }
    else { star.classList.remove('is-open'); hideT = setTimeout(function () { panel.hidden = true; }, reduce ? 0 : 700); }
  }
  btn.addEventListener('click', function () { setStar(btn.getAttribute('aria-expanded') !== 'true'); });
  star.addEventListener('keydown', function (e) { if (e.key === 'Escape' && star.classList.contains('is-open')) { setStar(false); btn.focus(); } });
  /* the star follows the scroll: it unveils as its section comes into view and
     conceals again when you scroll back up above it */
  if ('IntersectionObserver' in window && !reduce) {
    new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var open = star.classList.contains('is-open');
        if (e.intersectionRatio >= 0.5 && !open) setStar(true);
        else if (e.intersectionRatio < 0.2 && e.boundingClientRect.top > 0 && open) setStar(false);
      });
    }, { threshold: [0, 0.2, 0.5] }).observe(star);
  } else setStar(true);
})();
