import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Run the search block of docs/guide/guide.js against the real built guide (one entry per topic).
const source = readFileSync(new URL('../docs/guide/guide.js', import.meta.url), 'utf8');
const fold = source.slice(source.indexOf('const fold'), source.indexOf('// <search-core>'));
const core = source.slice(source.indexOf('// <search-core>'), source.indexOf('// </search-core>'));
const { searchEntry, searchTopics } = new Function(`${fold}\n${core}\nreturn { searchEntry, searchTopics };`)();

const html = readFileSync(new URL('../public/huong-dan-su-dung.html', import.meta.url), 'utf8');
const decode = (text) => text.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const topics = [...html.matchAll(/<article class="topic" id="([^"]+)" data-keywords="([^"]*)">([\s\S]*?)<\/article>/g)]
  .map(([, id, keywords, body]) => ({ id, ...searchEntry(decode(body), decode(keywords), decode(body.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] || '')) }));
const find = (query) => (searchTopics(topics, query) || []).map((i) => topics[i].id);

test('guide index has every topic', () => {
  assert.ok(topics.length >= 60, `${topics.length} topics parsed`);
});

test('"bán trú" finds the Bán trú guide first-class, not every page mentioning Ban Giám hiệu or trường', () => {
  for (const query of ['bán trú', 'Bán Trú', 'ban tru']) {
    const ids = find(query);
    assert.ok(['bt-ban-tru', 'bt-lop-ban-tru'].includes(ids[0]), `${query} → a Bán trú guide comes first (Enter jumps there)`);
    assert.ok(ids.includes('bt-lop-ban-tru') && ids.includes('bt-ban-tru'));
    assert.ok(ids.length <= 12, `${query} → only topics that mention Bán trú, got ${ids.length}: ${ids.join(', ')}`);
  }
});

test('accents typed by the reader are respected; without accents the search folds them', () => {
  assert.ok(find('Ban Giám hiệu').length > 5, 'Ban Giám hiệu is everywhere');
  assert.ok(!find('bán').some((id) => id === 'dang-nhap'), '"bán" does not match "Ban" or "bạn"');
  assert.ok(find('mat khau').includes('quen-mat-khau'));
  assert.ok(find('mật khẩu').includes('doi-mat-khau'));
  assert.ok(find('passkey').includes('dang-nhap-nhanh-app'));
  assert.deepEqual(find('zzzz không có'), []);
  assert.equal(searchTopics(topics, '   '), null, 'empty query shows everything');
});
