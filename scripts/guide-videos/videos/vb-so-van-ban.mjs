// Sổ văn bản: Văn thư vào sổ văn bản đến (tự đọc từ tệp), sổ đi, xuất Excel, công khai.
// Fixtures: guide-shots/harness/fixtures/register.js; /api/register/extract is stubbed (REGISTER_EXTRACT_STUB).
import { REGISTER_EXTRACT_STUB } from '../../guide-shots/shots/register.mjs';

const tab = (text) => ({ css: '.rg-tabs button', text });
const PICK = "window.__guide.act({ upload: '.rg-file-pick input[type=file]', files: [{ name: 'cong-van-2401.pdf', type: 'application/pdf', text: 'x' }] });";

export default {
  id: 'vb-so-van-ban',
  title: 'Sổ văn bản đến và đi',
  intro: 'Văn thư vào sổ văn bản đến và đi theo mẫu Nghị định 30. Hệ thống tự đọc số, ngày, cơ quan ban hành, trích yếu và người ký từ tệp văn bản.',
  outro: 'Cảm ơn thầy cô đã theo dõi. Văn bản nào cần mọi người xem, bấm Công khai.',
  scenes: [
    {
      scenario: 'clerk',
      path: '/bao-cao/cong-viec',
      steps: [
        { chapter: 'Sổ văn bản', step: 'Mở sổ', caption: 'Ở cột menu bên trái, bấm “Sổ văn bản”. Chỉ Văn thư và Ban Giám hiệu thấy menu này.', click: { css: '.shell-nav-button', text: 'Sổ văn bản' }, waitFor: '.rg-page', hold: 1.2 },
        { caption: 'Có hai sổ: Văn bản đến và Văn bản đi. Mỗi năm một sổ, số trong sổ tự tăng.', highlight: '.rg-tabs', hold: 1 },
        { clear: true, caption: 'Chọn năm, tháng, hoặc gõ để tìm theo số, trích yếu, cơ quan.', highlight: '.rg-toolbar-actions', hold: 1 },
        { js: REGISTER_EXTRACT_STUB, hold: 0.1 },
        { clear: true, chapter: 'Vào sổ', step: 'Vào sổ', caption: 'Văn bản mới đến: bấm “Vào sổ văn bản đến”.', click: '.rg-toolbar-actions .rg-primary', waitFor: '.rg-modal', hold: 1 },
        { caption: 'Bấm “Chọn tệp văn bản” và chọn tệp PDF, Word hoặc ảnh chụp văn bản.', point: '.rg-file-button', hold: 1 },
        { js: PICK, wait: 900, hold: 0.6 },
        { caption: 'Hệ thống tự đọc văn bản: các ô tô xanh là ô được điền tự động. Số trong sổ tự cấp khi lưu.', highlight: '.rg-grid', hold: 1.2 },
        { clear: true, caption: 'Lưu ý: bản scan từ văn bản giấy có thể nhận dạng chữ không chính xác bằng PDF điện tử. Hãy kiểm tra kỹ từng ô.', highlight: '.rg-note', hold: 1.2 },
        { clear: true, caption: 'Điền thêm người nhận để xử lý nếu cần, rồi bấm “Vào sổ”.', point: '.rg-form .work-primary-button', hold: 1 },
        { clear: true, click: { css: '.rg-form .work-ghost-button', text: 'Đóng' }, hold: 0.6 },
        { chapter: 'Sổ đi và Excel', step: 'Sổ đi', caption: 'Văn bản trường ban hành vào “Văn bản đi”: số tiếp theo hiện ở đầu sổ để ghi lên văn bản.', click: tab('Văn bản đi'), waitFor: '.rg-table', hold: 1.2 },
        { caption: 'Bấm “Xuất Excel” để tải sổ đúng mẫu Nghị định 30.', point: { css: '.rg-toolbar-actions button', text: 'Xuất Excel' }, hold: 1 },
        { clear: true, step: 'Công khai', caption: 'Văn bản cần mọi người xem, ví dụ kế hoạch hội nghị, bấm “Công khai”: văn bản hiện ở menu Hồ sơ công khai.', highlight: { css: '.rg-actions', nth: 0 }, hold: 1.2 },
      ],
    },
  ],
};
