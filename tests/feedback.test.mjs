import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  canManageFeedbackLinks,
  canReadFeedback,
  canSeeFeedbackMenu,
  cleanFeedback,
  feedbackStats,
  isBrowserKey,
  isFeedbackToken,
  newFeedbackToken,
} from '../convex/feedbackPolicy.ts';
import { feedbackPublicUrl, feedbackTokenFromPath, isPublicFeedbackPath } from '../src/feedback/feedbackRoute.js';
import { isPrimaryMenuVisible } from '../src/navigationRoutes.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const active = { status: 'active', mustChangePassword: false };

test('Góp ý: only BGH 4–5★ read; admin manages links only; moderators, nannies and others get nothing', () => {
  const bgh = { ...active, role: 'user', level: 4 };
  const principal = { ...active, role: 'user', level: 5 };
  const admin = { ...active, role: 'admin', level: 0 };
  const mod = { ...active, role: 'moderator', level: 5 };
  for (const actor of [bgh, principal]) {
    assert.ok(canReadFeedback(actor));
    assert.ok(canManageFeedbackLinks(actor));
    assert.ok(canSeeFeedbackMenu(actor));
  }
  assert.equal(canReadFeedback(admin), false, 'admin never reads the content');
  assert.ok(canManageFeedbackLinks(admin));
  assert.ok(canSeeFeedbackMenu(admin));
  for (const actor of [mod, { ...active, role: 'user', level: 3 }, { ...active, role: 'nanny', level: 0 }, { ...bgh, status: 'disabled' }, { ...bgh, mustChangePassword: true }, null]) {
    assert.equal(canReadFeedback(actor), false);
    assert.equal(canManageFeedbackLinks(actor), false);
    assert.equal(canSeeFeedbackMenu(actor), false);
  }
  // Sidebar: never shown by role alone (moderators are operational managers).
  assert.equal(isPrimaryMenuVisible('feedback', { canManageOperations: true }), false);
  assert.equal(isPrimaryMenuVisible('feedback', { canSeeFeedback: true }), true);
});

test('Góp ý: 1–5 whole stars required, text optional, cleaned and ≤ 2000', () => {
  assert.deepEqual(cleanFeedback({ rating: 4, text: '  Tốt\u0007 lắm\r\n ' }), { rating: 4, text: 'Tốt lắm' });
  assert.deepEqual(cleanFeedback({ rating: 1 }), { rating: 1, text: '' });
  for (const rating of [0, 6, 2.5, '3x', null]) assert.throws(() => cleanFeedback({ rating }), /FEEDBACK_INVALID/);
  assert.throws(() => cleanFeedback({ rating: 3, text: 'a'.repeat(2001) }), /FEEDBACK_INVALID/);
  assert.equal(cleanFeedback({ rating: 3, text: 'a'.repeat(2000) }).text.length, 2000);
});

test('Góp ý: unguessable link tokens, public path parsing, official-domain links', () => {
  const token = newFeedbackToken((bytes) => crypto.getRandomValues(bytes));
  assert.ok(isFeedbackToken(token));
  assert.equal(token.length, 32);
  assert.notEqual(token, newFeedbackToken((bytes) => crypto.getRandomValues(bytes)));
  assert.equal(feedbackTokenFromPath(`/gui-gop-y/${token}`), token);
  assert.equal(feedbackTokenFromPath('/gui-gop-y/short'), '');
  assert.equal(isPublicFeedbackPath('/gop-y'), false, 'the signed-in menu is not public');
  assert.equal(feedbackPublicUrl(token, 'https://lvt.vscgroup.io.vn'), `https://thcslevantam.ai.vn/gui-gop-y/${token}`);
  assert.equal(feedbackPublicUrl(token, 'https://sandbox.thcslevantam.ai.vn'), `https://sandbox.thcslevantam.ai.vn/gui-gop-y/${token}`);
  assert.ok(isBrowserKey('abcDEF123_-abcdef12'));
  assert.equal(isBrowserKey('x'), false);
});

test('Góp ý: statistics leave hidden entries out', () => {
  const stats = feedbackStats([
    { rating: 5, status: 'new' },
    { rating: 3, status: 'done' },
    { rating: 1, status: 'new', hidden: true },
  ]);
  assert.deepEqual(stats, { total: 2, average: 4, stars: [0, 0, 1, 0, 1], new: 1, done: 1, hidden: 1 });
});

test('Góp ý server: anonymous submit, BGH-only reads, web-only bell', () => {
  const src = read('convex/feedback.ts');
  // Submit never looks at who is calling and stores no identity on the entry.
  const submit = src.slice(src.indexOf('export const submit'));
  assert.doesNotMatch(submit, /getAuthUserId|actorOf|currentUserOrThrow/);
  assert.match(submit, /insert\("feedbackEntries", \{ audience: link\.audience, rating: clean\.rating, text: clean\.text, createdAt: now, status: "new" \}\)/);
  assert.match(submit, /sha256Hex\(args\.browserKey\)/);
  assert.match(submit, /FEEDBACK_PER_LINK_PER_HOUR/);
  // Content functions need a BGH reader; link functions a BGH reader or admin.
  for (const name of ['entries', 'setStatus', 'markAllSeen', 'setHidden']) {
    const body = src.slice(src.indexOf(`export const ${name} =`)).split('export const')[1];
    assert.match(body, /readerOrThrow\(ctx\)/, name);
  }
  for (const name of ['links', 'ensureLinks', 'rotateLink', 'setPaused']) {
    const body = src.slice(src.indexOf(`export const ${name} =`)).split('export const')[1];
    assert.match(body, /linkManagerOrThrow\(ctx\)/, name);
  }
  // Bell items never carry the text and never enter notifications:feed (Android posts every feed item).
  const bell = src.slice(src.indexOf('export const bell'), src.indexOf('export const publicInfo'));
  assert.doesNotMatch(bell, /row\.text/);
  assert.doesNotMatch(read('convex/notifications.ts'), /feedback/);
  const schema = read('convex/schema.ts');
  const block = schema.slice(schema.indexOf('feedbackEntries: defineTable({'));
  const fields = block.slice(0, block.indexOf('})')).match(/^\s{4}(\w+):/gm).map((f) => f.trim().slice(0, -1));
  assert.deepEqual(fields, ['audience', 'rating', 'text', 'createdAt', 'status', 'statusBy', 'statusAt', 'hidden', 'hiddenBy', 'hiddenAt'], 'no submitter field of any kind');
});

test('Góp ý web: public page outside the auth provider; menu content only for BGH', () => {
  const main = read('src/main.jsx');
  assert.ok(main.indexOf('isPublicFeedbackPath(window.location.pathname)') < main.indexOf('<ConvexAuthProvider client={convex}>'));
  assert.match(read('src/feedback/FeedbackPublicPage.jsx'), /<ConvexProvider client=\{client\}>/);
  assert.match(main, /active === 'feedback' && session\.canSeeFeedback \?/);
  assert.match(main, /useQuery\(anyApi\.feedback\.bell, session\.canReadFeedback \? \{\} : 'skip'\)/);
  const page = read('src/feedback/FeedbackPage.jsx');
  assert.match(page, /access\.canRead \? \(\s*<EntriesPanel/);
});
