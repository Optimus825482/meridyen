import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoDiagramElements,
  extractJsonObject,
  parseAssistantEnvelope,
} from './assistantActions';
import { buildPlanBFlowTemplate } from './canvasMath';
import { resizeIsoDateRange, shiftIsoDateRange } from './projectMetrics';

test('extractJsonObject parses fenced JSON blocks cleanly', () => {
  const raw = 'İşte önerim:\n```json\n{"reply":"Hazır","actions":[]}\n```';
  const obj = extractJsonObject(raw);
  assert.equal(obj?.reply, 'Hazır');
});

test('parseAssistantEnvelope validates allowed actions and drops invalid ones', () => {
  const envelope = parseAssistantEnvelope(
    JSON.stringify({
      reply: 'Hatırlatıcı ve not öneriyorum.',
      memoryCandidate: { layer: 'decisions', title: 'Karar', content: 'Plan B hazır.' },
      actions: [
        { type: 'create_reminder', label: 'Hatırlatıcı', summary: 'Yarın test', payload: { title: 'Test', dueDate: '2026-12-20' } },
        { type: 'evil_drop_db', label: 'Bad', payload: {} },
      ],
    })
  );
  assert.equal(envelope.actions.length, 1);
  assert.equal(envelope.actions[0].type, 'create_reminder');
  assert.equal(envelope.actions[0].status, 'pending');
  assert.equal(envelope.memoryCandidate?.layer, 'decisions');
});

test('parseAssistantEnvelope falls back cleanly on plain text responses', () => {
  const envelope = parseAssistantEnvelope('Düz Türkçe yanıt');
  assert.equal(envelope.reply, 'Düz Türkçe yanıt');
  assert.equal(envelope.actions.length, 0);
  assert.equal(envelope.memoryCandidate, null);
});

test('buildAutoDiagramElements builds connected nodes and arrows', () => {
  const elements = buildAutoDiagramElements(
    [
      { id: 'a', label: 'Başlangıç', kind: 'step' },
      { id: 'b', label: 'Kontrol', kind: 'decision' },
    ],
    [{ from: 'a', to: 'b', label: 'Geçiş' }]
  );
  assert.equal(elements.filter((e) => e.type !== 'arrow').length, 2);
  assert.equal(elements.filter((e) => e.type === 'arrow').length, 1);
});

test('buildPlanBFlowTemplate produces linked primary and Plan B branches', () => {
  const tpl = buildPlanBFlowTemplate('Kısayol');
  assert.ok(tpl.length >= 9);
  assert.equal(tpl.filter((e) => e.type === 'arrow').length, 5);
});

test('shiftIsoDateRange and resizeIsoDateRange maintain valid bounds', () => {
  const shifted = shiftIsoDateRange('2026-12-10', '2026-12-15', 5);
  assert.deepEqual(shifted, { startDate: '2026-12-15', endDate: '2026-12-20' });

  const clampedStart = resizeIsoDateRange('2026-12-10', '2026-12-15', 'start', 10);
  assert.deepEqual(clampedStart, { startDate: '2026-12-15', endDate: '2026-12-15' });

  const clampedEnd = resizeIsoDateRange('2026-12-10', '2026-12-15', 'end', -10);
  assert.deepEqual(clampedEnd, { startDate: '2026-12-10', endDate: '2026-12-10' });
});
