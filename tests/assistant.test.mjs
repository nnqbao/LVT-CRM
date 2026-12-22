import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { OFF_TOPIC_REPLY, detectDate, detectIntent, searchGuide } from '../src/assistant/assistantEngine.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const index = JSON.parse(read('src/assistant/guideIndex.json'));

test('Trợ lý: intents and days are read by rules (no AI)', () => {
  assert.equal(detectIntent('Hôm nay tôi có công tác gì không?'), 'duty');
  assert.equal(detectIntent('hôm nay tôi có việc gì'), 'work');
  assert.equal(detectIntent('thực đơn hôm nay là gì'), 'menu');
  assert.equal(detectIntent('hôm nay ăn gì'), 'menu');
  assert.equal(detectIntent('hôm nay tôi có bị ghi nhận lỗi gì không'), 'fault');
  assert.equal(detectIntent('ngày mai có họp gì không'), 'duty');
  assert.equal(detectIntent('làm sao tạo công việc'), 'help');
  assert.equal(detectIntent('xin chào'), 'greeting');
  assert.equal(detectDate('ngày mai có họp gì', '2026-12-21').date, '2026-12-22');
  assert.equal(detectDate('ngày 25/12 tôi có công tác gì', '2026-12-21').date, '2026-12-25');
  assert.equal(detectDate('hôm nay', '2026-12-21').date, '2026-12-21');
});

