import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

test('header account menu is Facebook-style and lists account actions', () => {
  const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const menu = readFileSync(new URL('../src/profile/AccountMenu.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/profile/accountMenu.css', import.meta.url), 'utf8');

  assert.doesNotMatch(main, /<NavButton id="profile" label="Thông tin cá nhân"/);
  assert.doesNotMatch(main, /className="user-greeting"/);
  assert.match(main, /<AccountMenu onChoose=\{choose\} onSignOut=/);
  assert.match(main, /<OwnAvatarProvider user=\{user\}>/);

  assert.match(menu, /account-menu-trigger/);
  assert.match(menu, /go\('profile'\)/);
  assert.match(menu, /Đổi mật khẩu/);
  assert.match(menu, /Quản lý thiết bị đăng nhập/);
  assert.match(menu, /Đăng xuất/);
  assert.match(menu, /go\('change-password'\)/);
  assert.match(menu, /go\('devices'\)/);
  assert.match(menu, /onSignOut\(\)/);
  assert.match(css, /border-radius: 50%/);
  assert.match(css, /\.account-menu-logout/);
});

test('the account menu no longer links to a combined guide (each page has its own "?" help)', () => {
  const menu = readFileSync(new URL('../src/profile/AccountMenu.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(menu, /huong-dan-su-dung|Hướng dẫn sử dụng/);
  assert.ok(!existsSync(new URL('../public/huong-dan-su-dung.html', import.meta.url)), 'the combined guide page is retired');
});

test('help pages are built from docs/guide with external, captioned images', () => {
  const outline = JSON.parse(readFileSync(new URL('../docs/guide/outline.json', import.meta.url), 'utf8'));
  const known = new Set(outline.parts.flatMap((part) => part.topics));
  const dir = new URL('../public/huong-dan/bai/', import.meta.url);
  const pages = readdirSync(dir).filter((name) => name.endsWith('.html'));
  assert.ok(pages.length >= 50);
  for (const name of pages) {
    const page = readFileSync(new URL(name, dir), 'utf8');
    assert.ok(known.has(name.slice(0, -5)), `${name} is a topic of the outline`);
    assert.doesNotMatch(page, /data:image\//, 'images must be separate files, not base64');
    assert.doesNotMatch(page, /is-missing/, 'every image exists');
    for (const [, src, alt] of page.matchAll(/<img src="\/(huong-dan\/[^"]+)"[^>]*alt="([^"]*)"/g)) {
      assert.ok(existsSync(new URL(`../public/${src}`, import.meta.url)), `${src} exists`);
      assert.match(alt, /^Hình \d+\. \S/, `${src} has a numbered Vietnamese alt text`);
    }
  }
});

test('account pages are centered, single-column, and use colorful field icons', () => {
  const css = readFileSync(new URL('../src/profile/profile.css', import.meta.url), 'utf8');
  const profile = readFileSync(new URL('../src/profile/InternalProfilePanel.jsx', import.meta.url), 'utf8');

  assert.match(css, /\.profile-page-single\s*\{[^}]*align-items:\s*center/s);
  assert.match(css, /\.profile-page-single \.profile-overview[\s\S]*margin-inline:\s*auto/);
  assert.match(css, /\.profile-page-single \.profile-security[\s\S]*margin-inline:\s*auto/);
  assert.match(css, /\.profile-page-single \.devices-panel[\s\S]*margin-inline:\s*auto/);
  assert.match(css, /\.profile-modern-dl\s*\{[^}]*grid-template-columns:\s*1fr/s);
  assert.doesNotMatch(css, /grid-template-columns:\s*repeat\(2/);
  assert.match(css, /\.profile-field-icon\.is-name/);
  assert.match(css, /\.profile-field-icon\.is-email/);
  assert.match(css, /\.profile-field-icon\.is-role/);
  assert.match(css, /\.profile-field-icon\.is-department/);
  assert.match(css, /\.profile-field-icon\.is-position/);

  assert.doesNotMatch(profile, /<i>0[1-6]<\/i>/);
  assert.match(profile, /profile-field-icon is-name/);
  assert.match(profile, /profile-field-icon is-email/);
  assert.match(profile, /NameFieldIcon/);
  assert.match(profile, /EmailFieldIcon/);
  assert.match(profile, /RoleFieldIcon/);
  assert.match(profile, /DepartmentFieldIcon/);
  assert.match(profile, /PositionFieldIcon/);
});

test('combined profile view is split into three page modules', () => {
  const pages = readFileSync(new URL('../src/profile/ProfilePages.jsx', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(pages, /InternalProfilePanel/);
  assert.match(pages, /ChangePasswordPanel/);
  assert.match(pages, /DevicesPanel mode="self"/);
  assert.match(main, /active === 'change-password'/);
  assert.match(main, /<ChangePasswordView \/>/);
  assert.match(main, /active === 'devices'/);
  assert.match(main, /<DevicesView \/>/);
});

test('Thiết lập Passkey sits right under Đổi mật khẩu: native sheet in the app, Thiết bị đăng nhập in a browser', () => {
  const menu = readFileSync(new URL('../src/profile/AccountMenu.jsx', import.meta.url), 'utf8');
  const devices = readFileSync(new URL('../src/profile/DevicesPanel.jsx', import.meta.url), 'utf8');
  const guide = readFileSync(new URL('../docs/guide/topics/start/dang-nhap-nhanh-app.md', import.meta.url), 'utf8');
  assert.match(menu, /import \{ postToApp \} from '\.\.\/lib\/appBridge'/);
  assert.match(menu, /if \(postToApp\(\{ type: 'quick-sign-in' \}\)\) setOpen\(false\);\n\s+else go\('devices'\);/);
  const password = menu.indexOf('<span>Đổi mật khẩu</span>');
  const passkey = menu.indexOf('<span>Thiết lập Passkey</span>');
  const devicesRow = menu.indexOf('<span>Quản lý thiết bị đăng nhập</span>');
  assert.ok(password > 0 && password < passkey && passkey < devicesRow, 'order: Đổi mật khẩu → Thiết lập Passkey → Thiết bị');
  assert.match(devices, /className="devices-hint"/, 'browsers explain that passkeys are set up in the phone app');
  assert.match(guide, /Thiết lập Passkey/);
  assert.match(guide, /^menu: App điện thoại → Ảnh đại diện → Thiết lập Passkey$/m);
});
