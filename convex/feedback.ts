/**
 * Góp ý (owner 2026-12-12). Rules in convex/feedbackPolicy.ts:
 * Ban giám hiệu (4–5★) read entries; Administrator manages the public links only; the public form is
 * anonymous (no identity, no IP) and rate-limited through feedbackRate, which never touches entries.
 * The bell is web-only (feedback:bell), never part of notifications:feed, so the Android app does not
 * turn new entries into phone notifications (owner: chuông only, no push).
 */
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { activePositionLevel, type DbCtx } from "./lib";
import { writeAudit } from "./homeroomContext";
import { vietnamDateFromUtcMs } from "./homeroomTime";
import {
  AUDIENCE_LABELS,
  canManageFeedbackLinks,
  canReadFeedback,
  canSeeFeedbackMenu,
  cleanFeedback,
  FEEDBACK_AUDIENCES,
  FEEDBACK_FORBIDDEN,
  FEEDBACK_INVALID,
  FEEDBACK_LINK_INVALID,
  FEEDBACK_PAUSED,
  FEEDBACK_PER_BROWSER_PER_DAY,
  FEEDBACK_PER_LINK_PER_HOUR,
  FEEDBACK_RATE_LIMITED,
  feedbackStats,
  isBrowserKey,
  isFeedbackAudience,
  isFeedbackStatus,
  isFeedbackToken,
  newFeedbackToken,
  type FeedbackAudience,
} from "./feedbackPolicy";

/** Entries read per audience for the screen / statistics / export (bounded against spam). */
const ENTRY_LIMIT = 3000;
const BELL_DAYS = 14;
const BELL_MAX = 20;

async function actorOf(ctx: DbCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  const positions = await ctx.db.query("positions").collect();
  const level = activePositionLevel(user as any, positions as any);
  return { user, userId: String(user._id), role: user.role, status: user.status, mustChangePassword: user.mustChangePassword, level };
}

async function readerOrThrow(ctx: DbCtx) {
  const actor = await actorOf(ctx);
  if (!canReadFeedback(actor)) throw new Error(FEEDBACK_FORBIDDEN);
  return actor!;
}

async function linkManagerOrThrow(ctx: DbCtx) {
  const actor = await actorOf(ctx);
  if (!canManageFeedbackLinks(actor)) throw new Error(FEEDBACK_FORBIDDEN);
  return actor!;
}

function audienceOrThrow(value: string): FeedbackAudience {
  if (!isFeedbackAudience(value)) throw new Error(FEEDBACK_INVALID);
  return value;
}

function freshToken() {
  return newFeedbackToken((bytes) => crypto.getRandomValues(bytes));
}

async function linkFor(ctx: DbCtx, audience: string) {
  return await ctx.db.query("feedbackLinks").withIndex("by_audience", (q) => q.eq("audience", audience)).first();
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ------------------------------------------------------------------ signed-in screens */

/** What the signed-in user may do here (UX; every function re-checks). */
export const access = query({
  args: {},
  handler: async (ctx) => {
    const actor = await actorOf(ctx);
    return {
      canSeeMenu: canSeeFeedbackMenu(actor),
      canRead: canReadFeedback(actor),
      canManageLinks: canManageFeedbackLinks(actor),
    };
  },
});

/** The two public links (BGH and admin). Missing ones are created by ensureLinks. */
export const links = query({
  args: {},
  handler: async (ctx) => {
    await linkManagerOrThrow(ctx);
    const rows = await ctx.db.query("feedbackLinks").collect();
    return FEEDBACK_AUDIENCES.map((audience) => {
      const row = rows.find((item) => item.audience === audience);
      return row
        ? { audience, label: AUDIENCE_LABELS[audience], token: row.token, paused: row.paused, updatedAt: row.updatedAt || row.createdAt }
        : { audience, label: AUDIENCE_LABELS[audience], token: "", paused: false, updatedAt: 0 };
    });
  },
});

export const ensureLinks = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await linkManagerOrThrow(ctx);
    const now = Date.now();
    for (const audience of FEEDBACK_AUDIENCES) {
      if (await linkFor(ctx, audience)) continue;
      await ctx.db.insert("feedbackLinks", { audience, token: freshToken(), paused: false, createdBy: actor.userId, createdAt: now });
    }
  },
});

/** "Tạo link mới": the old link stops working at once. */
export const rotateLink = mutation({
  args: { audience: v.string() },
  handler: async (ctx, args) => {
    const actor = await linkManagerOrThrow(ctx);
    const audience = audienceOrThrow(args.audience);
    const row = await linkFor(ctx, audience);
    const now = Date.now();
    if (row) await ctx.db.patch(row._id, { token: freshToken(), updatedBy: actor.userId, updatedAt: now });
    else await ctx.db.insert("feedbackLinks", { audience, token: freshToken(), paused: false, createdBy: actor.userId, createdAt: now });
    await writeAudit(ctx, { actorUserId: actor.userId, action: "feedback.link_rotated", details: JSON.stringify({ audience }) });
  },
});

