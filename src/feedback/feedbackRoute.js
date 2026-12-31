/** Public Góp ý form: /gui-gop-y/<token> (no sign-in). The signed-in menu is /gop-y. */
export const FEEDBACK_PUBLIC_PREFIX = '/gui-gop-y/';
const OFFICIAL_ORIGIN = 'https://thcslevantam.ai.vn';

export function feedbackTokenFromPath(pathname) {
  const raw = String(pathname || '').split(/[?#]/, 1)[0];
  if (!raw.startsWith(FEEDBACK_PUBLIC_PREFIX)) return null;
  const token = raw.slice(FEEDBACK_PUBLIC_PREFIX.length).replace(/\/+$/, '');
  return /^[A-Za-z0-9_-]{32}$/.test(token) ? token : '';
}

export function isPublicFeedbackPath(pathname) {
  return feedbackTokenFromPath(pathname) !== null;
}

/** Links always point at the official domain (lvt.vscgroup.io.vn stays only for old app builds). */
export function feedbackPublicUrl(token, origin = typeof window !== 'undefined' ? window.location.origin : OFFICIAL_ORIGIN) {
  // Old domain (app builds) and local previews (guide screenshots) show the official domain.
  const host = new URL(origin).hostname;
  const base = /lvt\.vscgroup\.io\.vn$/.test(host) || host === 'localhost' || host === '127.0.0.1' ? OFFICIAL_ORIGIN : origin;
  return `${base}${FEEDBACK_PUBLIC_PREFIX}${token}`;
}
