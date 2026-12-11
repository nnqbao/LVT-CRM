import React, { useRef } from 'react';
import BoardingModal from './BoardingModal.jsx';

// Chapters of the bt-danh-gia video (public/huong-dan/video/bt-danh-gia.json, regenerated with the video).
const CHAPTERS = [
  { title: 'Bảng điểm', start: 11.7 },
  { title: 'Ghi vi phạm', start: 38.8 },
  { title: 'Nhận xét và quyết định', start: 62.1 },
  { title: 'Tiêu chí', start: 91.2 },
  { title: 'Xuất Excel', start: 100 },
  { title: 'Ban Giám hiệu xem', start: 105.6 },
];

const STEPS = [
  {
    title: 'Bảng điểm',
    text: 'Chọn cả năm học hoặc một tháng, Xuất Excel đúng mẫu của trường, Tiêu chí để sửa danh sách lỗi và điểm trừ. Mỗi người bắt đầu 100 điểm; dòng Ngưng hợp tác tô đỏ. Bấm Chi tiết để xem từng lần vi phạm.',
    image: 'bt-danh-gia',
  },
  {
    title: 'Ghi vi phạm',
    text: 'Bấm + Ghi vi phạm (hoặc + Vi phạm ở dòng một người), chọn bảo mẫu, lỗi, ngày và số lần, ghi chú nếu cần, rồi bấm Ghi — nút cho biết số điểm bị trừ.',
    image: 'bt-ghi-vi-pham',
  },
  {
    title: 'Nhận xét và quyết định',
    text: 'Trong Chi tiết: ghi nhầm thì bấm Xóa (điểm được cộng lại); chọn Tiếp tục hoặc Ngưng hợp tác, viết nhận xét rồi bấm Lưu nhận xét. Điểm dưới 80 chỉ hiện chữ đỏ để lưu ý, không tự ngưng hợp tác.',
    image: 'bt-danh-gia-chi-tiet',
  },
];

/**
 * Hướng dẫn Đánh giá bảo mẫu: shown only to Quản lý bán trú / Văn thư / admin (BoardingEvalView renders the
 * button when the server says canEdit). Kept out of the public guide (docs/guide) on the owner's request.
 */
export default function BoardingEvalGuide({ onClose }) {
  const video = useRef(null);
  const seek = (start) => {
    const el = video.current;
    if (!el) return;
    el.currentTime = start;
    void el.play?.()?.catch?.(() => {});
  };
  return (
    <BoardingModal title="Hướng dẫn: đánh giá bảo mẫu" subtitle="Chỉ Quản lý bán trú thấy hướng dẫn này." wide onClose={onClose}>
      <div className="bt-guide">
        <video
          ref={video}
          className="bt-guide-video"
          src="/huong-dan/video/bt-danh-gia.mp4"
          poster="/huong-dan/video/bt-danh-gia.webp"
          controls
          playsInline
          preload="metadata"
        />
        <div className="bt-guide-chapters" aria-label="Chương">
          {CHAPTERS.map((c) => (
            <button key={c.title} type="button" onClick={() => seek(c.start)}>
              {Math.floor(c.start / 60)}:{String(Math.floor(c.start % 60)).padStart(2, '0')} {c.title}
            </button>
          ))}
        </div>
        {STEPS.map((s, i) => (
          <section key={s.title} className="bt-guide-step">
            <h4>{i + 1}. {s.title}</h4>
            <p>{s.text}</p>
            <img src={`/huong-dan/${s.image}.webp`} alt={s.title} loading="lazy" />
          </section>
        ))}
        <p className="bt-muted">
          Danh sách bảo mẫu lấy theo người được Phân công phụ trách lớp bán trú. Sửa điểm trừ của một tiêu chí chỉ áp dụng cho các lần ghi sau. Bảo mẫu không xem được đánh giá; Ban Giám hiệu (Xem tối cao) xem và xuất Excel.
        </p>
      </div>
    </BoardingModal>
  );
}
