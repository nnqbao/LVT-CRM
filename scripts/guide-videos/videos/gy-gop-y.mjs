// Góp ý: Ban Giám hiệu chia sẻ link, phụ huynh gửi góp ý ẩn danh, BGH xem và xử lý; Administrator chỉ
// quản lý link. Fixtures: guide-shots/harness/fixtures/feedback.js (fictional, anonymous).
const PARENT_TOKEN = 'GuideDemoParentLink0000000000001';
const tab = (text) => ({ css: '.gy-tabs button', text });

export default {
  id: 'gy-gop-y',
  title: 'Góp ý từ giáo viên và phụ huynh',
  intro: 'Ban Giám hiệu nhận góp ý ẩn danh của giáo viên và phụ huynh qua hai link công khai, chấm từ một đến năm sao kèm ý kiến.',
  outro: 'Cảm ơn thầy cô đã theo dõi. Mọi góp ý đều ẩn danh, giúp nhà trường ngày càng hoàn thiện hơn.',
  scenes: [
    {
      scenario: 'bgh',
      path: '/bao-cao/cong-viec',
      steps: [
        { chapter: 'Chia sẻ link', step: 'Mở menu', caption: 'Ở cột menu bên trái, bấm “Góp ý”. Menu này chỉ Ban Giám hiệu bốn, năm sao và Administrator thấy.', click: { css: '.shell-nav-button', text: 'Góp ý' }, waitFor: '.gy-page', hold: 1.2 },
        { caption: 'Có hai tab: Góp ý từ giáo viên và Góp ý từ phụ huynh. Số đỏ là góp ý mới chưa xem.', highlight: '.gy-tabs', hold: 1 },
        { clear: true, step: 'Link', caption: 'Mỗi tab có một link riêng. Bấm “Sao chép” rồi gửi link qua nhóm Zalo của giáo viên hoặc phụ huynh.', highlight: '.gy-link-row', hold: 1 },
        { clear: true, caption: 'Hoặc bấm “Tải mã QR” để in và dán ở bảng tin, phòng họp phụ huynh.', highlight: '.gy-qr', hold: 1 },
        { clear: true, caption: 'Muốn ngừng nhận góp ý một thời gian, bấm “Tạm dừng nhận góp ý”, sau đó bấm “Mở lại” khi cần.', point: { css: '.gy-link-actions button', text: 'Tạm dừng nhận góp ý' }, hold: 1 },
        { clear: true, caption: 'Nếu link bị lộ ra ngoài hoặc bị spam, bấm “Tạo link mới”. Link và mã QR cũ ngừng hoạt động ngay, góp ý đã nhận vẫn giữ nguyên.', click: { css: '.gy-link-actions button', text: 'Tạo link mới' }, waitFor: '.work-confirm-modal', hold: 1.2 },
        { clear: true, click: { css: '.work-confirm-modal .work-ghost-button' }, hold: 0.6 },
      ],
    },
    {
      scenario: 'signedout',
      path: `/gui-gop-y/${PARENT_TOKEN}`,
      waitFor: '.gy-public-form',
      steps: [
        { chapter: 'Người góp ý', step: 'Trang góp ý', caption: 'Phụ huynh mở link trên điện thoại. Không cần đăng nhập, không ghi tên: góp ý hoàn toàn ẩn danh.', highlight: '.gy-public-form h2', hold: 1 },
        { clear: true, caption: 'Chọn số sao, từ một sao là rất không hài lòng đến năm sao là rất hài lòng.', click: { css: '.gy-rate-stars button', nth: 3 }, hold: 1 },
        { caption: 'Ghi ý kiến nếu muốn, tối đa hai nghìn ký tự.', type: '.gy-public-text textarea', text: 'Mong nhà trường gửi thực đơn bán trú hằng tuần cho phụ huynh.', hold: 0.8 },
        { clear: true, caption: 'Bấm “Gửi góp ý”. Mỗi trình duyệt gửi được vài góp ý mỗi ngày để tránh spam.', point: '.gy-public-submit', hold: 1 },
      ],
    },
    {
      scenario: 'bgh',
      path: '/gop-y',
      waitFor: '.gy-page',
      steps: [
        { chapter: 'Xem và xử lý', step: 'Thống kê', caption: 'Góp ý mới hiện ở chuông thông báo, không gửi lên điện thoại. Mở tab Góp ý từ phụ huynh.', click: tab('Góp ý từ phụ huynh'), waitFor: '.gy-stat-row', hold: 1 },
        { caption: 'Phần thống kê cho biết số góp ý, điểm trung bình, số chưa xem và số sao. Bấm một dòng sao để lọc.', highlight: '.gy-stat-row', hold: 1.2 },
        { clear: true, step: 'Lọc', caption: 'Lọc theo tháng, số sao và trạng thái. Bấm “Xuất Excel” để tải danh sách đang lọc.', highlight: '.gy-toolbar', hold: 1 },
        { clear: true, step: 'Xử lý', caption: 'Đọc xong, bấm “Đã xem”. Khi nhà trường đã giải quyết, bấm “Đã xử lý”.', highlight: { css: '.gy-item', nth: 0 }, hold: 1.2 },
        { clear: true, caption: 'Góp ý rác hoặc không phù hợp thì bấm “Ẩn (rác)”: không bị xóa, không tính vào thống kê, xem lại ở ô “Góp ý đã ẩn”.', point: { css: '.gy-item-actions .gy-danger', nth: 0 }, hold: 1 },
      ],
    },
    {
      scenario: 'admin',
      path: '/gop-y',
      waitFor: '.gy-page',
      steps: [
        { chapter: 'Administrator', step: 'Administrator', caption: 'Administrator thấy menu để chia sẻ, tạm dừng hoặc đổi link, nhưng không đọc được nội dung góp ý. Chỉ Ban Giám hiệu đọc.', highlight: '.gy-empty', hold: 1.2 },
      ],
    },
  ],
};
