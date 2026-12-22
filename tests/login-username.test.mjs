import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isLoginId, isLoginUsername, loginIdErrorForRole, normalizeLoginId } from '../convex/loginId.ts';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Bảo mẫu sign in with a tên đăng nhập: lowercase letters and digits only', () => {
  assert.equal(normalizeLoginId('  BMthu01 '), 'bmthu01');
  for (const ok of ['lan', 'nguyenthilan', 'baomau01', 'a'.repeat(32)]) assert.ok(isLoginUsername(ok), ok);
  for (const bad of ['ab', 'nguyễn', 'thi lan', 'lan.anh', 'lan_anh', 'lan@x.vn', 'Lan', 'a'.repeat(33)]) assert.equal(isLoginUsername(bad), false, bad);
  assert.equal(loginIdErrorForRole('nguyenthilan', true), null);
  assert.equal(loginIdErrorForRole('lan@x.vn', true), 'INVALID_USERNAME', 'Bảo mẫu never use email');
  assert.equal(loginIdErrorForRole('nguyenthilan', false), 'INVALID_EMAIL', 'everyone else keeps email');
  assert.equal(loginIdErrorForRole('gv@x.vn', false), null);
  assert.ok(isLoginId('gv@x.vn') && isLoginId('nguyenthilan'));
  assert.equal(isLoginId('thi lan'), false);
});

test('server: sign-in accepts both, forgot-password refuses tên đăng nhập, codes reach the client', () => {
  assert.match(read('convex/auth.ts'), /if \(!email \|\| !isLoginId\(email\)\)/);
  const users = read('convex/users.ts');
  assert.match(users, /const loginError = loginIdErrorForRole\(email, isNannyRole\(role\)\);\n[^\n]*\n  if \(loginError\) throw new ConvexError\(loginError\);/);
  assert.match(users, /if \(isLoginUsername\(email\)\) throw new ConvexError\("PASSWORD_RESET_USERNAME"\);/);
  const form = read('src/main.jsx');
  assert.match(form, /Tên đăng nhập\n\s*<input/);
  assert.match(form, /Email hoặc tên đăng nhập/);
});
