import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('điện thoại (rà soát 2026-12-22): Clicky không che Gửi / hộp thoại, ô nhập 16px, thẻ thực đơn giữ ngày', () => {
  const css = read('src/mobile.css');
  assert.match(css, /\.lvt-bot\.on-chat-page \{ display: none; \}/);
  assert.match(css, /body:has\(\.work-modal-backdrop/);
  assert.match(css, /#root textarea,\s*#root \[contenteditable="true"\] \{ font-size: 16px; \}/, 'no iOS focus zoom');
  assert.match(css, /\.chat-back-button \{ flex: none; width: 44px; height: 44px;/);
  const main = read('src/main.jsx');
  assert.match(main, /onChatPage=\{active === 'chat'\}/);
  const imports = [...main.matchAll(/^import '([^']+\.css)';$/gm)].map((m) => m[1]);
  assert.equal(imports.at(-1), './mobile.css', 'phone rules load last');
  assert.match(read('src/boarding/BoardingMenuView.jsx'), /bt-table bt-keep-first bt-menu-month/);
  assert.match(read('src/boarding/boardingMeals.css'), /\.bt-keep-first td:first-child \{ display: block; \}/);
  assert.match(read('src/boarding/boardingMeals.css'), /\.bt-modal-form \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
});
