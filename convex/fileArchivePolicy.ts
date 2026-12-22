/** Lưu trữ file công việc cũ: pure rules (convex/fileArchive.ts, scripts/archive-work-files.mjs). */
export const ARCHIVE_AFTER_DAYS = 30;
/** An open is recorded at most twice a day per file: one write per view is not needed for a 30-day rule. */
export const ARCHIVE_TOUCH_MS = 12 * 60 * 60 * 1000;

export function archiveDue(args: { lastOpenedAt?: number; storedAt: number; now: number; days: number }) {
  const used = Math.max(Number(args.lastOpenedAt || 0), Number(args.storedAt || 0));
  return used > 0 && args.now - used >= args.days * 24 * 60 * 60 * 1000;
}
