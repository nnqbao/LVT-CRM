import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import '../help/pageHelp.css';

// Chapters of the bt-danh-gia video (public/huong-dan/video/bt-danh-gia.json, regenerated with the video).
const CHAPTERS = [
  { title: 'Bảng điểm', start: 11.7 },
  { title: 'Ghi vi phạm', start: 38.8 },
  { title: 'Nhận xét và quyết định', start: 62.1 },
  { title: 'Tiêu chí', start: 91.2 },
  { title: 'Xuất Excel', start: 100 },
  { title: 'Ban Giám hiệu xem', start: 105.6 },
];

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const N = ({ n }) => <span className="bt-guide-num" aria-label={`số ${n}`}>{n}</span>;

/**
 * Hướng dẫn Đánh giá bảo mẫu in the same right-side panel as the page "?" guides (pageHelp.css), with the
 * video and the written steps. Only Quản lý bán trú / Văn thư / admin get the button (BoardingEvalView,
 * server canEdit); the topic is kept out of the public guide (docs/guide) on the owner's request.
 */
export default function BoardingEvalGuide({ onClose }) {
  const titleId = useId();
  const closeRef = useRef(null);
  const video = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const seek = (start) => {
    const el = video.current;
    if (!el) return;
    el.currentTime = start;
    void el.play?.()?.catch?.(() => {});
  };

  return createPortal(
    <div className="page-help-layer">
      <button type="button" className="page-help-backdrop" aria-label="Đóng hướng dẫn" tabIndex={-1} onClick={onClose} />
      <section className="page-help-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="page-help-head">
          <div>
            <p className="page-help-kicker">Hướng dẫn sử dụng · chỉ Quản lý bán trú</p>
            <h2 id={titleId}>Bán trú: đánh giá bảo mẫu và giáo viên phụ trách</h2>
          </div>
          <button ref={closeRef} type="button" className="page-help-close" onClick={onClose} aria-label="Đóng hướng dẫn" title="Đóng (Esc)">
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <div className="page-help-body bt-guide">
          <p className="bt-guide-lead">
            Chấm điểm giáo viên bán trú, bảo mẫu theo bảng tiêu chí của trường: mỗi người bắt đầu <b>100 điểm</b>, bị trừ theo từng lần vi phạm.
            Quản lý bán trú <b>tự quyết định</b> tiếp tục hay ngưng hợp tác.
          </p>

          <video
            ref={video}
            className="bt-guide-video"
            src="/huong-dan/video/bt-danh-gia.mp4"
            poster="/huong-dan/video/bt-danh-gia.webp"
            controls
            playsInline
            preload="metadata"
          />
          <div className="bt-guide-chapters" aria-label="Chương của video">
            {CHAPTERS.map((c) => (
              <button key={c.title} type="button" onClick={() => seek(c.start)}>{clock(c.start)} {c.title}</button>
            ))}
          </div>

          <div className="bt-table-wrap">
            <table className="bt-guide-table">
              <thead><tr><th>Ai</th><th>Làm được</th></tr></thead>
              <tbody>
                <tr><td><b>Quản lý bán trú</b> (và Văn thư, Administrator)</td><td>Ghi vi phạm, xóa lần ghi nhầm, sửa tiêu chí, viết nhận xét, chọn Tiếp tục / Ngưng hợp tác</td></tr>
                <tr><td>Dòng <b>Bán trú</b> ở mức <b>Xem tối cao</b> (Ban Giám hiệu)</td><td>Xem bảng điểm, chi tiết từng người, xuất Excel</td></tr>
                <tr><td>Bảo mẫu, giáo viên phụ trách (Nghiệp vụ bán trú)</td><td>Không xem được đánh giá</td></tr>
              </tbody>
            </table>
          </div>

          <section className="bt-guide-step">
            <h4>Bảng điểm</h4>
            <p>
              Tab <b>Đánh giá</b>: chọn cả năm học hoặc một tháng <N n={1} />, <b>Xuất Excel</b> <N n={2} /> đúng mẫu của trường, <b>Tiêu chí</b> <N n={3} /> để sửa danh sách lỗi và điểm trừ,
              {' '}<b>+ Ghi vi phạm</b> <N n={4} />. Dòng <b>Ngưng hợp tác</b> tô đỏ <N n={5} />; bấm <b>Chi tiết</b> <N n={6} /> để xem từng lần vi phạm.
            </p>
            <img src="/huong-dan/bt-danh-gia.webp" alt="Bảng điểm: 1 khoảng thời gian, 2 Xuất Excel, 3 Tiêu chí, 4 Ghi vi phạm, 5 dòng Ngưng hợp tác, 6 Chi tiết" loading="lazy" />
          </section>

          <section className="bt-guide-step">
            <h4>Ghi vi phạm</h4>
            <p>
              Chọn người vi phạm (bảo mẫu hoặc giáo viên phụ trách) <N n={1} />, lỗi vi phạm <N n={2} />, ngày và số lần <N n={3} />, ghi chú và <b>hình minh chứng</b> nếu cần (JPG/PNG, không bắt buộc), rồi bấm <b>Ghi</b> <N n={4} /> (nút cho biết số điểm bị trừ). Hình xem lại ở <b>Chi tiết</b> → <b>Xem hình minh chứng</b>.
            </p>
            <img src="/huong-dan/bt-ghi-vi-pham.webp" alt="Ghi vi phạm: 1 bảo mẫu, 2 lỗi, 3 ngày và số lần, 4 Ghi" loading="lazy" />
          </section>

          <section className="bt-guide-step">
            <h4>Nhận xét và quyết định</h4>
            <p>
              Trong <b>Chi tiết</b>: danh sách từng lần vi phạm <N n={1} /> (ghi nhầm thì bấm <b>Xóa</b>, điểm được cộng lại), chọn <b>Tiếp tục</b> hoặc <b>Ngưng hợp tác</b> <N n={2} />,
              {' '}viết <b>nhận xét</b> <N n={3} />, bấm <b>Lưu nhận xét</b> <N n={4} />.
            </p>
            <img src="/huong-dan/bt-danh-gia-chi-tiet.webp" alt="Chi tiết: 1 các lần vi phạm, 2 quyết định, 3 nhận xét, 4 Lưu" loading="lazy" />
          </section>

          <p className="bt-guide-note">
            Danh sách gồm mọi tài khoản <b>Bảo mẫu</b> và mọi người có tên trong <b>Phân công</b> các lớp bán trú năm học đó (cả <b>giáo viên phụ trách</b>); nhãn cạnh tên cho biết Bảo mẫu hay GV phụ trách, cột lớp lấy theo Phân công. Sửa điểm trừ của một tiêu chí chỉ áp dụng cho các lần ghi sau; các lần đã ghi giữ nguyên điểm lúc ghi.
          </p>

          <section className="bt-guide-step">
            <h4>Câu hỏi thường gặp</h4>
            <details>
              <summary>Điểm dưới 80 có tự ngưng hợp tác không?</summary>
              <p>Không. Điểm dưới 80 hiện chữ đỏ để lưu ý, còn quyết định là của Quản lý bán trú.</p>
            </details>
            <details>
              <summary>Bảo mẫu có xem được điểm của mình không?</summary>
              <p>Không. Chỉ Quản lý bán trú và Ban Giám hiệu xem đánh giá.</p>
            </details>
          </section>
        </div>
      </section>
    </div>,
    document.body,
  );
}
