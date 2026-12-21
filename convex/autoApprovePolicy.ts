/**
 * Tự duyệt 18:00 (owner 2026-12-21, góp ý tập huấn): an item waiting for Ban Giám hiệu (Lịch công tác
 * tuần, công việc chờ duyệt) is approved by the system at 18:00 Vietnam time on the day it was
 * submitted; submitted at or after 18:00 → 18:00 the next day. Shown as "Duyệt tự động bởi hệ thống".
 */
const VN_OFFSET_MS = 7 * 3600 * 1000;
export const AUTO_APPROVE_HOUR = 18;
export const AUTO_APPROVE_LABEL = "Duyệt tự động bởi hệ thống lúc 18:00";

/** UTC ms of the 18:00 (Vietnam) at which an item submitted at `submittedAt` is auto-approved. */
export function autoApproveDueAt(submittedAt: number): number {
  const vn = new Date(submittedAt + VN_OFFSET_MS);
  const sameDay = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), AUTO_APPROVE_HOUR) - VN_OFFSET_MS;
  return submittedAt < sameDay ? sameDay : sameDay + 24 * 3600 * 1000;
}

export function isAutoApproveDue(submittedAt: number | undefined, now: number): boolean {
  return typeof submittedAt === "number" && submittedAt > 0 && now >= autoApproveDueAt(submittedAt);
}
