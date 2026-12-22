import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Thiết lập người dùng: several Phòng ban per person, each with its own chức vụ', () => {
  const field = read('src/management/UserUnitsField.jsx');
  assert.match(field, /\+ Thêm phòng ban/);
  assert.match(field, /\['member', 'Thành viên'\],\s*\['deputy', 'Phó phòng'\],\s*\['head', 'Trưởng phòng'\]/);
  assert.match(read('src/main.jsx'), /values\.units\.filter\(\(row\) => row\.unitId\)/, 'an empty row is not sent');
});

test('units.setUserUnits: admin only, one Trưởng phòng, unknown Phòng ban refused, rosters resynced', () => {
  const units = read('convex/units.ts');
  const body = units.slice(units.indexOf('export const setUserUnits'), units.indexOf('export const removeMember'));
  assert.match(body, /internalMutation/);
  assert.match(body, /adminPermissionOrThrow\(ctx, "units:write"\)/);
  assert.match(body, /throw new ConvexError\("INVALID_UNIT"\)/);
  assert.match(body, /const headUserId = role === "head" \? userId : unit\.headUserId === userId \? undefined : unit\.headUserId;/);
  assert.match(body, /syncDutiesForUnit/);
  assert.match(read('convex/users.ts'), /if \(args\.units\) await saveUserUnits/, 'omitted = unchanged');
});

test('settings that only served Lớp học are hidden, for Administrator too', async () => {
  const { VISIBLE_SETTINGS } = await import('../src/navigationRoutes.js');
  const ids = VISIBLE_SETTINGS.map(([id]) => id);
  for (const id of ['teachers', 'timetable', 'subjects', 'test-types']) assert.ok(!ids.includes(id), id);
  assert.ok(ids.includes('school-years') && ids.includes('users'));
  assert.doesNotMatch(read('src/main.jsx'), /\{SUPREME_SETTINGS\.map|\? SUPREME_SETTINGS\.map/);
});
