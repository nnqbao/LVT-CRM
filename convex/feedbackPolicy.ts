/**
 * Góp ý (owner 2026-12-12): anonymous feedback from teachers and parents through two public links.
 * - Only Ban giám hiệu (active, non-admin/mod, position level 4–5, no pending password change) read
 *   entries, counts and averages, mark them seen / done and hide spam.
 * - Administrator sees the menu and manages the links (copy, new link, pause) but never the content.
 * - Moderators, Bảo mẫu and everyone else: nothing.
 * - The public form is anonymous: no name, no IP, no account; a per-browser key only feeds a separate
 *   daily counter (feedbackRate), never the entry itself.
 * Pure helpers (no Convex imports) so tests can load them.
 */

export const FEEDBACK_AUDIENCES = ["teacher", "parent"] as const;
export type FeedbackAudience = (typeof FEEDBACK_AUDIENCES)[number];
export const FEEDBACK_STATUSES = ["new", "seen", "done"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_TEXT_MAX = 2000;
/** Per browser and audience per Vietnam day. */
export const FEEDBACK_PER_BROWSER_PER_DAY = 3;
/** Per link per hour, whatever the browser key (the key is easy to reset). */
export const FEEDBACK_PER_LINK_PER_HOUR = 120;

export const FEEDBACK_FORBIDDEN = "FEEDBACK_FORBIDDEN";
export const FEEDBACK_LINK_INVALID = "FEEDBACK_LINK_INVALID";
export const FEEDBACK_PAUSED = "FEEDBACK_PAUSED";
export const FEEDBACK_INVALID = "FEEDBACK_INVALID";
export const FEEDBACK_RATE_LIMITED = "FEEDBACK_RATE_LIMITED";

export const AUDIENCE_LABELS: Record<FeedbackAudience, string> = {
  teacher: "Góp ý từ giáo viên",
  parent: "Góp ý từ phụ huynh",
};

export function isFeedbackAudience(value: string): value is FeedbackAudience {
  return (FEEDBACK_AUDIENCES as readonly string[]).includes(value);
}

export function isFeedbackStatus(value: string): value is FeedbackStatus {
  return (FEEDBACK_STATUSES as readonly string[]).includes(value);
}

type Actor = { role?: string; status?: string; mustChangePassword?: boolean; level: number };

/** Ban giám hiệu 4–5★ (never admin/mod, never Bảo mẫu): read entries and statistics. */
export function canReadFeedback(actor: Actor | null | undefined): boolean {
  if (!actor || actor.status !== "active" || actor.mustChangePassword) return false;
  if (actor.role !== "user") return false;
  return actor.level >= 4;
}

/** Links (copy, new link, pause): Ban giám hiệu and Administrator. */
export function canManageFeedbackLinks(actor: Actor | null | undefined): boolean {
  if (!actor || actor.status !== "active" || actor.mustChangePassword) return false;
  return actor.role === "admin" || canReadFeedback(actor);
}

/** Menu Góp ý is shown to whoever can manage the links (BGH + admin). */
export function canSeeFeedbackMenu(actor: Actor | null | undefined): boolean {
  return canManageFeedbackLinks(actor);
}

/** 1–5 whole stars are required; the text is optional, NFC, no control characters, ≤ 2000. */
export function cleanFeedback(input: { rating: unknown; text?: unknown }): { rating: number; text: string } {
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error(FEEDBACK_INVALID);
  const text = String(input.text ?? "")
    .normalize("NFC")
    // Keep line breaks and tabs; drop other control characters.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (text.length > FEEDBACK_TEXT_MAX) throw new Error(FEEDBACK_INVALID);
  return { rating, text };
}

/** Link tokens: 24 random bytes, base64url (192 bits). */
export function isFeedbackToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(value);
}

export function newFeedbackToken(random: (bytes: Uint8Array) => Uint8Array): string {
  const bytes = random(new Uint8Array(24));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Browser key from the public page (random, kept in localStorage): only its shape is checked. */
export function isBrowserKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

/** Counts, average and per-star histogram of visible (not hidden) entries. */
export function feedbackStats(entries: { rating: number; hidden?: boolean; status: string }[]) {
  const visible = entries.filter((entry) => !entry.hidden);
  const stars = [0, 0, 0, 0, 0];
  for (const entry of visible) stars[entry.rating - 1] += 1;
  const total = visible.length;
  const average = total ? Math.round((visible.reduce((sum, entry) => sum + entry.rating, 0) / total) * 10) / 10 : 0;
  return {
    total,
    average,
    stars,
    new: visible.filter((entry) => entry.status === "new").length,
    done: visible.filter((entry) => entry.status === "done").length,
    hidden: entries.length - total,
  };
}
