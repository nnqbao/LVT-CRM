// Trợ lý LVT DMS (góp ý tập huấn 2026-12-21): understands the question by rules only — no AI, no cost.
// detectIntent() decides what to answer; searchGuide() finds the guide topic for "làm sao…" questions.
export const OFF_TOPIC_REPLY = 'Xin lỗi bạn, tôi chỉ có thể trả lời các câu hỏi trong hệ thống Lê Văn Tám DMS';

export function fold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9/\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shiftYmd(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * A period: "tuần này / tuần sau / tuần trước" (Monday–Sunday), "tháng này / tháng sau / tháng trước",
 * else one day (detectDate). → { start, end, label, single }.
 */
export function detectPeriod(text, today) {
  const t = ` ${fold(text)} `;
  const week = t.match(/ tuan (nay|sau|toi|truoc) /);
  if (week) {
    const shift = week[1] === 'truoc' ? -7 : week[1] === 'nay' ? 0 : 7;
    const wd = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const start = shiftYmd(today, shift - wd);
    return { start, end: shiftYmd(start, 6), label: week[1] === 'nay' ? 'tuần này' : week[1] === 'truoc' ? 'tuần trước' : 'tuần sau', single: false };
  }
  const month = t.match(/ thang (nay|sau|toi|truoc) /);
  if (month) {
    const [y, m] = today.split('-').map(Number);
    const offset = month[1] === 'truoc' ? -1 : month[1] === 'nay' ? 0 : 1;
    const first = new Date(Date.UTC(y, m - 1 + offset, 1));
    const last = new Date(Date.UTC(y, m + offset, 0));
    return {
      start: first.toISOString().slice(0, 10),
      end: last.toISOString().slice(0, 10),
      label: month[1] === 'nay' ? 'tháng này' : month[1] === 'truoc' ? 'tháng trước' : 'tháng sau',
      single: false,
    };
  }
  const day = detectDate(text, today);
  return { start: day.date, end: day.date, label: day.label, single: true };
}

/** "hôm nay" (default), "ngày mai", "hôm qua", "ngày 25/12" → YYYY-MM-DD. */
export function detectDate(text, today) {
  const t = ` ${fold(text)} `;
  if (/ (ngay )?mai /.test(t) && !/ sang mai /.test(t)) return { date: shiftYmd(today, 1), label: 'ngày mai' };
  if (/ hom qua /.test(t)) return { date: shiftYmd(today, -1), label: 'hôm qua' };
  if (/ (ngay )?kia /.test(t)) return { date: shiftYmd(today, 2), label: 'ngày kia' };
  const m = t.match(/ (\d{1,2})\/(\d{1,2})(?:\/(\d{4}))? /);
  if (m) {
    const year = m[3] || today.slice(0, 4);
    const date = `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { date, label: `ngày ${m[1]}/${m[2]}` };
  }
  return { date: today, label: 'hôm nay' };
}

const HOW_TO = / (lam sao|lam the nao|the nao|cach|huong dan|o dau|nhu the nao|muon|lam gi de|bang cach) /;
const has = (t, re) => re.test(` ${t} `);

const PERIOD = / (hom nay|ngay mai|hom qua|ngay kia|tuan nay|tuan sau|tuan toi|tuan truoc|thang nay|thang sau|thang toi|thang truoc|ngay \d{1,2}\/\d{1,2}(\/\d{4})?) /;

/**
 * What a work question counts, by the words of the Công việc tabs: todo (việc cần làm) / pending (chờ duyệt) /
 * overdue / done / returned / created (việc tôi tạo) / all (bao nhiêu việc), else ''. Order matters: "chưa hoàn
 * thành" is todo, not done.
 */
export function workStatusOf(text) {
  const t = fold(text);
  // "Việc riêng / việc của tôi" is the private to-do list, "ghi nhận lỗi…" and công tác are other modules.
  if (has(t, / (viec rieng|lich rieng) /) || (has(t, / viec cua toi /) && !has(t, / cong viec cua toi /))) return '';
  const work = has(t, / viec /);
  const asks = work || has(t, / (co|nao|bao nhieu|may|nhung|gi|ko|khong|chua) /);
  if (!asks) return '';
  if (has(t, / (bi tra lai|tra lai|tra ve|chua dat) /)) return 'returned';
  if (work && has(t, / (viec toi (da )?(tao|giao)|toi (da |dang )?(tao|giao)|viec da giao|viec toi giao) /)) return 'created';
  if (has(t, / (cho (toi |minh |em )?duyet|dang cho|chua duyet|chua duoc duyet|(toi|minh) (can|phai) duyet) /)) return 'pending';
  if (has(t, / (qua han|tre han|tre hen|het han) /)) return 'overdue';
  if (work && has(t, / (can lam|phai lam|can xu ly|chua lam|chua xong|chua hoan thanh|chua nop|con lai|dang lam|sap den han|den han|sap toi han|toi con|con (bao nhieu|may|viec|nhung|gi)) /)) return 'todo';
  if (has(t, / (da duyet|duoc duyet|da hoan thanh|hoan thanh|da xong|lam xong) /)) return 'done';
  if (has(t, / (bao nhieu|may|nhung|danh sach|xem|co) (cong )?viec( nao| gi)? /) || /^(cong viec|viec)( cua toi)?$/.test(t)) return 'all';
  return '';
}

/**
 * Intent of a question: greeting / thanks / boarding_absent / menu / fault / duty / work / todo / day (everything of a
 * day) / help (how to use a menu) / unknown. Data intents win unless it reads as "how do I…".
 */
export function detectIntent(text) {
  const t = fold(text);
  if (!t) return 'unknown';
  if (t.length <= 20 && has(t, / (xin chao|chao|hello|hi|alo) /)) return 'greeting';
  if (has(t, / (cam on|thank) /)) return 'thanks';
  if (has(t, / (ban la ai|ten gi|ban ten|ai vay|tro ly) /)) return 'about';
  // "Có bao nhiêu học sinh không ăn hôm nay / hôm qua?" → Báo cáo Bán trú (điểm danh cuối buổi).
  if (!has(t, HOW_TO) && (has(t, / (khong|ko|k|hong|chua|nghi|bo) an /) || (has(t, / (vang|nghi) /) && has(t, / (ban tru|hoc sinh|bao nhieu ban|ban nao|em nao) /)))) return 'boarding_absent';
  // "Có việc nào đang chờ duyệt / quá hạn / đã duyệt không?" → count by status (not the how-to guide).
  const status = workStatusOf(t);
  // "Việc cần làm hôm nay / tuần này": the work due in that period (with what is already overdue).
  if (status && !has(t, HOW_TO)) return (status === 'todo' || status === 'all') && has(t, PERIOD) ? 'work' : `work_${status}`;
  const howTo = has(t, HOW_TO) || has(t, / (tao|them|gui|nop|sua|xoa|doi|xuat|nhap|import|tai|bat|tat|duyet|chia se|cong khai) /) && !has(t, / (hom nay|ngay mai|hom qua|tuan nay|tuan sau|tuan toi|tuan truoc|thang nay|thang sau|thang truoc|co gi|co bi|co viec|co cong tac) /);
  if (!howTo) {
    if (has(t, / (thuc don|an gi|mon an|bua trua|com trua|mon gi) /)) return 'menu';
    if (has(t, / (ghi nhan loi|bi loi|vi pham|loi gi|loi nao|may loi|bao nhieu loi|co loi|loi cua toi|bi ghi nhan|bi phat) /)) return 'fault';
    if (has(t, / (viec rieng|lich rieng|viec cua toi) /)) return 'todo';
    if (has(t, / (cong tac|lich cong tac|lich hop|cuoc hop|hop gi|di hop|co hop|phai hop|hop khong|hop ko) /)) return 'duty';
    if (has(t, / (cong viec|viec duoc giao|nhiem vu|han chot|deadline|viec gi) /)) return 'work';
    if (has(t, / (hom nay|ngay mai|hom qua|tuan nay|tuan sau|tuan toi|tuan truoc|thang nay|thang sau|thang truoc) /) && has(t, / (co gi|lich|lam gi|ban gi) /)) return 'day';
  }
  return 'help';
}

const STOP = new Set('toi co gi khong la cua cho va the nao lam sao cach huong dan minh duoc thi o dau nhu can muon hay giup voi nhe a oi vay roi de khi nay mot cac nhung bang tren trong menu he thong phan muc chuc nang em anh chi thay da roi se'.split(' '));

function tokens(text) {
  return fold(text).split(' ').filter((w) => w.length >= 2 && !STOP.has(w));
}

/**
 * Who is asking (góp ý 2026-12-21: a giáo viên asking "làm sao tạo công việc" wants Việc của tôi, not the
 * tổ trưởng guide): the audience tags a topic must share to come first.
 */
export function personaTags({ role = '', level = 0, boarding = false, superAdmin = false, unitLeader = false } = {}) {
  const tags = new Set(['everyone', 'teacher']);
  if (role === 'admin') ['admin', 'ops'].forEach((t) => tags.add(t));
  if (role === 'moderator') tags.add('ops');
  if (role === 'user' && level >= 4) tags.add('bgh');
  // Trưởng / Phó phòng assign work like tổ trưởng / tổ phó (owner 2026-12-21).
  if (role === 'user' && (level === 2 || level === 3 || unitLeader)) tags.add('leader');
  if (boarding) tags.add('boarding');
  if (superAdmin) tags.add('superadmin');
  return tags;
}

export function topicFits(topic, tags) {
  return !tags || !topic.audience || topic.audience.some((a) => tags.has(a));
}

/**
 * Best guide topics for a how-to question (score ≥ 3), most relevant first. With `tags` (personaTags),
 * topics meant for the person asking rank first; topics for other roles only follow.
 */
export function searchGuide(text, index, limit = 3, tags = null) {
  const q = tokens(text);
  if (!q.length) return [];
  const bigrams = q.slice(1).map((w, i) => `${q[i]} ${w}`);
  return index
    .map((topic) => {
      const head = ` ${fold(`${topic.title} ${topic.keywords} ${topic.menu}`)} `;
      const body = ` ${fold(`${topic.intro} ${topic.steps.join(' ')}`)} `;
      let score = 0;
      let covered = 0;
      for (const w of q) {
        if (head.includes(` ${w} `)) {
          score += 2;
          covered += 1;
        } else if (body.includes(` ${w} `)) {
          score += 0.5;
          covered += 0.5;
        }
      }
      // Off-topic chat shares a word or two by chance ("bạn" ~ "Ban Giám hiệu"): most of the question must match.
      if (covered / q.length <= 0.5) return { topic, score: 0 };
      for (const b of bigrams) {
        if (head.includes(` ${b} `)) score += 3;
        else if (body.includes(` ${b} `)) score += 1;
      }
      return { topic, score };
    })
    .filter((row) => row.score >= 3)
    .map((row) => ({ ...row, fits: topicFits(row.topic, tags) }))
    // Topics for the person asking weigh more; a much better match for another role can still follow.
    .map((row) => ({ ...row, rank: row.score * (row.fits ? 1.6 : 0.6) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map((row) => row.topic);
}
