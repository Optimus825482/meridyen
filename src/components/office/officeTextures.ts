import * as THREE from 'three';
import { STATUS_LABELS, type ProjectRecord, type ReminderRecord } from '../../types';
import { buildTodoBoardItems } from '../../utils/officeSceneData';
import { computeProjectProgress, computeTimelineBar, addDaysIso } from '../../utils/projectMetrics';

function configureColorTexture(canvas: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createWoodFloorTexture(dark: boolean, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = dark ? '#312b27' : '#b8946e';
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  const plankW = 256;
  const palettes = dark
    ? ['#342d28', '#2e2823', '#39312b', '#2b2521']
    : ['#be9a73', '#b38e67', '#c7a47d', '#aa845c'];

  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * 128;
    for (let col = -1; col < 3; col++) {
      const x = col * plankW + offset;
      const y = row * plankH;
      const fill = palettes[(row * 3 + col + 8) % palettes.length];
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, plankW, plankH);

      // Subtle wood grain strokes
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.03)' : 'rgba(110,72,38,0.09)';
      ctx.lineWidth = 1.5;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        const gy = y + 8 + g * 9;
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + 80, gy + ((row + g) % 2 === 0 ? 3 : -3), x + 170, gy - 2, x + plankW, gy + 1);
        ctx.stroke();
      }

      // Plank seams
      ctx.strokeStyle = dark ? 'rgba(15,12,10,0.45)' : 'rgba(120,84,48,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, plankW, plankH);
    }
  }

  const tex = configureColorTexture(canvas, maxAniso);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.5);
  return tex;
}

export function createRugTexture(dark: boolean, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = dark ? '#2a3048' : '#dfd2bc';
  ctx.fillRect(0, 0, 512, 384);

  // Subtle woven noise lines
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.03)' : 'rgba(35,40,64,0.05)';
  for (let y = 0; y < 384; y += 6) {
    ctx.fillRect(0, y, 512, 2);
  }

  // Border frame
  ctx.strokeStyle = dark ? '#c47b59' : '#9a5438';
  ctx.lineWidth = 10;
  ctx.strokeRect(22, 22, 468, 340);

  ctx.strokeStyle = dark ? '#4d587f' : '#232840';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(40, 40, 432, 304);

  // Geometric center motif
  ctx.strokeStyle = dark ? 'rgba(228,166,114,0.28)' : 'rgba(154,84,56,0.22)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(256, 78);
  ctx.lineTo(396, 192);
  ctx.lineTo(256, 306);
  ctx.lineTo(116, 192);
  ctx.closePath();
  ctx.stroke();

  return configureColorTexture(canvas, maxAniso);
}

export function createWindowSkyTexture(dark: boolean, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 384);
  if (dark) {
    grad.addColorStop(0, '#0f162c');
    grad.addColorStop(0.65, '#1d2b4e');
    grad.addColorStop(1, '#363b5e');
  } else {
    grad.addColorStop(0, '#9cc4e8');
    grad.addColorStop(0.65, '#cfe3f5');
    grad.addColorStop(1, '#f7e9d3');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 384);

  if (dark) {
    // Stars
    ctx.fillStyle = 'rgba(255,244,214,0.85)';
    const stars = [
      [60, 48], [130, 82], [210, 36], [290, 96], [370, 54], [440, 88],
      [90, 140], [175, 118], [320, 40], [415, 140], [250, 72], [470, 42],
    ];
    for (const [sx, sy] of stars) {
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Crescent moon
    ctx.fillStyle = '#fae6b1';
    ctx.beginPath();
    ctx.arc(380, 90, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#141f3a';
    ctx.beginPath();
    ctx.arc(390, 82, 24, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Soft sun glow & stylized clouds
    ctx.fillStyle = 'rgba(255,246,214,0.9)';
    ctx.beginPath();
    ctx.arc(385, 86, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,253,249,0.82)';
    const clouds = [
      [110, 110, 74, 24],
      [270, 148, 86, 26],
      [175, 210, 62, 18],
    ];
    for (const [cx, cy, cw, ch] of clouds) {
      ctx.fillRect(cx - cw / 2, cy - ch / 2, cw, ch);
      ctx.fillRect(cx - cw / 3, cy - ch, cw * 0.65, ch);
    }
  }

  // Rolling horizon hills
  ctx.fillStyle = dark ? '#182138' : '#8fb391';
  ctx.beginPath();
  ctx.moveTo(0, 384);
  ctx.lineTo(0, 315);
  ctx.quadraticCurveTo(140, 270, 290, 310);
  ctx.quadraticCurveTo(420, 340, 512, 295);
  ctx.lineTo(512, 384);
  ctx.closePath();
  ctx.fill();

  return configureColorTexture(canvas, maxAniso);
}

export function createMonitorTexture(kind: 'code' | 'design', dark: boolean, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  if (kind === 'code') {
    ctx.fillStyle = '#181e30';
    ctx.fillRect(0, 0, 512, 320);
    // Sidebar
    ctx.fillStyle = '#121625';
    ctx.fillRect(0, 0, 96, 320);
    ctx.fillStyle = '#333d5c';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(16, 28 + i * 26, 62 - (i % 2) * 14, 10);
    }
    // Code lines
    const colors = ['#e4a672', '#7aa2f7', '#9ece6a', '#eef0f7', '#bb9af7'];
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = colors[i % colors.length];
      const indent = (i % 4 === 1 || i % 4 === 2) ? 142 : 120;
      ctx.fillRect(indent, 28 + i * 22, 80 + ((i * 53) % 190), 9);
    }
  } else {
    ctx.fillStyle = dark ? '#1f253c' : '#faf6ee';
    ctx.fillRect(0, 0, 512, 320);
    // Top bar
    ctx.fillStyle = '#232840';
    ctx.fillRect(0, 0, 512, 36);
    // Wireframe cards
    ctx.fillStyle = '#e4a672';
    ctx.fillRect(28, 60, 190, 110);
    ctx.fillStyle = dark ? '#313a5e' : '#e6dbc7';
    ctx.fillRect(236, 60, 248, 52);
    ctx.fillRect(236, 124, 248, 46);
    // Color swatches
    const swatches = ['#9a5438', '#e4a672', '#5f8d68', '#232840'];
    swatches.forEach((c, idx) => {
      ctx.fillStyle = c;
      ctx.fillRect(28 + idx * 54, 198, 44, 44);
    });
    ctx.fillStyle = dark ? '#3c4770' : '#d8cab2';
    ctx.fillRect(262, 198, 222, 92);
  }

  return configureColorTexture(canvas, maxAniso);
}

