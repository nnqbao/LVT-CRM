/**
 * Sổ văn bản đến / đi (owner 2026-12-16), Nghị định 30/2020/NĐ-CP mẫu sổ (Phụ lục IV).
 * - Văn thư (admin / moderator) write, BGH (active non-ops, level 4–5) read; nobody else sees the books.
 * - A văn thư marks an entry "Công khai" to show it in Hồ sơ công khai (every staff member).
 * - Fields are suggested from the uploaded file (scripts/lib/document-fields.mjs) and checked by the văn thư.
 * Pure helpers (no Convex imports) so tests can load them.
 */
export const REGISTER_DIRECTIONS = ["in", "out"] as const;
export type RegisterDirection = (typeof REGISTER_DIRECTIONS)[number];

export const REGISTER_FORBIDDEN = "REGISTER_FORBIDDEN";
export const REGISTER_INVALID = "REGISTER_INVALID";
export const REGISTER_NOT_FOUND = "REGISTER_NOT_FOUND";

export const REGISTER_LIMITS = {
  numberCode: 60,
  issuer: 200,
  docTypeName: 60,
  summary: 1000,
  signer: 120,
  signerTitle: 120,
  recipient: 500,
  note: 500,
} as const;

type Actor = { role?: string; status?: string; mustChangePassword?: boolean; level: number };

function usable(actor: Actor | null | undefined): actor is Actor {
  return Boolean(actor) && actor!.status === "active" && !actor!.mustChangePassword;
}

/** Văn thư = admin / moderator. */
export function canWriteRegister(actor: Actor | null | undefined): boolean {
  return usable(actor) && (actor.role === "admin" || actor.role === "moderator");
}

/** Văn thư and Ban giám hiệu (non-ops 4–5★). */
export function canReadRegister(actor: Actor | null | undefined): boolean {
  if (!usable(actor)) return false;
  return canWriteRegister(actor) || (actor.role === "user" && actor.level >= 4);
}

export function isRegisterDirection(value: string): value is RegisterDirection {
  return (REGISTER_DIRECTIONS as readonly string[]).includes(value);
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function isYmd(value: string): boolean {
  if (!YMD.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function text(value: unknown, max: number): string {
  const out = String(value ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (out.length > max) throw new Error(REGISTER_INVALID);
  return out;
}

export type RegisterInput = {
  direction: string;
  registerDate: string;
  numberCode?: string;
  issuedDate?: string;
  issuer?: string;
  docTypeName?: string;
  summary: string;
  signer?: string;
  signerTitle?: string;
  recipient?: string;
  copies?: number;
  note?: string;
};

/**
 * `registerDate` = ngày đến (văn bản đến) or ngày ban hành / ngày chuyển (văn bản đi); it decides the
 * year of the book. Trích yếu is required; everything else may be blank (the văn thư fills what the
 * document shows).
 */
export function cleanRegisterInput(input: RegisterInput) {
  if (!isRegisterDirection(input.direction)) throw new Error(REGISTER_INVALID);
  if (!isYmd(input.registerDate)) throw new Error(REGISTER_INVALID);
  const issuedDate = String(input.issuedDate || "").trim();
  if (issuedDate && !isYmd(issuedDate)) throw new Error(REGISTER_INVALID);
  const copies = input.copies === undefined || input.copies === null ? undefined : Number(input.copies);
  if (copies !== undefined && (!Number.isInteger(copies) || copies < 0 || copies > 9999)) throw new Error(REGISTER_INVALID);
  const out = {
    direction: input.direction as RegisterDirection,
    registerDate: input.registerDate,
    year: Number(input.registerDate.slice(0, 4)),
    numberCode: text(input.numberCode, REGISTER_LIMITS.numberCode),
    issuedDate,
    issuer: text(input.issuer, REGISTER_LIMITS.issuer),
    docTypeName: text(input.docTypeName, REGISTER_LIMITS.docTypeName),
    summary: text(input.summary, REGISTER_LIMITS.summary),
    signer: text(input.signer, REGISTER_LIMITS.signer),
    signerTitle: text(input.signerTitle, REGISTER_LIMITS.signerTitle),
    recipient: text(input.recipient, REGISTER_LIMITS.recipient),
    copies,
    note: text(input.note, REGISTER_LIMITS.note),
  };
  if (!out.summary) throw new Error(REGISTER_INVALID);
  return out;
}

/** Next số trong sổ: one sequence per direction and calendar year, never reused (deleted rows count). */
export function nextRegisterSeq(existing: { seq: number }[]): number {
  return existing.reduce((max, row) => Math.max(max, Number(row.seq) || 0), 0) + 1;
}
