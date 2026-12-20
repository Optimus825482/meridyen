import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProjectProgress,
  computeTimelineBar,
  countProjectsByStatus,
  detectStalledProjects,
  groupMemoriesByLayer,
  reorderStagesList,
  repositionStageDatesPreservingDuration,
  snapDateFromTimelineX,
} from './projectMetrics';
import type { MemoryEntry, ProjectRecord } from '../types';

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 1,
    title: 'Örnek Proje',
    summary: '',
    goal: 'MVP yayını',
    status: 'active',
    priority: 'medium',
    leadDev: 'both',
    category: 'Yazılım',
    targetDate: '2027-01-15',
    stalledReason: '',
    nextCheckpoint: '',
    lastActivityAt: '2026-12-18T12:00:00Z',
    plans: [],
    stages: [],
    ...overrides,
  };
}

test('computeProjectProgress averages stage statuses correctly', () => {
  const project = makeProject({
    stages: [
      {
        id: 1, projectId: 1, planId: null, title: 'A', description: '', phaseOrder: 1,
        status: 'done', assignee: 'dev1', startDate: '2026-12-01', endDate: '2026-12-05',
        acceptanceCriteria: '', nextStep: '',
      },
      {
        id: 2, projectId: 1, planId: null, title: 'B', description: '', phaseOrder: 2,
        status: 'in_progress', assignee: 'dev2', startDate: '2026-12-06', endDate: '2026-12-10',
        acceptanceCriteria: '', nextStep: '',
      },
      {
        id: 3, projectId: 1, planId: null, title: 'C', description: '', phaseOrder: 3,
        status: 'todo', assignee: 'both', startDate: '2026-12-11', endDate: '2026-12-15',
        acceptanceCriteria: '', nextStep: '',
      },
      {
        id: 4, projectId: 1, planId: null, title: 'D', description: '', phaseOrder: 4,
        status: 'blocked', assignee: 'dev1', startDate: '2026-12-16', endDate: '2026-12-20',
        acceptanceCriteria: '', nextStep: '',
      },
    ],
  });
  // (1 + 0.5 + 0 + 0.2) / 4 = 0.425 -> 43%
  assert.equal(computeProjectProgress(project), 43);
});

test('detectStalledProjects flags paused, blocked, and inactive projects while skipping done', () => {
  const projects: ProjectRecord[] = [
    makeProject({ id: 1, title: 'Aktif', status: 'active', lastActivityAt: '2026-12-18T12:00:00Z' }),
    makeProject({ id: 2, title: 'Beklemede', status: 'paused', lastActivityAt: '2026-12-01T12:00:00Z' }),
    makeProject({ id: 3, title: 'Bitti', status: 'done', lastActivityAt: '2026-10-01T12:00:00Z' }),
    makeProject({
      id: 4,
      title: 'Blokajlı',
      status: 'active',
      lastActivityAt: '2026-12-17T12:00:00Z',
      stages: [
        {
          id: 9, projectId: 4, planId: null, title: 'Takılan', description: '', phaseOrder: 1,
          status: 'blocked', assignee: 'dev2', startDate: '2026-12-10', endDate: '2026-12-14',
          acceptanceCriteria: '', nextStep: '',
        },
      ],
    }),
  ];

  const insights = detectStalledProjects(projects, '2026-12-19T12:00:00Z', 7);
  assert.equal(insights.length, 2);
  assert.equal(insights[0].projectId, 2);
  assert.equal(insights[0].severity, 'critical');
  assert.equal(insights[1].projectId, 4);
  assert.equal(insights[1].severity, 'critical');
});

test('countProjectsByStatus aggregates accurately', () => {
  const counts = countProjectsByStatus([
    makeProject({ status: 'idea' }),
    makeProject({ status: 'active' }),
    makeProject({ status: 'active' }),
    makeProject({ status: 'done' }),
  ]);
  assert.equal(counts.idea, 1);
  assert.equal(counts.active, 2);
  assert.equal(counts.done, 1);
  assert.equal(counts.paused, 0);
});

