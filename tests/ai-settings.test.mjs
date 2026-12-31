import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { aiCallCost, aiMonthOf, cleanMonthlyLimit, isAiSuperAdmin, AI_DEFAULT_MODEL, AI_DEFAULT_MONTHLY_LIMIT_USD } from '../convex/aiPolicy.ts';
import { isPrimaryMenuVisible } from '../src/navigationRoutes.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('Thiết lập AI: Super Admin emails only (server env), Haiku and $10 by default, cost per call', () => {
  const env = 'nnqbao@gmail.com, vutrananh97@gmail.com';
  assert.ok(isAiSuperAdmin({ email: 'NNQBAO@gmail.com', status: 'active' }, env));
  assert.equal(isAiSuperAdmin({ email: 'other@gmail.com', status: 'active' }, env), false);
  assert.equal(isAiSuperAdmin({ email: 'nnqbao@gmail.com', status: 'disabled' }, env), false);
  assert.equal(isAiSuperAdmin({ email: 'nnqbao@gmail.com', status: 'active' }, undefined), false, 'no env → nobody');
  assert.equal(AI_DEFAULT_MODEL, 'claude-haiku-5-5');
  assert.equal(AI_DEFAULT_MONTHLY_LIMIT_USD, 10);
  assert.equal(aiCallCost('claude-haiku-5-5', 1_000_000, 1_000_000), 0.6);
  assert.equal(aiMonthOf(Date.parse('2026-12-31T18:00:00Z')), '2027-01', 'Vietnam time');
  assert.throws(() => cleanMonthlyLimit(-1), /AI_INVALID/);
  assert.equal(isPrimaryMenuVisible('ai-settings', { canManageOperations: true }), false, 'not by role');
  assert.equal(isPrimaryMenuVisible('ai-settings', { canSeeAiSettings: true }), true);
});

test('the key never leaves the server; every call checks the limit and is logged', () => {
  const ai = read('convex/ai.ts');
  assert.match(ai, /const apiKey = process\.env\.ANTHROPIC_API_KEY;/);
  assert.doesNotMatch(ai, /apiKey:\s*process\.env\.ANTHROPIC_API_KEY,\s*\n\s*\}\)/, 'not returned');
  assert.match(ai, /hasKey: Boolean\(process\.env\.ANTHROPIC_API_KEY\)/);
  assert.match(ai, /if \(budget\.spentUsd >= budget\.monthlyLimitUsd\) throw new ConvexError\(AI_BUDGET_EXCEEDED\)/);
  assert.match(ai, /await log\(\{ inputTokens: response\.usage\.input_tokens, outputTokens: response\.usage\.output_tokens/);
  const register = read('convex/officeRegister.ts');
  assert.match(register, /const check = await ctx\.runQuery\(internal\.officeRegister\.writerCheck/, 'văn thư only');
  const gateway = read('scripts/serve-production.mjs');
  assert.match(gateway, /async function summarizeRegisterEntry\(request, response, entryId\)/);
  assert.match(gateway, /await client\.query\(anyApi\.officeRegister\.authorizeFileUpload, \{\}\);/);
});
