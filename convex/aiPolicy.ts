/**
 * Thiết lập AI (owner 2026-12-21). Pure helpers shared by convex/ai.ts and the tests.
 * - Only the Super Admin emails (Convex env LVT_AI_SUPER_ADMINS, comma-separated; never in git) see the menu.
 * - The API key is the Convex env ANTHROPIC_API_KEY (VSC key, set on the server): never stored in the
 *   database, never returned to a browser.
 * - Every call is logged with its tokens and cost; calls stop once the month's spend reaches the limit.
 */
export const AI_MODELS = [
  // USD per 1M tokens (Anthropic first-party prices, prompts ≤ 100K tokens for Haiku 5.5).
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", input: 0.1, output: 0.5 },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", input: 2, output: 10 },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", input: 4, output: 20 },
] as const;

export const AI_DEFAULT_MODEL = "claude-haiku-5-5";
export const AI_DEFAULT_MONTHLY_LIMIT_USD = 10;
export const AI_FORBIDDEN = "AI_FORBIDDEN";
export const AI_BUDGET_EXCEEDED = "AI_BUDGET_EXCEEDED";
export const AI_NOT_CONFIGURED = "AI_NOT_CONFIGURED";
export const AI_INVALID = "AI_INVALID";

export function isAiModel(id: string) {
  return AI_MODELS.some((model) => model.id === id);
}

/** Cost in USD of one call (input + output tokens at the model's price). */
export function aiCallCost(modelId: string, inputTokens: number, outputTokens: number) {
  const model = AI_MODELS.find((row) => row.id === modelId) || AI_MODELS[0];
  return (Math.max(0, inputTokens) * model.input + Math.max(0, outputTokens) * model.output) / 1_000_000;
}

export function superAdminEmails(raw: string | undefined) {
  return String(raw || "")
    .split(/[,;\s]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isAiSuperAdmin(user: { email?: string; status?: string } | null | undefined, raw: string | undefined) {
  if (!user || user.status !== "active" || !user.email) return false;
  return superAdminEmails(raw).includes(String(user.email).trim().toLowerCase());
}

/** "2026-12" in Vietnam time — the month the spend counts against. */
export function aiMonthOf(ms: number) {
  return new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 7);
}

export function cleanMonthlyLimit(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1000) throw new Error(AI_INVALID);
  return Math.round(value * 100) / 100;
}
