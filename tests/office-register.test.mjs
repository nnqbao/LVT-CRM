import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canReadRegister, canWriteRegister, cleanRegisterInput, nextRegisterSeq } from '../convex/officeRegisterPolicy.ts';
import { canReadRecords, canWriteRecords, cleanRecordInput, schoolYearOf } from '../convex/publicRecordsPolicy.ts';
import { looksScanned, parseDocumentFields } from '../scripts/lib/document-fields.mjs';
import { isPrimaryMenuVisible } from '../src/navigationRoutes.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const active = { status: 'active', mustChangePassword: false };

// pdftotext -layout of an electronic Kế hoạch (columns kept apart by wide gaps, header wrapped).
const LAYOUT = `
 UBND QUẬN BÌNH THẠNH          CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT
  TRƯỜNG THCS LÊ VĂN                          NAM
           TÁM                     Độc lập - Tự do - Hạnh phúc
   Số: 125/KH-THCSLVT
                                 Bình Thạnh, ngày 05 tháng 12 năm 2026
                            KẾ HOẠCH
  Tổ chức Hội nghị viên chức và người lao động năm học 2026 - 2027
Căn cứ Thông tư số 01/2016/TT-BNV ngày 13 tháng 01 năm 2016 của Bộ
Nội vụ hướng dẫn thực hiện quy chế dân chủ;
Nơi nhận:                                  HIỆU TRƯỞNG
- Phòng GD&ĐT;
- Lưu: VT.

                                           Nguyễn Văn An
`;

// Tesseract (vie) of the same page scanned: one space between columns, a few wrong accents.
const OCR = `UBND QUẬN BÌNH THANH. CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT
TRƯỜNG THCS LỄ VĂN NAM
TÁM Độc lập - Tự do - Hạnh phúc
Số: 125/KH-THCSLVT
Bình Thạnh, ngày 05 tháng 12 năm 2026

KÉ HOẠCH
Tổ chức Hội nghị viên chức và người lao động năm học 2026 - 2027
Căn cứ Thông tư sỐ 01/2016/TT-BNV ngày 13 tháng 01 năm 2016 của Bộ

Nơi nhận: HIỆU TRƯỞNG
- Phòng GD&ĐT,
- Lưu: VT.

Nguyễn Văn An
`;

// Công văn: "V/v" trích yếu, KT. signer.
const CONG_VAN = `
PHÒNG GIÁO DỤC VÀ ĐÀO TẠO          CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
    QUẬN BÌNH THẠNH                   Độc lập - Tự do - Hạnh phúc
 Số: 2345/GDĐT-TH
V/v tổ chức kiểm tra cuối học kỳ I          Bình Thạnh, ngày 2 tháng 12 năm 2026
năm học 2026 - 2027
                  Kính gửi: Hiệu trưởng các trường THCS.
Nơi nhận:                                        KT. TRƯỞNG PHÒNG
- Như trên;                                       PHÓ TRƯỞNG PHÒNG
- Lưu: VT.

                                                   TRẦN THỊ BÌNH
`;

test('Sổ văn bản: reads Nghị định 30 fields from electronic PDF text', () => {
  const f = parseDocumentFields(LAYOUT);
  assert.equal(f.numberCode, '125/KH-THCSLVT');
  assert.equal(f.issuedDate, '2026-12-05');
  assert.equal(f.issuer, 'TRƯỜNG THCS LÊ VĂN TÁM');
  assert.equal(f.docTypeName, 'Kế hoạch');
  assert.equal(f.summary, 'Tổ chức Hội nghị viên chức và người lao động năm học 2026 - 2027');
  assert.equal(f.signer, 'Nguyễn Văn An');
  assert.equal(f.signerTitle, 'HIỆU TRƯỞNG');
});

test('Sổ văn bản: tolerates OCR accent errors in scans', () => {
  const f = parseDocumentFields(OCR);
  assert.equal(f.numberCode, '125/KH-THCSLVT');
  assert.equal(f.issuedDate, '2026-12-05');
  assert.equal(f.docTypeName, 'Kế hoạch', '"KÉ HOẠCH" still matches');
  assert.equal(f.summary, 'Tổ chức Hội nghị viên chức và người lao động năm học 2026 - 2027');
  assert.equal(f.signer, 'Nguyễn Văn An');
  assert.doesNotMatch(f.issuer, /NAM/, 'the wrapped "VIỆT NAM" is not part of the agency');
});

