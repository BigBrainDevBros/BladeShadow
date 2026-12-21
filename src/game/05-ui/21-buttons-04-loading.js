/** @module src/game/05-ui/21-buttons-04-loading.js — 21 Buttons 04 Loading module. */

const RYLoad = (() => {
  const MIN_MS = 450, HINT_MS = 9000, live = new Map();
  function build(label) {
    const el = document.createElement('div');
    el.className = 'ry-veil hidden'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<i class="ry-moon"></i><i class="ry-mist"></i><i class="ry-fly"></i><i class="ry-fly"></i><i class="ry-fly"></i>'
      + '<div class="ry-core"><div class="ry-seal">刃</div><div class="ry-bar"><i class="ry-fill"></i></div>'
      + '<p class="ry-msg"></p><p class="ry-hint" hidden></p></div>';
    el.querySelector('.ry-msg').textContent = cvT(label);
    el.querySelector('.ry-hint').textContent = cvT('载入太久？检查一下网络再试');
    el.querySelector('.ry-fill').style.transform = 'scaleX(.6)';
    return el;
  }
  function show(host, label) {
    if (!host) return;
    hide(host, true);
    const el = build(label || '正在载入');
    host.appendChild(el);
    void el.offsetWidth; el.classList.remove('hidden');
    live.set(host, { el, at: performance.now(), hint: setTimeout(() => { const h = el.querySelector('.ry-hint'); if (h) h.hidden = false; }, HINT_MS) });
  }
  function hide(host, now) {
    const st = live.get(host); if (!st) return;
    live.delete(host); clearTimeout(st.hint);
    const gone = () => { st.el.classList.add('hidden'); setTimeout(() => { if (st.el.parentNode) st.el.parentNode.removeChild(st.el); }, 400); };
    if (now) { if (st.el.parentNode) st.el.parentNode.removeChild(st.el); return; }
    const wait = Math.max(0, MIN_MS - (performance.now() - st.at));
    setTimeout(gone, wait);
  }
  return { show, hide };
})();
