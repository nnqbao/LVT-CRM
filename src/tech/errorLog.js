/**
 * Log lỗi hệ thống (owner 2026-12-22): unexpected errors of the web app go to convex/techReports.logError, one
 * row per distinct error, for the Super Admin. Sources: `screen` (a page crashed), `action` (an unknown error
 * shown to the person), `network` (the server answered 5xx), `background` (uncaught error / promise).
 * Refusals with a known message (missing permission, invalid input…) are not errors and are not logged.
 */
import { cleanErrorPath, cleanErrorText, errorFingerprint } from '../../convex/techReportPolicy.ts';

const REPEAT_MS = 10 * 60 * 1000;
const SESSION_MAX = 40;
// Browser noise, lost connections and a tab that stayed open over a release (the update bar covers it).
const IGNORED = /ResizeObserver loop|^Script error\.?$|Failed to fetch|Load failed|NetworkError|network error|AbortError|aborted|AUTH_REQUIRED|Importing a module script failed|dynamically imported module|Connection lost/i;

const lastSent = new Map();
const waiting = [];
let sentCount = 0;
let send = null;

/** "[CONVEX M(work:createDocument)] [Request ID: x] Server Error" → which function, which request. */
export function describeError(error) {
  const raw = typeof error === 'string' ? error : `${error?.name && error.name !== 'Error' ? `${error.name}: ` : ''}${error?.message || String(error ?? '')}`;
  return {
    message: cleanErrorText(raw.replace(/^(\w+: )?\[CONVEX [QMA]\([^)]*\)\]\s*/, '$1').split('\n')[0]),
    where: (raw.match(/\[CONVEX ([QMA]\([^)]*\))\]/) || [])[1] || '',
    requestId: (raw.match(/\[Request ID: (\w+)\]/) || [])[1] || '',
    stack: cleanErrorText(String(error?.stack || '').split('\n').filter((line) => /assets\/|\.jsx?|\.ts/.test(line)).slice(0, 6).map((line) => line.trim().replace(/https?:\/\/[^/]+/, '')).join(' ‹ '), 700),
  };
}

export function reportError(source, error, extra = {}) {
  const info = { ...describeError(error), ...extra };
  if (!info.message || IGNORED.test(info.message)) return false;
  const key = errorFingerprint({ source, where: info.where, message: info.message });
  const now = Date.now();
  if (now - (lastSent.get(key) || 0) < REPEAT_MS || sentCount >= SESSION_MAX) return false;
  lastSent.set(key, now);
  sentCount += 1;
  const entry = {
    source,
    message: info.message,
    where: info.where || '',
    stack: info.stack || '',
    requestId: info.requestId || '',
    path: cleanErrorPath(globalThis.location?.pathname || ''),
    build: globalThis.document ? ([...document.scripts].map((script) => script.src).join(' ').match(/index-[\w-]+(?=\.js)/) || [''])[0] : '',
    userAgent: globalThis.navigator?.userAgent || '',
  };
  if (send) send(entry);
  else if (waiting.length < 10) waiting.push(entry);
  return true;
}

/** Signed in: errors can be stored (convex/techReports.logError needs the account). null = signed out. */
export function setErrorSender(sender) {
  send = sender;
  if (send) waiting.splice(0).forEach((entry) => send(entry));
}

export function installErrorLog() {
  window.addEventListener('error', (event) => {
    if (event.error || event.message) reportError('background', event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (event.reason) reportError('background', event.reason);
  });
  const originalFetch = window.fetch;
  window.fetch = async function loggedFetch(input, init) {
    const response = await originalFetch.call(this, input, init);
    if (response.status >= 500) {
      try {
        const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
        if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) {
          reportError('network', `Máy chủ trả lỗi ${response.status}`, { where: `${init?.method || 'GET'} ${cleanErrorPath(url.pathname)}` });
        }
      } catch {
        // Logging never changes the request.
      }
    }
    return response;
  };
}
