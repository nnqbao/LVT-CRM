import React, { useEffect, useId, useState } from 'react';
import { useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import PersonalTodosView, { ToApproveList, TodoForm } from '../work/PersonalTodosView';
import { emptyTodoForm, todoFormFromItem } from '../work/personalTodoDisplay.js';
import DutyWorkspaceTabs from './DutyWorkspaceTabs';
import '../work/personalTodos.css';
import '../work/work.css';
import './dutySource.css';

/**
 * "Lịch riêng của tôi" in Lịch công tác cá nhân (Tổ IT report 2026-12): private items of the owner only,
 * never sent to Ban Giám hiệu and never on the shared sheet. Same data as Công việc → Việc của tôi
 * (convex/personalTodos.ts, owner-only), so both places stay in sync.
 */
export default function PersonalScheduleSection() {
  // Collapsed by default so the work calendar stays on top; the summary shows how many items are open.
  const data = useQuery(anyApi.personalTodos.listMine, {});
  const open = data?.open?.length || 0;
  return (
    <>
      {/* Approver side (owner 2026-12-21): other people's items, so never inside "Lịch riêng của tôi". */}
      <div className="duty-approve-todos">
        <ToApproveList
          title="Việc riêng của đồng nghiệp chờ tôi duyệt"
          help="Đồng nghiệp đã chọn bạn làm người duyệt. Đây không phải lịch của bạn."
        />
      </div>
    <details className="duty-private-schedule">
      <summary>
        <span className="duty-private-chevron" aria-hidden="true">›</span>
        <strong>Lịch riêng của tôi{open ? ` (${open})` : ''}</strong>
        <span>Chỉ mình bạn thấy; có thể đặt giờ nhắc và chọn người duyệt nếu cần.</span>
      </summary>
      <PersonalTodosView
        title="Lịch riêng của tôi"
        intro="Việc, cuộc hẹn của riêng bạn (cũng hiện ở Công việc → Việc của tôi). Việc có ngày giờ cũng hiện trên lịch bên dưới, màu tím."
        hideHead
        showApprovals={false}
      />
    </details>
    </>
  );
}

/** Create / edit one private item. Only the owner ever sees it (convex/personalTodos.ts). */
export function PersonalScheduleModal({ todo = null, onClose, onSaved = null }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="work-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="work-modal personal-schedule-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="duty-source-chip src-personal">Cá nhân</span>
        <h3 id={titleId}>{todo ? 'Sửa lịch công tác cá nhân' : 'Tạo lịch công tác cá nhân'}</h3>
        <p className="work-modal-context">Chỉ mình bạn thấy (và người duyệt, nếu bạn chọn). Không cần Ban Giám hiệu duyệt.</p>
        <TodoForm
          schedule
          initial={todo ? todoFormFromItem(todo) : emptyTodoForm()}
          editingId={todo?._id || null}
          previousRemindAt={todo?.remindAt ?? null}
          onCancel={onClose}
          onDone={(text) => {
            onSaved?.(text);
            onClose();
          }}
        />
      </section>
    </div>
  );
}

/** Head of Lịch công tác cá nhân: its only create button makes the viewer's own private item. */
export function PersonalScheduleHead({ onChoose }) {
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState('');
  return (
    <>
      <DutyWorkspaceTabs
        view="personal"
        onChoose={onChoose}
        canCreate
        onCreate={() => {
          setSaved('');
          setCreating(true);
        }}
        createLabel="Tạo lịch công tác cá nhân"
        createHint="Lịch của riêng bạn: chỉ mình bạn thấy. Tạo cho người khác: dùng tab Lịch công tác chung."
      />
      {saved ? <div className="work-feedback success" role="status">{saved}</div> : null}
      {creating ? <PersonalScheduleModal onClose={() => setCreating(false)} onSaved={setSaved} /> : null}
      <PersonalScheduleSection />
    </>
  );
}
