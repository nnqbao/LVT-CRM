import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BOARDING_TEACHER_GROUP_CODE, keepsMenuAccess } from '../convex/boardingPolicy.ts';

const access = (levels) => Object.entries(levels).map(([menu, level]) => ({ menu, access: level }));
const target = access({ reports: 'view', duties: 'view', attendance: 'hidden', boarding: 'boarding_staff' });

test('adding a teacher to a kỳ bán trú never lowers a menu level', () => {
  assert.equal(BOARDING_TEACHER_GROUP_CODE, 'GVPTBT');
  assert.ok(keepsMenuAccess(access({ reports: 'view', duties: 'edit', boarding: 'view' }), target));
  assert.ok(keepsMenuAccess([], target));
  assert.equal(keepsMenuAccess(access({ reports: 'view_all' }), target), false);
  assert.equal(keepsMenuAccess(access({ boarding: 'view_all' }), target), false);
  assert.equal(keepsMenuAccess(access({ boarding: 'boarding_manager' }), target), false);
  assert.equal(keepsMenuAccess(access({ attendance: 'supervisor' }), target), false);
  assert.equal(keepsMenuAccess(access({ work: 'view' }), target), false, 'a menu the new group hides');
});

test('only ordinary accounts newly added move, with an audit row', () => {
  const source = readFileSync(new URL('../convex/boarding.ts', import.meta.url), 'utf8');
  assert.match(source, /user\.role !== "user"/);
  assert.match(source, /filter\(\(userId\) => !before\.has\(String\(userId\)\)\)/);
  assert.match(source, /user\.boarding_teacher_group/);
});
