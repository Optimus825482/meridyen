import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTodoBoardItems,
  computeOfficeHotspotStats,
  computeOfficeLightingPreset,
  OFFICE_CAMERA_PRESETS,
} from './officeSceneData.ts';
import { createSeedWorkspace } from '../data/seedData.ts';

test('OFFICE_CAMERA_PRESETS contains overview and all 6 interactive studio zones', () => {
  const keys = [
    'overview',
    'shared_desk',
    'dev1_desk',
    'dev2_desk',
    'projects_board',
    'timeline_board',
    'todo_board',
  ] as const;

  for (const key of keys) {
    const preset = OFFICE_CAMERA_PRESETS[key];
    assert.ok(preset, `Missing preset ${key}`);
    assert.equal(preset.position.length, 3);
    assert.equal(preset.target.length, 3);
  }
});

test('computeOfficeHotspotStats reflects real loose desk notes, personal notes, and open tasks', () => {
  const ws = createSeedWorkspace();
  const stats = computeOfficeHotspotStats(
    ws.projects,
    ws.notes,
    ws.diagrams,
    ws.reminders,
    ws.settings.dev1Name,
    ws.settings.dev2Name,
    '2026-12-19T12:00:00Z'
  );

  // Seed has 3 unlinked shared notes/docs and 1 unlinked draft diagram
  assert.equal(stats.shared_desk.count, 4);
  assert.equal(stats.projects_board.count, ws.projects.length);
  assert.ok(stats.dev1_desk.title.includes(ws.settings.dev1Name));
  assert.ok(stats.dev2_desk.title.includes(ws.settings.dev2Name));
  assert.ok(stats.todo_board.count >= 4);
  assert.ok(stats.timeline_board.count >= 1);
});

test('buildTodoBoardItems groups stages and reminders and respects assignee filtering', () => {
  const ws = createSeedWorkspace();
  const all = buildTodoBoardItems(ws.projects, ws.reminders, 'all');
  const dev1 = buildTodoBoardItems(ws.projects, ws.reminders, 'dev1');

  assert.ok(all.todo.length > 0);
  assert.ok(all.done.length > 0);
  assert.equal(all.totalOpen, all.todo.length + all.in_progress.length);

  for (const item of [...dev1.todo, ...dev1.in_progress, ...dev1.done]) {
    assert.ok(item.assignee === 'dev1' || item.assignee === 'both');
  }
  assert.ok(dev1.totalOpen <= all.totalOpen);
});

test('computeOfficeLightingPreset distinguishes warm daylight and cozy night studio moods', () => {
  const day = computeOfficeLightingPreset('light');
  const night = computeOfficeLightingPreset('dark');

  assert.notEqual(day.background, night.background);
  assert.ok(day.keyIntensity > night.keyIntensity);
  assert.ok(night.lampIntensity > day.lampIntensity);
});
