import type { CanvasElement, CanvasPoint, CanvasViewState } from '../types.ts';

export const GRID_SIZE = 20;

export function snapToGrid(value: number, enabled: boolean, gridSize = GRID_SIZE): number {
  if (!enabled) return value;
  return Math.round(value / gridSize) * gridSize;
}

export function screenToWorld(
  screenX: number,
  screenY: number,
  view: Pick<CanvasViewState, 'offsetX' | 'offsetY' | 'zoom'>
): CanvasPoint {
  const safeZoom = view.zoom > 0 ? view.zoom : 1;
  return {
    x: (screenX - view.offsetX) / safeZoom,
    y: (screenY - view.offsetY) / safeZoom,
  };
}

export function clampZoom(zoom: number): number {
  return Math.min(2.6, Math.max(0.35, Number(zoom.toFixed(2))));
}

export function getElementBounds(el: CanvasElement): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  if (el.type === 'arrow') {
    const endX = el.endX ?? el.x + el.width;
    const endY = el.endY ?? el.y + el.height;
    return {
      minX: Math.min(el.x, endX) - 10,
      minY: Math.min(el.y, endY) - 10,
      maxX: Math.max(el.x, endX) + 10,
      maxY: Math.max(el.y, endY) + 10,
    };
  }
  if (el.type === 'freedraw' && el.points && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX: minX - 8, minY: minY - 8, maxX: maxX + 8, maxY: maxY + 8 };
  }
  const minX = Math.min(el.x, el.x + el.width);
  const maxX = Math.max(el.x, el.x + el.width);
  const minY = Math.min(el.y, el.y + el.height);
  const maxY = Math.max(el.y, el.y + el.height);
  return { minX, minY, maxX, maxY };
}

export function hitTestElement(el: CanvasElement, point: CanvasPoint): boolean {
  const b = getElementBounds(el);
  return point.x >= b.minX && point.x <= b.maxX && point.y >= b.minY && point.y <= b.maxY;
}

export function findTopElementAt(elements: CanvasElement[], point: CanvasPoint): CanvasElement | null {
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    if (hitTestElement(elements[i], point)) {
      return elements[i];
    }
  }
  return null;
}

export function getElementCenter(el: CanvasElement): CanvasPoint {
  return {
    x: el.x + el.width / 2,
    y: el.y + el.height / 2,
  };
}

export function getArrowAnchor(
  from: CanvasElement,
  target: CanvasPoint
): CanvasPoint {
  const center = getElementCenter(from);
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const halfW = Math.max(1, Math.abs(from.width) / 2);
  const halfH = Math.max(1, Math.abs(from.height) / 2);
  if (Math.abs(dx) === 0 && Math.abs(dy) === 0) return center;
  const scale = Math.min(
    dx === 0 ? Infinity : halfW / Math.abs(dx),
    dy === 0 ? Infinity : halfH / Math.abs(dy)
  );
  return {
    x: center.x + dx * scale,
    y: center.y + dy * scale,
  };
}

