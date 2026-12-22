/**
 * Trợ lý (chat góc dưới, góp ý tập huấn 2026-12-21): answers by rules, never with AI. This query returns
 * the signed-in person's own data for one day — công tác (approved copies only), việc riêng, lỗi được
 * ghi nhận của chính họ, and the school's thực đơn. Công việc được giao come from work.listMine.
 */
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { query } from "./_generated/server";
import { loadPublicDutiesOverlapping } from "./dutyRange";
import { dutyListTitle, dutyLocationLabel } from "./assignmentPolicy";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function vnDayBounds(date: string) {
  const start = Date.parse(`${date}T00:00:00+07:00`);
  return { start, end: start + 24 * 3600 * 1000 };
}

/** One day (date) or a period up to 62 days (startDate…endDate: tuần này, tháng này…). */
export const myDay = query({
  args: { date: v.optional(v.string()), startDate: v.optional(v.string()), endDate: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user || user.status !== "active" || user.mustChangePassword) throw new Error("FORBIDDEN");
    const first = args.startDate || args.date || "";
    const last = args.endDate || args.date || "";
    if (!YMD.test(first) || !YMD.test(last) || last < first) throw new Error("INVALID_DATE");
    if ((Date.parse(last) - Date.parse(first)) / 86400000 > 62) throw new Error("INVALID_DATE");
    const me = String(user._id);
    const duties = (await loadPublicDutiesOverlapping(ctx, first, last))
      .filter((duty: any) => {
        if ((duty.participantUserIds || []).map(String).includes(me)) return true;
        if ((duty.unitUserIds || []).map(String).includes(me)) return true;
        return Boolean(user.departmentId && (duty.departmentIds || []).map(String).includes(String(user.departmentId)));
      })
      .map((duty: any) => ({
        date: duty.startDate < first ? first : duty.startDate,
        title: dutyListTitle(duty),
        time: duty.allDay ? "Cả ngày" : [duty.startTime, duty.endTime].filter(Boolean).join(" – "),
        location: dutyLocationLabel(duty, []) || "",
      }))
      .sort((a: any, b: any) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    const start = vnDayBounds(first).start;
    const end = vnDayBounds(last).end;
    const todos = (
      await ctx.db
        .query("personalTodos")
        .withIndex("by_user_active_due", (q) => q.eq("userId", user._id).eq("active", true).gte("dueAt", start).lt("dueAt", end))
        .collect()
    ).map((todo) => ({ title: todo.title, done: Boolean(todo.completedAt), dueAt: todo.dueAt || 0 }));
    const faults = (await ctx.db.query("personnelFaults").withIndex("by_target", (q) => q.eq("targetUserId", me).eq("active", true)).collect())
      .filter((row) => row.violationDate >= first && row.violationDate <= last)
      .map((row) => ({ date: row.violationDate, reason: row.reason }));
    const menus = await ctx.db.query("boardingMenus").withIndex("by_date", (q) => q.gte("date", first).lte("date", last)).collect();
    const menu = menus.find((row) => row.date === first) || null;
    return {
      date: first,
      startDate: first,
      endDate: last,
      menus: menus
        .filter((row) => row.closed || row.normal || row.buddhist || row.catholic)
        .map((row) => ({ date: row.date, closed: row.closed || "", normal: row.normal || "", buddhist: row.buddhist || "", catholic: row.catholic || "", dessert: row.dessert || "" })),
      name: user.name || "",
      duties,
      todos,
      faults,
      menu: menu ? { closed: menu.closed || "", normal: menu.normal || "", buddhist: menu.buddhist || "", catholic: menu.catholic || "", dessert: menu.dessert || "" } : null,
    };
  },
});
