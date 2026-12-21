import React from 'react';
import { useQuery } from 'convex/react';
import { anyApi } from 'convex/server';
import PersonalTodosView from '../work/PersonalTodosView';
import '../work/personalTodos.css';
import '../work/work.css';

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
    <details className="duty-private-schedule">
      <summary>
        <span className="duty-private-chevron" aria-hidden="true">›</span>
        <strong>Lịch riêng của tôi{open ? ` (${open})` : ''}</strong>
        <span>Chỉ mình bạn thấy; có thể đặt giờ nhắc và chọn người duyệt nếu cần.</span>
      </summary>
      <PersonalTodosView
        title="Lịch riêng của tôi"
        intro="Việc, cuộc hẹn của riêng bạn (cũng hiện ở Công việc → Việc của tôi). Lịch công tác chung của trường vẫn ở danh sách bên dưới."
        hideHead
      />
    </details>
  );
}
