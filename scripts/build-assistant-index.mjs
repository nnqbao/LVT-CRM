// Builds src/assistant/guideIndex.json for the Trợ lý chat (góp ý tập huấn 2026-12-21): title, keywords,
// the intro sentence and the first numbered steps of each guide topic, so the bot can answer "làm sao…"
// questions without AI. Topics of the hidden Lớp học / Điểm danh menus are left out.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const topicsDir = path.join(root, 'docs/guide/topics');
const HIDDEN = /^(lh-|cn-|dd-|nh-|menu-lop-chu-nhiem|menu-diem-danh|tl-giao-vien|tl-lich-day|tl-mon-hoc|tl-loai-kiem-tra)/;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : name.endsWith('.md') ? [full] : [];
  });
}

/** Who a topic is for, from its "roles:" line (góp ý 2026-12-21: answers fit the person asking). */
function audienceOf(roles) {
  const r = String(roles || '').toLowerCase();
  const out = new Set();
  if (/mọi người|mọi giáo viên/.test(r)) out.add('everyone');
  if (/giáo viên/.test(r) && !/giáo viên bán trú/.test(r)) out.add('teacher');
  if (/gvcn/.test(r)) out.add('gvcn');
  if (/giám thị/.test(r)) out.add('supervisor');
  if (/tổ trưởng|tổ phó|trưởng phòng|phó phòng|người tạo công việc/.test(r)) out.add('leader');
  if (/ban giám hiệu|hiệu trưởng|người tạo công việc/.test(r)) out.add('bgh');
  if (/văn thư|moderator|người tạo công việc/.test(r)) out.add('ops');
  if (/administrator/.test(r)) out.add('admin');
  if (/bán trú|bảo mẫu/.test(r)) out.add('boarding');
  if (/super admin/.test(r)) out.add('superadmin');
  if (!out.size) out.add('everyone');
  return [...out];
}

const clean = (text) => text
  .replace(/\[\[\d+\]\]/g, '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|__|`/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const topics = [];
for (const file of walk(topicsDir)) {
  const raw = readFileSync(file, 'utf8');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) continue;
  const meta = Object.fromEntries(m[1].split('\n').map((line) => {
    const i = line.indexOf(':');
    return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  }));
  if (!meta.id || HIDDEN.test(meta.id)) continue;
  const lines = m[2].split('\n');
  const intro = clean(lines.find((line) => line.trim() && !/^[@#!:|>?-]/.test(line.trim()) && !/^\d+\./.test(line.trim())) || '');
  const steps = lines.filter((line) => /^\d+\.\s/.test(line.trim())).slice(0, 6).map((line) => clean(line.replace(/^\s*\d+\.\s*/, '')));
  topics.push({ id: meta.id, title: meta.title || meta.id, menu: meta.menu || '', keywords: meta.keywords || '', roles: meta.roles || '', audience: audienceOf(meta.roles), intro, steps });
}
topics.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(path.join(root, 'src/assistant/guideIndex.json'), `${JSON.stringify(topics)}\n`);
console.log(`Trợ lý: ${topics.length} chủ đề hướng dẫn.`);
