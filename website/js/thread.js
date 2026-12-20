/* ============================================================
   NEXORA · the page thread (round 2)
   One continuous line from the hero to the closing headline. Every section
   graphic is a stop on it: hero thread → recall → how it works → down past
   features and the dashboard → straight through ENG-41 → the closing
   headline, where it resolves in green.
   Two ambient strands sit behind it at other depths (parallax). Near the
   cursor the thread brightens. Reduced motion: static. Touch: no cursor.
   ============================================================ */
(function () {
  'use strict';
  var host = document.getElementById('spine');
  if (!host || !document.createElementNS) return;

  var NS = 'http://www.w3.org/2000/svg';
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function f(n) { return Math.round(n * 10) / 10; }

  /* layers: far strand, near strand, main thread, cursor-lit copy */
  var defs = $('svg.sprite defs') || $('defs');
  var layers = {};
  ['far', 'near', 'main', 'lit'].forEach(function (k) {
    layers[k] = el('svg', { class: 'spine__layer spine__layer--' + k, 'aria-hidden': 'true', focusable: 'false' }, host);
  });

  /* gradients live in the shared sprite defs so every layer can use them */
  function grad(id) {
    var g = document.getElementById(id);
    if (g) g.parentNode.removeChild(g);
    return el('linearGradient', { id: id, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
  }

  /* ---------- geometry helpers (document coordinates) ---------- */
  var bodyTop = 0;
  function docRect(node) {
    var r = node.getBoundingClientRect();
    return { left: r.left + scrollX, right: r.right + scrollX, top: r.top - bodyTop, bottom: r.bottom - bodyTop, width: r.width, height: r.height };
  }
  function docPoint(path, len) {
    var p = path.getPointAtLength(len), m = path.getScreenCTM();
    if (!m) return null;
    var q = new DOMPoint(p.x, p.y).matrixTransform(m);
    return { x: q.x + scrollX, y: q.y - bodyTop };
  }
  function ends(path) {
    var L = path.getTotalLength();
    return { a: docPoint(path, 0), b: docPoint(path, L) };
  }

  /* orthogonal route with generously rounded corners: the same gutter
     grammar the How-it-works thread uses */
  function poly(pts, r, move) {
    var d = move ? 'M' + f(pts[0].x) + ' ' + f(pts[0].y) : '';
    for (var i = 1; i < pts.length - 1; i++) {
      var p0 = pts[i - 1], p = pts[i], p1 = pts[i + 1];
      var l1 = Math.hypot(p.x - p0.x, p.y - p0.y), l2 = Math.hypot(p1.x - p.x, p1.y - p.y);
      if (l1 < .5 || l2 < .5) continue;
      var rr = Math.min(r, l1 / 2, l2 / 2);
      var a = { x: p.x - (p.x - p0.x) / l1 * rr, y: p.y - (p.y - p0.y) / l1 * rr };
      var b = { x: p.x + (p1.x - p.x) / l2 * rr, y: p.y + (p1.y - p.y) / l2 * rr };
      d += 'L' + f(a.x) + ' ' + f(a.y) + 'Q' + f(p.x) + ' ' + f(p.y) + ' ' + f(b.x) + ' ' + f(b.y);
    }
    var z = pts[pts.length - 1];
    return d + 'L' + f(z.x) + ' ' + f(z.y);
  }
  function P(x, y) { return { x: x, y: y }; }

  /* ---------- build ---------- */
  var built = null;
  /* measure the settled layout: scroll-reveal offsets would shift the stops */
  function build() {
    var root = document.documentElement;
    root.classList.add('nx-measure');
    try { buildNow(); } finally { root.classList.remove('nx-measure'); }
  }
  function buildNow() {
    bodyTop = document.body.getBoundingClientRect().top;
    var W = document.documentElement.clientWidth;
    var H = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
    host.style.width = W + 'px'; host.style.height = H + 'px';
    for (var k in layers) {
      layers[k].setAttribute('width', W); layers[k].setAttribute('height', H);
      layers[k].setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      while (layers[k].firstChild) layers[k].removeChild(layers[k].firstChild);
    }

    var hero = $('.hero'), heroPath = $('#heroPath'), heroSvg = $('#heroThread');
    var recA = $('.recall .recall__a'), recB = $('.recall .recall__b'), recFrame = $('#recallFrame');
    var howLine = $('#howLine'), howOk = $('#howOk'), track = $('#howTrack');
    var node = $('#unfoldBtn .unfold__dot') || $('#unfoldBtn');
    var em = $('#closeEm'), closeT = $('#close-title');
    if (!hero || !heroPath || !recA || !recB || !howLine || !howOk || !howLine.getAttribute('d') || !howOk.getAttribute('d') || !em) return;

    /* lanes: inside the page gutters, clear of every text column */
    var wr = $('.statement .wrap'), cs = getComputedStyle(wr), wrr = wr.getBoundingClientRect();
    var cl = wrr.left + parseFloat(cs.paddingLeft), cr = wrr.right - parseFloat(cs.paddingRight);
    var laneL = Math.max(9, cl - Math.min(44, cl * .5));
    var laneR = Math.min(W - 9, cr + Math.min(44, (W - cr) * .5));
    var R = Math.min(90, W * .07);
    var mobile = W <= 820;

    /* 1 · where the hero thread leaves its frame */
    var hr = docRect(hero), sr = docRect(heroSvg);
    var clipBottom = Math.min(hr.bottom, sr.bottom) - 1;
    var L = heroPath.getTotalLength(), h0 = null;
    for (var s = L * .5; s <= L; s += 4) {
      var q = docPoint(heroPath, s);
      if (q && q.y >= clipBottom) { h0 = q; break; }
    }
    if (!h0) h0 = docPoint(heroPath, L);
    h0.x = Math.min(h0.x, W - 4);

    var ra = ends(recA).a, rb = ends(recB).b, rf = docRect(recFrame);
    var hs = ends(howLine).a, he = ends(howOk).b, tr = docRect(track);
    var nr = docRect(node), nc = P((nr.left + nr.right) / 2, (nr.top + nr.bottom) / 2);
    var rects = em.getClientRects(), last = rects[rects.length - 1];
    var ux0 = last.left + scrollX, ux1 = last.right + scrollX, uy = last.bottom - bodyTop + 16;
    var ct = docRect(closeT);

    var d = '';
    /* hero → recall: down the right gutter, across the gap above the frame, into INC-3's thread */
    var yA = rf.top - Math.max(22, Math.min(40, (rf.top - docRect($('.statement__grid')).bottom) / 2));
    if (mobile) {
      /* the hero thread sits in a band above the headline: leave it sideways, into the right gutter */
      d += 'M' + f(h0.x) + ' ' + f(h0.y) + 'C' + f(h0.x) + ' ' + f(h0.y + 6) + ' ' + f(laneR) + ' ' + f(h0.y + 2) + ' ' + f(laneR) + ' ' + f(h0.y + 70);
      d += poly([P(laneR, h0.y + 70), P(laneR, yA), P(laneL, yA), P(laneL, ra.y), ra], 40, false);
    } else {
      d += 'M' + f(h0.x) + ' ' + f(h0.y) + 'C' + f(h0.x) + ' ' + f(h0.y + 90) + ' ' + f(laneR) + ' ' + f(h0.y + 60) + ' ' + f(laneR) + ' ' + f(h0.y + 170);
      d += poly([P(laneR, h0.y + 170), P(laneR, yA), P(laneL, yA), P(laneL, ra.y), ra], R, false);
    }
    /* recall → how it works: out of INC-7's loop, down the right gutter, over the track */
    var hh = docRect($('.how .section-head'));
    var yB = (hh.bottom + tr.top) / 2;
    var via = hs.x > W / 2 ? [rb, P(laneR, rb.y), P(laneR, hs.y)] : [rb, P(laneR, rb.y), P(laneR, yB), P(hs.x, yB), hs];
    if (hs.x > W / 2) via.push(hs);
    d += 'M' + f(rb.x) + ' ' + f(rb.y) + poly(via, R, false);
    /* how it works → ENG-41: down the left gutter past features and the dashboard */
    var yC = tr.bottom + 30;
    var down = [he];
    if (Math.abs(he.x - laneL) > 2) down.push(P(he.x, Math.max(he.y + 20, yC)), P(laneL, Math.max(he.y + 20, yC)));
    down.push(P(laneL, nc.y), P(nc.x - (mobile ? 0 : 14), nc.y));
    var dPre = 'M' + f(he.x) + ' ' + f(he.y) + poly(down, R, false);

    /* the reveal: straight through the node, the right half frays when opened */
    var revEnd = P(laneR - R, nc.y);
    var dRev = poly([P(nc.x + 14, nc.y), revEnd], 0, true);
    var dRevF = poly([P(nc.x + 14, nc.y + 4), P(revEnd.x, nc.y + 3)], 0, true);
    /* ENG-41 → close: right gutter down past the sources, a single loop, then under the headline */
    var yD = ct.top - 34;
    var loopX = Math.min(laneR - 70, ux1 + 120);
    var post = [revEnd, P(laneR, nc.y), P(laneR, yD), P(loopX + 40, yD)];
    var dPost = poly(post, R, true);
    /* the recurrence loop, then down the left side of the headline into the underline */
    var lx = loopX, ly = yD;
    dPost += 'C' + f(lx - 10) + ' ' + f(ly) + ' ' + f(lx - 40) + ' ' + f(ly - 46) + ' ' + f(lx - 4) + ' ' + f(ly - 52);
    dPost += 'C' + f(lx + 30) + ' ' + f(ly - 56) + ' ' + f(lx + 26) + ' ' + f(ly - 2) + ' ' + f(lx - 40) + ' ' + f(ly);
    var startX = Math.max(laneL, ct.left - 30);
    dPost += poly([P(lx - 40, ly), P(startX, ly), P(startX, uy), P(ux0, uy)], 40, false);
    var dOk = poly([P(ux0, uy), P(ux1, uy)], 0, true);

    var main = layers.main;
    el('path', { class: 'sp-main', d: d + dPre }, main);
    el('path', { class: 'sp-main sp-rev-solid', d: dRev }, main);
    el('path', { class: 'sp-fray sp-rev-fray', d: dRev }, main);
    el('path', { class: 'sp-fray2 sp-rev-fray', d: dRevF }, main);
    el('path', { class: 'sp-main', d: dPost }, main);
    el('path', { class: 'sp-ok', d: dOk }, main);
    el('circle', { class: 'sp-node', cx: f(ux1 + 2), cy: f(uy), r: 5 }, main);

    /* gradients by section: mist at stops, iris between; the ambient strands warm to
       coral where evidence is missing and settle green at the close */
    var stY = docRect($('.statement')), howY = docRect($('.how')), disY = docRect($('.discover'));
    var warn = $$('.stage__node--warn').map(docRect);
    var gs = grad('g-spine'), ga = grad('g-amb');
    gs.setAttribute('y2', H); ga.setAttribute('y2', H);
    function stops(g, list) {
      list.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (s) {
        el('stop', { offset: Math.max(0, Math.min(1, s[0] / H)).toFixed(4), 'stop-color': s[1], 'stop-opacity': s[2] == null ? 1 : s[2] }, g);
      });
    }
    var MIST = '#E7E5ED', IRIS = '#AAA5CA', LAV = '#777397', CORAL = '#E58A72', GREEN = '#7FC8A9';
    stops(gs, [[0, MIST], [hr.bottom, IRIS], [rf.top, MIST], [rf.bottom + 60, IRIS], [tr.top, MIST], [tr.bottom, IRIS], [nc.y - 300, IRIS], [nc.y, MIST], [ct.top - 200, IRIS], [uy, MIST], [H, MIST]]);
    var amb = [[0, LAV], [rf.top - 100, LAV], [rf.top + rf.height * .5, CORAL], [rf.bottom + 80, LAV], [disY.top - 120, LAV], [nc.y, CORAL], [disY.bottom, LAV], [ct.top - 260, LAV], [ct.top, GREEN], [H, GREEN]];
    if (warn.length) {
      var w0 = warn[0].top, w1 = warn[warn.length - 1].bottom;
      amb.push([w0 - 160, LAV], [(w0 + w1) / 2, CORAL], [w1 + 160, LAV]);
    }
    stops(ga, amb);

    /* ambient strands: waves riding the main route at two depths */
    var probe = el('path', { d: d + dPre + 'L' + f(nc.x) + ' ' + f(nc.y) + 'L' + f(laneR) + ' ' + f(nc.y) + 'L' + f(laneR) + ' ' + f(yD) }, main);
    var PL = probe.getTotalLength();
    function strand(dx, amp, lam, phase, step) {
      var out = '', i = 0;
      for (var t = 0; t <= PL; t += step) {
        var p = probe.getPointAtLength(t);
        var x = p.x + dx + amp * Math.sin(p.y / lam + phase);
        var y = p.y + amp * .6 * Math.cos(p.x / lam + phase);
        x = Math.max(2, Math.min(W - 2, x));
        out += (i++ ? 'L' : 'M') + f(x) + ' ' + f(y);
      }
      return out;
    }
    var ampF = mobile ? 6 : 22, ampN = mobile ? 8 : 30;
    var far = strand(-ampF * 1.4, ampF, 140, 0, 14), near = strand(ampN * 1.2, ampN, 190, 2.1, 14);
    main.removeChild(probe);
    el('path', { class: 'sp-amb sp-amb--far', d: far }, layers.far);
    el('path', { class: 'sp-amb sp-amb--near', d: near }, layers.near);

    /* the cursor-lit copy: same route, brighter, masked to a soft circle */
    if (finePointer && !reduce) {
      var mid = 'sp-litmask';
      var old = document.getElementById(mid); if (old) old.parentNode.removeChild(old);
      var rg = document.getElementById('g-litspot');
      if (!rg) {
        rg = el('radialGradient', { id: 'g-litspot' }, defs);
        el('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 1 }, rg);
        el('stop', { offset: .55, 'stop-color': '#fff', 'stop-opacity': .35 }, rg);
        el('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, rg);
      }
      var mask = el('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H }, defs);
      spot = el('circle', { cx: -999, cy: -999, r: 230, fill: 'url(#g-litspot)' }, mask);
      var lg = el('g', { mask: 'url(#' + mid + ')' }, layers.lit);
      el('path', { class: 'sp-lit', d: d + dPre }, lg);
      el('path', { class: 'sp-lit sp-rev-solid', d: dRev }, lg);
      el('path', { class: 'sp-lit', d: dPost }, lg);
      el('path', { class: 'sp-lit sp-lit--amb', d: far }, lg);
      el('path', { class: 'sp-lit sp-lit--amb', d: near }, lg);
    }
    built = { H: H };
    parallax();
  }

  /* ---------- motion ---------- */
  var spot = null, mx = -999, my = -999, raf = 0;
  function parallax() {
    if (reduce || !built) return;
    var c = scrollY + innerHeight / 2 - built.H / 2;
    layers.far.style.transform = 'translate3d(0,' + f(c * .05) + 'px,0)';
    layers.near.style.transform = 'translate3d(0,' + f(c * -.035) + 'px,0)';
    if (spot) { spot.setAttribute('cx', f(mx + scrollX)); spot.setAttribute('cy', f(my + scrollY - bodyTop)); }
  }
  function tick() { raf = 0; parallax(); }
  function ask() { if (!raf) raf = requestAnimationFrame(tick); }
  if (!reduce) addEventListener('scroll', ask, { passive: true });
  if (finePointer && !reduce) {
    addEventListener('pointermove', function (e) { mx = e.clientX; my = e.clientY; host.classList.add('is-lit'); ask(); }, { passive: true });
    document.addEventListener('pointerleave', function () { host.classList.remove('is-lit'); });
  }

  /* the reveal: ENG-41 opening frays the thread to its right */
  var unfold = $('#unfold');
  if (unfold && 'MutationObserver' in window) {
    var sync = function () { host.classList.toggle('rev-open', unfold.classList.contains('is-open')); };
    new MutationObserver(sync).observe(unfold, { attributes: true, attributeFilter: ['class'] });
    sync();
  }

  /* rebuild whenever the layout moves */
  var rt = 0;
  function later() { clearTimeout(rt); rt = setTimeout(build, 180); }
  addEventListener('load', later);
  addEventListener('resize', later);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
  if ('ResizeObserver' in window) {
    var lastH = 0;
    new ResizeObserver(function () {
      var h = document.body.scrollHeight;
      if (Math.abs(h - lastH) > 2) { lastH = h; later(); }
    }).observe(document.body);
  }
  later();
})();
