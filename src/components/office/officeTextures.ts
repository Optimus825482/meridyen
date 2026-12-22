import * as THREE from 'three';
import { STATUS_LABELS, type DevKey, type ProjectRecord, type ReminderRecord } from '../../types';
import { buildTodoBoardItems } from '../../utils/officeSceneData';
import { computeProjectProgress, computeTimelineBar, addDaysIso } from '../../utils/projectMetrics';
import {
  getZonedClockParts,
  resolveDayPhase,
  type DayPhase,
  type StudioCityWeather,
  type StudioWeatherSnapshot,
  type WeatherCategory,
} from '../../utils/officeWeather';

const BOARD_SANS =
  "'Inter', 'Segoe UI', system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
const BOARD_MONO =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function configureColorTexture(canvas: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const clean = text.trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let end = clean.length;
  while (end > 1 && ctx.measureText(`${clean.slice(0, end)}…`).width > maxWidth) {
    end -= 1;
  }
  return `${clean.slice(0, end).trimEnd()}…`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (!current) {
      lines.push(truncateCanvasText(ctx, word, maxWidth));
      if (lines.length >= maxLines) return lines;
    } else {
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i)].join(' ');
        lines.push(truncateCanvasText(ctx, rest, maxWidth));
        return lines;
      }
      lines.push(current);
      current = word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateCanvasText(ctx, current, maxWidth));
  }
  return lines;
}

const TR_MONTHS_SHORT = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

function formatShortTrDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || !day) return '';
  return `${day} ${TR_MONTHS_SHORT[monthIdx]}`;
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

