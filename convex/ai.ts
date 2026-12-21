/**
 * Thiết lập AI (owner 2026-12-21). Rules in convex/aiPolicy.ts.
 * The Anthropic key is the Convex environment variable ANTHROPIC_API_KEY (VSC key) and never leaves
 * the server; the Super Admin list is LVT_AI_SUPER_ADMINS. runClaude() is the only place that calls
 * the API: it checks the monthly limit first and logs every call (tokens, cost, success).
 */
import Anthropic from "@anthropic-ai/sdk";
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query, type ActionCtx } from "./_generated/server";
import {
  AI_BUDGET_EXCEEDED,
  AI_DEFAULT_MODEL,
  AI_DEFAULT_MONTHLY_LIMIT_USD,
  AI_FORBIDDEN,
  AI_INVALID,
  AI_MODELS,
  AI_NOT_CONFIGURED,
  aiCallCost,
  aiMonthOf,
  cleanMonthlyLimit,
  isAiModel,
  isAiSuperAdmin,
} from "./aiPolicy";

const MODEL_KEY = "ai.model";
const LIMIT_KEY = "ai.monthlyLimitUsd";

async function settingRow(ctx: any, key: string) {
  return await ctx.db.query("systemSettings").withIndex("by_key", (q: any) => q.eq("key", key)).first();
}

async function loadSettings(ctx: any) {
  const [modelRow, limitRow] = await Promise.all([settingRow(ctx, MODEL_KEY), settingRow(ctx, LIMIT_KEY)]);
  const model = modelRow?.stringValue && isAiModel(modelRow.stringValue) ? modelRow.stringValue : AI_DEFAULT_MODEL;
  const limit = Number(limitRow?.numberValues?.[0]);
  return { model, monthlyLimitUsd: Number.isFinite(limit) ? limit : AI_DEFAULT_MONTHLY_LIMIT_USD };
}

async function monthSpend(ctx: any, month: string) {
  const rows = await ctx.db.query("aiCalls").withIndex("by_month", (q: any) => q.eq("month", month)).collect();
  return { spent: rows.reduce((sum: number, row: any) => sum + (row.costUsd || 0), 0), calls: rows.length };
}

async function superAdminOrThrow(ctx: any) {
  const userId = await getAuthUserId(ctx);
  const user = userId ? await ctx.db.get(userId) : null;
  if (!user || user.mustChangePassword || !isAiSuperAdmin(user, process.env.LVT_AI_SUPER_ADMINS)) throw new Error(AI_FORBIDDEN);
  return user;
}

/** Menu flag for users.sessionContext. */
export function canSeeAiSettings(user: any) {
  return Boolean(user && !user.mustChangePassword && isAiSuperAdmin(user, process.env.LVT_AI_SUPER_ADMINS));
}

export const settings = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await superAdminOrThrow(ctx);
    const config = await loadSettings(ctx);
    const month = aiMonthOf(Date.now());
    const { spent, calls } = await monthSpend(ctx, month);
    const recent = await ctx.db.query("aiCalls").withIndex("by_at").order("desc").take(Math.min(Math.max(args.limit || 200, 1), 500));
    const names = new Map<string, string>();
    for (const row of recent) {
      if (!row.userId || names.has(row.userId)) continue;
      const id = ctx.db.normalizeId("users", row.userId);
      const user = id ? await ctx.db.get(id) : null;
      names.set(row.userId, user?.name || user?.email || "");
    }
    return {
      ...config,
      hasKey: Boolean(process.env.ANTHROPIC_API_KEY),
      models: AI_MODELS.map((model) => ({ id: model.id, name: model.name, input: model.input, output: model.output })),
      month,
      spentUsd: spent,
      callsThisMonth: calls,
      calls: recent.map((row) => ({
        _id: String(row._id),
        at: row.at,
        feature: row.feature,
        refId: row.refId || "",
        userName: row.userId ? names.get(row.userId) || "" : "Hệ thống",
        model: row.model,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        costUsd: row.costUsd,
        ok: row.ok,
        error: row.error || "",
      })),
    };
  },
});

export const saveSettings = mutation({
  args: { model: v.string(), monthlyLimitUsd: v.number() },
  handler: async (ctx, args) => {
    const user = await superAdminOrThrow(ctx);
    if (!isAiModel(args.model)) throw new Error(AI_INVALID);
    const limit = cleanMonthlyLimit(args.monthlyLimitUsd);
    const now = Date.now();
    const updates: Array<[string, { stringValue?: string; numberValues?: number[] }]> = [
      [MODEL_KEY, { stringValue: args.model }],
      [LIMIT_KEY, { numberValues: [limit] }],
    ];
    for (const [key, patch] of updates) {
      const row = await settingRow(ctx, key);
      if (row) await ctx.db.patch(row._id, { ...patch, updatedBy: String(user._id), updatedAt: now });
      else await ctx.db.insert("systemSettings", { key, ...patch, updatedBy: String(user._id), createdAt: now, updatedAt: now });
    }
    await ctx.db.insert("auditLogs", { actorUserId: String(user._id), action: "ai.settings_saved", details: JSON.stringify({ model: args.model, limit }), at: now });
  },
});

export const budgetState = internalQuery({
  args: {},
  handler: async (ctx) => {
    const config = await loadSettings(ctx);
    const { spent } = await monthSpend(ctx, aiMonthOf(Date.now()));
    return { ...config, spentUsd: spent };
  },
});

export const logCall = internalMutation({
  args: {
    userId: v.optional(v.string()),
    feature: v.string(),
    refId: v.optional(v.string()),
    model: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    ok: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const at = Date.now();
    await ctx.db.insert("aiCalls", { ...args, at, month: aiMonthOf(at), costUsd: aiCallCost(args.model, args.inputTokens, args.outputTokens) });
  },
});

/**
 * One Claude call for a feature: refuses when no key is set or the month's spend reached the limit,
 * logs tokens and cost (failed calls too). Returns the reply text.
 */
export async function runClaude(
  ctx: ActionCtx,
  args: { feature: string; refId?: string; userId?: string; system: string; prompt: string; maxTokens: number },
) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  // ConvexError so the code reaches the gateway / browser (self-hosted Convex masks plain errors).
  if (!apiKey) throw new ConvexError(AI_NOT_CONFIGURED);
  const budget = await ctx.runQuery(internal.ai.budgetState, {});
  if (budget.spentUsd >= budget.monthlyLimitUsd) throw new ConvexError(AI_BUDGET_EXCEEDED);
  const client = new Anthropic({ apiKey });
  const log = (fields: { inputTokens: number; outputTokens: number; ok: boolean; error?: string }) =>
    ctx.runMutation(internal.ai.logCall, { feature: args.feature, refId: args.refId, userId: args.userId, model: budget.model, ...fields });
  try {
    const response = await client.messages.create({
      model: budget.model,
      max_tokens: args.maxTokens,
      // A short summary needs no long reasoning: lowest effort keeps the cost down.
      output_config: { effort: "low" },
      system: args.system,
      messages: [{ role: "user", content: args.prompt }],
    });
    await log({ inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens, ok: response.stop_reason !== "refusal" });
    if (response.stop_reason === "refusal") throw new ConvexError("AI_REFUSED");
    return response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("")
      .trim();
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      await log({ inputTokens: 0, outputTokens: 0, ok: false, error: `API ${error.status ?? ""}`.trim() });
      throw new ConvexError("AI_CALL_FAILED");
    }
    throw error;
  }
}
