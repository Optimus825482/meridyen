import React, { useCallback, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Highlighter,
  PenTool,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  CallAnnotationPoint,
  CallAnnotationStroke,
  CallAnnotationTool,
  DevKey,
} from '../types';

interface ScreenAnnotationOverlayProps {
  annotations: CallAnnotationStroke[];
  active: boolean;
  authorDevKey: DevKey;
  authorName: string;
  onToggleActive: () => void;
  onAddStroke: (stroke: CallAnnotationStroke) => void;
  onUndo: () => void;
  onClear: () => void;
}

const TOOLS: Array<{
  id: CallAnnotationTool;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'pen', label: 'Kalem', icon: PenTool },
  { id: 'arrow', label: 'Ok', icon: ArrowUpRight },
  { id: 'box', label: 'Kutu', icon: Square },
  { id: 'highlight', label: 'Fosforlu', icon: Highlighter },
];

const COLORS = [
  { hex: '#ff6b35', label: 'Turuncu' },
  { hex: '#38bdf8', label: 'Mavi' },
  { hex: '#22c55e', label: 'Yeşil' },
  { hex: '#facc15', label: 'Sarı' },
];

function renderStrokeSvg(stroke: CallAnnotationStroke, key: string) {
  const pts = stroke.points;
  if (!pts || pts.length < 2) return null;

  if (stroke.tool === 'box') {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const x = Math.min(start.x, end.x) * 1000;
    const y = Math.min(start.y, end.y) * 1000;
    const w = Math.abs(end.x - start.x) * 1000;
    const h = Math.abs(end.y - start.y) * 1000;
    return (
      <rect
        key={key}
        x={x}
        y={y}
        width={w}
        height={h}
        fill="none"
        stroke={stroke.color}
        strokeWidth={stroke.strokeWidth * 1.3}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  if (stroke.tool === 'arrow') {
    const start = pts[0];
    const end = pts[pts.length - 1];
    const x1 = start.x * 1000;
    const y1 = start.y * 1000;
    const x2 = end.x * 1000;
    const y2 = end.y * 1000;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 22;
    const hx1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
    const hy1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
    const hx2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
    const hy2 = y2 - headLen * Math.sin(angle + Math.PI / 6);
    return (
      <g key={key}>
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={stroke.color}
          strokeWidth={stroke.strokeWidth * 1.4}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <polygon points={`${x2},${y2} ${hx1},${hy1} ${hx2},${hy2}`} fill={stroke.color} />
      </g>
    );
  }

  const d = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p.x * 1000).toFixed(1)} ${(p.y * 1000).toFixed(1)}`)
    .join(' ');

  return (
    <path
      key={key}
      d={d}
      fill="none"
      stroke={stroke.color}
      strokeWidth={stroke.tool === 'highlight' ? stroke.strokeWidth * 4.5 : stroke.strokeWidth * 1.4}
      strokeOpacity={stroke.tool === 'highlight' ? 0.38 : 0.96}
      strokeLinecap="round"
      strokeLinejoin="round"
      vectorEffect="non-scaling-stroke"
    />
  );
}

export const ScreenAnnotationOverlay: React.FC<ScreenAnnotationOverlayProps> = ({
  annotations,
  active,
  authorDevKey,
  authorName,
  onToggleActive,
  onAddStroke,
  onUndo,
  onClear,
}) => {
  const [tool, setTool] = useState<CallAnnotationTool>('pen');
  const [color, setColor] = useState<string>('#ff6b35');
  const [draftStroke, setDraftStroke] = useState<CallAnnotationStroke | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const drawingRef = useRef(false);

  const getNormalizedPoint = useCallback((clientX: number, clientY: number): CallAnnotationPoint | null => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active || e.button !== 0) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const stroke: CallAnnotationStroke = {
      id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      authorDevKey,
      authorName,
      tool,
      color,
      strokeWidth: tool === 'highlight' ? 4 : 3,
      points: [pt, pt],
      createdAt: new Date().toISOString(),
    };
    setDraftStroke(stroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingRef.current || !draftStroke) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;

    setDraftStroke((prev) => {
      if (!prev) return null;
      if (prev.tool === 'arrow' || prev.tool === 'box') {
        return { ...prev, points: [prev.points[0], pt] };
      }
      if (prev.points.length >= 115) return prev;
      const last = prev.points[prev.points.length - 1];
      const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
      if (dist < 0.004) return prev;
      return { ...prev, points: [...prev.points, pt] };
    });
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (draftStroke && draftStroke.points.length >= 2) {
      const start = draftStroke.points[0];
      const end = draftStroke.points[draftStroke.points.length - 1];
      const moved = draftStroke.points.length > 2 || Math.hypot(end.x - start.x, end.y - start.y) > 0.006;
      if (moved) {
        onAddStroke(draftStroke);
      }
    }
    setDraftStroke(null);
  };

  return (
    <>
      {/* Full-stage synchronized SVG annotation canvas */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className={`absolute inset-0 z-10 select-none touch-none ${
          active ? 'cursor-crosshair pointer-events-auto' : 'pointer-events-none'
        }`}
        aria-label="Paylaşılan ekran canlı çizim katmanı"
      >
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="w-full h-full overflow-visible"
        >
          {annotations.map((stroke) => renderStrokeSvg(stroke, stroke.id))}
          {draftStroke && renderStrokeSvg(draftStroke, 'draft-stroke')}
        </svg>
      </div>

      {/* Floating Annotation Toolbar when Drawing Mode is Active */}
      {active && (
        <div
          className="absolute top-14 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-1.5 rounded-[12px] bg-[#0f1320]/92 backdrop-blur-md border border-white/15 px-2.5 py-1.5 shadow-xl text-white"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/15">
            {TOOLS.map((t) => {
              const Icon = t.icon;
              const isSelected = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTool(t.id)}
                  title={t.label}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#ff7a45] text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 px-1 border-r border-white/15">
            {COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setColor(c.hex)}
                aria-label={`${c.label} renk`}
                title={c.label}
                className={`h-4 w-4 rounded-full transition-transform ${
                  color === c.hex ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={onUndo}
            disabled={annotations.length === 0}
            title="Son çizimi geri al"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Geri Al</span>
          </button>

          <button
            type="button"
            onClick={onClear}
            disabled={annotations.length === 0}
            title="Tüm çizimleri temizle"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Temizle</span>
          </button>

          <button
            type="button"
            onClick={onToggleActive}
            title="Çizim modunu kapat"
            aria-label="Çizim modunu kapat"
            className="inline-flex items-center justify-center h-6 w-6 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 ml-0.5"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
};
