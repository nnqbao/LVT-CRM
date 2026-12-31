// Góp ý (convex/feedback.ts). ALL DATA IS FICTIONAL: invented, anonymous comments only.
import { DAY, HOUR, T0 } from './personas.js';
import { feedbackStats } from '../../../../convex/feedbackPolicy.ts';

const TOKENS = { teacher: 'GuideDemoTeacherLink000000000001', parent: 'GuideDemoParentLink0000000000001' };
const LABELS = { teacher: 'Góp ý từ giáo viên', parent: 'Góp ý từ phụ huynh' };

const ENTRIES = {
  parent: [
    { rating: 5, text: 'Cô chủ nhiệm nhắn tin thông báo rất kịp thời, phụ huynh nắm được tình hình học tập của con mỗi tuần.', at: T0 - 2 * HOUR, status: 'new' },
    { rating: 3, text: 'Mong nhà trường bố trí thêm người hướng dẫn xe ở cổng vào giờ tan học, buổi chiều khá đông và kẹt.', at: T0 - 5 * HOUR, status: 'new' },
    { rating: 4, text: 'Bữa trưa bán trú đa dạng hơn trước. Đề nghị gửi thực đơn tuần cho phụ huynh vào thứ Hai.', at: T0 - 1 * DAY, status: 'seen' },
    { rating: 2, text: 'Nhà vệ sinh khu B đôi lúc chưa sạch vào giờ ra chơi buổi chiều.', at: T0 - 2 * DAY, status: 'done' },
    { rating: 5, text: '', at: T0 - 3 * DAY, status: 'seen' },
    { rating: 4, text: 'Hoạt động ngoại khóa tháng này rất bổ ích, con về kể rất hào hứng.', at: T0 - 6 * DAY, status: 'done' },
    { rating: 1, text: 'quảng cáo vay tiền nhanh lãi thấp', at: T0 - 7 * DAY, status: 'new', hidden: true },
  ],
  teacher: [
    { rating: 4, text: 'Đề nghị thống nhất mẫu biên bản sinh hoạt tổ để nộp trên hệ thống cho nhanh.', at: T0 - 3 * HOUR, status: 'new' },
    { rating: 5, text: 'Lịch công tác tuần được duyệt sớm, giáo viên chủ động sắp xếp được công việc.', at: T0 - 1 * DAY, status: 'seen' },
    { rating: 3, text: 'Máy chiếu phòng 2/3 hay bị nhòe, mong nhà trường kiểm tra sớm.', at: T0 - 4 * DAY, status: 'done' },
  ],
};

function rows(audience) {
  return (ENTRIES[audience] || []).map((row, index) => ({
    _id: `fb_${audience}_${index}`,
    rating: row.rating,
    text: row.text,
    createdAt: row.at,
    status: row.status,
    hidden: Boolean(row.hidden),
  }));
}

export const queries = {
  'feedback:access': (_args, { persona }) => {
    const read = persona._id === 'u_bgh';
    return { canSeeMenu: read || persona.role === 'admin', canRead: read, canManageLinks: read || persona.role === 'admin' };
  },
  'feedback:links': (_args, { state }) =>
    ['teacher', 'parent'].map((audience) => ({
      audience,
      label: LABELS[audience],
      token: TOKENS[audience],
      paused: Boolean(state.paused),
      updatedAt: T0 - 20 * DAY,
    })),
  'feedback:entries': ({ audience }) => {
    const list = rows(audience);
    return {
      audience,
      label: LABELS[audience],
      months: ['2026-10', '2026-09'],
      stats: feedbackStats(list),
      entries: list,
    };
  },
  'feedback:bell': (_args, { persona }) => {
    if (persona._id !== 'u_bgh') return { items: [], unreadCount: 0, newCount: 0 };
    const items = ['parent', 'teacher'].flatMap((audience) =>
      rows(audience)
        .filter((row) => row.status === 'new' && !row.hidden)
        .map((row) => ({
          key: `feedback:new:${row._id}`,
          kind: 'feedback',
          sourceType: 'feedback',
          sourceId: row._id,
          menu: 'feedback',
          audience,
          title: audience === 'parent' ? 'Góp ý mới từ phụ huynh' : 'Góp ý mới từ giáo viên',
          description: `${row.rating} sao. Mở menu Góp ý để xem.`,
          dueAt: row.createdAt,
          availableAt: row.createdAt,
          milestoneHours: 0,
          milestoneLabel: 'Góp ý',
          read: false,
        })),
    );
    return { items, unreadCount: items.length, newCount: items.length };
  },
  'feedback:publicInfo': ({ token }, { state }) => {
    const audience = Object.keys(TOKENS).find((key) => TOKENS[key] === token);
    if (!audience) return { ok: false };
    return { ok: true, audience, label: LABELS[audience], paused: Boolean(state.paused) };
  },
};

export const mutations = {
  'feedback:ensureLinks': null,
  'feedback:rotateLink': null,
  'feedback:setPaused': null,
  'feedback:setStatus': null,
  'feedback:setHidden': null,
  'feedback:markAllSeen': null,
  'feedback:submit': null,
};

export const FEEDBACK_GUIDE_TOKENS = TOKENS;
