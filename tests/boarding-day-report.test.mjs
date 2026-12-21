import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { boardingReportScope, boardingRoleFor } from '../convex/boardingPolicy.ts';

test('Báo cáo Bán trú: who sees which students', () => {
  assert.equal(boardingReportScope(boardingRoleFor('admin', undefined), false), 'all');
  assert.equal(boardingReportScope(boardingRoleFor('moderator', undefined), false), 'all');
  assert.equal(boardingReportScope(boardingRoleFor('user', 'boarding_manager'), false), 'all');
  assert.equal(boardingReportScope(null, true), 'all', 'Ban giám hiệu');
  assert.equal(boardingReportScope(boardingRoleFor('user', 'boarding_staff'), false), 'assigned');
  assert.equal(boardingReportScope(boardingRoleFor('user', 'view'), false), 'menu', 'no student data');
});

test('the menu-only scope returns before any student is read; only saved điểm danh counts', () => {
  const source = readFileSync(new URL('../convex/boardingMeals.ts', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export const dayReport'), source.indexOf('export const menuWeek'));
  assert.ok(body.indexOf('if (scope === "menu") return empty;') < body.indexOf('"boardingMembers"'));
  assert.match(body, /Boolean\(day\?\.attendanceAt\) && day!\.absentStudentIds/);
});