test('Sổ văn bản: công văn with V/v and KT. signer', () => {
  const f = parseDocumentFields(CONG_VAN);
  assert.equal(f.numberCode, '2345/GDĐT-TH');
  assert.equal(f.issuedDate, '2026-12-02');
  assert.equal(f.docTypeName, 'Công văn');
  assert.match(f.summary, /^tổ chức kiểm tra cuối học kỳ I/);
  assert.equal(f.signerTitle, 'KT. TRƯỞNG PHÒNG – PHÓ TRƯỞNG PHÒNG');
  assert.equal(f.signer, 'Trần Thị Bình');
  assert.equal(parseDocumentFields('').found.length, 0);
  assert.ok(looksScanned('  \n \f '));
  assert.ok(!looksScanned(LAYOUT));
});

test('Sổ văn bản access: văn thư write, BGH read, nobody else', () => {
  const admin = { ...active, role: 'admin', level: 0 };
  const mod = { ...active, role: 'moderator', level: 1 };
  const bgh = { ...active, role: 'user', level: 4 };
  assert.ok(canWriteRegister(admin) && canWriteRegister(mod));
  assert.ok(canReadRegister(admin) && canReadRegister(mod) && canReadRegister(bgh));
  assert.equal(canWriteRegister(bgh), false);
  for (const actor of [{ ...active, role: 'user', level: 3 }, { ...active, role: 'nanny', level: 0 }, { ...mod, status: 'disabled' }, { ...bgh, mustChangePassword: true }, null]) {
    assert.equal(canReadRegister(actor), false);
    assert.equal(canWriteRegister(actor), false);
  }
  assert.equal(isPrimaryMenuVisible('register', { canManageOperations: true }), false, 'menu follows the server flag only');
  assert.equal(isPrimaryMenuVisible('register', { canReadRegister: true }), true);
});

test('Sổ văn bản: numbering per book and year, never reused; trích yếu required', () => {
  assert.equal(nextRegisterSeq([]), 1);
  assert.equal(nextRegisterSeq([{ seq: 1 }, { seq: 7 }, { seq: 3 }]), 8);
  const ok = cleanRegisterInput({ direction: 'in', registerDate: '2026-12-16', summary: ' Về việc ABC ', issuedDate: '2026-12-05' });
  assert.equal(ok.year, 2026);
  assert.equal(ok.summary, 'Về việc ABC');
  for (const bad of [
    { direction: 'x', registerDate: '2026-12-16', summary: 'a' },
    { direction: 'in', registerDate: '2026-13-01', summary: 'a' },
    { direction: 'in', registerDate: '2026-12-16', summary: '   ' },
    { direction: 'out', registerDate: '2026-12-16', summary: 'a', copies: -1 },
    { direction: 'out', registerDate: '2026-12-16', summary: 'a'.repeat(1001) },
  ]) assert.throws(() => cleanRegisterInput(bad), /REGISTER_INVALID/);
  const src = read('convex/officeRegister.ts');
  // Deleted rows still count, so their số are never handed out again.
  assert.match(src, /const seq = nextRegisterSeq\(await bookRows\(ctx, input\.direction, input\.year\)\)/);
  assert.match(src, /canReadRegister\(actor\) \|\|\s*\(row\.isPublic && actor\.role !== "nanny"\)/);
});

test('Hồ sơ công khai: văn thư write, every staff member reads, never Bảo mẫu', () => {
  assert.ok(canWriteRecords({ ...active, role: 'moderator' }));
  assert.equal(canWriteRecords({ ...active, role: 'user' }), false);
  assert.ok(canReadRecords({ ...active, role: 'user' }));
  assert.equal(canReadRecords({ ...active, role: 'nanny' }), false);
  assert.equal(canReadRecords({ ...active, role: 'user', mustChangePassword: true }), false);
  assert.equal(schoolYearOf('2026-12-16'), '2026-2027');
  assert.equal(schoolYearOf('2027-05-30'), '2026-2027');
  assert.equal(schoolYearOf('2027-08-01'), '2027-2028');
  assert.throws(() => cleanRecordInput({ category: 'achievement', schoolYear: '2026-2028', title: 'x' }), /RECORDS_INVALID/);
  assert.throws(() => cleanRecordInput({ category: 'other', schoolYear: '2026-2027', title: 'x' }), /RECORDS_INVALID/);
  assert.equal(cleanRecordInput({ category: 'minutes', schoolYear: '2026-2027', title: ' Biên bản ' }).title, 'Biên bản');
});

