import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canAssignViaUnit, workSourceKind } from '../convex/assignmentPolicy.ts';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Trưởng phòng assigns every other member; Phó phòng only plain members (góp ý tập huấn 2026-12-21)', () => {
  const unit = { unitId: 'u1', memberIds: ['head', 'dep', 'a', 'b'], headId: 'head', deputyIds: ['dep'] };
  const asHead = [{ ...unit, isHead: true }];
  const asDeputy = [{ ...unit, isHead: false }];
  assert.ok(canAssignViaUnit('head', 'dep', asHead));
  assert.ok(canAssignViaUnit('head', 'a', asHead));
  assert.equal(canAssignViaUnit('head', 'head', asHead), false, 'never self');
  assert.equal(canAssignViaUnit('head', 'outsider', asHead), false, 'only members of that Phòng ban');
  assert.ok(canAssignViaUnit('dep', 'a', asDeputy));
  assert.equal(canAssignViaUnit('dep', 'head', asDeputy), false);
  assert.equal(canAssignViaUnit('dep', 'dep', asDeputy), false);
  assert.equal(canAssignViaUnit('a', 'b', []), false);
});

test('Việc được giao source: văn thư / BGH → bgh, through Phòng ban → unit, else Tổ chuyên môn', () => {
  assert.equal(workSourceKind({ creatorIsOps: true, creatorLevel: 0, viaUnit: false }), 'bgh');
  assert.equal(workSourceKind({ creatorIsOps: false, creatorLevel: 4, viaUnit: true }), 'bgh');
  assert.equal(workSourceKind({ creatorIsOps: false, creatorLevel: 3, viaUnit: false }), 'department');
  assert.equal(workSourceKind({ creatorIsOps: false, creatorLevel: 1, viaUnit: true }), 'unit');
  const work = read('convex/work.ts');
  assert.match(work, /if \(!canCreateWorkDocuments\(base\.user\.role, base\.level\) && !unitLeads\.length\) throw new Error\("ASSIGNMENT_CREATE_FORBIDDEN"\)/);
  assert.match(work, /canAssignViaUnit\(String\(actor\.user\._id\), String\(target\._id\), actor\.unitLeads \|\| \[\]\)/);
  assert.match(work, /!isOperationalManagerRole\(target\.role\) &&\s*\(targetLevel < 4 \|\| actor\.level > targetLevel\)/, 'never admin/mod or a higher BGH member');
  assert.match(work, /source: workSourceOf\(/);
  assert.match(read('src/work/WorkViews.jsx'), /\['unit', 'Việc từ Phòng ban'\]/);
});
