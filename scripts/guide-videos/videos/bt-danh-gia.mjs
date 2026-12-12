// Bán trú → Đánh giá bảo mẫu: Quản lý bán trú (clerk in the fixtures) chấm điểm, nhận xét, quyết định;
// Ban Giám hiệu (bgh, Xem tối cao) xem và xuất Excel. Fixtures: guide-shots/harness/fixtures/boarding.js.
const tab = (text) => ({ css: '.boarding-page-tabs button', text });

export default {
  id: 'bt-danh-gia',
  title: 'Bán trú: đánh giá bảo mẫu',
  intro: 'Quản lý bán trú chấm điểm bảo mẫu theo bảng tiêu chí của trường, viết nhận xét và quyết định tiếp tục hay ngưng hợp tác. Ban Giám hiệu xem và xuất Excel.',
  outro: 'Cảm ơn thầy cô đã theo dõi. Bảng điểm cập nhật ngay sau mỗi lần ghi vi phạm.',
  scenes: [
    {
      scenario: 'clerk',
      path: '/ban-tru',
      waitFor: '.boarding-page-tabs',
      steps: [
        { chapter: 'Bảng điểm', step: 'Mở trang', caption: 'Trong menu Bán trú, bấm tab “Đánh giá”.', click: tab('Đánh giá'), waitFor: '.bt-table', hold: 1.2 },
        { caption: 'Mỗi bảo mẫu bắt đầu một trăm điểm, bị trừ theo từng lần vi phạm. Bảng cho biết số lần vi phạm, tổng điểm trừ và điểm thực tế.', highlight: '.bt-table', hold: 1 },
        { clear: true, caption: 'Cột Đánh giá là quyết định của Quản lý bán trú: tiếp tục, ngưng hợp tác, hoặc chưa quyết định. Dòng ngưng hợp tác được tô đỏ.', highlight: { css: '.bt-table tbody tr', nth: 2 }, hold: 1 },
        { clear: true, caption: 'Ô này chọn xem cả năm học hoặc từng tháng.', highlight: { css: '.bt-toolbar-actions select' }, hold: 1 },
        { clear: true, chapter: 'Ghi vi phạm', step: 'Ghi vi phạm', caption: 'Khi bảo mẫu vi phạm, bấm “Vi phạm” ở dòng của người đó.', click: { css: '.bt-row-actions button', text: 'Vi phạm', nth: 1 }, waitFor: '.bt-modal', hold: 1.2 },
        { caption: 'Chọn lỗi vi phạm. Các lỗi chia theo nhóm, kèm số điểm bị trừ mỗi lần.', choose: { css: '.bt-modal select', nth: 1 }, option: 'ec_1', hold: 1 },
        { caption: 'Chọn ngày, số lần, và ghi chú nếu cần để xem lại về sau.', highlight: '.bt-modal .bt-inline-row', hold: 1 },
        { clear: true, caption: 'Nút Ghi cho biết số điểm bị trừ. Bấm Ghi để lưu, bảng điểm cập nhật ngay.', point: '.bt-modal .work-primary-button', hold: 1 },
        { clear: true, click: { css: '.bt-modal .work-ghost-button', text: 'Đóng' }, hold: 0.8 },
        { chapter: 'Nhận xét và quyết định', step: 'Chi tiết', caption: 'Bấm “Chi tiết” để xem từng lần vi phạm của một người.', click: { css: '.bt-row-actions button', text: 'Chi tiết', nth: 1 }, waitFor: '.bt-modal .bt-eval-events', hold: 1.2 },
        { caption: 'Mỗi lần ghi có ngày, lỗi, điểm trừ và người ghi. Ghi nhầm thì bấm Xóa, điểm được cộng lại.', highlight: '.bt-modal .bt-eval-events', hold: 1 },
        { clear: true, caption: 'Quản lý bán trú tự quyết định: tiếp tục hay ngưng hợp tác. Điểm dưới tám mươi chỉ hiện chữ đỏ để lưu ý.', click: { css: '.bt-modal .bt-radio-row label', text: 'Tiếp tục' }, hold: 1 },
        { caption: 'Viết nhận xét chung về bảo mẫu trong năm học, rồi bấm “Lưu nhận xét”.', type: '.bt-modal textarea', text: 'Nhiệt tình, cần đi làm đúng giờ hơn.', hold: 1 },
        { clear: true, point: '.bt-modal .work-primary-button', hold: 1.2 },
        { click: { css: '.bt-modal .work-ghost-button', text: 'Đóng' }, hold: 0.8 },
        { chapter: 'Tiêu chí', step: 'Tiêu chí', caption: 'Nút “Tiêu chí” mở danh sách lỗi và điểm trừ. Quản lý bán trú sửa điểm hoặc thêm lỗi mới khi trường thay đổi quy định.', click: { css: '.bt-toolbar-actions button', text: 'Tiêu chí' }, waitFor: '.bt-modal', hold: 1.2 },
        { clear: true, click: { css: '.bt-modal .work-ghost-button', text: 'Đóng' }, hold: 0.8 },
        { chapter: 'Xuất Excel', step: 'Xuất Excel', caption: 'Bấm “Xuất Excel” để tải bảng điểm đúng mẫu của trường, kèm đánh giá và nhận xét.', point: { css: '.bt-toolbar-actions button', text: 'Xuất Excel' }, hold: 1 },
      ],
    },
    {
      scenario: 'bgh',
      path: '/ban-tru',
      waitFor: '.boarding-page-tabs',
      steps: [
        { chapter: 'Ban Giám hiệu xem', step: 'Ban Giám hiệu', caption: 'Ban Giám hiệu có quyền Xem tối cao ở dòng Bán trú: mở tab Đánh giá để xem bảng điểm và xuất Excel, nhưng không chấm điểm.', click: tab('Đánh giá'), waitFor: '.bt-table', hold: 1 },
        { clear: true, step: 'Lưu ý', caption: 'Bảo mẫu không xem được điểm của mình. Danh sách gồm các tài khoản có vai trò Bảo mẫu; giáo viên phụ trách bán trú không bị chấm điểm ở đây.' },
      ],
    },
  ],
};