test('computeTimelineBar calculates percentages and clipping flags', () => {
  const layout = computeTimelineBar('2026-12-06', '2026-12-10', '2026-12-01', '2026-12-21');
  assert.equal(layout.leftPct, 25);
  assert.equal(layout.widthPct, 25);
  assert.equal(layout.isClippedStart, false);
  assert.equal(layout.isClippedEnd, false);

  const clipped = computeTimelineBar('2026-11-25', '2026-12-25', '2026-12-01', '2026-12-21');
  assert.equal(clipped.leftPct, 0);
  assert.equal(clipped.widthPct, 100);
  assert.equal(clipped.isClippedStart, true);
  assert.equal(clipped.isClippedEnd, true);
});

test('groupMemoriesByLayer splits entries cleanly into 4 layers', () => {
  const entries: MemoryEntry[] = [
    { id: 1, projectId: null, layer: 'working', title: 'W', content: 'x', pinned: false, createdAt: '', updatedAt: '' },
    { id: 2, projectId: 1, layer: 'decisions', title: 'D', content: 'y', pinned: true, createdAt: '', updatedAt: '' },
    { id: 3, projectId: null, layer: 'developer', title: 'E', content: 'z', pinned: false, createdAt: '', updatedAt: '' },
    { id: 4, projectId: null, layer: 'archive', title: 'A', content: 'w', pinned: false, createdAt: '', updatedAt: '' },
  ];
  const grouped = groupMemoriesByLayer(entries);
  assert.equal(grouped.working.length, 1);
  assert.equal(grouped.decisions.length, 1);
  assert.equal(grouped.developer.length, 1);
  assert.equal(grouped.archive.length, 1);
});

test('reorderStagesList moves stage to target slot and reassigns contiguous phaseOrder', () => {
  const stages = [
    { id: 10, phaseOrder: 1, title: 'Bir' },
    { id: 20, phaseOrder: 2, title: 'İki' },
    { id: 30, phaseOrder: 3, title: 'Üç' },
    { id: 40, phaseOrder: 4, title: 'Dört' },
  ];
  const movedDown = reorderStagesList(stages, 10, 30);
  assert.deepEqual(
    movedDown.map((s) => [s.id, s.phaseOrder]),
    [
      [20, 1],
      [30, 2],
      [10, 3],
      [40, 4],
    ]
  );

  const movedUp = reorderStagesList(stages, 40, 20);
  assert.deepEqual(
    movedUp.map((s) => [s.id, s.phaseOrder]),
    [
      [10, 1],
      [40, 2],
      [20, 3],
      [30, 4],
    ]
  );

  assert.equal(reorderStagesList(stages, 20, 20), stages);
  assert.equal(reorderStagesList(stages, 999, 20), stages);
});

test('snapDateFromTimelineX clamps pointer position inside timeline window', () => {
  assert.equal(snapDateFromTimelineX(0, 560, '2026-12-01', 56), '2026-12-01');
  assert.equal(snapDateFromTimelineX(280, 560, '2026-12-01', 56), '2026-12-29');
  assert.equal(snapDateFromTimelineX(-100, 560, '2026-12-01', 56), '2026-12-01');
  assert.equal(snapDateFromTimelineX(900, 560, '2026-12-01', 56), '2027-01-26');
});

test('repositionStageDatesPreservingDuration keeps original span when moved', () => {
  const moved = repositionStageDatesPreservingDuration('2026-12-05', '2026-12-10', '2026-12-20');
  assert.deepEqual(moved, { startDate: '2026-12-20', endDate: '2026-12-25' });

  const singleDay = repositionStageDatesPreservingDuration('2026-12-05', '2026-12-05', '2026-12-12');
  assert.deepEqual(singleDay, { startDate: '2026-12-12', endDate: '2026-12-12' });
});