export function buildFreedrawPath(points: CanvasPoint[]): string {
  if (!points.length) return '';
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y} L ${points[0].x + 0.5} ${points[0].y + 0.5}`;
  }
  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    path += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  path += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return path;
}

export function serializeDiagramToSvg(
  title: string,
  elements: CanvasElement[]
): string {
  if (!elements.length) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400"><rect width="800" height="400" fill="#F8FAFC"/><text x="40" y="60" font-family="sans-serif" font-size="20" fill="#334155">${escapeXml(title)}</text></svg>`;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  const pad = 48;
  const vx = Math.floor(minX - pad);
  const vy = Math.floor(minY - pad);
  const vw = Math.max(300, Math.ceil(maxX - minX + pad * 2));
  const vh = Math.max(200, Math.ceil(maxY - minY + pad * 2));

  const body = elements
    .map((el) => {
      if (el.type === 'rect' || el.type === 'sticky') {
        const lines = (el.text ?? '').split('\n');
        const textSvg = lines
          .map(
            (line, i) =>
              `<text x="${el.x + el.width / 2}" y="${el.y + el.height / 2 + (i - (lines.length - 1) / 2) * 18 + 5}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#0F172A">${escapeXml(line)}</text>`
          )
          .join('');
        return `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${el.type === 'sticky' ? 4 : 10}" fill="${el.fill}" stroke="${el.stroke}" stroke-width="${el.strokeWidth}"/>${textSvg}`;
      }
      if (el.type === 'ellipse') {
        const cx = el.x + el.width / 2;
        const cy = el.y + el.height / 2;
        const lines = (el.text ?? '').split('\n');
        const textSvg = lines
          .map(
            (line, i) =>
              `<text x="${cx}" y="${cy + (i - (lines.length - 1) / 2) * 18 + 5}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#0F172A">${escapeXml(line)}</text>`
          )
          .join('');
        return `<ellipse cx="${cx}" cy="${cy}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${el.fill}" stroke="${el.stroke}" stroke-width="${el.strokeWidth}"/>${textSvg}`;
      }
      if (el.type === 'diamond') {
        const cx = el.x + el.width / 2;
        const cy = el.y + el.height / 2;
        const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
        const lines = (el.text ?? '').split('\n');
        const textSvg = lines
          .map(
            (line, i) =>
              `<text x="${cx}" y="${cy + (i - (lines.length - 1) / 2) * 16 + 5}" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#0F172A">${escapeXml(line)}</text>`
          )
          .join('');
        return `<polygon points="${pts}" fill="${el.fill}" stroke="${el.stroke}" stroke-width="${el.strokeWidth}"/>${textSvg}`;
      }
      if (el.type === 'arrow') {
        const ex = el.endX ?? el.x + el.width;
        const ey = el.endY ?? el.y + el.height;
        const label = el.text
          ? `<text x="${(el.x + ex) / 2}" y="${(el.y + ey) / 2 - 8}" text-anchor="middle" font-family="sans-serif" font-size="12" fill="${el.stroke}">${escapeXml(el.text)}</text>`
          : '';
        return `<line x1="${el.x}" y1="${el.y}" x2="${ex}" y2="${ey}" stroke="${el.stroke}" stroke-width="${el.strokeWidth}" marker-end="url(#arrowHead)"/>${label}`;
      }
      if (el.type === 'freedraw' && el.points) {
        return `<path d="${buildFreedrawPath(el.points)}" fill="none" stroke="${el.stroke}" stroke-width="${el.strokeWidth}" stroke-linecap="round"/>`;
      }
      return `<text x="${el.x}" y="${el.y + 18}" font-family="sans-serif" font-size="16" font-weight="600" fill="${el.stroke}">${escapeXml(el.text ?? '')}</text>`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">
  <defs>
    <marker id="arrowHead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#334155"/>
    </marker>
  </defs>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#F8FAFC"/>
  ${body}
</svg>`;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export function pushHistory<T>(history: HistoryState<T>, next: T, maxDepth = 40): HistoryState<T> {
  const past = [...history.past, history.present];
  if (past.length > maxDepth) past.shift();
  return { past, present: next, future: [] };
}

export function undoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (!history.past.length) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistory<T>(history: HistoryState<T>): HistoryState<T> {
  if (!history.future.length) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

export function buildPlanBFlowTemplate(projectTitle?: string): CanvasElement[] {
  const prefix = projectTitle ? `${projectTitle.slice(0, 22)}\n` : '';
  const suffix = Date.now().toString(36);
  const ideaId = `tpl-idea-${suffix}`;
  const decisionId = `tpl-dec-${suffix}`;
  const planAId = `tpl-a-${suffix}`;
  const planBId = `tpl-b-${suffix}`;
  const doneId = `tpl-done-${suffix}`;

  return [
    {
      id: ideaId,
      type: 'rect',
      x: 40,
      y: 120,
      width: 170,
      height: 76,
      text: `${prefix}Fikir & Net Hedef`,
      stroke: '#0F62FE',
      fill: '#EFF6FF',
      strokeWidth: 2,
    },
    {
      id: decisionId,
      type: 'diamond',
      x: 270,
      y: 104,
      width: 156,
      height: 108,
      text: 'Kapsam / Süre\nUygun mu?',
      stroke: '#B45309',
      fill: '#FEF3C7',
      strokeWidth: 2,
    },
    {
      id: planAId,
      type: 'rect',
      x: 490,
      y: 40,
      width: 180,
      height: 72,
      text: 'Ana Plan (Plan A)\nMVP Geliştirme',
      stroke: '#0F62FE',
      fill: '#EFF6FF',
      strokeWidth: 2,
    },
    {
      id: planBId,
      type: 'sticky',
      x: 490,
      y: 196,
      width: 180,
      height: 92,
      text: 'Plan B:\nHızlı prototip veya\nhazır servis kullan.',
      stroke: '#CA8A04',
      fill: '#FEF9C3',
      strokeWidth: 2,
    },
    {
      id: doneId,
      type: 'ellipse',
      x: 740,
      y: 118,
      width: 160,
      height: 76,
      text: 'Yayın & Geri\nBildirim',
      stroke: '#15803D',
      fill: '#DCFCE7',
      strokeWidth: 2,
    },
    {
      id: `tpl-e1-${suffix}`,
      type: 'arrow',
      x: 210,
      y: 158,
      width: 60,
      height: 0,
      endX: 270,
      endY: 158,
      fromId: ideaId,
      toId: decisionId,
      stroke: '#1E3A5F',
      fill: 'none',
      strokeWidth: 2,
    },
    {
      id: `tpl-e2-${suffix}`,
      type: 'arrow',
      x: 426,
      y: 140,
      width: 64,
      height: -64,
      endX: 490,
      endY: 76,
      fromId: decisionId,
      toId: planAId,
      text: 'Evet',
      stroke: '#15803D',
      fill: 'none',
      strokeWidth: 2,
    },
    {
      id: `tpl-e3-${suffix}`,
      type: 'arrow',
      x: 426,
      y: 176,
      width: 64,
      height: 66,
      endX: 490,
      endY: 242,
      fromId: decisionId,
      toId: planBId,
      text: 'Blokaj',
      stroke: '#B91C1C',
      fill: 'none',
      strokeWidth: 2,
    },
    {
      id: `tpl-e4-${suffix}`,
      type: 'arrow',
      x: 670,
      y: 76,
      width: 70,
      height: 62,
      endX: 740,
      endY: 138,
      fromId: planAId,
      toId: doneId,
      stroke: '#1E3A5F',
      fill: 'none',
      strokeWidth: 2,
    },
    {
      id: `tpl-e5-${suffix}`,
      type: 'arrow',
      x: 670,
      y: 242,
      width: 70,
      height: -68,
      endX: 740,
      endY: 174,
      fromId: planBId,
      toId: doneId,
      stroke: '#B45309',
      fill: 'none',
      strokeWidth: 2,
    },
  ];
}