export function drawProjectsBoardCanvas(
  canvas: HTMLCanvasElement,
  projects: ProjectRecord[],
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  // Cork / warm linen board background
  ctx.fillStyle = dark ? '#2a241e' : '#dfd0b8';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#232840';
  ctx.fillRect(0, 0, w, 68);
  ctx.fillStyle = '#faf6ee';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('PROJE TAHTASI', 28, 44);
  ctx.fillStyle = '#e4a672';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(`${projects.length} proje`, w - 125, 42);

  // Project pinned cards (max 6 visible cleanly)
  const visible = projects.slice(0, 6);
  const cols = 2;
  const padX = 24;
  const padY = 88;
  const gap = 18;
  const cardW = (w - padX * 2 - gap) / cols;
  const cardH = 104;

  visible.forEach((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cardW + gap);
    const y = padY + row * (cardH + gap);
    const pct = computeProjectProgress(p);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x + 4, y + 5, cardW, cardH);

    // Card surface
    ctx.fillStyle = dark ? '#342d26' : '#fffdf9';
    ctx.fillRect(x, y, cardW, cardH);
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(35,40,64,0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cardW, cardH);

    // Pin dot
    ctx.fillStyle = p.status === 'paused' ? '#b83227' : '#9a5438';
    ctx.beginPath();
    ctx.arc(x + cardW / 2, y + 11, 5, 0, Math.PI * 2);
    ctx.fill();

    // Title
    ctx.fillStyle = dark ? '#eef0f7' : '#232840';
    ctx.font = 'bold 17px sans-serif';
    const label = p.title.length > 22 ? `${p.title.slice(0, 21)}…` : p.title;
    ctx.fillText(label, x + 14, y + 40);

    // Status line
    ctx.fillStyle = dark ? '#c4b8a6' : '#5b6075';
    ctx.font = '14px sans-serif';
    ctx.fillText(`${STATUS_LABELS[p.status]} · %${pct}`, x + 14, y + 64);

    // Progress bar
    ctx.fillStyle = dark ? '#4b433b' : '#e6dbc7';
    ctx.fillRect(x + 14, y + 78, cardW - 28, 10);
    ctx.fillStyle = p.status === 'paused' ? '#b86f50' : '#5f8d68';
    ctx.fillRect(x + 14, y + 78, ((cardW - 28) * pct) / 100, 10);
  });

  if (visible.length === 0) {
    ctx.fillStyle = dark ? '#c4b8a6' : '#5b6075';
    ctx.font = '20px sans-serif';
    ctx.fillText('Henüz proje eklenmedi.', 36, 150);
  }
}