export const setPaused = mutation({
  args: { audience: v.string(), paused: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await linkManagerOrThrow(ctx);
    const audience = audienceOrThrow(args.audience);
    const row = await linkFor(ctx, audience);
    if (!row) throw new Error(FEEDBACK_LINK_INVALID);
    await ctx.db.patch(row._id, { paused: args.paused, updatedBy: actor.userId, updatedAt: Date.now() });
    await writeAudit(ctx, { actorUserId: actor.userId, action: args.paused ? "feedback.link_paused" : "feedback.link_resumed", details: JSON.stringify({ audience }) });
  },
});

async function entriesOf(ctx: DbCtx, audience: string) {
  return await ctx.db
    .query("feedbackEntries")
    .withIndex("by_audience_created", (q) => q.eq("audience", audience))
    .order("desc")
    .take(ENTRY_LIMIT);
}

/**
 * One tab: entries (newest first) and statistics, Ban giám hiệu only. `month` (YYYY-MM) narrows both;
 * hidden entries are left out of the statistics and listed only with `showHidden`.
 */
export const entries = query({
  args: { audience: v.string(), month: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await readerOrThrow(ctx);
    const audience = audienceOrThrow(args.audience);
    if (args.month && !/^\d{4}-\d{2}$/.test(args.month)) throw new Error(FEEDBACK_INVALID);
    const rows = (await entriesOf(ctx, audience)).filter(
      (row) => !args.month || vietnamDateFromUtcMs(row.createdAt).startsWith(args.month),
    );
    const months = [...new Set((await entriesOf(ctx, audience)).map((row) => vietnamDateFromUtcMs(row.createdAt).slice(0, 7)))].sort().reverse();
    return {
      audience,
      label: AUDIENCE_LABELS[audience],
      months,
      stats: feedbackStats(rows),
      entries: rows.map((row) => ({
        _id: String(row._id),
        rating: row.rating,
        text: row.text,
        createdAt: row.createdAt,
        status: row.status,
        hidden: Boolean(row.hidden),
      })),
    };
  },
});

async function entryOrThrow(ctx: MutationCtx, entryId: string) {
  const id = ctx.db.normalizeId("feedbackEntries", entryId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row) throw new Error(FEEDBACK_INVALID);
  return row;
}

export const setStatus = mutation({
  args: { entryId: v.string(), status: v.string() },
  handler: async (ctx, args) => {
    const actor = await readerOrThrow(ctx);
    if (!isFeedbackStatus(args.status)) throw new Error(FEEDBACK_INVALID);
    const row = await entryOrThrow(ctx, args.entryId);
    await ctx.db.patch(row._id, { status: args.status, statusBy: actor.userId, statusAt: Date.now() });
  },
});

/** Every new entry of a tab → Đã xem. */
export const markAllSeen = mutation({
  args: { audience: v.string() },
  handler: async (ctx, args) => {
    const actor = await readerOrThrow(ctx);
    const audience = audienceOrThrow(args.audience);
    const now = Date.now();
    for (const row of await entriesOf(ctx, audience)) {
      if (row.status === "new") await ctx.db.patch(row._id, { status: "seen", statusBy: actor.userId, statusAt: now });
    }
  },
});

/** Ẩn góp ý rác (soft, can be shown again). */
export const setHidden = mutation({
  args: { entryId: v.string(), hidden: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await readerOrThrow(ctx);
    const row = await entryOrThrow(ctx, args.entryId);
    await ctx.db.patch(row._id, args.hidden ? { hidden: true, hiddenBy: actor.userId, hiddenAt: Date.now() } : { hidden: false, hiddenBy: undefined, hiddenAt: undefined });
    await writeAudit(ctx, { actorUserId: actor.userId, action: args.hidden ? "feedback.entry_hidden" : "feedback.entry_shown", details: JSON.stringify({ entryId: row._id }) });
  },
});

/**
 * Web-only bell items for Ban giám hiệu: new (not hidden) entries of the last 14 days. Title and
 * description carry the audience and stars only, never the text. Read state uses notificationReads
 * (notifications:markRead) with the same keys.
 */