test('private files: register / records go through the staged gateway upload and authorized download', () => {
  const http = read('convex/fileHttp.ts');
  assert.match(http, /purpose === "register"\s*\? api\.officeRegister\s*: purpose === "records"\s*\? api\.publicRecords/);
  assert.match(http, /api\.officeRegister\.authorizeFileDownload/);
  assert.match(http, /api\.publicRecords\.authorizeFileDownload/);
  const gateway = read('scripts/serve-production.mjs');
  assert.match(gateway, /\['people-review', 'register', 'records', 'boarding-eval', 'tech-report'\]\.includes\(requestedPurpose\)/);
  assert.match(gateway, /anyApi\.officeRegister\.authorizeFileUpload/);
  // Extraction keeps the bytes in memory (stdin/stdout only).
  const extract = read('scripts/lib/document-extract.mjs');
  assert.doesNotMatch(extract, /writeFile|createWriteStream|mkdtemp/);
  assert.match(extract, /'-singlefile', '-'\]/, 'pdftoppm writes the page to stdout, never to a file');
  for (const name of ['officeRegister', 'publicRecords']) {
    const src = read(`convex/${name}.ts`);
    for (const fn of ['registerDriveUpload', 'claimStagedUploadCleanup', 'finalizeStagedUpload', 'completeStagedUploadCleanup', 'releaseStagedUploadCleanup']) {
      assert.match(src, new RegExp(`export const ${fn} = mutation`), `${name}.${fn}`);
    }
  }
});

test('Sổ văn bản chia sẻ (góp ý tập huấn 2026-12-21): văn thư shares with a person / Tổ / Phòng ban; only they read it', () => {
  const src = read('convex/officeRegister.ts');
  const setShares = src.slice(src.indexOf('export const setShares = mutation'));
  assert.match(setShares, /const actor = await writerOrThrow\(ctx\);/);
  assert.match(setShares, /doc\.role !== "nanny"/, 'never shared with a Bảo mẫu');
  assert.match(src, /export async function sharedEntryIdsFor/);
  assert.match(src, /user\.role === "nanny"\) return \[\]/);
  assert.match(src, /\(await sharedEntryIdsFor\(ctx, actor\.user\)\)\.has\(String\(row\._id\)\)/, 'file download allowed for the people it is shared with');
  assert.equal(isPrimaryMenuVisible('register', { hasSharedRegister: true }), true);
  assert.equal(isPrimaryMenuVisible('register', {}), false);
  assert.match(read('src/main.jsx'), /<RegisterPage sharedOnly=\{!session\.canReadRegister\} focusTarget=\{activeFocusTarget\} \/>/);
});

test('Hồ sơ công khai tabs (góp ý tập huấn 2026-12-21): văn thư add / rename / reorder / remove; hồ sơ from Sổ văn bản Công khai', async () => {
  const { mergeCategories, isRecordCategory } = await import('../convex/publicRecordsPolicy.ts');
  const tabs = mergeCategories([
    { key: 'minutes', name: 'Biên bản', order: 0, active: true },
    { key: 'cat_abcdefghij12', name: 'Kế hoạch', order: 1, active: true },
    { key: 'conference', name: 'x', order: 5, active: false },
  ]);
  assert.deepEqual(tabs.map((t) => t.key), ['minutes', 'achievement', 'cat_abcdefghij12'], 'original order kept, removed tab hidden');
  assert.equal(tabs[0].name, 'Biên bản');
  assert.ok(isRecordCategory('cat_abcdefghij12'));
  assert.equal(isRecordCategory('cat_x'), false);
  const src = read('convex/publicRecords.ts');
  for (const fn of ['createCategory', 'renameCategory', 'moveCategory', 'removeCategory']) {
    const body = src.slice(src.indexOf(`export const ${fn} = mutation`));
    assert.match(body.slice(0, 300), /await writerOrThrow\(ctx\)/, fn);
  }
  // Góp ý tập huấn 2026-12-21: removing a tab moves its hồ sơ to "Chưa phân loại".
  assert.match(src, /if \(row\.recordCategory !== args\.key\) continue;\s*await ctx\.db\.patch\(row\._id, \{ recordCategory: undefined \}\);/);
  // Hồ sơ come only from Sổ văn bản entries marked Công khai; "Thêm hồ sơ" picks them into a tab.
  const assign = src.slice(src.indexOf('export const assignToCategory'));
  assert.match(assign, /await writerOrThrow\(ctx\)/);
  assert.match(assign, /if \(!row \|\| !row\.active \|\| !row\.isPublic\) throw new Error\(RECORDS_INVALID\)/);
  assert.doesNotMatch(read('src/register/RecordsPage.jsx'), /publicRecords\.create(?!Category)/, 'no new hồ sơ from this menu');
});