test('Trợ lý: how-to questions find the guide topic; off-topic chat gets the fixed reply', () => {
  assert.equal(searchGuide('làm sao tạo công việc', index)[0].id, 'cv-tao-cong-viec');
  assert.equal(searchGuide('đổi mật khẩu ở đâu', index)[0].id, 'doi-mat-khau');
  assert.equal(searchGuide('làm sao chia sẻ văn bản', index)[0].id, 'vb-so-van-ban');
  assert.ok(searchGuide('làm sao gửi duyệt công việc', index).some((t) => t.id === 'cv-van-thu-gui-duyet'));
  for (const q of ['bạn có thích bóng đá không', 'hôm nay trời đẹp quá', 'kể chuyện cười đi']) assert.deepEqual(searchGuide(q, index), [], q);
  assert.equal(OFF_TOPIC_REPLY, 'Xin lỗi bạn, tôi chỉ có thể trả lời các câu hỏi trong hệ thống Lê Văn Tám DMS');
  assert.ok(!index.some((t) => /^(lh-|cn-|dd-)/.test(t.id)), 'hidden Lớp học / Điểm danh topics are not offered');
  // The person's own data only, approved công tác only.
  const server = read('convex/assistant.ts');
  assert.match(server, /loadPublicDutiesOverlapping/);
  assert.match(server, /withIndex\("by_target", \(q\) => q\.eq\("targetUserId", me\)/);
  assert.doesNotMatch(read('src/assistant/AssistantWidget.jsx'), /anyApi\.ai\b|runClaude/, 'never calls AI');
});

test('Trợ lý: tuần này / tuần sau / tháng này periods', async () => {
  const { detectPeriod } = await import('../src/assistant/assistantEngine.js');
  assert.deepEqual(detectPeriod('tuần này tôi có công tác gì', '2026-12-23'), { start: '2026-12-21', end: '2026-12-27', label: 'tuần này', single: false });
  assert.equal(detectPeriod('tuần sau có họp gì', '2026-12-23').start, '2026-12-28');
  assert.deepEqual(detectPeriod('tháng này có việc gì', '2026-12-23'), { start: '2026-12-01', end: '2026-12-31', label: 'tháng này', single: false });
  assert.equal(detectPeriod('tháng sau', '2026-12-23').end, '2027-01-31');
  assert.equal(detectPeriod('hôm nay', '2026-12-23').single, true);
  assert.equal(detectIntent('tuần này tôi có gì'), 'day');
  assert.match(read('convex/assistant.ts'), /\(Date\.parse\(last\) - Date\.parse\(first\)\) \/ 86400000 > 62/, 'a period is at most about two months');
});

test('Trợ lý: "có việc nào chờ duyệt / quá hạn / đã duyệt" counts work by status, "làm sao duyệt" stays a how-to', () => {
  assert.equal(detectIntent('có việc nào đang chờ duyệt ko'), 'work_pending');
  assert.equal(detectIntent('có bao nhiêu việc quá hạn'), 'work_overdue');
  assert.equal(detectIntent('tháng này tôi có bao nhiêu việc đã duyệt'), 'work_done');
  assert.equal(detectIntent('có việc nào bị trả lại không'), 'work_returned');
  assert.equal(detectIntent('làm sao duyệt công việc'), 'help');
  assert.equal(detectIntent('duyệt hoàn thành ở đâu'), 'help');
  const widget = read('src/assistant/AssistantWidget.jsx');
  assert.match(widget, /pending: \(t\) => t\.status === 'pending_completion'/);
  assert.match(widget, /\(work\.approvals \|\| \[\]\)\.filter\(\(d\) => d\.awaitingMyDecision\)/);
});

test('Trợ lý: how-to answers fit the person asking (giáo viên → Việc của tôi; tổ trưởng / BGH → giao việc; văn thư → gửi BGH duyệt)', async () => {
  const { personaTags } = await import('../src/assistant/assistantEngine.js');
  const first = (q, p) => searchGuide(q, index, 3, personaTags(p))[0].id;
  assert.equal(first('làm sao để tạo công việc thế', { role: 'user', level: 1 }), 'cv-viec-cua-toi');
  assert.equal(first('làm sao để tạo công việc thế', { role: 'user', level: 3 }), 'cv-tao-cong-viec');
  assert.equal(first('làm sao để tạo công việc thế', { role: 'user', level: 4 }), 'cv-tao-cong-viec');
  assert.equal(first('làm sao để tạo công việc thế', { role: 'moderator' }), 'cv-van-thu-gui-duyet');
  assert.equal(first('làm sao tạo lịch công tác', { role: 'user', level: 1 }), 'ct-xem-lich-ca-nhan');
  assert.equal(first('cách đổi mật khẩu', { role: 'user', level: 1 }), 'doi-mat-khau');
  assert.ok(index.every((t) => Array.isArray(t.audience) && t.audience.length));
});

test('Trợ lý: Trưởng / Phó phòng get the same how-to answers as tổ trưởng / tổ phó', async () => {
  const { personaTags } = await import('../src/assistant/assistantEngine.js');
  assert.equal(searchGuide('làm sao để tạo công việc thế', index, 3, personaTags({ role: 'user', level: 1, unitLeader: true }))[0].id, 'cv-tao-cong-viec');
  assert.match(read('convex/users.ts'), /const isUnitLeader = \(await loadUnitLeads\(ctx, String\(user\._id\)\)\)\.length > 0;/);
});

test('Trợ lý: "bao nhiêu học sinh không ăn hôm nay / hôm qua" reads Báo cáo Bán trú', () => {
  for (const q of ['Có bao nhiêu học sinh không ăn hôm nay', 'có bao nhiêu bạn không ăn hôm qua', 'hôm nay bạn nào ko ăn', 'hôm qua mấy em nghỉ ăn', 'hôm nay bao nhiêu học sinh vắng bán trú']) {
    assert.equal(detectIntent(q), 'boarding_absent', q);
  }
  assert.equal(detectDate('có bao nhiêu bạn không ăn hôm qua', '2026-12-22').date, '2026-12-21');
  assert.equal(detectIntent('hôm nay ăn gì'), 'menu');
  assert.equal(detectIntent('có việc nào quá hạn không'), 'work_overdue');
  assert.equal(detectIntent('làm sao báo học sinh không ăn'), 'help');
  assert.match(read('src/assistant/AssistantWidget.jsx'), /boardingMeals\.dayReport/);
});

test('phone: the chat follows the area above the keyboard and its input never triggers the iOS zoom', () => {
  const css = read('src/mobile.css');
  assert.match(css, /\.lvt-bot-panel form input \{ font-size: 16px; \}/);
  assert.match(css, /height: calc\(var\(--bot-height, 100dvh\) - 16px\)/);
  assert.match(read('src/assistant/AssistantWidget.jsx'), /visualViewport/);
  assert.match(read('src/lib/UpdateBanner.jsx'), /fetch\('\/', \{ cache: 'no-store' \}\)/);
});

test('Trợ lý: every way of asking for "việc cần làm" gives data, never the guide', () => {
  const expected = {
    work_todo: ['tôi có bao nhiêu việc cần làm', 'việc cần làm', 'tôi còn việc gì chưa làm', 'có việc nào chưa hoàn thành không', 'tôi còn bao nhiêu việc', 'việc nào chưa xong', 'việc sắp đến hạn', 'Tôi có bao nhiêu công việc cần làm?'],
    work_all: ['tôi có mấy việc', 'tôi có bao nhiêu công việc', 'danh sách công việc', 'công việc của tôi', 'có việc gì mới không'],
    work_created: ['việc tôi tạo', 'tôi đã giao bao nhiêu việc', 'việc tôi giao'],
    work_pending: ['việc đang chờ duyệt', 'có mấy việc chờ tôi duyệt'],
    work_done: ['việc đã duyệt hoàn thành'],
    work: ['việc cần làm hôm nay', 'tuần này tôi có bao nhiêu việc'],
    duty: ['có họp không', 'tôi có bao nhiêu công tác'],
    fault: ['tôi có mấy lỗi'],
    todo: ['việc của tôi', 'việc riêng của tôi'],
    help: ['làm sao hoàn thành công việc', 'làm sao nộp việc', 'làm sao tạo công việc'],
  };
  for (const [intent, questions] of Object.entries(expected)) for (const q of questions) assert.equal(detectIntent(q), intent, q);
});
