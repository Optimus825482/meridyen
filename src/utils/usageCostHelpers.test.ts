import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateUsageSummary,
  estimateCostUsdMicros,
  extractInteractionUsage,
  formatCompactTokens,
  formatUsd,
  type UsageLogRecord,
} from './usageCostHelpers.ts';

test('estimateCostUsdMicros computes accurate micro-dollar costs for Flash and Pro tiers', () => {
  // 1M input + 1M output on gemini-helium ($0.30 + $2.50 = $2.80 = 2_800_000 micros)
  const flashCost = estimateCostUsdMicros('gemini-helium', 1_000_000, 1_000_000);
  assert.equal(flashCost, 2_800_000);

  // 100k input + 10k output on gemini-4-hydrogen ($0.125 + $0.10 = $0.225 = 225_000 micros)
  const proCost = estimateCostUsdMicros('gemini-4-hydrogen', 100_000, 10_000);
  assert.equal(proCost, 225_000);
});

test('extractInteractionUsage prefers real API token counts and falls back cleanly when missing', () => {
  const fromApi = extractInteractionUsage(
    { usage: { total_input_tokens: 1450, total_output_tokens: 320 } },
    { inputText: 'kısa', outputText: 'kısa', imageCount: 1 }
  );
  assert.equal(fromApi.inputTokens, 1450);
  assert.equal(fromApi.outputTokens, 320);
  assert.equal(fromApi.imageCount, 1);

  const fallback = extractInteractionUsage(
    {},
    { inputText: 'Merhaba dünya', outputText: 'Yanıt metni', imageCount: 2 }
  );
  assert.ok(fallback.inputTokens >= 516);
  assert.ok(fallback.outputTokens >= 2);
  assert.equal(fallback.imageCount, 2);
});

test('aggregateUsageSummary splits costs transparently across dev1, dev2, shared, and features', () => {
  const now = new Date('2026-05-10T14:00:00.000Z');
  const records: UsageLogRecord[] = [
    {
      id: 1,
      devSlot: 'dev1',
      feature: 'call_vision',
      modelId: 'gemini-helium',
      inputTokens: 2000,
      outputTokens: 300,
      imageCount: 1,
      estimatedCostUsdMicros: 1350,
      createdAt: '2026-05-10T10:00:00.000Z',
    },
    {
      id: 2,
      devSlot: 'dev2',
      feature: 'personal_assistant',
      modelId: 'gemini-helium',
      inputTokens: 1500,
      outputTokens: 400,
      imageCount: 0,
      estimatedCostUsdMicros: 1450,
      createdAt: '2026-05-09T11:00:00.000Z',
    },
    {
      id: 3,
      devSlot: 'dev1',
      feature: 'shared_assistant',
      modelId: 'gemini-4-hydrogen',
      inputTokens: 4000,
      outputTokens: 1000,
      imageCount: 0,
      estimatedCostUsdMicros: 15000,
      createdAt: '2026-03-01T09:00:00.000Z', // outside 30d window
    },
  ];

  const summary30d = aggregateUsageSummary(records, '30d', 'database', now);
  assert.equal(summary30d.totals.requests, 2);
  assert.equal(summary30d.byDev.dev1.requests, 1);
  assert.equal(summary30d.byDev.dev2.requests, 1);
  assert.equal(summary30d.byDev.dev1.imageCount, 1);
  assert.equal(summary30d.byFeature.length, 2);
  assert.equal(summary30d.recent[0].id, 1);

  const summaryAll = aggregateUsageSummary(records, 'all', 'database', now);
  assert.equal(summaryAll.totals.requests, 3);
  assert.equal(summaryAll.byDev.dev1.requests, 2);
});

test('formatters display clean USD and compact token counts', () => {
  assert.equal(formatUsd(0), '$0.00');
  assert.equal(formatUsd(0.0014), '$0.0014');
  assert.equal(formatUsd(4.256), '$4.26');
  assert.equal(formatCompactTokens(850), '850');
  assert.equal(formatCompactTokens(12500), '12.5K');
  assert.equal(formatCompactTokens(1_520_000), '1.52M');
});
