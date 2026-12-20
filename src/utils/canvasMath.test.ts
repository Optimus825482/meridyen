import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampZoom,
  findTopElementAt,
  getArrowAnchor,
  pushHistory,
  redoHistory,
  screenToWorld,
  serializeDiagramToSvg,
  snapToGrid,
  undoHistory,
} from './canvasMath';
import type { CanvasElement } from '../types';

test('snapToGrid rounds to nearest grid increment when enabled', () => {
  assert.equal(snapToGrid(29, true, 20), 20);
  assert.equal(snapToGrid(31, true, 20), 40);
  assert.equal(snapToGrid(31, false, 20), 31);
});

test('screenToWorld accounts for offset and zoom', () => {
  const world = screenToWorld(260, 140, { offsetX: 60, offsetY: 40, zoom: 2 });
  assert.deepEqual(world, { x: 100, y: 50 });
  assert.equal(clampZoom(10), 2.6);
  assert.equal(clampZoom(0.1), 0.35);
});

test('findTopElementAt returns topmost overlapping element', () => {
  const elements: CanvasElement[] = [
    { id: 'a', type: 'rect', x: 0, y: 0, width: 100, height: 100, stroke: '#000', fill: '#fff', strokeWidth: 2 },
    { id: 'b', type: 'rect', x: 50, y: 50, width: 100, height: 100, stroke: '#000', fill: '#fff', strokeWidth: 2 },
  ];
  assert.equal(findTopElementAt(elements, { x: 75, y: 75 })?.id, 'b');
  assert.equal(findTopElementAt(elements, { x: 20, y: 20 })?.id, 'a');
  assert.equal(findTopElementAt(elements, { x: 300, y: 300 }), null);
});

test('getArrowAnchor snaps cleanly to element boundary edge', () => {
  const rect: CanvasElement = {
    id: 'r', type: 'rect', x: 100, y: 100, width: 200, height: 100,
    stroke: '#000', fill: '#fff', strokeWidth: 2,
  };
  const anchor = getArrowAnchor(rect, { x: 500, y: 150 });
  assert.equal(anchor.x, 300);
  assert.equal(anchor.y, 150);
});

test('undo/redo history transitions predictably', () => {
  let h = { past: [] as string[][], present: ['v0'], future: [] as string[][] };
  h = pushHistory(h, ['v1']);
  h = pushHistory(h, ['v2']);
  assert.deepEqual(h.present, ['v2']);
  h = undoHistory(h);
  assert.deepEqual(h.present, ['v1']);
  h = undoHistory(h);
  assert.deepEqual(h.present, ['v0']);
  h = redoHistory(h);
  assert.deepEqual(h.present, ['v1']);
});

test('serializeDiagramToSvg escapes XML characters in node labels', () => {
  const svg = serializeDiagramToSvg('A & B', [
    {
      id: 'n1', type: 'rect', x: 10, y: 10, width: 120, height: 60,
      text: 'API <v1> & Auth', stroke: '#111', fill: '#fff', strokeWidth: 2,
    },
  ]);
  assert.ok(svg.includes('API &lt;v1&gt; &amp; Auth'));
  assert.ok(!svg.includes('<v1>'));
});