export function createWindowSkyTexture(
  dayPhase: DayPhase,
  weatherCategory: WeatherCategory,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const w = 512;
  const h = 384;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);

  const isNight = dayPhase === 'night';
  const isOvercast =
    weatherCategory === 'cloudy' ||
    weatherCategory === 'rain' ||
    weatherCategory === 'storm' ||
    weatherCategory === 'fog' ||
    weatherCategory === 'snow';

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (isNight) {
    if (isOvercast) {
      grad.addColorStop(0, '#0c111e');
      grad.addColorStop(0.6, '#182133');
      grad.addColorStop(1, '#263042');
    } else {
      grad.addColorStop(0, '#091024');
      grad.addColorStop(0.6, '#152345');
      grad.addColorStop(1, '#2a3459');
    }
  } else if (dayPhase === 'dawn') {
    if (isOvercast) {
      grad.addColorStop(0, '#465269');
      grad.addColorStop(0.6, '#7b788a');
      grad.addColorStop(1, '#c9a693');
    } else {
      grad.addColorStop(0, '#3e5c94');
      grad.addColorStop(0.55, '#c48696');
      grad.addColorStop(1, '#f7cca1');
    }
  } else if (dayPhase === 'dusk') {
    if (isOvercast) {
      grad.addColorStop(0, '#30394f');
      grad.addColorStop(0.58, '#5f5b70');
      grad.addColorStop(1, '#b87d68');
    } else {
      grad.addColorStop(0, '#273a6b');
      grad.addColorStop(0.52, '#b05e6f');
      grad.addColorStop(1, '#f2a265');
    }
  } else {
    // Daytime
    if (weatherCategory === 'storm') {
      grad.addColorStop(0, '#2e3848');
      grad.addColorStop(0.6, '#4c596b');
      grad.addColorStop(1, '#798594');
    } else if (weatherCategory === 'rain' || weatherCategory === 'cloudy') {
      grad.addColorStop(0, '#6a7d93');
      grad.addColorStop(0.6, '#95a5b8');
      grad.addColorStop(1, '#c8d0d9');
    } else if (weatherCategory === 'fog') {
      grad.addColorStop(0, '#9aa8b5');
      grad.addColorStop(0.55, '#c4cfd6');
      grad.addColorStop(1, '#e1e5e8');
    } else if (weatherCategory === 'snow') {
      grad.addColorStop(0, '#7891ad');
      grad.addColorStop(0.6, '#b1c4d6');
      grad.addColorStop(1, '#e2ebf2');
    } else {
      grad.addColorStop(0, '#6aa9e3');
      grad.addColorStop(0.62, '#b9daf5');
      grad.addColorStop(1, '#f7ead6');
    }
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (isNight) {
    if (!isOvercast) {
      // Twinkling stars
      ctx.fillStyle = 'rgba(255,248,225,0.9)';
      const stars = [
        [52, 42, 2.2], [118, 76, 1.8], [186, 34, 2.4], [262, 88, 1.7],
        [334, 48, 2.0], [438, 78, 2.2], [84, 134, 1.6], [164, 114, 2.1],
        [298, 36, 1.9], [412, 136, 1.8], [234, 68, 2.3], [468, 42, 1.7],
        [62, 184, 1.4], [212, 152, 1.5], [358, 156, 1.6],
      ];
      for (const [sx, sy, sr] of stars) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      // Glowing crescent moon
      const moonGlow = ctx.createRadialGradient(382, 88, 12, 382, 88, 64);
      moonGlow.addColorStop(0, 'rgba(255, 240, 195, 0.42)');
      moonGlow.addColorStop(1, 'rgba(255, 240, 195, 0)');
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(382, 88, 64, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fdf0c2';
      ctx.beginPath();
      ctx.arc(382, 88, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#132040';
      ctx.beginPath();
      ctx.arc(393, 80, 24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Soft moonlight halo diffused through clouds
      const halo = ctx.createRadialGradient(382, 92, 8, 382, 92, 88);
      halo.addColorStop(0, 'rgba(200, 215, 245, 0.22)');
      halo.addColorStop(1, 'rgba(200, 215, 245, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(280, 10, 200, 180);
    }
  } else {
    // Sun position shifts by dawn/day/dusk
    const sunX = dayPhase === 'dawn' ? 140 : dayPhase === 'dusk' ? 372 : 385;
    const sunY = dayPhase === 'dawn' || dayPhase === 'dusk' ? 215 : 88;
    const sunAlpha = isOvercast ? 0.22 : 0.94;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, isOvercast ? 95 : 82);
    sunGlow.addColorStop(
      0,
      dayPhase === 'dusk' || dayPhase === 'dawn'
        ? `rgba(255, 205, 130, ${sunAlpha})`
        : `rgba(255, 248, 214, ${sunAlpha})`
    );
    sunGlow.addColorStop(1, 'rgba(255, 235, 190, 0)');
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, isOvercast ? 95 : 82, 0, Math.PI * 2);
    ctx.fill();

    if (!isOvercast) {
      ctx.fillStyle = dayPhase === 'dusk' || dayPhase === 'dawn' ? '#ffd996' : '#fff7d4';
      ctx.beginPath();
      ctx.arc(sunX, sunY, 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Painted background cloud layers scaled to weatherCategory
  if (weatherCategory !== 'clear') {
    ctx.fillStyle = isNight
      ? 'rgba(56, 68, 96, 0.52)'
      : weatherCategory === 'storm'
        ? 'rgba(54, 64, 78, 0.72)'
        : weatherCategory === 'rain' || weatherCategory === 'cloudy'
          ? 'rgba(198, 208, 220, 0.68)'
          : 'rgba(255, 253, 249, 0.76)';

    const cloudBands =
      isOvercast
        ? [
            [90, 96, 150, 38],
            [260, 82, 190, 44],
            [420, 118, 160, 40],
            [175, 156, 180, 36],
            [355, 174, 170, 34],
          ]
        : [
            [110, 108, 86, 26],
            [276, 146, 98, 28],
            [180, 204, 72, 20],
          ];

    for (const [cx, cy, cw, ch] of cloudBands) {
      drawRoundedRectPath(ctx, cx - cw / 2, cy - ch / 2, cw, ch, ch / 2);
      ctx.fill();
      drawRoundedRectPath(ctx, cx - cw / 3, cy - ch * 0.9, cw * 0.64, ch * 0.9, ch * 0.45);
      ctx.fill();
    }
  }

  // Rolling horizon hills (snowy white-blue for snow, nocturnal indigo for night, warm green for day)
  ctx.fillStyle =
    weatherCategory === 'snow'
      ? isNight
        ? '#3b4a63'
        : '#d9e5f0'
      : isNight
        ? '#141d33'
        : dayPhase === 'dusk' || dayPhase === 'dawn'
          ? '#4b455e'
          : isOvercast
            ? '#647d6c'
            : '#7ea681';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, 314);
  ctx.quadraticCurveTo(140, 268, 290, 308);
  ctx.quadraticCurveTo(420, 338, w, 294);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Soft low mist veil for foggy weather
  if (weatherCategory === 'fog') {
    const fogGrad = ctx.createLinearGradient(0, 210, 0, h);
    fogGrad.addColorStop(0, isNight ? 'rgba(60,72,94,0)' : 'rgba(235,240,244,0)');
    fogGrad.addColorStop(1, isNight ? 'rgba(60,72,94,0.68)' : 'rgba(238,242,245,0.78)');
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, 210, w, h - 210);
  }

  ctx.restore();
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
  const w = 640;
  const h = 460;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Clean high-contrast board background
  ctx.fillStyle = dark ? '#221e1b' : '#e5d8c3';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#1b2136';
  ctx.fillRect(0, 0, w, 68);
  ctx.fillStyle = '#c26d48';
  ctx.fillRect(0, 64, w, 4);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 28px ${BOARD_SANS}`;
  ctx.fillText('PROJE TAHTASI', 26, 44);

  // Project count pill
  const countLabel = `${projects.length} PROJE`;
  ctx.font = `700 15px ${BOARD_MONO}`;
  const pillW = Math.max(96, ctx.measureText(countLabel).width + 26);
  drawRoundedRectPath(ctx, w - pillW - 22, 18, pillW, 32, 8);
  ctx.fillStyle = 'rgba(228,166,114,0.22)';
  ctx.fill();
  ctx.strokeStyle = '#e4a672';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffdfb8';
  ctx.textAlign = 'center';
  ctx.fillText(countLabel, w - pillW / 2 - 22, 39);
  ctx.textAlign = 'left';

  // Project pinned cards (generous 2x2 layout for <= 4 projects, crisp 2x3 for 5-6)
  const visible = projects.slice(0, 6);
  const cols = 2;
  const spacious = visible.length <= 4;
  const padX = 22;
  const padY = 86;
  const gapX = 18;
  const gapY = spacious ? 18 : 14;
  const cardW = (w - padX * 2 - gapX) / cols;
  const cardH = spacious ? 166 : 110;

  visible.forEach((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cardW + gapX);
    const y = padY + row * (cardH + gapY);
    const pct = computeProjectProgress(p);
    const accent =
      p.status === 'paused'
        ? '#c0392b'
        : p.status === 'active'
          ? '#2f7a4d'
          : p.status === 'planning'
            ? '#2b5ea8'
            : '#b5673b';

    // Crisp drop shadow
    drawRoundedRectPath(ctx, x + 3, y + 4, cardW, cardH, 10);
    ctx.fillStyle = 'rgba(15,18,28,0.18)';
    ctx.fill();

    // Card surface
    drawRoundedRectPath(ctx, x, y, cardW, cardH, 10);
    ctx.fillStyle = dark ? '#2d2926' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.16)' : 'rgba(25,31,52,0.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Top color accent bar
    drawRoundedRectPath(ctx, x, y, cardW, 7, 4);
    ctx.fillStyle = accent;
    ctx.fill();

    // Title (2-line wrapped, high-contrast ink)
    ctx.fillStyle = dark ? '#f8fafc' : '#12172a';
    ctx.font = spacious ? `800 18.5px ${BOARD_SANS}` : `800 16px ${BOARD_SANS}`;
    const titleLines = wrapCanvasText(ctx, p.title, cardW - 28, 2);
    const titleStartY = spacious ? y + 34 : y + 30;
    const titleStepY = spacious ? 22 : 19;
    titleLines.forEach((ln, li) => {
      ctx.fillText(ln, x + 14, titleStartY + li * titleStepY);
    });

    // Optional checkpoint/goal subtitle on spacious 2x2 cards
    if (spacious) {
      const subText = (p.nextCheckpoint || p.summary || p.goal || '').trim();
      if (subText) {
        ctx.fillStyle = dark ? '#cbd5e1' : '#3d455c';
        ctx.font = `500 13px ${BOARD_SANS}`;
        const subY = titleStartY + titleLines.length * titleStepY + 6;
        ctx.fillText(truncateCanvasText(ctx, subText, cardW - 28), x + 14, subY);
      }
    }

    // Status pill + bold percentage
    const metaY = y + cardH - (spacious ? 36 : 30);
    const statusText = STATUS_LABELS[p.status];
    ctx.font = `700 13px ${BOARD_SANS}`;
    const badgeW = ctx.measureText(statusText).width + 16;
    drawRoundedRectPath(ctx, x + 14, metaY - 15, badgeW, 21, 5);
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.1)' : 'rgba(27,33,54,0.08)';
    ctx.fill();
    ctx.fillStyle = dark ? '#f1f5f9' : '#1b2136';
    ctx.fillText(statusText, x + 22, metaY);

    ctx.fillStyle = accent;
    ctx.font = `800 15px ${BOARD_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(`%${pct}`, x + cardW - 14, metaY);
    ctx.textAlign = 'left';

    // Rounded progress bar
    const barY = y + cardH - 19;
    const barW = cardW - 28;
    const barH = 10;
    drawRoundedRectPath(ctx, x + 14, barY, barW, barH, 5);
    ctx.fillStyle = dark ? '#44403c' : '#e2d7c5';
    ctx.fill();
    if (pct > 0) {
      drawRoundedRectPath(ctx, x + 14, barY, Math.max(10, (barW * pct) / 100), barH, 5);
      ctx.fillStyle = accent;
      ctx.fill();
    }
  });

  if (visible.length === 0) {
    ctx.fillStyle = dark ? '#d6d3d1' : '#3d455c';
    ctx.font = `700 22px ${BOARD_SANS}`;
    ctx.fillText('Henüz proje eklenmedi.', 36, 150);
  }
  ctx.restore();
}

export function drawTimelineBoardCanvas(
  canvas: HTMLCanvasElement,
  projects: ProjectRecord[],
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = 760;
  const h = 460;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = dark ? '#1a2033' : '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#1b2136';
  ctx.fillRect(0, 0, w, 68);
  ctx.fillStyle = '#e4a672';
  ctx.fillRect(0, 64, w, 4);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 28px ${BOARD_SANS}`;
  ctx.fillText('ZAMAN ÇİZELGESİ', 26, 44);

  const todayIso = '2026-12-21';
  const todayLabel = `Bugün: ${formatShortTrDate(todayIso)}`;
  ctx.font = `700 15px ${BOARD_MONO}`;
  const datePillW = Math.max(138, ctx.measureText(todayLabel).width + 24);
  drawRoundedRectPath(ctx, w - datePillW - 22, 18, datePillW, 32, 8);
  ctx.fillStyle = 'rgba(228,166,114,0.2)';
  ctx.fill();
  ctx.strokeStyle = '#e4a672';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffdfb8';
  ctx.textAlign = 'center';
  ctx.fillText(todayLabel, w - datePillW / 2 - 22, 39);
  ctx.textAlign = 'left';

  const windowStart = addDaysIso(todayIso, -10);
  const windowEnd = addDaysIso(windowStart, 42);

  // Clean 2-column Gantt layout: crisp stage names on left, bars on right (zero overflow!)
  const labelColX = 20;
  const labelColW = 248;
  const trackX = labelColX + labelColW + 16;
  const trackW = w - trackX - 22;

  // Column header band
  ctx.fillStyle = dark ? '#232b42' : '#f3ede2';
  ctx.fillRect(0, 68, w, 30);
  ctx.fillStyle = dark ? '#cbd5e1' : '#2a3147';
  ctx.font = `800 12px ${BOARD_MONO}`;
  ctx.fillText('AŞAMA & PROJE', labelColX + 6, 88);

  const tickDates = [
    { frac: 0, label: formatShortTrDate(windowStart) },
    { frac: 10 / 42, label: 'BUGÜN' },
    { frac: 24 / 42, label: formatShortTrDate(addDaysIso(windowStart, 24)) },
    { frac: 1, label: formatShortTrDate(windowEnd) },
  ];
  tickDates.forEach((t) => {
    const gx = trackX + t.frac * trackW;
    ctx.fillStyle = t.label === 'BUGÜN' ? '#c2593f' : dark ? '#cbd5e1' : '#3d455c';
    ctx.font = `800 11.5px ${BOARD_MONO}`;
    ctx.textAlign = t.frac === 0 ? 'left' : t.frac === 1 ? 'right' : 'center';
    ctx.fillText(t.label, gx, 88);
  });
  ctx.textAlign = 'left';

  // Vertical divider between labels and track
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(27,33,54,0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(trackX - 8, 68);
  ctx.lineTo(trackX - 8, h - 14);
  ctx.stroke();

  // Vertical grid lines inside Gantt track
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(27,33,54,0.1)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i <= 6; i += 1) {
    const gx = trackX + (i / 6) * trackW;
    ctx.beginPath();
    ctx.moveTo(gx, 98);
    ctx.lineTo(gx, h - 16);
    ctx.stroke();
  }

  const stages = projects.flatMap((p) => p.stages.map((s) => ({ project: p, stage: s }))).slice(0, 7);
  const rowH = 49;

  stages.forEach((entry, idx) => {
    const y = 106 + idx * rowH;
    const bar = computeTimelineBar(entry.stage.startDate, entry.stage.endDate, windowStart, windowEnd);

    // Subtle row striping for instant scanability
    if (idx % 2 === 0) {
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.035)' : 'rgba(240,233,221,0.55)';
      ctx.fillRect(12, y - 4, w - 24, rowH - 6);
    }

    const color =
      entry.stage.status === 'done'
        ? '#2e7d4b'
        : entry.stage.status === 'blocked'
          ? '#c0392b'
          : entry.stage.status === 'in_progress'
            ? '#1e2c52'
            : '#d4823b';

    // Left column: status dot + bold stage title + project name
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(labelColX + 10, y + 14, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = dark ? '#f8fafc' : '#12172a';
    ctx.font = `700 14.5px ${BOARD_SANS}`;
    const stageTitle = truncateCanvasText(ctx, entry.stage.title, labelColW - 26);
    ctx.fillText(stageTitle, labelColX + 23, y + 18);

    ctx.fillStyle = dark ? '#b8c3dc' : '#4a536c';
    ctx.font = `600 11.5px ${BOARD_SANS}`;
    const projLine = `${entry.project.title.split('—')[0].trim()} · ${formatShortTrDate(entry.stage.endDate)}`;
    ctx.fillText(truncateCanvasText(ctx, projLine, labelColW - 26), labelColX + 23, y + 34);

    // Right column: Gantt bar track + crisp colored bar
    drawRoundedRectPath(ctx, trackX, y + 6, trackW, 26, 6);
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(27,33,54,0.06)';
    ctx.fill();

    const bx = trackX + (bar.leftPct / 100) * trackW;
    const maxAvailW = Math.max(18, trackW - (bx - trackX));
    const bw = Math.min(Math.max(24, (bar.widthPct / 100) * trackW), maxAvailW);

    drawRoundedRectPath(ctx, bx, y + 6, bw, 26, 6);
    ctx.fillStyle = color;
    ctx.fill();

    // Show crisp status badge inside wide bars only (never overflows outside!)
    const statusShort =
      entry.stage.status === 'done'
        ? 'Bitti'
        : entry.stage.status === 'blocked'
          ? 'Takıldı'
          : entry.stage.status === 'in_progress'
            ? 'Sürüyor'
            : 'Planlı';
    ctx.font = `700 12px ${BOARD_SANS}`;
    if (bw >= ctx.measureText(statusShort).width + 16) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(statusShort, bx + 9, y + 23);
    }
  });

  // Prominent vertical Today marker drawn on top of bars
  const todayX = trackX + (10 / 42) * trackW;
  ctx.strokeStyle = '#c2593f';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(todayX, 98);
  ctx.lineTo(todayX, h - 14);
  ctx.stroke();

  ctx.restore();
}

export function drawTodoBoardCanvas(
  canvas: HTMLCanvasElement,
  projects: ProjectRecord[],
  reminders: ReminderRecord[],
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = 640;
  const h = 460;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  const grouped = buildTodoBoardItems(projects, reminders, 'all');

  ctx.fillStyle = dark ? '#1a2033' : '#fdfbf7';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#9a4f34';
  ctx.fillRect(0, 0, w, 68);
  ctx.fillStyle = '#e4a672';
  ctx.fillRect(0, 64, w, 4);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 28px ${BOARD_SANS}`;
  ctx.fillText('TO-DO TAHTASI', 26, 44);

  const openText = `${grouped.totalOpen} AÇIK`;
  ctx.font = `700 15px ${BOARD_MONO}`;
  const openPillW = Math.max(88, ctx.measureText(openText).width + 24);
  drawRoundedRectPath(ctx, w - openPillW - 22, 18, openPillW, 32, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(openText, w - openPillW / 2 - 22, 39);
  ctx.textAlign = 'left';

  const cols: Array<{
    title: string;
    total: number;
    items: typeof grouped.todo;
    noteColor: string;
    accentColor: string;
    borderColor: string;
  }> = [
    {
      title: 'YAPILACAK',
      total: grouped.todo.length,
      items: grouped.todo.slice(0, 4),
      noteColor: '#fae5a7',
      accentColor: '#b97b16',
      borderColor: 'rgba(130,86,14,0.34)',
    },
    {
      title: 'SÜRÜYOR',
      total: grouped.in_progress.length,
      items: grouped.in_progress.slice(0, 4),
      noteColor: '#cfe4fb',
      accentColor: '#2560a8',
      borderColor: 'rgba(30,74,132,0.34)',
    },
    {
      title: 'BİTTİ',
      total: grouped.done.length,
      items: grouped.done.slice(0, 4),
      noteColor: '#cfead6',
      accentColor: '#2b7a48',
      borderColor: 'rgba(32,102,58,0.34)',
    },
  ];

  const padX = 18;
  const colGap = 12;
  const colW = (w - padX * 2 - colGap * 2) / 3;

  cols.forEach((col, ci) => {
    const cx = padX + ci * (colW + colGap);

    // Column header with count badge
    ctx.fillStyle = dark ? '#f1f5f9' : '#182038';
    ctx.font = `800 14.5px ${BOARD_MONO}`;
    ctx.fillText(col.title, cx + 4, 98);

    ctx.fillStyle = col.accentColor;
    ctx.font = `800 13.5px ${BOARD_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${col.total}`, cx + colW - 4, 98);
    ctx.textAlign = 'left';

    ctx.fillStyle = col.accentColor;
    ctx.fillRect(cx + 2, 106, colW - 4, 3);

    col.items.forEach((item, ii) => {
      const sy = 118 + ii * 82;
      const cardH = 74;

      // Shadow
      drawRoundedRectPath(ctx, cx + 3, sy + 3, colW - 4, cardH, 7);
      ctx.fillStyle = 'rgba(15,18,28,0.14)';
      ctx.fill();

      // Sticky card
      drawRoundedRectPath(ctx, cx, sy, colW - 4, cardH, 7);
      ctx.fillStyle = col.noteColor;
      ctx.fill();
      ctx.strokeStyle = col.borderColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Left color stripe
      drawRoundedRectPath(ctx, cx, sy, 5, cardH, 3);
      ctx.fillStyle = item.blocked ? '#c0392b' : col.accentColor;
      ctx.fill();

      // 2-line wrapped crisp title
      ctx.fillStyle = '#12172a';
      ctx.font = `700 13.5px ${BOARD_SANS}`;
      const lines = wrapCanvasText(ctx, item.title, colW - 22, 2);
      lines.forEach((ln, li) => {
        ctx.fillText(ln, cx + 11, sy + 21 + li * 16.5);
      });

      // Bottom metadata row (kind + due date)
      ctx.fillStyle = '#2d364f';
      ctx.font = `700 11px ${BOARD_SANS}`;
      const kindLabel = item.blocked
        ? 'Takıldı'
        : item.kind === 'reminder'
          ? 'Hatırlatma'
          : 'Aşama';
      ctx.fillText(kindLabel, cx + 11, sy + cardH - 9);

      const dueShort = formatShortTrDate(item.dueDate);
      if (dueShort) {
        ctx.font = `700 10.5px ${BOARD_MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(dueShort, cx + colW - 11, sy + cardH - 9);
        ctx.textAlign = 'left';
      }
    });
  });

  ctx.restore();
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

export function createNameplateTexture(
  label: string,
  accentHex: string,
  dark: boolean,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = dark ? '#1f253c' : '#1b2136';
  ctx.fillRect(0, 0, 256, 72);

  // Brass/terracotta accent bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 12, 72);
  ctx.fillRect(0, 66, 256, 6);

  ctx.fillStyle = '#ffffff';
  const clean = label.toLocaleUpperCase('tr-TR').slice(0, 26);
  ctx.font = clean.length > 13 ? `800 20px ${BOARD_SANS}` : `800 26px ${BOARD_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, 134, 34, 222);

  return configureColorTexture(canvas, maxAniso);
}

export function createSunbeamTexture(dayPhase: DayPhase): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (dayPhase === 'night') {
    grad.addColorStop(0, 'rgba(135, 175, 255, 0.19)');
    grad.addColorStop(0.55, 'rgba(135, 175, 255, 0.06)');
    grad.addColorStop(1, 'rgba(135, 175, 255, 0)');
  } else if (dayPhase === 'dawn' || dayPhase === 'dusk') {
    grad.addColorStop(0, 'rgba(255, 186, 128, 0.28)');
    grad.addColorStop(0.55, 'rgba(255, 172, 112, 0.09)');
    grad.addColorStop(1, 'rgba(255, 172, 112, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 240, 200, 0.24)');
    grad.addColorStop(0.55, 'rgba(255, 232, 180, 0.08)');
    grad.addColorStop(1, 'rgba(255, 232, 180, 0)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function drawWallClockFaceCanvas(
  canvas: HTMLCanvasElement,
  cityLabel: string,
  digitalTime: string,
  isNight: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const size = 256;
  ctx.save();
  ctx.setTransform(canvas.width / size, 0, 0, canvas.height / size, 0, 0);
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = isNight ? '#161e33' : '#fffdf9';
  ctx.fillRect(0, 0, size, size);

  // Subtle inner rim
  ctx.strokeStyle = isNight ? 'rgba(228,166,114,0.45)' : 'rgba(27,33,54,0.18)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.stroke();

  // 12 crisp hour markers
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const isCardinal = i % 3 === 0;
    const rOuter = 112;
    const rInner = isCardinal ? 92 : 100;
    ctx.strokeStyle = isCardinal
      ? isNight
        ? '#ffffff'
        : '#12182b'
      : isNight
        ? 'rgba(226,232,240,0.72)'
        : 'rgba(27,33,54,0.52)';
    ctx.lineWidth = isCardinal ? 5.5 : 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
    ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
    ctx.stroke();
  }

  // Bold cardinal numerals (12, 3, 6, 9)
  ctx.fillStyle = isNight ? '#ffffff' : '#12182b';
  ctx.font = `800 28px ${BOARD_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', cx, cy - 73);
  ctx.fillText('3', cx + 76, cy);
  ctx.fillText('6', cx, cy + 75);
  ctx.fillText('9', cx - 76, cy);

  // Prominent city badge (İSTANBUL / LEFKOŞA)
  const cleanCity = cityLabel.toLocaleUpperCase('tr-TR');
  ctx.font = `800 17px ${BOARD_MONO}`;
  const pillW = Math.max(106, ctx.measureText(cleanCity).width + 22);
  drawRoundedRectPath(ctx, cx - pillW / 2, cy - 49, pillW, 26, 7);
  ctx.fillStyle = isNight ? 'rgba(228,166,114,0.28)' : 'rgba(154,84,56,0.16)';
  ctx.fill();
  ctx.strokeStyle = isNight ? 'rgba(255,223,184,0.6)' : 'rgba(154,84,56,0.45)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = isNight ? '#ffebd1' : '#8a4228';
  ctx.fillText(cleanCity, cx, cy - 35.5);

  // High-contrast digital time readout at bottom half
  ctx.font = `800 26px ${BOARD_MONO}`;
  ctx.fillStyle = isNight ? '#f8fafc' : '#182038';
  ctx.fillText(digitalTime, cx, cy + 43);

  ctx.restore();
}

function drawWeatherIconVector(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  category: WeatherCategory,
  isNight: boolean,
  scale = 1.38
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (category === 'clear') {
    if (isNight) {
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#151d32';
      ctx.beginPath();
      ctx.arc(8, -5, 16, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 19, Math.sin(a) * 19);
        ctx.lineTo(Math.cos(a) * 25, Math.sin(a) * 25);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  // Sun or moon peeking behind cloud for partly_cloudy
  if (category === 'partly_cloudy') {
    ctx.fillStyle = isNight ? '#fde68a' : '#fbbf24';
    ctx.beginPath();
    ctx.arc(-10, -10, 11, 0, Math.PI * 2);
    ctx.fill();
    if (isNight) {
      ctx.fillStyle = '#151d32';
      ctx.beginPath();
      ctx.arc(-5, -13, 9.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Cloud body
  ctx.fillStyle =
    category === 'storm' ? '#94a3b8' : category === 'rain' ? '#cbd5e1' : '#f8fafc';
  ctx.beginPath();
  ctx.arc(-8, 4, 11, 0, Math.PI * 2);
  ctx.arc(6, 2, 13, 0, Math.PI * 2);
  ctx.arc(16, 7, 9, 0, Math.PI * 2);
  ctx.fillRect(-10, 4, 28, 12);
  ctx.fill();

  if (category === 'rain') {
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    [-8, 2, 12].forEach((rx) => {
      ctx.beginPath();
      ctx.moveTo(rx, 19);
      ctx.lineTo(rx - 3, 28);
      ctx.stroke();
    });
  } else if (category === 'storm') {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(4, 15);
    ctx.lineTo(-4, 24);
    ctx.lineTo(2, 24);
    ctx.lineTo(-2, 33);
    ctx.lineTo(10, 21);
    ctx.lineTo(4, 21);
    ctx.closePath();
    ctx.fill();
  } else if (category === 'snow') {
    ctx.fillStyle = '#e0f2fe';
    [-9, 2, 13].forEach((sx, idx) => {
      ctx.beginPath();
      ctx.arc(sx, 23 + (idx % 2) * 4, 3.2, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (category === 'fog') {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    [21, 28].forEach((fy, idx) => {
      ctx.beginPath();
      ctx.moveTo(-14 + idx * 4, fy);
      ctx.lineTo(18 - idx * 2, fy);
      ctx.stroke();
    });
  }

  ctx.restore();
}

export function drawWallWeatherBoardCanvas(
  canvas: HTMLCanvasElement,
  weather: StudioWeatherSnapshot,
  activeDevKey: DevKey,
  now: Date
): void {
  const ctx = canvas.getContext('2d')!;
  const w = 768;
  const h = 350;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Sleek high-contrast dark studio display panel
  ctx.fillStyle = '#0f1628';
  ctx.fillRect(0, 0, w, h);

  // Top header bar
  ctx.fillStyle = '#18223a';
  ctx.fillRect(0, 0, w, 52);
  ctx.fillStyle = '#e4a672';
  ctx.fillRect(0, 50, w, 3);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 20px ${BOARD_SANS}`;
  ctx.fillText('CANLI HAVA DURUMU', 22, 33);

  const activeCity = activeDevKey === 'dev2' ? weather.girne : weather.sakarya;
  const activeClockLabel = activeDevKey === 'dev2' ? 'LEFKOŞA SAATİ' : 'İSTANBUL SAATİ';
  const simLabel = `DIŞ HAVA: ${activeCity.cityName.toLocaleUpperCase('tr-TR')} · ${activeClockLabel}`;
  ctx.font = `800 14px ${BOARD_MONO}`;
  ctx.fillStyle = '#ffe2be';
  ctx.textAlign = 'right';
  ctx.fillText(simLabel, w - 22, 32);
  ctx.textAlign = 'left';

  const cities: Array<{ data: StudioCityWeather; devLabel: string; accent: string }> = [
    { data: weather.sakarya, devLabel: 'ERKAN', accent: '#e59360' },
    { data: weather.girne, devLabel: 'YİĞİT', accent: '#68c490' },
  ];

  const padX = 18;
  const gap = 16;
  const cardW = (w - padX * 2 - gap) / 2;
  const cardY = 66;
  const cardH = 268;

  cities.forEach((entry, idx) => {
    const cx = padX + idx * (cardW + gap);
    const isActive = entry.data.devKey === activeDevKey;
    const zoned = getZonedClockParts(now, entry.data.timezone);
    const phase = resolveDayPhase(zoned.hours, zoned.minutes, entry.data.isDay);
    const isNight = phase === 'night';
    const phaseLabel =
      phase === 'dawn'
        ? 'Şafak'
        : phase === 'dusk'
          ? 'Günbatımı'
          : isNight
            ? 'Gece'
            : 'Gündüz';

    // Card surface
    drawRoundedRectPath(ctx, cx, cardY, cardW, cardH, 14);
    ctx.fillStyle = isActive ? '#1b2642' : '#141d34';
    ctx.fill();
    ctx.strokeStyle = isActive ? entry.accent : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = isActive ? 3.2 : 1.6;
    ctx.stroke();

    // Top city accent strip
    drawRoundedRectPath(ctx, cx, cardY, cardW, 7, 4);
    ctx.fillStyle = entry.accent;
    ctx.fill();

    // City + Country header
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 28px ${BOARD_SANS}`;
    ctx.fillText(entry.data.cityName.toLocaleUpperCase('tr-TR'), cx + 18, cardY + 42);

    ctx.fillStyle = '#b4c6e4';
    ctx.font = `800 15px ${BOARD_MONO}`;
    ctx.fillText(entry.data.countryLabel.toLocaleUpperCase('tr-TR'), cx + 18, cardY + 63);

    // Active developer pill top-right
    const badgeText = isActive ? `${entry.devLabel} · AKTİF` : entry.devLabel;
    ctx.font = `800 13.5px ${BOARD_MONO}`;
    const bW = ctx.measureText(badgeText).width + 20;
    drawRoundedRectPath(ctx, cx + cardW - bW - 16, cardY + 18, bW, 28, 7);
    ctx.fillStyle = isActive ? entry.accent : 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.fillStyle = isActive ? '#0f1628' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, cx + cardW - bW / 2 - 16, cardY + 37);
    ctx.textAlign = 'left';

    // Massive temperature + scaled weather icon
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 84px ${BOARD_MONO}`;
    ctx.fillText(`${entry.data.temperatureC}°`, cx + 18, cardY + 154);

    drawWeatherIconVector(ctx, cx + cardW - 64, cardY + 124, entry.data.category, isNight, 1.38);

    // Condition + Day/Night & Local time
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 21px ${BOARD_SANS}`;
    ctx.fillText(entry.data.conditionLabel, cx + 18, cardY + 196);

    ctx.fillStyle = isNight ? '#93c5fd' : '#fde047';
    ctx.font = `800 16.5px ${BOARD_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${phaseLabel} · ${zoned.formattedHHMM}`, cx + cardW - 18, cardY + 196);
    ctx.textAlign = 'left';

    // Divider line
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + 18, cardY + 214);
    ctx.lineTo(cx + cardW - 18, cardY + 214);
    ctx.stroke();

    // Bottom metrics row: Hissedilen, Nem, Rüzgar (bold & crisp)
    ctx.fillStyle = '#e2e8f0';
    ctx.font = `800 15.5px ${BOARD_MONO}`;
    ctx.fillText(`HİS ${entry.data.feelsLikeC}°`, cx + 18, cardY + 246);

    ctx.textAlign = 'center';
    ctx.fillText(`NEM %${entry.data.humidityPct}`, cx + cardW / 2, cardY + 246);

    ctx.textAlign = 'right';
    ctx.fillText(`RÜZ ${entry.data.windKmh} km/s`, cx + cardW - 18, cardY + 246);
    ctx.textAlign = 'left';
  });

  ctx.restore();
}

export function createWoodGrainBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const wave = Math.sin(y * 0.17) * 14 + Math.cos(y * 0.055) * 10;
    const v = Math.max(40, Math.min(220, Math.round(128 + wave)));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 2);
  }
  // Subtle fiber streaks
  ctx.strokeStyle = 'rgba(65,65,65,0.28)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 42; i++) {
    const sy = (i * 19) % 256;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.bezierCurveTo(85, sy + ((i % 3) - 1) * 4, 170, sy - ((i % 3) - 1) * 4, 256, sy);
    ctx.stroke();
  }

  // Linear data texture (NoColorSpace) for bumpMap
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

export function createStickyNoteTexture(
  title: string,
  bgHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 160, 160);

  // Top adhesive strip shadow
  ctx.fillStyle = 'rgba(20,25,45,0.12)';
  ctx.fillRect(0, 0, 160, 18);

  // Subtle folded corner bottom-right
  ctx.fillStyle = 'rgba(20,25,45,0.16)';
  ctx.beginPath();
  ctx.moveTo(132, 160);
  ctx.lineTo(160, 132);
  ctx.lineTo(160, 160);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#12172a';
  ctx.font = `700 17px ${BOARD_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const lines = wrapCanvasText(ctx, title || 'Not', 132, 4);
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, 14, 26 + idx * 24, 132);
  });

  // Subtle decorative ruled lines
  ctx.fillStyle = 'rgba(20,25,45,0.15)';
  ctx.fillRect(14, 134, 86, 3);
  ctx.fillRect(14, 142, 54, 3);

  return configureColorTexture(canvas, maxAniso);
}

export function drawDiagramBlueprintCanvas(
  canvas: HTMLCanvasElement,
  diagram: {
    title: string;
    elements: Array<{
      id: string;
      type: string;
      x: number;
      y: number;
      width: number;
      height: number;
      text?: string;
    }>;
  } | null,
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = 420;
  const h = 290;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Blueprint / parchment desk sheet background
  ctx.fillStyle = dark ? '#1b283f' : '#eef4fa';
  ctx.fillRect(0, 0, w, h);

  // Architectural blueprint grid
  ctx.strokeStyle = dark ? 'rgba(130, 175, 225, 0.14)' : 'rgba(54, 102, 158, 0.14)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 24) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += 24) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Border + header stamp
  ctx.strokeStyle = dark ? '#5882b8' : '#3a6699';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = dark ? '#eef4ff' : '#182e4a';
  ctx.font = `800 16px ${BOARD_SANS}`;
  const titleText = diagram ? diagram.title : 'MİMARİ TASLAK';
  ctx.fillText(truncateCanvasText(ctx, titleText, w - 36), 18, 30);

  const shapeEls = (diagram?.elements ?? [])
    .filter((el) => el.type !== 'arrow' && el.type !== 'freedraw')
    .slice(0, 8);

  if (shapeEls.length === 0) {
    const labels = ['Fikir', 'Plan', 'Geliştirme', 'Yayın'];
    labels.forEach((lbl, idx) => {
      const bx = 26 + idx * 84;
      const by = 112;
      ctx.fillStyle = dark ? 'rgba(95, 141, 195, 0.25)' : 'rgba(58, 102, 153, 0.12)';
      ctx.fillRect(bx, by, 68, 42);
      ctx.strokeStyle = dark ? '#8cb8eb' : '#3a6699';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, 68, 42);
      ctx.fillStyle = dark ? '#edf4ff' : '#182e4a';
      ctx.font = `700 11.5px ${BOARD_SANS}`;
      ctx.fillText(lbl, bx + 8, by + 25, 52);
      if (idx < labels.length - 1) {
        ctx.beginPath();
        ctx.moveTo(bx + 68, by + 21);
        ctx.lineTo(bx + 84, by + 21);
        ctx.stroke();
      }
    });
    ctx.restore();
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of shapeEls) {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);
    maxX = Math.max(maxX, el.x + Math.max(el.width, 60));
    maxY = Math.max(maxY, el.y + Math.max(el.height, 40));
  }
  const spanX = Math.max(120, maxX - minX);
  const spanY = Math.max(90, maxY - minY);
  const padX = 24;
  const padTop = 48;
  const availW = w - padX * 2;
  const availH = h - padTop - 22;
  const scale = Math.min(availW / spanX, availH / spanY);

  shapeEls.forEach((el, idx) => {
    const rx = padX + (el.x - minX) * scale;
    const ry = padTop + (el.y - minY) * scale;
    const rw = Math.max(54, Math.min(115, Math.max(el.width, 80) * scale));
    const rh = Math.max(30, Math.min(54, Math.max(el.height, 44) * scale));

    ctx.fillStyle = dark ? 'rgba(94, 150, 214, 0.28)' : 'rgba(58, 102, 153, 0.14)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = idx === 0 ? '#c2593f' : dark ? '#8cb8eb' : '#3a6699';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.fillStyle = dark ? '#f3f7ff' : '#162b45';
    ctx.font = `700 11.5px ${BOARD_SANS}`;
    const lbl = (el.text || `Düğüm ${idx + 1}`).trim();
    ctx.fillText(truncateCanvasText(ctx, lbl, rw - 12), rx + 6, ry + rh / 2 + 4, rw - 12);
  });
  ctx.restore();
}

export function drawDeskPomodoroCanvas(
  canvas: HTMLCanvasElement,
  clockText: string,
  modeLabel: string,
  running: boolean,
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = 280;
  const h = 140;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);

  ctx.fillStyle = running ? '#261a16' : dark ? '#181d30' : '#1b2136';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = running ? '#e06d4f' : '#6c8aa6';
  ctx.fillRect(0, 0, w, 10);

  ctx.fillStyle = running ? '#ffceb5' : '#ffffff';
  ctx.font = `800 58px ${BOARD_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clockText, w / 2, h / 2 - 4);

  ctx.fillStyle = running ? '#f09275' : '#cbd5e1';
  ctx.font = `700 15px ${BOARD_SANS}`;
  ctx.fillText(modeLabel.toLocaleUpperCase('tr-TR').slice(0, 18), w / 2, h - 22);
  ctx.restore();
}

export function drawFloatingProjectCardCanvas(
  canvas: HTMLCanvasElement,
  project: ProjectRecord | null,
  dark: boolean
): void {
  const ctx = canvas.getContext('2d')!;
  const w = 380;
  const h = 150;
  ctx.save();
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = dark ? '#1d2238' : '#ffffff';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = dark ? '#3e476a' : '#cfc2ae';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  ctx.fillStyle = '#c2593f';
  ctx.fillRect(0, 0, w, 14);

  if (!project) {
    ctx.fillStyle = dark ? '#f3eee4' : '#12172a';
    ctx.font = `800 20px ${BOARD_SANS}`;
    ctx.fillText('AKTİF PROJE YOK', 20, 62);
    ctx.restore();
    return;
  }

  const prog = computeProjectProgress(project);
  ctx.fillStyle = '#c2593f';
  ctx.font = `800 13px ${BOARD_MONO}`;
  ctx.fillText('AKTİF STÜDYO PROJESİ', 20, 38);

  ctx.fillStyle = dark ? '#f8fafc' : '#12172a';
  ctx.font = `800 22px ${BOARD_SANS}`;
  ctx.fillText(truncateCanvasText(ctx, project.title, w - 40), 20, 70, w - 40);

  const barY = 92;
  drawRoundedRectPath(ctx, 20, barY, w - 92, 12, 6);
  ctx.fillStyle = dark ? '#2d3452' : '#e4dac9';
  ctx.fill();
  if (prog > 0) {
    drawRoundedRectPath(ctx, 20, barY, Math.max(12, Math.round(((w - 92) * prog) / 100)), 12, 6);
    ctx.fillStyle = '#2e7d4b';
    ctx.fill();
  }

  ctx.fillStyle = dark ? '#f1f5f9' : '#1b2136';
  ctx.font = `800 15px ${BOARD_MONO}`;
  ctx.fillText(`%${prog}`, w - 62, barY + 11);

  ctx.fillStyle = dark ? '#cbd5e1' : '#3d455c';
  ctx.font = `600 13.5px ${BOARD_SANS}`;
  const nextText = project.nextCheckpoint || project.goal || 'Sonraki adım belirlenmedi';
  ctx.fillText(truncateCanvasText(ctx, nextText, w - 40), 20, 130, w - 40);
  ctx.restore();
}

