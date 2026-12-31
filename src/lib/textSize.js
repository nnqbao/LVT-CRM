// Cỡ chữ (góp ý tập huấn 2026-12-22). Many teachers keep the phone's font very large; the Android app
// (WebView textZoom) then enlarged every text and the screens broke. The app no longer follows the system font
// size: `--lvt-text` = the person's own choice (avatar menu, per device) ÷ the measured system zoom. Every
// font-size in the CSS is multiplied by it at build time (scripts/lib/text-scale-css.mjs).

export const TEXT_SIZES = [
  { value: 1, label: 'Vừa' },
  { value: 1.15, label: 'Lớn' },
  { value: 1.3, label: 'Rất lớn' },
];

const STORAGE_KEY = 'lvt-text-size';

export function normalizeTextSize(value) {
  const size = Number(value);
  return TEXT_SIZES.some((item) => item.value === size) ? size : 1;
}

export function textScale(size, systemZoom) {
  const zoom = Number.isFinite(systemZoom) && systemZoom >= 0.3 && systemZoom <= 5 ? systemZoom : 1;
  return Number((normalizeTextSize(size) / zoom).toFixed(4));
}

export function savedTextSize() {
  try {
    return normalizeTextSize(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return 1;
  }
}

/** How much the phone enlarges text: 1 in browsers and on iOS, the system font scale in the Android WebView. */
function measureSystemZoom() {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:100px';
  document.documentElement.appendChild(probe);
  const zoom = parseFloat(getComputedStyle(probe).fontSize) / 100;
  probe.remove();
  return zoom;
}

export function applyTextSize(size = savedTextSize()) {
  const zoom = measureSystemZoom();
  document.documentElement.style.setProperty('--lvt-text', String(textScale(size, zoom)));
  // For the few texts with no room to grow (page name in the phone header).
  document.documentElement.style.setProperty('--lvt-text-fixed', String(textScale(1, zoom)));
}

export function saveTextSize(size) {
  const next = normalizeTextSize(size);
  try {
    window.localStorage.setItem(STORAGE_KEY, String(next));
  } catch {
    // Private mode: the choice lasts until the page closes.
  }
  applyTextSize(next);
  return next;
}

/** Before the first render, and again when the person returns from the phone's settings. */
export function installTextSize() {
  applyTextSize();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') applyTextSize();
  });
}