export function drawTimelineBoardCanvas(
  canvas: HTMLCanvasElement,
  projects: ProjectRecord[],
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = dark ? '#1f253c' : '#fffdf9';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#232840';
  ctx.fillRect(0, 0, w, 68);
  ctx.fillStyle = '#faf6ee';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('ZAMAN ÇİZELGESİ', 28, 44);
  ctx.fillStyle = '#e4a672';
  ctx.font = '18px monospace';
  ctx.fillText('Bugün: 19 Ara', w - 168, 42);

  const windowStart = addDaysIso('2026-12-19', -10);
  const windowEnd = addDaysIso(windowStart, 42);

  // Vertical grid lines
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(35,40,64,0.1)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 6; i++) {
    const gx = 32 + (i / 6) * (w - 64);
    ctx.beginPath();
    ctx.moveTo(gx, 86);
    ctx.lineTo(gx, h - 24);
    ctx.stroke();
  }

  // Today line
  const todayX = 32 + (10 / 42) * (w - 64);
  ctx.strokeStyle = '#9a5438';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(todayX, 78);
  ctx.lineTo(todayX, h - 20);
  ctx.stroke();

  const stages = projects.flatMap((p) => p.stages.map((s) => ({ project: p, stage: s }))).slice(0, 7);
  const rowH = 44;

  stages.forEach((entry, idx) => {
    const y = 102 + idx * rowH;
    const bar = computeTimelineBar(entry.stage.startDate, entry.stage.endDate, windowStart, windowEnd);
    const trackX = 32;
    const trackW = w - 64;

    ctx.fillStyle = dark ? 'rgba(255,255,255,0.04)' : 'rgba(242,235,222,0.7)';
    ctx.fillRect(trackX, y, trackW, 30);

    const bx = trackX + (bar.leftPct / 100) * trackW;
    const bw = Math.max(28, (bar.widthPct / 100) * trackW);
    const color =
      entry.stage.status === 'done'
        ? '#5f8d68'
        : entry.stage.status === 'blocked'
          ? '#c0392b'
          : entry.stage.status === 'in_progress'
            ? '#232840'
            : '#e4a672';

    ctx.fillStyle = color;
    ctx.fillRect(bx, y + 3, Math.min(bw, trackW - (bx - trackX)), 24);

    ctx.fillStyle = entry.stage.status === 'todo' ? '#232840' : '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    const label = entry.stage.title.length > 18 ? `${entry.stage.title.slice(0, 17)}…` : entry.stage.title;
    ctx.fillText(label, bx + 8, y + 20);
  });
}

export function drawTodoBoardCanvas(
  canvas: HTMLCanvasElement,
  projects: ProjectRecord[],
  reminders: ReminderRecord[],
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const grouped = buildTodoBoardItems(projects, reminders, 'all');

  ctx.fillStyle = dark ? '#1f253c' : '#fffdf9';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#9a5438';
  ctx.fillRect(0, 0, w, 68);
  ctx.fillStyle = '#faf6ee';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('TO-DO TAHTASI', 28, 44);
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`${grouped.totalOpen} açık`, w - 110, 42);

  const cols: Array<{ title: string; items: typeof grouped.todo; noteColor: string }> = [
    { title: 'YAPILACAK', items: grouped.todo.slice(0, 4), noteColor: '#f6df9d' },
    { title: 'SÜRÜYOR', items: grouped.in_progress.slice(0, 4), noteColor: '#cce0f5' },
    { title: 'BİTTİ', items: grouped.done.slice(0, 4), noteColor: '#cfe6d5' },
  ];

  const colW = (w - 64) / 3;
  cols.forEach((col, ci) => {
    const cx = 24 + ci * (colW + 8);
    ctx.fillStyle = dark ? '#c4b8a6' : '#5b6075';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(col.title, cx + 8, 102);

    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.1)' : 'rgba(35,40,64,0.1)';
    ctx.beginPath();
    ctx.moveTo(cx + 4, 112);
    ctx.lineTo(cx + colW - 8, 112);
    ctx.stroke();

    col.items.forEach((item, ii) => {
      const sy = 128 + ii * 72;
      ctx.fillStyle = 'rgba(0,0,0,0.1)';
      ctx.fillRect(cx + 7, sy + 4, colW - 18, 58);

      ctx.fillStyle = col.noteColor;
      ctx.fillRect(cx + 4, sy, colW - 18, 58);
      ctx.strokeStyle = 'rgba(35,40,64,0.18)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx + 4, sy, colW - 18, 58);

      ctx.fillStyle = '#232840';
      ctx.font = 'bold 13px sans-serif';
      const txt = item.title.length > 15 ? `${item.title.slice(0, 14)}…` : item.title;
      ctx.fillText(txt, cx + 12, sy + 26);

      ctx.fillStyle = '#5b6075';
      ctx.font = '11px sans-serif';
      ctx.fillText(item.kind === 'reminder' ? 'Hatırlatma' : 'Aşama', cx + 12, sy + 46);
    });
  });
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(20, 18, 16, 0.35)');
  grad.addColorStop(0.6, 'rgba(20, 18, 16, 0.12)');
  grad.addColorStop(1, 'rgba(20, 18, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createDustMoteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
  grad.addColorStop(0.45, 'rgba(255, 232, 175, 0.35)');
  grad.addColorStop(1, 'rgba(255, 232, 175, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
