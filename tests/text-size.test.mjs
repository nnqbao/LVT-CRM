import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { scaleTextValue } from '../scripts/lib/text-scale-css.mjs';
import { TEXT_SIZES, normalizeTextSize, textScale } from '../src/lib/textSize.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('text follows the person\'s own Cỡ chữ, not the phone\'s system font size', () => {
  assert.deepEqual(TEXT_SIZES.map((item) => item.value), [1, 1.15, 1.3]);
  for (const system of [1, 1.3, 1.5, 2]) {
    assert.ok(Math.abs(textScale(1, system) * system - 1) < 0.001, `system ${system} is cancelled out`);
    assert.ok(Math.abs(textScale(1.3, system) * system - 1.3) < 0.001);
  }
  assert.equal(textScale(1, NaN), 1);
  assert.equal(textScale('9', 1), 1, 'an unknown saved value falls back to the normal size');
  assert.equal(normalizeTextSize(null), 1);
});

test('every fixed font size in the CSS is scaled at build time', () => {
  assert.equal(scaleTextValue('font-size', '14px'), 'calc((14px) * var(--lvt-text, 1))');
  assert.equal(scaleTextValue('font-size', 'clamp(18px, 4vw, 24px)'), 'calc((clamp(18px, 4vw, 24px)) * var(--lvt-text, 1))');
  assert.equal(scaleTextValue('line-height', '1.5'), '1.5');
  assert.equal(scaleTextValue('font-size', 'inherit'), 'inherit');
  assert.equal(scaleTextValue('font-size', '.85em'), '.85em', 'relative sizes already follow their parent');
  assert.equal(scaleTextValue('padding', '14px'), '14px');
  assert.match(read('vite.config.js'), /plugins: \[textScaleCss\(\)\]/);
  assert.match(read('src/main.jsx'), /installTextSize\(\);\ninstallAppBridge\(\);\ncreateRoot/);
  assert.match(read('src/styles.css'), /body \{[^}]*font-size: 16px/, 'unset sizes inherit a scaled one');
  assert.match(read('src/profile/AccountMenu.jsx'), /saveTextSize/);
});
