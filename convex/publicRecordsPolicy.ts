/**
 * Hồ sơ công khai (owner 2026-12-16): the school's collective records every staff member may read —
 * Thành tích (giấy khen, bằng khen, quyết định khen thưởng), Biên bản tập thể, Hội nghị viên chức và
 * người lao động — plus the Sổ văn bản entries a văn thư marked Công khai.
 * - Văn thư (admin / moderator) write; every other active account reads, except Bảo mẫu.
 * Pure helpers (no Convex imports) so tests can load them.
 */
export const RECORD_CATEGORIES = ["achievement", "minutes", "conference"] as const;
export type RecordCategory = (typeof RECORD_CATEGORIES)[number];

export const RECORD_CATEGORY_LABELS: Record<RecordCategory, string> = {
  achievement: "Thành tích",
  minutes: "Biên bản tập thể",
  conference: "Hội nghị viên chức và người lao động",
};

export const RECORDS_FORBIDDEN = "RECORDS_FORBIDDEN";
export const RECORDS_INVALID = "RECORDS_INVALID";
export const RECORDS_NOT_FOUND = "RECORDS_NOT_FOUND";

type Actor = { role?: string; status?: string; mustChangePassword?: boolean };

function usable(actor: Actor | null | undefined): actor is Actor {
  return Boolean(actor) && actor!.status === "active" && !actor!.mustChangePassword;
}

/** Văn thư = admin / moderator. */
export function canWriteRecords(actor: Actor | null | undefined): boolean {
  return usable(actor) && (actor.role === "admin" || actor.role === "moderator");
}

/** Every active staff account (never Bảo mẫu). */
export function canReadRecords(actor: Actor | null | undefined): boolean {
  return usable(actor) && actor.role !== "nanny";
}

/**
 * A tab key: one of the three original tabs, or a tab the văn thư created ("cat_…", góp ý tập huấn
 * 2026-12-21). Whether it still exists is checked on the server (recordCategories).
 */
export const CUSTOM_CATEGORY_KEY = /^cat_[a-z0-9]{10,24}$/;

export function isRecordCategory(value: string): boolean {
  return (RECORD_CATEGORIES as readonly string[]).includes(value) || CUSTOM_CATEGORY_KEY.test(value);
}

export const RECORDS_CATEGORY_NOT_EMPTY = "RECORDS_CATEGORY_NOT_EMPTY";

export function cleanCategoryName(value: unknown): string {
  const name = String(value ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (!name || name.length > 80) throw new Error(RECORDS_INVALID);
  return name;
}

type CategoryRow = { key: string; name: string; order: number; active: boolean };

/** The tabs in order: the three original ones (renamable, removable) merged with the văn thư's own. */
export function mergeCategories(rows: CategoryRow[]) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const builtins = RECORD_CATEGORIES.map((key, index) => {
    const row = byKey.get(key);
    return { key, name: row?.name || RECORD_CATEGORY_LABELS[key], order: row ? row.order : index, active: row ? row.active : true, builtin: true };
  });
  const custom = rows.filter((row) => CUSTOM_CATEGORY_KEY.test(row.key)).map((row) => ({ ...row, builtin: false }));
  return [...builtins, ...custom].filter((row) => row.active).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "vi"));
}

const SCHOOL_YEAR = /^(\d{4})-(\d{4})$/;

export function isSchoolYearLabel(value: string): boolean {
  const match = value.match(SCHOOL_YEAR);
  return Boolean(match) && Number(match![2]) === Number(match![1]) + 1;
}

/** School year of a date (Aug → next July), e.g. 2026-12-16 → "2026-2027". */
export function schoolYearOf(ymd: string): string {
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7));
  const start = month >= 8 ? year : year - 1;
  return `${start}-${start + 1}`;
}

function text(value: unknown, max: number): string {
  const out = String(value ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (out.length > max) throw new Error(RECORDS_INVALID);
  return out;
}

export type RecordInput = {
  category: string;
  schoolYear: string;
  title: string;
  decisionNumber?: string;
  decisionDate?: string;
  signer?: string;
  awardLevel?: string;
  recipient?: string;
  note?: string;
};

export function cleanRecordInput(input: RecordInput) {
  if (!isRecordCategory(input.category)) throw new Error(RECORDS_INVALID);
  if (!isSchoolYearLabel(input.schoolYear)) throw new Error(RECORDS_INVALID);
  const decisionDate = String(input.decisionDate || "").trim();
  if (decisionDate && !/^\d{4}-\d{2}-\d{2}$/.test(decisionDate)) throw new Error(RECORDS_INVALID);
  const out = {
    category: input.category,
    schoolYear: input.schoolYear,
    title: text(input.title, 300),
    decisionNumber: text(input.decisionNumber, 60),
    decisionDate,
    signer: text(input.signer, 200),
    awardLevel: text(input.awardLevel, 120),
    recipient: text(input.recipient, 300),
    note: text(input.note, 1000),
  };
  if (!out.title) throw new Error(RECORDS_INVALID);
  return out;
}
