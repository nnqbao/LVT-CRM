// Sổ văn bản + Hồ sơ công khai (convex/officeRegister.ts, convex/publicRecords.ts). ALL DATA IS FICTIONAL.
import { DAY, T0 } from './personas.js';

const day = (offset) => new Date(T0 - offset * DAY + 7 * 3600 * 1000).toISOString().slice(0, 10);

const IN = [
  { seq: 14, registerDate: day(0), numberCode: '2345/GDĐT-TH', issuedDate: day(2), issuer: 'Phòng Giáo dục và Đào tạo Quận Mẫu', docTypeName: 'Công văn', summary: 'V/v tổ chức kiểm tra cuối học kỳ I năm học 2026 - 2027', signer: 'Trần Thị Bình', signerTitle: 'Phó Trưởng phòng', recipient: 'Phó Hiệu trưởng chuyên môn', isPublic: false },
  { seq: 13, registerDate: day(3), numberCode: '512/KH-UBND', issuedDate: day(6), issuer: 'UBND Quận Mẫu', docTypeName: 'Kế hoạch', summary: 'Tổ chức Hội khỏe Phù Đổng cấp quận năm 2026', signer: 'Lê Văn Cường', signerTitle: 'Phó Chủ tịch', recipient: 'Tổ Thể dục', isPublic: true },
  { seq: 12, registerDate: day(7), numberCode: '88/TB-GDĐT', issuedDate: day(8), issuer: 'Phòng Giáo dục và Đào tạo Quận Mẫu', docTypeName: 'Thông báo', summary: 'Lịch tập huấn chuyển đổi số cho giáo viên THCS', signer: 'Phạm Minh Đức', signerTitle: 'Trưởng phòng', recipient: 'Các tổ chuyên môn', isPublic: false },
];
const OUT = [
  { seq: 31, registerDate: day(1), numberCode: '31/KH-THCSM', issuedDate: day(1), issuer: '', docTypeName: 'Kế hoạch', summary: 'Tổ chức Hội nghị viên chức và người lao động năm học 2026 - 2027', signer: 'Hoàng Văn E', signerTitle: 'Hiệu trưởng', recipient: 'Phòng GD&ĐT; các tổ; lưu VT', copies: 5, isPublic: true },
  { seq: 30, registerDate: day(5), numberCode: '30/BC-THCSM', issuedDate: day(5), issuer: '', docTypeName: 'Báo cáo', summary: 'Kết quả thực hiện nhiệm vụ tháng 10/2026', signer: 'Hoàng Văn E', signerTitle: 'Hiệu trưởng', recipient: 'Phòng GD&ĐT', copies: 2, isPublic: false },
];

function rows(list, direction) {
  return list.map((row, i) => ({
    _id: `rg_${direction}_${i}`,
    direction,
    year: 2026,
    copies: null,
    note: '',
    hasFile: true,
    fileName: `${row.numberCode.replace(/\//g, '-')}.pdf`,
    fileSize: 120000,
    extractedBy: 'text',
    createdByName: 'Đỗ Thị G',
    createdAt: T0 - i * DAY,
    updatedAt: T0 - i * DAY,
    ...row,
  }));
}

const RECORDS = {
  achievement: [
    { title: 'Tập thể lao động xuất sắc năm học 2025 - 2026', awardLevel: 'Cấp thành phố / tỉnh', recipient: 'Tập thể Trường THCS Mẫu', decisionNumber: '1520/QĐ-UBND', decisionDate: '2026-09-15', signer: 'Chủ tịch UBND Thành phố' },
    { title: 'Giấy khen hoàn thành xuất sắc nhiệm vụ', awardLevel: 'Cấp quận / huyện', recipient: 'Tổ Toán – Tin', decisionNumber: '845/QĐ-UBND', decisionDate: '2026-08-28', signer: 'Chủ tịch UBND Quận Mẫu' },
    { title: 'Giải Nhất Hội thi giáo viên dạy giỏi', awardLevel: 'Cấp quận / huyện', recipient: 'Cô Nguyễn Văn A', decisionNumber: '77/QĐ-GDĐT', decisionDate: '2026-04-20', signer: 'Trưởng phòng GD&ĐT' },
  ],
  minutes: [
    { title: 'Biên bản họp Hội đồng sư phạm tháng 11/2026', decisionNumber: '12/BB-THCSM', decisionDate: '2026-11-28', signer: 'Thư ký: Lê Thị D' },
  ],
  conference: [
    { title: 'Nghị quyết Hội nghị viên chức và người lao động năm học 2026 - 2027', decisionNumber: '01/NQ-HNVC', decisionDate: '2026-10-08', signer: 'Chủ tọa: Hoàng Văn E' },
    { title: 'Quy chế chi tiêu nội bộ năm 2026', decisionNumber: '02/QC-THCSM', decisionDate: '2026-10-08', signer: 'Hiệu trưởng' },
  ],
};

export const queries = {
  'officeRegister:access': (_a, { persona }) => ({ canRead: persona.role !== 'user' || persona._id === 'u_bgh', canWrite: persona.role === 'admin' || persona.role === 'moderator' }),
  'officeRegister:list': ({ direction }, { persona }) => {
    const list = direction === 'out' ? rows(OUT, 'out') : rows(IN, 'in');
    return { canWrite: persona.role === 'admin' || persona.role === 'moderator', nextSeq: list[0].seq + 1, years: [2026, 2025], entries: list };
  },
  'publicRecords:years': () => ({ current: '2026-2027', years: ['2026-2027', '2025-2026'] }),
  'publicRecords:list': ({ category }, { persona }) => {
    const canWrite = persona.role === 'admin' || persona.role === 'moderator';
    if (category === 'documents') {
      return {
        canWrite,
        records: [...rows(IN, 'in'), ...rows(OUT, 'out')]
          .filter((row) => row.isPublic)
          .map((row) => ({ _id: row._id, source: 'register', title: `${row.docTypeName}: ${row.summary}`, decisionNumber: row.numberCode, decisionDate: row.issuedDate, signer: `${row.signer} – ${row.signerTitle}`, awardLevel: '', recipient: '', note: '', hasFile: true, fileName: row.fileName })),
      };
    }
    return {
      canWrite,
      records: (RECORDS[category] || []).map((row, i) => ({ _id: `hs_${category}_${i}`, source: 'record', awardLevel: '', recipient: '', note: '', hasFile: true, fileName: 'minh-chung.jpg', ...row })),
    };
  },
};

export const mutations = {
  'officeRegister:create': { entryId: 'rg_new', seq: 15, year: 2026 },
  'officeRegister:update': null,
  'officeRegister:setPublic': null,
  'officeRegister:remove': null,
  'publicRecords:create': 'hs_new',
  'publicRecords:update': null,
  'publicRecords:remove': null,
};

/** Answer of /api/register/extract in the guide (the real one reads the file on the server). */
export const EXTRACT_SAMPLE = {
  method: 'ocr',
  fields: {
    numberCode: '2401/GDĐT-THCS',
    issuedDate: '2026-10-19',
    issuer: 'PHÒNG GIÁO DỤC VÀ ĐÀO TẠO',
    docTypeName: 'Công văn',
    summary: 'tổ chức Hội thi giáo viên chủ nhiệm giỏi cấp quận năm học 2026 - 2027',
    signer: 'Phạm Minh Đức',
    signerTitle: 'TRƯỞNG PHÒNG',
    found: ['numberCode', 'issuedDate', 'issuer', 'docTypeName', 'summary', 'signer'],
  },
};
