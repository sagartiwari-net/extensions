/**
 * Page-side DevTools guard — keyboard / console trap + careful side-dock check.
 *
 * Do NOT use outerHeight−innerHeight: browser chrome alone is often >80px →
 * false "docked_devtools" on every launch page (kills extension mid-access).
 */
import { CLIENT_CONFIG } from '../config.gen.js';

(function devtoolsGuard() {
  if (CLIENT_CONFIG.DEBUG || CLIENT_CONFIG.DEBUG_SKIP_INTEGRITY) return;
  if (window.__oneclk_devtools_guard) return;
  window.__oneclk_devtools_guard = true;

  const CHECK_MS = 500;
  /** Side-docked DevTools only — ignore height (toolbar / bookmarks / OS UI). */
  const WIDTH_THRESHOLD = 160;
  /** Require sustained delta so a brief resize does not kill the session. */
  const HITS_NEEDED = 6;

  let reported = false;
  let widthHits = 0;

  function isPanelBridgeHost() {
    try {
      const h = location.hostname || '';
      // Launch / admin bridge — never treat as tool inspect surface
      if (/(^|\.)1clkaccess\.store$/i.test(h)) return true;
      if (h === 'localhost' || h === '127.0.0.1') return true;
    } catch {
      /* */
    }
    return false;
  }

  // Panel launch bridge must never self-disable the extension
  if (isPanelBridgeHost()) return;

  function extensionAlive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }

  function notify(detectionType) {
    if (reported || !extensionAlive()) return;
    reported = true;
    try {
      chrome.runtime.sendMessage(
        {
          type: 'DEVTOOLS_DETECTED',
          detection_type: detectionType,
          page_url: location.href,
        },
        () => {
          void chrome.runtime.lastError;
        },
      );
    } catch {
      /* */
    }
  }

  function isDevtoolsShortcut(ev) {
    const k = (ev.key || '').toLowerCase();
    if (k === 'f12' || ev.keyCode === 123) return true;
    if (ev.ctrlKey && ev.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) return true;
    if (ev.metaKey && ev.altKey && ['i', 'j', 'c'].includes(k)) return true;
    return false;
  }

  function onKey(ev) {
    if (isDevtoolsShortcut(ev)) {
      ev.preventDefault();
      ev.stopPropagation();
      notify('keyboard_shortcut');
    }
  }

  function onContext(ev) {
    ev.preventDefault();
    ev.stopPropagation();
  }

  function checkSideDocked() {
    if (reported) return;
    // Width-only: vertical browser chrome never counts as DevTools
    const w = window.outerWidth - window.innerWidth;
    if (w > WIDTH_THRESHOLD) {
      widthHits += 1;
      if (widthHits >= HITS_NEEDED) notify('docked_devtools');
    } else {
      widthHits = 0;
    }
  }

  function startConsoleTrap() {
    try {
      const bait = new Image();
      let trips = 0;
      Object.defineProperty(bait, 'id', {
        get() {
          trips += 1;
          // Need several opens — some browsers trip once without DevTools
          if (trips >= 4) notify('console_trap');
        },
      });
      setInterval(() => {
        if (reported || !extensionAlive()) return;
        try {
          console.log('%c', bait);
        } catch {
          /* */
        }
      }, 1500);
    } catch {
      /* */
    }
  }

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('contextmenu', onContext, true);
  setInterval(checkSideDocked, CHECK_MS);
  checkSideDocked();
  startConsoleTrap();
})();
