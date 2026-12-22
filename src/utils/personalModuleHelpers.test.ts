import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersonalModuleScope,
  buildSharedMemoryLayerContext,
  canAccessPersonalModule,
  filterVisibleNotesForUser,
  filterVisibleRemindersForUser,
  migrateLegacyDefaultSettings,
  parsePersonalAssistantEnvelope,
} from './personalModuleHelpers.ts';
import { shortDeskLabel } from './officeSceneData.ts';
import { createSeedWorkspace } from '../data/seedData.ts';

test('buildPersonalModuleScope strictly isolates Erkan Erdem and Yiğit Avcı personal desks', () => {
  const seed = createSeedWorkspace();
  const erkanScope = buildPersonalModuleScope(
    'dev1',
    seed.settings,
    seed.projects,
    seed.notes,
    seed.reminders
  );
  const yigitScope = buildPersonalModuleScope(
    'dev2',
    seed.settings,
    seed.projects,
    seed.notes,
    seed.reminders
  );

  assert.equal(erkanScope.personName, 'Erkan Erdem');
  assert.equal(yigitScope.personName, 'Yiğit Avcı');

  assert.ok(erkanScope.personalNotes.length >= 1);
  assert.ok(yigitScope.personalNotes.length >= 1);
  assert.ok(erkanScope.personalNotes.every((n) => n.scope === 'personal' && n.authorDev === 'dev1'));
  assert.ok(yigitScope.personalNotes.every((n) => n.scope === 'personal' && n.authorDev === 'dev2'));

  assert.ok(erkanScope.personalReminders.every((r) => r.assignee === 'dev1'));
  assert.ok(yigitScope.personalReminders.every((r) => r.assignee === 'dev2'));
});

test('canAccessPersonalModule and visibility filters strictly block cross-user personal data', () => {
  assert.equal(canAccessPersonalModule('dev1', 'dev1'), true);
  assert.equal(canAccessPersonalModule('dev1', 'dev2'), false);
  assert.equal(canAccessPersonalModule('dev2', 'dev1'), false);

  const seed = createSeedWorkspace();
  const erkanNotes = filterVisibleNotesForUser(seed.notes, 'dev1');
  assert.ok(erkanNotes.every((n) => n.scope !== 'personal' || n.authorDev === 'dev1'));
  assert.ok(!erkanNotes.some((n) => n.scope === 'personal' && n.authorDev === 'dev2'));

  const yigitNotes = filterVisibleNotesForUser(seed.notes, 'dev2');
  assert.ok(yigitNotes.every((n) => n.scope !== 'personal' || n.authorDev === 'dev2'));
  assert.ok(!yigitNotes.some((n) => n.scope === 'personal' && n.authorDev === 'dev1'));

  const mixedReminders = [
    ...seed.reminders,
    {
      id: 901,
      projectId: null,
      stageId: null,
      assignee: 'dev2' as const,
      visibility: 'personal' as const,
      title: 'Yiğit özel hatırlatma',
      dueDate: '2026-12-25',
      completed: false,
    },
  ];
  const erkanReminders = filterVisibleRemindersForUser(mixedReminders, 'dev1');
  assert.ok(!erkanReminders.some((r) => r.id === 901));
});

test('buildSharedMemoryLayerContext shares projects, shared notes, and diagrams without leaking personal notes', () => {
  const seed = createSeedWorkspace();
  const layer1 = buildSharedMemoryLayerContext(
    seed.projects,
    seed.notes,
    seed.diagrams,
    seed.memories
  );

  assert.equal(layer1.sharedProjects.length, seed.projects.length);
  assert.ok(layer1.sharedNotes.length >= 1);
  assert.ok(layer1.sharedNotes.every((n) => n.scope !== 'personal'));
  assert.equal(layer1.sharedDiagrams.length, seed.diagrams.length);
  assert.ok(layer1.sharedDiagrams.some((d) => d.nodeLabels.length > 0));
  assert.equal(layer1.sharedMemories.length, seed.memories.length);
});

test('parsePersonalAssistantEnvelope extracts structured reply and validated personal actions', () => {
  const raw = JSON.stringify({
    reply: 'Bugünkü önceliklerin hazır.',
    actions: [
      {
        type: 'add_personal_note',
        label: 'Kişisel not ekle',
        title: 'API hız sınırı kontrolü',
        content: 'Dakikada 60 istek sınırını test et.',
      },
      {
        type: 'add_personal_reminder',
        label: 'Hatırlatma kur',
        title: 'Yedekleme testini çalıştır',
        dueDate: '2026-12-22',
      },
      {
        type: 'draft_to_shared_desk',
        label: 'Ortak masaya bırak',
        title: 'Toplantı Gündemi — API Sürümleme',
        content: 'Yiğit ile birlikte v2 uç noktalarını kararlaştıralım.',
      },
      {
        type: 'invalid_action',
        title: 'Should be ignored',
      },
    ],
  });

  const parsed = parsePersonalAssistantEnvelope(raw);
  assert.equal(parsed.reply, 'Bugünkü önceliklerin hazır.');
  assert.equal(parsed.actions.length, 3);
  assert.equal(parsed.actions[0].type, 'add_personal_note');
  assert.equal(parsed.actions[1].dueDate, '2026-12-22');
  assert.equal(parsed.actions[2].type, 'draft_to_shared_desk');
});

test('shortDeskLabel and migrateLegacyDefaultSettings produce crisp labels and clean upgrades', () => {
  assert.equal(shortDeskLabel('Erkan Erdem'), 'Erkan');
  assert.equal(shortDeskLabel('Yiğit Avcı'), 'Yiğit');

  const seed = createSeedWorkspace();
  const migrated = migrateLegacyDefaultSettings({
    ...seed.settings,
    dev1Name: 'Erkan',
    dev2Name: 'Deniz',
  });
  assert.equal(migrated.dev1Name, 'Erkan Erdem');
  assert.equal(migrated.dev2Name, 'Yiğit Avcı');
  assert.equal(migrated.personalAssistantEnabled, true);
});
