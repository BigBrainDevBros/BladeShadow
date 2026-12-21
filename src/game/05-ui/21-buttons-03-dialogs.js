/** @module src/game/05-ui/21-buttons-03-dialogs.js — 21 Buttons 03 Dialogs module. */

// --- Internal Helpers ---
function uiState(kind, text, extra = '') {
  const role = kind === 'error' ? 'alert' : 'status';
  return `<div class="ui-state ui-${kind}${extra ? ' ' + extra : ''}" role="${role}"${kind === 'loading' ? ' aria-busy="true"' : ''}><i class="ui-state-ic" aria-hidden="true"></i><span>${escapeHTML(text)}</span></div>`;
}
function uiConfirm(msg, opt = {}) {
  return new Promise(resolve => {
    const prev = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'ui-confirm'; wrap.setAttribute('role', 'alertdialog'); wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'uiConfirmMsg');
    const io = opt.input;
    wrap.innerHTML = `<div class="ui-confirm-box">${opt.title ? `<h3>${escapeHTML(opt.title)}</h3>` : ''}<p id="uiConfirmMsg"></p>${io ? `<input class="ui-confirm-in" aria-labelledby="uiConfirmMsg" type="${io.type === 'password' ? 'password' : 'text'}" autocomplete="${escapeHTML(io.autocomplete || 'off')}" placeholder="${escapeHTML(io.placeholder || '')}">` : ''}<div class="row">
      ${opt.alert ? '' : `<button type="button" class="ghost" data-v="0">${escapeHTML(opt.cancel || '取消')}</button>`}
      <button type="button" class="go${opt.danger ? ' danger' : ''}" data-v="1">${escapeHTML(opt.ok || (opt.alert ? '知道了' : '确定'))}</button></div></div>`;
    if (opt.html) wrap.querySelector('p').innerHTML = opt.html; else wrap.querySelector('p').textContent = msg;
    const inp = wrap.querySelector('.ui-confirm-in');
    const done = v => {
      const out = opt.alert || (inp ? (v ? inp.value : null) : v);
      wrap.remove(); window.removeEventListener('keydown', key, true);
      try { if (prev && prev.isConnected) prev.focus({ preventScroll: true }); } catch (e) {}
      resolve(out);
    };
    const key = e => {
      if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false); }
      else if (inp && document.activeElement === inp && (e.code === 'Enter' || e.code === 'NumpadEnter') && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); done(true); }
      else if (e.code === 'Tab') {   // 焦点只在弹窗里转（输入框和按钮）
        e.preventDefault(); e.stopImmediatePropagation();
        const bs = [...wrap.querySelectorAll('input, button')], i = bs.indexOf(document.activeElement);
        bs[(i + (e.shiftKey ? bs.length - 1 : 1)) % bs.length].focus();
      }
    };
    wrap.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) done(b.dataset.v === '1'); else if (e.target === wrap) done(false); });
    window.addEventListener('keydown', key, true);
    document.body.appendChild(wrap);
    (inp || wrap.querySelector('button[data-v="0"]') || wrap.querySelector('button[data-v="1"]')).focus({ preventScroll: true });
  });
}

// --- Constants & State ---
const UI_MODAL_IDS = ['rkInfo', 'rkReveal', 'modal2v2', 'modalRouge', 'modalWorld'];
const UI_DIALOGS = [...UI_MODAL_IDS, 'arModal', 'arIns'];

// --- Internal Helpers ---
const uiDlgOpen = el => !!(el && el.isConnected !== false && !el.hidden && !el.classList.contains('hidden'));

// --- Constants & State ---
const uiDlgPrev = new Map();
const uiModalHooks = new Map();

// --- Internal Helpers ---
function ensureUiModalHost() {
  let host = $id('uiModalHost');
  if (!host && typeof document !== 'undefined' && document.createElement && document.body) {
    host = document.createElement('div');
    host.id = 'uiModalHost';
    host.className = 'ui-modal-host hidden';
    if (typeof host.setAttribute === 'function') host.setAttribute('role', 'presentation');
    if (typeof host.addEventListener === 'function') {
      host.addEventListener('click', e => {
        if (e.target === host) {
          const cur = activeUiModal();
          if (cur) closeUiModal(cur);
        }
      });
    }
    document.body.appendChild(host);
  }
  return host;
}

