/* Nexora · hero light
   A low-intensity light that follows the cursor over the hero only, lifting the
   faint hex texture a little. Off on touch devices and with reduced motion. */
(function () {
  var root = document.documentElement;
  var hero = document.querySelector('.hero');
  var light = hero && hero.querySelector('.hero__light');
  if (!light || root.classList.contains('reduce')) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  var target = { x: 0, y: 0 }, pos = { x: 0, y: 0 }, running = false, rect = light.getBoundingClientRect(), last = 0;
  function tick(now) {
    var k = 1 - Math.pow(1 - 0.08, Math.min(64, now - last) / 16.67); last = now;
    pos.x += (target.x - pos.x) * k; pos.y += (target.y - pos.y) * k;
    light.style.setProperty('--hx', pos.x.toFixed(1) + 'px');
    light.style.setProperty('--hy', pos.y.toFixed(1) + 'px');
    if (Math.abs(target.x - pos.x) + Math.abs(target.y - pos.y) < 0.5) { running = false; return; }
    requestAnimationFrame(tick);
  }
  hero.addEventListener('pointerenter', function (e) {
    rect = light.getBoundingClientRect();
    pos.x = target.x = e.clientX - rect.left; pos.y = target.y = e.clientY - rect.top;
    hero.classList.add('is-lit');
  });
  hero.addEventListener('pointerleave', function () { hero.classList.remove('is-lit'); });
  hero.addEventListener('pointermove', function (e) {
    target.x = e.clientX - rect.left; target.y = e.clientY - rect.top;
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); }
  }, { passive: true });
  addEventListener('resize', function () { rect = light.getBoundingClientRect(); }, { passive: true });
  addEventListener('scroll', function () { rect = light.getBoundingClientRect(); }, { passive: true });
})();
