import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFocusRemainingSec,
  createInitialStudioLiveState,
  formatMeetingSummaryMarkdown,
  formatPresenceDeskBadge,
  formatTimerClock,
  normalizeMeetingExtraction,
} from './meetingHelpers.ts';

test('normalizeMeetingExtraction sanitizes decisions, assignees, actions, diagram, and project', () => {
  const result = normalizeMeetingExtraction(
    {
      meetingTitle: 'API v2 Sprint Planlaması',
      summary: 'Ödeme webhook akışını hızlandırmaya karar verdik.',
      keyTakeaways: ['Webhook kuyruğu eklenecek', '  '],
      decisions: [
        { title: 'Idempotency anahtarı zorunlu', detail: 'Redis yerine Postgres unique index kullanılacak' },
      ],
      actions: [
        { title: 'Webhook retry tablosunu yaz', assignee: 'Erkan', dueDate: '2026-12-24', kind: 'stage' },
        { title: 'Arayüz hata kartını tasarla', assignee: 'Yiğit', dueDate: 'invalid', kind: 'reminder' },
      ],
      diagram: {
        title: 'Webhook Akışı',
        summary: 'İstek -> Doğrulama -> Kuyruk',
        nodes: [
          { id: 'n1', label: 'Webhook', kind: 'start' },
          { id: 'n2', label: 'Doğrulama', kind: 'decision' },
          { id: 'n3', label: 'DB Kayıt', kind: 'end' },
        ],
        edges: [
          { from: 'n1', to: 'n2' },
          { from: 'n2', to: 'n3' },
          { from: 'n2', to: 'ghost' },
        ],
      },
    },
    'Varsayılan',
    true,
    'gemini-helium'
  );

  assert.equal(result.meetingTitle, 'API v2 Sprint Planlaması');
  assert.equal(result.keyTakeaways.length, 1);
  assert.equal(result.decisions.length, 1);
  assert.equal(result.actions.length, 2);
  assert.equal(result.actions[0].assignee, 'dev1');
  assert.equal(result.actions[0].kind, 'stage');
  assert.equal(result.actions[1].assignee, 'dev2');
  assert.match(result.actions[1].dueDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(result.diagram?.nodes.length, 3);
  assert.equal(result.diagram?.edges.length, 2);
  assert.equal(result.suggestedProject, null);
});

test('formatMeetingSummaryMarkdown includes takeaways, selected decisions, and assigned actions', () => {
  const normalized = normalizeMeetingExtraction(
    {
      meetingTitle: 'Tasarım Gözden Geçirme',
      summary: 'Mobil navigasyonu sadeleştirdik.',
      keyTakeaways: ['Tek tık sesli not eklendi'],
      decisions: [{ title: 'Alt çubuk 5 sekme kalacak', detail: 'Başparmak erişimi için' }],
      actions: [{ title: 'Testleri çalıştır', assignee: 'dev2', dueDate: '2026-12-22', kind: 'reminder' }],
    },
    'Toplantı',
    false
  );

  const md = formatMeetingSummaryMarkdown(normalized, 'Erkan Erdem', 'Yiğit Avcı');
  assert.ok(md.includes('Mobil navigasyonu sadeleştirdik.'));
  assert.ok(md.includes('Alt çubuk 5 sekme kalacak'));
  assert.ok(md.includes('Yiğit Avcı'));
});

test('computeFocusRemainingSec, formatTimerClock, and formatPresenceDeskBadge behave deterministically', () => {
  const initial = createInitialStudioLiveState('2026-12-20T10:00:00Z');
  assert.equal(formatTimerClock(initial.focus.remainingSec), '25:00');

  const running = {
    ...initial.focus,
    running: true,
    remainingSec: 1500,
    startedAtMs: 1_000_000,
  };
  assert.equal(computeFocusRemainingSec(running, 1_065_000), 1435);
  assert.equal(formatTimerClock(1435), '23:55');

  assert.equal(formatPresenceDeskBadge('Erkan Erdem', 'focus', true), 'ERKAN ERDEM · ODAKTA');
  assert.equal(formatPresenceDeskBadge('Yiğit Avcı', 'meeting', true), 'YİĞİT AVCI · TOPLANTIDA');
  assert.equal(formatPresenceDeskBadge('Yiğit Avcı', 'available', false), 'YİĞİT AVCI');
});
