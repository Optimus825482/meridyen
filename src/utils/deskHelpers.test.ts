import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addChecklistItem,
  buildRescuePlanDraft,
  computeChecklistProgress,
  computeDeskSummary,
  deleteChecklistItem,
  formatProjectMarkdown,
  toggleChecklistItem,
} from './deskHelpers';
import type { DiagramRecord, NoteRecord, ProjectRecord, WorkspaceSettings } from '../types';

const settings: WorkspaceSettings = {
  dev1Name: 'Erkan Erdem',
  dev1Role: 'Backend',
  dev2Name: 'Yiğit Avcı',
  dev2Role: 'Arayüz',
  activeModelId: 'gemini-helium',
  activeVoice: 'Kore',
  assistantPersona: '',
  autoSaveMemory: true,
  theme: 'light',
};

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 1,
    title: 'Test Projesi',
    summary: 'Kısa özet',
    goal: 'MVP çıkışı',
    status: 'paused',
    priority: 'high',
    leadDev: 'dev1',
    category: 'Araç',
    targetDate: '2027-01-10',
    stalledReason: 'Kapsam büyüdü',
    nextCheckpoint: 'Plan B dene',
    lastActivityAt: '2026-12-01T12:00:00Z',
    plans: [{ id: 10, projectId: 1, name: 'Ana Plan', kind: 'primary', rationale: 'Hızlı', tradeoffs: 'Sınırlı', status: 'active' }],
    stages: [
      {
        id: 100,
        projectId: 1,
        planId: 10,
        title: 'Şema',
        description: 'Tablolar',
        phaseOrder: 1,
        status: 'in_progress',
        assignee: 'dev1',
        startDate: '2026-12-01',
        endDate: '2026-12-05',
        acceptanceCriteria: 'Migration yeşil',
        nextStep: '',
        checklist: [
          { id: 'c1', text: 'Tablo taslağı', done: true },
          { id: 'c2', text: 'İndeks testi', done: false },
        ],
      },
    ],
    ...overrides,
  };
}

test('checklist helpers add, toggle, delete, and calculate progress', () => {
  const start = addChecklistItem([], 'İlk görev', 'a1');
  const two = addChecklistItem(start, 'İkinci görev', 'a2');
  assert.equal(two.length, 2);
  const toggled = toggleChecklistItem(two, 'a1');
  assert.deepEqual(computeChecklistProgress(toggled), { done: 1, total: 2, pct: 50 });
  const removed = deleteChecklistItem(toggled, 'a2');
  assert.deepEqual(computeChecklistProgress(removed), { done: 1, total: 1, pct: 100 });
});

test('computeDeskSummary separates loose shared desk scraps from personal notes', () => {
  const notes: NoteRecord[] = [
    { id: 1, projectId: null, stageId: null, authorDev: 'dev1', scope: 'shared', title: 'Masa notu', content: 'fikir', pinned: false, createdAt: '2026-12-18', updatedAt: '2026-12-18' },
    { id: 2, projectId: null, stageId: null, authorDev: 'dev1', scope: 'personal', title: 'Özel', content: 'gizli', pinned: false, createdAt: '2026-12-18', updatedAt: '2026-12-18' },
    { id: 3, projectId: 1, stageId: null, authorDev: 'dev2', scope: 'project', title: 'Bağlı', content: 'ok', pinned: false, createdAt: '2026-12-18', updatedAt: '2026-12-18' },
  ];
  const diagrams: DiagramRecord[] = [
    { id: 1, projectId: null, title: 'Taslak Akış', description: '', elements: [], viewState: { offsetX: 0, offsetY: 0, zoom: 1, gridSnap: true, handDrawn: false }, updatedAt: '2026-12-17' },
    { id: 2, projectId: 1, title: 'Proje Akışı', description: '', elements: [], viewState: { offsetX: 0, offsetY: 0, zoom: 1, gridSnap: true, handDrawn: false }, updatedAt: '2026-12-17' },
  ];
  const projects: ProjectRecord[] = [
    makeProject({ id: 1, status: 'paused' }),
    makeProject({ id: 2, status: 'idea', stalledReason: '', lastActivityAt: '2026-12-18T12:00:00Z' }),
  ];

  const desk = computeDeskSummary(notes, diagrams, projects, '2026-12-19T12:00:00Z');
  assert.equal(desk.looseNotes.length, 1);
  assert.equal(desk.looseNotes[0].title, 'Masa notu');
  assert.equal(desk.looseDiagrams.length, 1);
  assert.equal(desk.stalledProjects.length, 1);
  assert.equal(desk.ideaProjects.length, 1);
  assert.equal(desk.totalWaiting, 4);
});

test('buildRescuePlanDraft produces 3 chronological stages and Plan B metadata', () => {
  const draft = buildRescuePlanDraft(makeProject(), '2026-12-19');
  assert.ok(draft.planName.includes('Plan B'));
  assert.equal(draft.stages.length, 3);
  assert.ok(draft.stages[0].startDate <= draft.stages[1].startDate);
  assert.ok(draft.stages[1].startDate <= draft.stages[2].startDate);
});

test('formatProjectMarkdown exports goal, plans, checklist items, and notes', () => {
  const notes: NoteRecord[] = [
    { id: 1, projectId: 1, stageId: null, authorDev: 'dev1', scope: 'project', title: 'Önemli Karar', content: 'Hafif mimari seçildi.', pinned: true, createdAt: '2026-12-18', updatedAt: '2026-12-18' },
  ];
  const md = formatProjectMarkdown(makeProject(), notes, settings);
  assert.ok(md.includes('# Test Projesi'));
  assert.ok(md.includes('MVP çıkışı'));
  assert.ok(md.includes('[x] Tablo taslağı'));
  assert.ok(md.includes('[ ] İndeks testi'));
  assert.ok(md.includes('Önemli Karar'));
});
