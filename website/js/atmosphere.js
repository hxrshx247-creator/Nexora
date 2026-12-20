/* Nexora · one cursor light for the whole page
   One fixed layer (.light), one pointer listener on window, one rAF loop.
   The loop eases a smoothed position (0.1 per frame) and writes it to :root
   as --mx / --my. The same variables drive the panel edge light in CSS.
   Strength fades from the hero value to the rest-of-page value by scroll.
   Nodes within ~120px of the cursor get .is-near (checked in the same frame).
   Off on touch and reduced motion; the loop stops when idle or hidden. */
(function () {
  var root = document.documentElement;
  var reduce = root.classList.contains('reduce') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (reduce || !fine) return;
  root.classList.add('has-light');

  var HERO = { b: 0.20, c: 0.06 }, REST = { b: 0.12, c: 0.04 };
  var NEAR = 120;
  var hero = document.querySelector('.hero');
  var tx = innerWidth * 0.7, ty = innerHeight * 0.4, x = tx, y = ty;
  var on = 0, onT = 0, lastMove = 0, raf = 0;
  var st = root.style;

  /* nodes that can glow: only those in the viewport are checked */
  var NODE_SEL = '.th-node, .tl-node, .recall .node circle:not(.ring), .recall .node rect, .stage__node';
  var visible = new Set(), near = new Set();
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) visible.add(e.target); else { visible.delete(e.target); e.target.classList.remove('is-near'); near.delete(e.target); } });
  });
  function collect() {
    io.disconnect(); visible.clear();
    Array.prototype.forEach.call(document.querySelectorAll(NODE_SEL), function (n) { io.observe(n); });
  }

  function frame(now) {
    raf = 0;
    x += (tx - x) * 0.1; y += (ty - y) * 0.1;
    on += (onT - on) * 0.1;
    var h = hero ? hero.offsetHeight : innerHeight;
    var t = Math.max(0, Math.min(1, scrollY / (h * 0.8)));
    st.setProperty('--mx', x.toFixed(1) + 'px');
    st.setProperty('--my', y.toFixed(1) + 'px');
    st.setProperty('--lo', on.toFixed(3));
    st.setProperty('--lb', (HERO.b + (REST.b - HERO.b) * t).toFixed(3));
    st.setProperty('--lc', (HERO.c + (REST.c - HERO.c) * t).toFixed(3));

    visible.forEach(function (n) {
      var r = n.getBoundingClientRect();
      var d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
      var is = onT > 0 && d < NEAR;
      if (is !== near.has(n)) { n.classList.toggle('is-near', is); is ? near.add(n) : near.delete(n); }
    });

    var settling = Math.abs(tx - x) > 0.3 || Math.abs(ty - y) > 0.3 || Math.abs(onT - on) > 0.004;
    if (!document.hidden && (settling || now - lastMove < 2000)) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }

  addEventListener('pointermove', function (e) {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    tx = e.clientX; ty = e.clientY; onT = 1; lastMove = performance.now(); kick();
  }, { passive: true });
  /* leaving the window: ease to a resting spot and fade out (~600 ms) */
  document.addEventListener('mouseout', function (e) {
    if (e.relatedTarget) return;
    onT = 0; tx = innerWidth * 0.7; ty = innerHeight * 0.4; kick();
  });
  addEventListener('blur', function () { onT = 0; kick(); });
  addEventListener('scroll', function () { lastMove = performance.now(); kick(); }, { passive: true });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) kick(); });

  var rt; addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(collect, 400); });
  if (document.readyState === 'complete') collect(); else addEventListener('load', collect);
})();
