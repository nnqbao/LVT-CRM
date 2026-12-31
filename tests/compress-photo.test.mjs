import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compressPhoto, isPhoto, photoName, photoSize } from '../src/lib/compressPhoto.js';
import { PRIVATE_FILE_EXTENSIONS, canonicalPrivateFileMime } from '../convex/fileObjects.ts';
import { workFilePreviewKind } from '../src/work/workFilePreview.js';

test('evidence photos shrink to 2400 px and keep their name; other files are untouched', async () => {
  assert.deepEqual(photoSize(4032, 3024), { width: 2400, height: 1800 });
  assert.deepEqual(photoSize(800, 600), { width: 800, height: 600 }, 'never enlarged');
  assert.equal(photoName('IMG 1.HEIC.jpg', 'image/webp'), 'IMG 1.HEIC.webp');
  assert.equal(photoName('IMG_1.png', 'image/jpeg'), 'IMG_1.jpg');
  assert.equal(isPhoto({ name: 'ke-hoach.pdf' }), false);
  const pdf = { name: 'ke-hoach.pdf', size: 9_000_000 };
  assert.equal(await compressPhoto(pdf), pdf);
  const small = { name: 'a.jpg', size: 1000 };
  assert.equal(await compressPhoto(small), small);
});

test('webp is accepted all the way: gateway, Convex, preview', () => {
  assert.ok(PRIVATE_FILE_EXTENSIONS.has('webp'));
  assert.equal(canonicalPrivateFileMime('a.webp'), 'image/webp');
  assert.equal(workFilePreviewKind('a.webp'), 'image');
  assert.match(readFileSync(new URL('../scripts/serve-production.mjs', import.meta.url), 'utf8'), /acceptedExtensions = new Set\(\[[^\]]*'webp'/);
  assert.match(readFileSync(new URL('../convex/work.ts', import.meta.url), 'utf8'), /ACCEPTED_EXTENSIONS = new Set\(\[[^\]]*"webp"/);
});
