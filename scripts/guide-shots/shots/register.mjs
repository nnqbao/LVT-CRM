// Sổ văn bản + Hồ sơ công khai. Fixtures: harness/fixtures/register.js (fictional).
// The file picker is filled by the harness and /api/register/extract is stubbed with EXTRACT_SAMPLE.
const EXTRACT_STUB = `
  const realFetch = window.fetch.bind(window);
  window.fetch = (url, options) => String(url).includes('/api/register/extract')
    ? Promise.resolve(new Response(JSON.stringify(${JSON.stringify({
      method: 'ocr',
      fields: { numberCode: '2401/GDĐT-THCS', issuedDate: '2026-10-19', issuer: 'PHÒNG GIÁO DỤC VÀ ĐÀO TẠO', docTypeName: 'Công văn', summary: 'tổ chức Hội thi giáo viên chủ nhiệm giỏi cấp quận năm học 2026 - 2027', signer: 'Phạm Minh Đức', signerTitle: 'TRƯỞNG PHÒNG', found: ['numberCode', 'issuedDate', 'issuer', 'docTypeName', 'summary', 'signer'] },
    })}), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    : realFetch(url, options);
`;
export const REGISTER_EXTRACT_STUB = EXTRACT_STUB;

export default [
  {
    id: 'vb-so-van-ban',
    scenario: 'clerk',
    path: '/so-van-ban',
    height: 900,
    callouts: [
      { n: 1, target: '.rg-tabs', pos: 'right' },
      { n: 2, target: '.rg-toolbar-actions select', pos: 'left' },
      { n: 3, target: { css: '.rg-toolbar-actions button', text: 'Xuất Excel' }, pos: 'top' },
      { n: 4, target: '.rg-toolbar-actions .rg-primary', pos: 'top' },
      { n: 5, target: { css: '.rg-actions', nth: 0 }, pos: 'left' },
    ],
    clip: { target: '.rg-page', pad: 12 },
  },
  {
    id: 'vb-vao-so',
    scenario: 'clerk',
    path: '/so-van-ban',
    height: 1500,
    actions: [
      { js: EXTRACT_STUB },
      { click: { css: '.rg-toolbar-actions .rg-primary' }, after: 500 },
      { upload: '.rg-file-pick input[type=file]', files: [{ name: 'cong-van-2401.pdf', type: 'application/pdf', text: 'x' }], after: 900 },
    ],
    callouts: [
      { n: 1, target: '.rg-file-button', pos: 'right' },
      { n: 2, target: '.rg-note', pos: 'right' },
      { n: 3, target: { css: '.rg-grid .rg-found', nth: 0 }, pos: 'left' },
    ],
    clip: { target: '.rg-modal', pad: 12 },
  },
  {
    id: 'hs-ho-so-cong-khai',
    scenario: 'teacher',
    path: '/ho-so-cong-khai',
    height: 800,
    callouts: [
      { n: 1, target: '.rg-tabs', pos: 'right' },
      { n: 2, target: '.rg-toolbar-actions select', pos: 'left' },
      { n: 3, target: { css: '.rg-actions button', nth: 0 }, pos: 'left' },
    ],
    clip: { target: '.rg-page', pad: 12 },
  },
];
