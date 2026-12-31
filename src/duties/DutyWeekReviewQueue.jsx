import { formatWeekMoment, formatWeekRange } from './dutyWeekApproval.js';

/**
 * Ban Giám hiệu only: every week văn thư has submitted and nobody approved yet,
 * so a week outside the one on screen is never missed. Duyệt / Trả lại stay in
 * the week's approval bar, which pins the submission the reviewer looked at.
 */
export default function DutyWeekReviewQueue({ weeks, currentWeekStart, onOpenWeek }) {
  if (!weeks?.length) return null;
  return (
    <section className="lct-review-queue" aria-label="Lịch tuần chờ duyệt">
      <header>
        <strong>Lịch công tác chờ bạn duyệt</strong>
        <span className="lct-review-count">{weeks.length}</span>
      </header>
      <ul>
        {weeks.map((week) => {
          const viewing = week.weekStart === currentWeekStart;
          return (
            <li key={week.weekStart} className={viewing ? 'is-viewing' : undefined}>
              <div>
                <b>Tuần {formatWeekRange(week.weekStart)}</b>
                <small>
                  {week.submittedByName || 'Văn thư'} nộp {formatWeekMoment(week.submittedAt)} · {week.changeCount} thay đổi
                </small>
              </div>
              {viewing ? (
                <span className="lct-review-viewing">Đang xem, duyệt ở khung bên dưới</span>
              ) : (
                <button type="button" className="work-primary-button" onClick={() => onOpenWeek(week.weekStart)}>
                  Xem và duyệt
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
