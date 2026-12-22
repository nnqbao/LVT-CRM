import React, { useEffect, useState } from 'react';

const CHECK_EVERY_MS = 10 * 60 * 1000;

/** Hashed entry script named by an index.html, e.g. "/assets/index-AbC123.js"; '' when there is none (dev). */
export function entryScriptOf(html) {
  return String(html || '').match(/\/assets\/index-[\w-]+\.js/)?.[0] || '';
}

/**
 * The phone apps keep the page open for days, so people stayed on an old version after a release. When the
 * app comes back to the front (and every 10 minutes) this compares the running entry script with the live
 * index.html and offers a reload. It never reloads by itself: someone may be typing.
 */
export default function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const running = entryScriptOf([...document.scripts].map((script) => script.getAttribute('src')).join(' '));
    if (!running || ready) return undefined;
    let last = Date.now();
    const check = async () => {
      if (document.hidden) return;
      last = Date.now();
      try {
        const response = await fetch('/', { cache: 'no-store' });
        const live = response.ok ? entryScriptOf(await response.text()) : '';
        if (live && live !== running) setReady(true);
      } catch {
        // Offline: try again next time.
      }
    };
    const onVisible = () => {
      if (!document.hidden && Date.now() - last > 30_000) void check();
    };
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ready]);
  if (!ready) return null;
  return (
    <div className="update-banner" role="status">
      <span>Hệ thống có bản mới.</span>
      <button type="button" className="work-primary-button" onClick={() => window.location.reload()}>Cập nhật</button>
    </div>
  );
}