export const bell = query({
  args: {},
  handler: async (ctx) => {
    const actor = await actorOf(ctx);
    if (!canReadFeedback(actor)) return { items: [], unreadCount: 0, newCount: 0 };
    const since = Date.now() - BELL_DAYS * 24 * 3600 * 1000;
    const rows = (
      await ctx.db
        .query("feedbackEntries")
        .withIndex("by_status_created", (q) => q.eq("status", "new").gte("createdAt", since))
        .order("desc")
        .take(200)
    ).filter((row) => !row.hidden);
    const items = [];
    let unreadCount = 0;
    for (const row of rows.slice(0, BELL_MAX)) {
      const key = `feedback:new:${String(row._id)}`;
      const read = await ctx.db
        .query("notificationReads")
        .withIndex("by_user_key", (q) => q.eq("userId", actor!.user._id).eq("notificationKey", key))
        .unique();
      if (!read) unreadCount += 1;
      items.push({
        key,
        kind: "feedback",
        sourceType: "feedback",
        sourceId: String(row._id),
        menu: "feedback",
        audience: row.audience,
        title: row.audience === "parent" ? "Góp ý mới từ phụ huynh" : "Góp ý mới từ giáo viên",
        description: `${row.rating} sao. Mở menu Góp ý để xem.`,
        dueAt: row.createdAt,
        availableAt: row.createdAt,
        milestoneHours: 0,
        milestoneLabel: "Góp ý",
        read: Boolean(read),
      });
    }
    return { items, unreadCount, newCount: rows.length };
  },
});

/* ------------------------------------------------------------------ public form (no sign-in) */

/** What the public page shows: the audience and whether it accepts entries. Nothing else. */
export const publicInfo = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!isFeedbackToken(args.token)) return { ok: false as const };
    const row = await ctx.db.query("feedbackLinks").withIndex("by_token", (q) => q.eq("token", args.token)).first();
    if (!row || !isFeedbackAudience(row.audience)) return { ok: false as const };
    return { ok: true as const, audience: row.audience, label: AUDIENCE_LABELS[row.audience], paused: row.paused };
  },
});

async function bump(ctx: MutationCtx, key: string, period: string, limit: number) {
  const row = await ctx.db.query("feedbackRate").withIndex("by_key_period", (q) => q.eq("key", key).eq("period", period)).first();
  if (row && row.count >= limit) throw new Error(FEEDBACK_RATE_LIMITED);
  if (row) await ctx.db.patch(row._id, { count: row.count + 1 });
  else await ctx.db.insert("feedbackRate", { key, period, count: 1, createdAt: Date.now() });
}

/**
 * Anonymous submit. Never reads the caller's identity. `browserKey` is a random value the page keeps
 * in localStorage; only its SHA-256 lands in feedbackRate (daily counter), never on the entry.
 */
export const submit = mutation({
  args: { token: v.string(), rating: v.number(), text: v.optional(v.string()), browserKey: v.string() },
  handler: async (ctx, args) => {
    try {
      await submitEntry(ctx, args);
    } catch (error) {
      // The public page shows these codes; a plain Error message is hidden by the backend ("Server Error").
      const code = error instanceof Error ? error.message : "";
      if ([FEEDBACK_LINK_INVALID, FEEDBACK_PAUSED, FEEDBACK_INVALID, FEEDBACK_RATE_LIMITED].includes(code)) throw new ConvexError(code);
      throw error;
    }
  },
});

async function submitEntry(
  ctx: MutationCtx,
  args: { token: string; rating: number; text?: string; browserKey: string },
) {
  if (!isFeedbackToken(args.token)) throw new Error(FEEDBACK_LINK_INVALID);
  const link = await ctx.db.query("feedbackLinks").withIndex("by_token", (q) => q.eq("token", args.token)).first();
  if (!link || !isFeedbackAudience(link.audience)) throw new Error(FEEDBACK_LINK_INVALID);
  if (link.paused) throw new Error(FEEDBACK_PAUSED);
  if (!isBrowserKey(args.browserKey)) throw new Error(FEEDBACK_INVALID);
  const clean = cleanFeedback({ rating: args.rating, text: args.text });
  const now = Date.now();
  const day = vietnamDateFromUtcMs(now);
  const hour = new Date(now).toISOString().slice(0, 13);
  await bump(ctx, `l:${link.audience}`, hour, FEEDBACK_PER_LINK_PER_HOUR);
  await bump(ctx, `b:${await sha256Hex(args.browserKey)}:${link.audience}`, day, FEEDBACK_PER_BROWSER_PER_DAY);
  await ctx.db.insert("feedbackEntries", { audience: link.audience, rating: clean.rating, text: clean.text, createdAt: now, status: "new" });
  // Housekeeping: counters older than 3 days are useless.
  const stale = await ctx.db
    .query("feedbackRate")
    .withIndex("by_created", (q) => q.lt("createdAt", now - 3 * 24 * 3600 * 1000))
    .take(20);
  for (const row of stale) await ctx.db.delete(row._id);
}
