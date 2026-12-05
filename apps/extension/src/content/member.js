import { CLIENT_CONFIG } from '../config.gen.js';

(() => {
  const id = CLIENT_CONFIG.INDICATOR_ID || `oneclk-v2-${CLIENT_CONFIG.SLUG}`;
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.style.display = 'none';
    document.documentElement.appendChild(el);
  }
  el.dataset.oneclk = CLIENT_CONFIG.SLUG;
  el.dataset.slug = CLIENT_CONFIG.SLUG;
  // Page Access-buttons JS reads these to gate tool buttons vs download CTA
  el.dataset.version = String(CLIENT_CONFIG.VERSION || '0');
  el.dataset.build = String(CLIENT_CONFIG.BUILD_ID || '');
})();

function handleLaunchDetail(detail) {
  const { token, client, requestId } = detail || {};
  if (!token) return;
  // Fail closed: client must match this pack
  if (!client || client !== CLIENT_CONFIG.SLUG) return;

  chrome.runtime.sendMessage({ type: 'LAUNCH', token, client: CLIENT_CONFIG.SLUG, requestId }, (res) => {
    const payload = {
      requestId,
      res,
      lastError: chrome.runtime.lastError?.message || null,
    };
    // Shared DOM target — page JS and content script both see these
    document.dispatchEvent(new CustomEvent('1clk-launch-result', { detail: payload }));
    window.postMessage({ source: 'oneclk-extension', type: '1clk-launch-result', ...payload }, '*');
  });
}

// Preferred: document CustomEvent (shared DOM EventTarget across isolated worlds)
document.addEventListener('1clk-launch', (ev) => {
  handleLaunchDetail(ev.detail);
});

// Fallback: postMessage from page
window.addEventListener('message', (ev) => {
  const data = ev.data;
  if (!data || data.source !== 'oneclk-page' || data.type !== '1clk-launch') return;
  handleLaunchDetail(data);
});
