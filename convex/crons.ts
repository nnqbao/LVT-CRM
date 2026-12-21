import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Tự duyệt 18:00 (owner 2026-12-21): Lịch công tác tuần and công việc still waiting for Ban Giám hiệu
// at 18:00 Vietnam time of their submission day (next day when submitted later) — autoApprovePolicy.ts.
// Every 10 minutes, so the release happens between 18:00 and 18:10.
crons.interval("auto-approve duty weeks", { minutes: 10 }, internal.dutyWeeks.autoApproveSubmitted, {});
crons.interval("auto-approve work documents", { minutes: 10 }, internal.work.autoApprovePending, {});

export default crons;