function mountLegacyModalsIntoHost() {
  const host = ensureUiModalHost();
  if (!host || typeof host.appendChild !== 'function') return;
  for (const id of UI_MODAL_IDS) {
    const el = $id(id);
    if (el && el.parentNode !== host) {
      try { host.appendChild(el); } catch (e) {}
    }
  }
}

function syncUiModalHostVisibility() {
  const host = $id('uiModalHost');
  if (!host) return;
  const cur = activeUiModal();
  host.classList.toggle('hidden', !cur);
  if (host.dataset) {
    if (cur) host.dataset.activeModal = cur;
    else delete host.dataset.activeModal;
  }
}

function registerUiModal(id, hooks = {}) {
  if (!id) return;
  uiModalHooks.set(id, Object.assign(uiModalHooks.get(id) || {}, hooks));
}

function closeUiModal(id) {
  const el = $id(id);
  if (!el || el.classList.contains('hidden')) {
    syncUiModalHostVisibility();
    return false;
  }
  el.classList.add('hidden');
  const h = uiModalHooks.get(id);
  if (h && typeof h.onClose === 'function') {
    try { h.onClose(el); } catch (e) {}
  }
  syncUiModalHostVisibility();
  return true;
}

function closeAllUiModals(exceptId = null) {
  let closed = 0;
  for (const id of UI_MODAL_IDS) {
    if (id === exceptId) continue;
    if (closeUiModal(id)) closed++;
  }
  syncUiModalHostVisibility();
  return closed;
}

function openUiModal(id) {
  const el = $id(id);
  if (!el) return false;
  mountLegacyModalsIntoHost();
  closeAllUiModals(id);
  el.classList.remove('hidden');
  syncUiModalHostVisibility();
  const h = uiModalHooks.get(id);
  if (h && typeof h.onOpen === 'function') {
    try { h.onOpen(el); } catch (e) {}
  }
  return true;
}

function activeUiModal() {
  for (let i = UI_MODAL_IDS.length - 1; i >= 0; i--) {
    const id = UI_MODAL_IDS[i], el = $id(id);
    if (uiDlgOpen(el)) return id;
  }
  return null;
}

function uiDlgWatch(el) {
  if (!el || typeof el.hasAttribute !== 'function' || typeof MutationObserver !== 'function') return;
  if (!el.hasAttribute('role')) el.setAttribute('role', 'dialog');
  if (!el.hasAttribute('aria-modal')) el.setAttribute('aria-modal', 'true');
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
  let was = uiDlgOpen(el);
  new MutationObserver(() => {
    const now = uiDlgOpen(el); if (now === was) return; was = now;
    syncUiModalHostVisibility();
    if (now) {
      uiDlgPrev.set(el, document.activeElement);
      requestAnimationFrame(() => {   // 等内容画好再找按钮
        if (!uiDlgOpen(el) || el.contains(document.activeElement)) return;
        const t = el.querySelector('[data-kb-default]') || el.querySelector('button:not([disabled]), [href], input, select, textarea') || el;
        try { t.focus({ preventScroll: true }); } catch (e) {}
      });
    } else {
      const p = uiDlgPrev.get(el); uiDlgPrev.delete(el);
      if (p && p.isConnected && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement))) { try { p.focus({ preventScroll: true }); } catch (e) {} }
    }
  }).observe(el, { attributes: true, attributeFilter: ['class', 'hidden'] });
}

// --- Module Execution ---
mountLegacyModalsIntoHost();
for (const id of UI_DIALOGS) uiDlgWatch($id(id));
for (const id of UI_MODAL_IDS) {
  const el = $id(id);
  if (el) el.addEventListener('click', e => { if (e.target === el) closeUiModal(id); });
}
