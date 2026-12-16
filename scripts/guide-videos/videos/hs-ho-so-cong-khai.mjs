// Hồ sơ công khai: giáo viên xem; Văn thư thêm thành tích kèm minh chứng.
// Fixtures: guide-shots/harness/fixtures/register.js.
import { REGISTER_EXTRACT_STUB } from '../../guide-shots/shots/register.mjs';

const tab = (text) => ({ css: '.rg-tabs button', text });

export default {
  id: 'hs-ho-so-cong-khai',
  title: 'Hồ sơ công khai',
  intro: 'Hồ sơ công khai của trường: thành tích, biên bản tập thể, hội nghị viên chức và người lao động, công văn công khai.',
  outro: 'Cảm ơn thầy cô đã theo dõi.',
  scenes: [
    {
      scenario: 'teacher',
      path: '/bao-cao/cong-viec',
      steps: [
        { chapter: 'Xem hồ sơ', step: 'Mở menu', caption: 'Ở cột menu bên trái, bấm “Hồ sơ công khai”. Mọi giáo viên, nhân viên đều xem được.', click: { css: '.shell-nav-button', text: 'Hồ sơ công khai' }, waitFor: '.rg-page', hold: 1.2 },
        { caption: 'Bốn nhóm hồ sơ: Thành tích, Biên bản tập thể, Hội nghị viên chức và người lao động, Công văn công khai.', highlight: '.rg-tabs', hold: 1 },
        { clear: true, caption: 'Chọn năm học, hoặc gõ để tìm hồ sơ.', highlight: '.rg-toolbar-actions', hold: 1 },
        { clear: true, caption: 'Bấm “Xem minh chứng” để mở ảnh bằng khen, giấy khen.', point: { css: '.rg-actions button', nth: 0 }, hold: 1 },
        { clear: true, caption: 'Tab Công văn công khai gồm các văn bản Văn thư đã bấm Công khai trong Sổ văn bản.', click: tab('Công văn công khai'), waitFor: '.rg-table', hold: 1.2 },
      ],
    },
    {
      scenario: 'clerk',
      path: '/ho-so-cong-khai',
      waitFor: '.rg-page',
      steps: [
        { js: REGISTER_EXTRACT_STUB, hold: 0.1 },
        { chapter: 'Văn thư cập nhật', step: 'Thêm hồ sơ', caption: 'Văn thư chọn nhóm, rồi bấm “Thêm hồ sơ”.', click: '.rg-toolbar-actions .rg-primary', waitFor: '.rg-modal', hold: 1 },
        { caption: 'Chọn ảnh chụp bằng khen hoặc giấy khen làm minh chứng. Hệ thống tự điền số quyết định, ngày và người ký nếu đọc được.', point: '.rg-file-button', hold: 1 },
        { clear: true, caption: 'Ghi nội dung khen thưởng, khen cho tập thể hay cá nhân, cấp khen, rồi bấm “Thêm”.', highlight: '.rg-grid', hold: 1.2 },
        { clear: true, click: { css: '.rg-form .work-ghost-button', text: 'Đóng' }, hold: 0.6 },
      ],
    },
  ],
};
