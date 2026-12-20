import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Diamond,
  Download,
  ExternalLink,
  GitBranch,
  Grid,
  Hand,
  Link2,
  Lock,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CanvasElement,
  CanvasElementType,
  CanvasPoint,
  CanvasViewState,
  DiagramRecord,
  ProjectRecord,
  VisibilityScope,
} from '../types';
import {
  buildFreedrawPath,
  buildPlanBFlowTemplate,
  clampZoom,
  findTopElementAt,
  getArrowAnchor,
  getElementCenter,
  pushHistory,
  redoHistory,
  screenToWorld,
  serializeDiagramToSvg,
  snapToGrid,
  undoHistory,
  type HistoryState,
} from '../utils/canvasMath';

type ToolKey = 'select' | 'pan' | CanvasElementType;

interface DiagramCanvasViewProps {
  isAuthenticated?: boolean;
  diagrams: DiagramRecord[];
  projects: ProjectRecord[];
  activeDiagramId: number | null;
  onSelectDiagram: (id: number) => void;
  onCreateDiagram: (title: string, projectId: number | null, visibility?: VisibilityScope) => void;
  onGenerateDiagram?: (prompt: string, projectId: number | null, visibility: VisibilityScope) => Promise<void>;
  onSaveDiagram: (
    id: number,
    patch: { title?: string; elements?: CanvasElement[]; viewState?: CanvasViewState; visibility?: VisibilityScope }
  ) => void;
  onDeleteDiagram: (id: number) => void;
  onOpenProject?: (projectId: number) => void;
  onRequireSignIn?: () => void;
}

const STROKE_SWATCHES = ['#1E3A5F', '#0F62FE', '#15803D', '#B45309', '#B91C1C', '#334155'];
const FILL_SWATCHES = ['#EFF6FF', '#DCFCE7', '#FEF3C7', '#FEE2E2', '#FEF9C3', '#FFFFFF'];

const TOOL_BUTTONS: Array<{ key: ToolKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'select', label: 'Seç', icon: MousePointer2 },
  { key: 'pan', label: 'Kaydır', icon: Hand },
  { key: 'rect', label: 'Kutu', icon: Square },
  { key: 'ellipse', label: 'Elips', icon: Circle },
  { key: 'diamond', label: 'Karar', icon: Diamond },
  { key: 'sticky', label: 'Not', icon: StickyNote },
  { key: 'arrow', label: 'Ok', icon: ArrowUpRight },
  { key: 'freedraw', label: 'Çizim', icon: Pencil },
  { key: 'text', label: 'Metin', icon: Type },
];

export const DiagramCanvasView: React.FC<DiagramCanvasViewProps> = ({
  isAuthenticated = false,
  diagrams,
  projects,
  activeDiagramId,
  onSelectDiagram,
  onCreateDiagram,
  onGenerateDiagram,
  onSaveDiagram,
  onDeleteDiagram,
  onOpenProject,
  onRequireSignIn,
}) => {
  const activeDiagram = diagrams.find((d) => d.id === activeDiagramId) ?? diagrams[0] ?? null;

  const [tool, setTool] = useState<ToolKey>('select');
  const [strokeColor, setStrokeColor] = useState('#1E3A5F');
  const [fillColor, setFillColor] = useState('#EFF6FF');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const [history, setHistory] = useState<HistoryState<CanvasElement[]>>({
    past: [],
    present: activeDiagram?.elements ?? [],
    future: [],
  });
  const [viewState, setViewState] = useState<CanvasViewState>(
    activeDiagram?.viewState ?? { offsetX: 60, offsetY: 40, zoom: 1, gridSnap: true, handDrawn: false }
  );

  const [newTitle, setNewTitle] = useState('');
  const [newProjectId, setNewProjectId] = useState('');
  const [newVisibility, setNewVisibility] = useState<VisibilityScope>('shared');
  const [showCreateBar, setShowCreateBar] = useState(false);

  const [showAiBar, setShowAiBar] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState('');
  const [visFilter, setVisFilter] = useState<'all' | VisibilityScope>('all');

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'move' | 'draw_shape' | 'draw_arrow' | 'freedraw' | 'relink_start' | 'relink_end';
    startScreen: CanvasPoint;
    startWorld: CanvasPoint;
    elementId?: string;
    originX?: number;
    originY?: number;
    fromId?: string;
    tempEl?: CanvasElement;
  }>({
    mode: 'none',
    startScreen: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
  });
  const [draftElement, setDraftElement] = useState<CanvasElement | null>(null);

  useEffect(() => {
    if (!activeDiagram) return;
    setHistory({ past: [], present: activeDiagram.elements, future: [] });
    setViewState(activeDiagram.viewState);
    setSelectedId(null);
    setEditingNodeId(null);
  }, [activeDiagram?.id]);

  const filteredDiagrams = useMemo(
    () =>
      diagrams.filter((d) => {
        const vis = d.visibility ?? 'shared';
        return visFilter === 'all' ? true : vis === visFilter;
      }),
    [diagrams, visFilter]
  );

  const allStages = useMemo(
    () =>
      projects.flatMap((p) =>
        p.stages.map((s) => ({
          id: s.id,
          projectId: p.id,
          projectTitle: p.title,
          title: s.title,
          status: s.status,
        }))
      ),
    [projects]
  );

  const stageById = useMemo(() => new Map(allStages.map((s) => [s.id, s])), [allStages]);

  const elements = history.present;
  const selectedElement = elements.find((el) => el.id === selectedId) ?? null;

  const commitElements = (next: CanvasElement[], notifySave = true) => {
    setHistory((prev) => pushHistory(prev, next));
    if (notifySave && activeDiagram) {
      onSaveDiagram(activeDiagram.id, { elements: next, viewState });
    }
  };

  const resolveArrowEndpoints = (el: CanvasElement, list: CanvasElement[]) => {
    const fromEl = el.fromId ? list.find((n) => n.id === el.fromId) : undefined;
    const toEl = el.toId ? list.find((n) => n.id === el.toId) : undefined;
    let sx = el.x;
    let sy = el.y;
    let ex = el.endX ?? el.x + el.width;
    let ey = el.endY ?? el.y + el.height;
    if (fromEl && toEl) {
      const a = getArrowAnchor(fromEl, getElementCenter(toEl));
      const b = getArrowAnchor(toEl, getElementCenter(fromEl));
      sx = a.x; sy = a.y; ex = b.x; ey = b.y;
    } else if (fromEl) {
      const a = getArrowAnchor(fromEl, { x: ex, y: ey });
      sx = a.x; sy = a.y;
    } else if (toEl) {
      const b = getArrowAnchor(toEl, { x: sx, y: sy });
      ex = b.x; ey = b.y;
    }
    return { sx, sy, ex, ey };
  };

  const getLocalScreenPoint = (e: React.PointerEvent<SVGSVGElement>): CanvasPoint => {
    const rect = svgRef.current?.getBoundingClientRect();
    return {
      x: e.clientX - (rect?.left ?? 0),
      y: e.clientY - (rect?.top ?? 0),
    };
  };

  const beginInlineEdit = (el: CanvasElement) => {
    if (el.type === 'freedraw') return;
    setSelectedId(el.id);
    setEditingNodeId(el.id);
    setEditingText(el.text ?? '');
  };

  const finishInlineEdit = () => {
    if (!editingNodeId) return;
    const next = elements.map((el) =>
      el.id === editingNodeId ? { ...el, text: editingText } : el
    );
    commitElements(next);
    setEditingNodeId(null);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!activeDiagram || editingNodeId) return;
    const screenPt = getLocalScreenPoint(e);
    const worldPt = screenToWorld(screenPt.x, screenPt.y, viewState);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'pan' || e.button === 1) {
      dragRef.current = {
        mode: 'pan',
        startScreen: screenPt,
        startWorld: worldPt,
        originX: viewState.offsetX,
        originY: viewState.offsetY,
      };
      return;
    }

    if (tool === 'select') {
      // Check arrow endpoint handles first when an arrow is selected
      if (selectedElement && selectedElement.type === 'arrow') {
        const { sx, sy, ex, ey } = resolveArrowEndpoints(selectedElement, elements);
        if (Math.hypot(worldPt.x - sx, worldPt.y - sy) <= 14) {
          dragRef.current = {
            mode: 'relink_start',
            startScreen: screenPt,
            startWorld: worldPt,
            elementId: selectedElement.id,
          };
          return;
        }
        if (Math.hypot(worldPt.x - ex, worldPt.y - ey) <= 14) {
          dragRef.current = {
            mode: 'relink_end',
            startScreen: screenPt,
            startWorld: worldPt,
            elementId: selectedElement.id,
          };
          return;
        }
      }

      const hit = findTopElementAt(elements, worldPt);
      setSelectedId(hit?.id ?? null);
      if (hit && hit.type !== 'freedraw' && hit.type !== 'arrow') {
        dragRef.current = {
          mode: 'move',
          startScreen: screenPt,
          startWorld: worldPt,
          elementId: hit.id,
          originX: hit.x,
          originY: hit.y,
        };
      }
      return;
    }

    const snappedX = snapToGrid(worldPt.x, viewState.gridSnap);
    const snappedY = snapToGrid(worldPt.y, viewState.gridSnap);

    if (tool === 'text') {
      const newText: CanvasElement = {
        id: `txt-${Date.now()}`,
        type: 'text',
        x: snappedX,
        y: snappedY,
        width: 160,
        height: 36,
        text: 'Yeni Etiket',
        stroke: strokeColor,
        fill: 'none',
        strokeWidth: 1.5,
      };
      commitElements([...elements, newText]);
      setSelectedId(newText.id);
      setTool('select');
      return;
    }

    if (tool === 'freedraw') {
      const temp: CanvasElement = {
        id: `free-${Date.now()}`,
        type: 'freedraw',
        x: worldPt.x,
        y: worldPt.y,
        width: 1,
        height: 1,
        stroke: strokeColor,
        fill: 'none',
        strokeWidth: 2.5,
        points: [worldPt],
      };
      dragRef.current = { mode: 'freedraw', startScreen: screenPt, startWorld: worldPt, tempEl: temp };
      setDraftElement(temp);
      return;
    }

    if (tool === 'arrow') {
      const hit = findTopElementAt(elements, worldPt);
      const startPt = hit && hit.type !== 'arrow' ? getElementCenter(hit) : { x: snappedX, y: snappedY };
      const temp: CanvasElement = {
        id: `arr-${Date.now()}`,
        type: 'arrow',
        x: startPt.x,
        y: startPt.y,
        width: 0,
        height: 0,
        endX: worldPt.x,
        endY: worldPt.y,
        fromId: hit && hit.type !== 'arrow' ? hit.id : undefined,
        stroke: strokeColor,
        fill: 'none',
        strokeWidth: 2,
      };
      dragRef.current = {
        mode: 'draw_arrow',
        startScreen: screenPt,
        startWorld: startPt,
        fromId: temp.fromId,
        tempEl: temp,
      };
      setDraftElement(temp);
      return;
    }

    const defaultText =
      tool === 'diamond' ? 'Karar?' : tool === 'sticky' ? 'Hızlı not' : tool === 'ellipse' ? 'Çıktı' : 'Adım';
    const temp: CanvasElement = {
      id: `node-${Date.now()}`,
      type: tool,
      x: snappedX,
      y: snappedY,
      width: 160,
      height: tool === 'diamond' ? 100 : tool === 'sticky' ? 100 : 72,
      text: defaultText,
      stroke: tool === 'sticky' ? '#CA8A04' : strokeColor,
      fill: tool === 'sticky' ? '#FEF9C3' : fillColor,
      strokeWidth: 2,
    };
    dragRef.current = { mode: 'draw_shape', startScreen: screenPt, startWorld: { x: snappedX, y: snappedY }, tempEl: temp };
    setDraftElement(temp);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag.mode === 'none') return;
    const screenPt = getLocalScreenPoint(e);
    const worldPt = screenToWorld(screenPt.x, screenPt.y, viewState);

    if (drag.mode === 'pan') {
      setViewState({
        ...viewState,
        offsetX: (drag.originX ?? 0) + (screenPt.x - drag.startScreen.x),
        offsetY: (drag.originY ?? 0) + (screenPt.y - drag.startScreen.y),
      });
      return;
    }

    if (drag.mode === 'move' && drag.elementId) {
      const dx = worldPt.x - drag.startWorld.x;
      const dy = worldPt.y - drag.startWorld.y;
      const nx = snapToGrid((drag.originX ?? 0) + dx, viewState.gridSnap);
      const ny = snapToGrid((drag.originY ?? 0) + dy, viewState.gridSnap);
      setHistory((prev) => ({
        ...prev,
        present: prev.present.map((el) => (el.id === drag.elementId ? { ...el, x: nx, y: ny } : el)),
      }));
      return;
    }

    if ((drag.mode === 'relink_start' || drag.mode === 'relink_end') && drag.elementId) {
      const sx = snapToGrid(worldPt.x, viewState.gridSnap);
      const sy = snapToGrid(worldPt.y, viewState.gridSnap);
      setHistory((prev) => ({
        ...prev,
        present: prev.present.map((el) => {
          if (el.id !== drag.elementId) return el;
          return drag.mode === 'relink_start'
            ? { ...el, x: sx, y: sy, fromId: undefined }
            : { ...el, endX: sx, endY: sy, toId: undefined };
        }),
      }));
      return;
    }

    if (drag.mode === 'freedraw' && drag.tempEl) {
      const updated = { ...drag.tempEl, points: [...(drag.tempEl.points ?? []), worldPt] };
      drag.tempEl = updated;
      setDraftElement(updated);
      return;
    }

    if (drag.mode === 'draw_arrow' && drag.tempEl) {
      const updated = {
        ...drag.tempEl,
        endX: snapToGrid(worldPt.x, viewState.gridSnap),
        endY: snapToGrid(worldPt.y, viewState.gridSnap),
      };
      drag.tempEl = updated;
      setDraftElement(updated);
      return;
    }

    if (drag.mode === 'draw_shape' && drag.tempEl) {
      const w = snapToGrid(worldPt.x - drag.startWorld.x, viewState.gridSnap);
      const h = snapToGrid(worldPt.y - drag.startWorld.y, viewState.gridSnap);
      const updated = {
        ...drag.tempEl,
        x: w >= 0 ? drag.startWorld.x : drag.startWorld.x + w,
        y: h >= 0 ? drag.startWorld.y : drag.startWorld.y + h,
        width: Math.max(40, Math.abs(w) || drag.tempEl.width),
        height: Math.max(40, Math.abs(h) || drag.tempEl.height),
      };
      drag.tempEl = updated;
      setDraftElement(updated);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag.mode === 'none') return;
    const screenPt = getLocalScreenPoint(e);
    const worldPt = screenToWorld(screenPt.x, screenPt.y, viewState);

    if (drag.mode === 'move' && activeDiagram) {
      onSaveDiagram(activeDiagram.id, { elements: history.present, viewState });
    } else if ((drag.mode === 'relink_start' || drag.mode === 'relink_end') && drag.elementId) {
      const shapes = elements.filter((el) => el.type !== 'arrow' && el.type !== 'freedraw');
      const hit = findTopElementAt(shapes, worldPt);
      const next = elements.map((el) => {
        if (el.id !== drag.elementId) return el;
        if (drag.mode === 'relink_start') {
          if (hit && hit.id !== el.toId) {
            const pt = getElementCenter(hit);
            return { ...el, x: pt.x, y: pt.y, fromId: hit.id };
          }
          return { ...el, x: worldPt.x, y: worldPt.y, fromId: undefined };
        }
        if (hit && hit.id !== el.fromId) {
          const pt = getElementCenter(hit);
          return { ...el, endX: pt.x, endY: pt.y, toId: hit.id };
        }
        return { ...el, endX: worldPt.x, endY: worldPt.y, toId: undefined };
      });
      commitElements(next);
    } else if ((drag.mode === 'draw_shape' || drag.mode === 'freedraw') && drag.tempEl) {
      commitElements([...elements, drag.tempEl]);
      setSelectedId(drag.tempEl.id);
    } else if (drag.mode === 'draw_arrow' && drag.tempEl) {
      const shapes = elements.filter((el) => el.type !== 'arrow' && el.type !== 'freedraw');
      const endHit = findTopElementAt(shapes, worldPt);
      const finalArrow = { ...drag.tempEl };
      if (drag.fromId) {
        const fromEl = elements.find((el) => el.id === drag.fromId);
        if (fromEl) {
          const anchor = getArrowAnchor(fromEl, endHit ? getElementCenter(endHit) : worldPt);
          finalArrow.x = anchor.x;
          finalArrow.y = anchor.y;
        }
      }
      if (endHit && endHit.id !== drag.fromId) {
        const endAnchor = getArrowAnchor(endHit, { x: finalArrow.x, y: finalArrow.y });
        finalArrow.toId = endHit.id;
        finalArrow.endX = endAnchor.x;
        finalArrow.endY = endAnchor.y;
      }
      commitElements([...elements, finalArrow]);
      setSelectedId(finalArrow.id);
    }

    dragRef.current = { mode: 'none', startScreen: { x: 0, y: 0 }, startWorld: { x: 0, y: 0 } };
    setDraftElement(null);
  };

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    const screenPt = { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
    const worldPt = screenToWorld(screenPt.x, screenPt.y, viewState);
    const hit = findTopElementAt(elements, worldPt);
    if (hit) beginInlineEdit(hit);
  };

  const handleApplyTemplate = () => {
    if (!activeDiagram) return;
    const proj = projects.find((p) => p.id === activeDiagram.projectId);
    const rawTpl = buildPlanBFlowTemplate(proj?.title);
    let offsetY = 0;
    if (elements.length > 0) {
      let maxY = 0;
      for (const el of elements) {
        const bottom =
          el.type === 'arrow'
            ? Math.max(el.y, el.endY ?? el.y)
            : el.type === 'freedraw' && el.points?.length
              ? Math.max(...el.points.map((pt) => pt.y))
              : el.y + el.height;
        if (bottom > maxY) maxY = bottom;
      }
      offsetY = Math.round(maxY + 72);
    }
    const tpl = rawTpl.map((el) => ({
      ...el,
      y: el.y + offsetY,
      ...(typeof el.endY === 'number' ? { endY: el.endY + offsetY } : {}),
    }));
    commitElements([...elements, ...tpl]);
    if (offsetY > 0) {
      setViewState((prev) => ({ ...prev, offsetY: Math.round(-offsetY * prev.zoom + 30) }));
    }
    setSaveFeedback('Plan B şablonu eklendi.');
    setTimeout(() => setSaveFeedback(''), 2000);
  };

  const handleAiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    if (!isAuthenticated && onRequireSignIn) {
      onRequireSignIn();
      return;
    }
    if (!onGenerateDiagram) return;
    setAiBusy(true);
    try {
      await onGenerateDiagram(aiPrompt.trim(), newProjectId ? Number(newProjectId) : activeDiagram?.projectId ?? null, newVisibility);
      setAiPrompt('');
      setShowAiBar(false);
    } finally {
      setAiBusy(false);
    }
  };

  const handleSave = () => {
    if (!activeDiagram) return;
    onSaveDiagram(activeDiagram.id, { elements, viewState });
    setSaveFeedback('Kanvas kaydedildi.');
    setTimeout(() => setSaveFeedback(''), 1800);
  };

  const handleExportSvg = () => {
    if (!activeDiagram) return;
    const svg = serializeDiagramToSvg(activeDiagram.title, elements);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDiagram.title.replace(/\s+/g, '-').toLowerCase()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    if (!activeDiagram) return;
    const blob = new Blob([JSON.stringify({ title: activeDiagram.title, elements, viewState }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDiagram.title.replace(/\s+/g, '-').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onCreateDiagram(newTitle.trim(), newProjectId ? Number(newProjectId) : null, newVisibility);
    setNewTitle('');
    setShowCreateBar(false);
  };

  const renderElement = (el: CanvasElement, isDraft = false) => {
    const isSel = el.id === selectedId && !isDraft;
    const dash = viewState.handDrawn ? '6 2' : undefined;
    const linkedStage = el.linkedStageId ? stageById.get(el.linkedStageId) : undefined;

    const selOutline = isSel && el.type !== 'arrow' && el.type !== 'freedraw' && (
      <rect
        x={el.x - 5}
        y={el.y - 5}
        width={el.width + 10}
        height={el.height + 10}
        rx={8}
        fill="none"
        stroke="#0F62FE"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
    );

    if (el.type === 'arrow') {
      const { sx, sy, ex, ey } = resolveArrowEndpoints(el, elements);
      return (
        <g key={el.id} opacity={isDraft ? 0.7 : 1}>
          <line
            className="diagram-edge"
            x1={sx}
            y1={sy}
            x2={ex}
            y2={ey}
            stroke={el.stroke}
            strokeWidth={isSel ? el.strokeWidth + 1.2 : el.strokeWidth}
            markerEnd="url(#meridyenArrow)"
          />
          {el.text && (
            <text
              className="diagram-edge-label"
              x={(sx + ex) / 2}
              y={(sy + ey) / 2 - 8}
              textAnchor="middle"
              fontSize={12}
              fontWeight={600}
              fill={el.stroke}
            >
              {el.text}
            </text>
          )}
          {isSel && (
            <>
              <circle cx={sx} cy={sy} r={6} fill="#FFFFFF" stroke="#0F62FE" strokeWidth={2} style={{ cursor: 'crosshair' }} />
              <circle cx={ex} cy={ey} r={6} fill="#0F62FE" stroke="#FFFFFF" strokeWidth={2} style={{ cursor: 'crosshair' }} />
            </>
          )}
        </g>
      );
    }

    if (el.type === 'freedraw' && el.points) {
      return (
        <path
          key={el.id}
          className="diagram-edge"
          d={buildFreedrawPath(el.points)}
          fill="none"
          stroke={el.stroke}
          strokeWidth={isSel ? el.strokeWidth + 1 : el.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    if (el.type === 'text') {
      return (
        <g key={el.id} style={{ cursor: tool === 'select' ? 'move' : 'default' }}>
          {selOutline}
          <text
            className="diagram-edge-label"
            x={el.x}
            y={el.y + 20}
            fontSize={16}
            fontWeight={600}
            fill={el.stroke}
          >
            {el.text}
          </text>
        </g>
      );
    }

    const lines = (el.text ?? '').split('\n');
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;

    return (
      <g key={el.id} opacity={isDraft ? 0.75 : 1} style={{ cursor: tool === 'select' ? 'move' : 'default' }}>
        {selOutline}
        {(el.type === 'rect' || el.type === 'sticky') && (
          <rect
            x={el.x}
            y={el.y}
            width={el.width}
            height={el.height}
            rx={el.type === 'sticky' ? 4 : 10}
            fill={el.fill}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth}
            strokeDasharray={dash}
          />
        )}
        {el.type === 'ellipse' && (
          <ellipse
            cx={cx}
            cy={cy}
            rx={el.width / 2}
            ry={el.height / 2}
            fill={el.fill}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth}
            strokeDasharray={dash}
          />
        )}
        {el.type === 'diamond' && (
          <polygon
            points={`${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`}
            fill={el.fill}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth}
            strokeDasharray={dash}
          />
        )}
        {lines.map((line, i) => (
          <text
            key={i}
            x={cx}
            y={cy + (i - (lines.length - 1) / 2) * 16 + 4}
            textAnchor="middle"
            fontSize={el.type === 'diamond' ? 12 : 13}
            fontWeight={500}
            fill="#0F172A"
            pointerEvents="none"
          >
            {line}
          </text>
        ))}
        {linkedStage && (
          <g pointerEvents="none">
            <rect
              x={el.x + el.width - 24}
              y={el.y - 10}
              width={20}
              height={18}
              rx={5}
              fill="#0F62FE"
            />
            <text
              x={el.x + el.width - 14}
              y={el.y + 3}
              textAnchor="middle"
              fontSize={10}
              fontWeight={700}
              fill="#FFFFFF"
            >
              ↗
            </text>
          </g>
        )}
      </g>
    );
  };

  const editingEl = editingNodeId ? elements.find((e) => e.id === editingNodeId) : null;
  const editOverlayPos = editingEl
    ? {
        left:
          (editingEl.type === 'arrow'
            ? (editingEl.x + (editingEl.endX ?? editingEl.x)) / 2 - 70
            : editingEl.x) *
            viewState.zoom +
          viewState.offsetX,
        top:
          (editingEl.type === 'arrow'
            ? (editingEl.y + (editingEl.endY ?? editingEl.y)) / 2 - 20
            : editingEl.y) *
            viewState.zoom +
          viewState.offsetY,
        width: Math.max(120, (editingEl.type === 'arrow' ? 140 : editingEl.width) * viewState.zoom),
        height: Math.max(44, (editingEl.type === 'arrow' ? 40 : editingEl.height) * viewState.zoom),
      }
    : null;

  const activeVis: VisibilityScope = activeDiagram?.visibility ?? 'shared';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between border-b border-[var(--line)] pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Diyagram Kanvası
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Çift tıklayarak metin düzenleyin, seçili okların uçlarını sürükleyip yeniden bağlayın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface-2)]">
            {[
              { key: 'all' as const, label: 'Tümü' },
              { key: 'shared' as const, label: 'Ortak' },
              { key: 'personal' as const, label: 'Kişisel' },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setVisFilter(f.key)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  visFilter === f.key
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--muted)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <label className="sr-only" htmlFor="diagram-select">Aktif diyagram</label>
          <select
            id="diagram-select"
            value={activeDiagram?.id ?? ''}
            onChange={(e) => onSelectDiagram(Number(e.target.value))}
            className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] max-w-[220px]"
          >
            {filteredDiagrams.map((d) => (
              <option key={d.id} value={d.id}>
                {d.visibility === 'personal' ? '🔒 ' : ''}{d.title}
              </option>
            ))}
          </select>

          {activeDiagram && (
            <button
              type="button"
              onClick={() =>
                onSaveDiagram(activeDiagram.id, {
                  visibility: activeVis === 'personal' ? 'shared' : 'personal',
                })
              }
              title="Görünürlüğü değiştir (Kişisel / Ortak)"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap"
            >
              {activeVis === 'personal' ? <Lock className="h-3.5 w-3.5 text-amber-600" /> : <Users className="h-3.5 w-3.5 text-[var(--accent)]" />}
              <span>{activeVis === 'personal' ? 'Kişisel' : 'Ortak'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setShowCreateBar((v) => !v);
              setShowAiBar(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Yeni Kanvas</span>
          </button>

          {onGenerateDiagram && (
            <button
              type="button"
              onClick={() => {
                setShowAiBar((v) => !v);
                setShowCreateBar(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--wood-dark)]/40 bg-[var(--surface-2)] dark:bg-[var(--surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] dark:text-[var(--accent)] hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI ile Çiz</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saveFeedback || 'Kaydet'}</span>
          </button>
        </div>
      </div>

      {showCreateBar && (
        <form onSubmit={handleCreateSubmit} className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-4 flex flex-col sm:flex-row gap-3">
          <input
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Diyagram adı (örn. Veri Hattı Akışı)"
            className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
          />
          <select
            aria-label="Bağlı proje"
            value={newProjectId}
            onChange={(e) => setNewProjectId(e.target.value)}
            className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
          >
            <option value="">Genel kanvas</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
          <select
            aria-label="Kanvas görünürlüğü"
            value={newVisibility}
            onChange={(e) => setNewVisibility(e.target.value as VisibilityScope)}
            className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
          >
            <option value="shared">Ortak (Ekiple paylaş)</option>
            <option value="personal">Kişisel (Sadece ben)</option>
          </select>
          <button type="submit" className="rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            Oluştur
          </button>
        </form>
      )}

      {showAiBar && (
        <form onSubmit={handleAiSubmit} className="rounded-xl border border-[var(--wood-dark)]/30 bg-[var(--surface-2)]/60 dark:bg-[var(--surface-2)]/70 p-4 flex flex-col sm:flex-row gap-3">
          <input
            required
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Çizdirmek istediğiniz akışı yazın (örn. Ödeme hatasında Plan B kuyruk akışı)..."
            className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
          />
          <select
            aria-label="AI diyagram görünürlüğü"
            value={newVisibility}
            onChange={(e) => setNewVisibility(e.target.value as VisibilityScope)}
            className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
          >
            <option value="shared">Ortak Kanvas</option>
            <option value="personal">Kişisel Kanvas</option>
          </select>
          <button
            type="submit"
            disabled={aiBusy}
            className="rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {aiBusy ? 'Çiziliyor...' : 'Diyagram Üret'}
          </button>
        </form>
      )}

      <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-2 bg-slate-50/70 dark:bg-[var(--surface)]/40">
          <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Çizim araçları">
            {TOOL_BUTTONS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-pressed={tool === key}
                onClick={() => setTool(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tool === key
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={handleApplyTemplate}
              title="Fikir -> Karar -> Ana Plan / Plan B şablonu ekle"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)] ml-1 whitespace-nowrap"
            >
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Plan B Şablonu</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Geri al"
              disabled={history.past.length === 0}
              onClick={() => setHistory((h) => undoHistory(h))}
              className="rounded-lg p-1.5 text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)] disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="İleri al"
              disabled={history.future.length === 0}
              onClick={() => setHistory((h) => redoHistory(h))}
              className="rounded-lg p-1.5 text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)] disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Izgaraya yapıştır"
              aria-pressed={viewState.gridSnap}
              onClick={() => setViewState((v) => ({ ...v, gridSnap: !v.gridSnap }))}
              className={`rounded-lg p-1.5 transition-colors ${
                viewState.gridSnap
                  ? 'bg-[var(--surface-2)] dark:bg-[var(--surface-2)] text-[var(--accent)]'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)]'
              }`}
            >
              <Grid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewState((v) => ({ ...v, handDrawn: !v.handDrawn }))}
              className="rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)] whitespace-nowrap"
            >
              {viewState.handDrawn ? 'Eskiz' : 'Mimari'}
            </button>
            <button
              type="button"
              aria-label="Uzaklaştır"
              onClick={() => setViewState((v) => ({ ...v, zoom: clampZoom(v.zoom - 0.15) }))}
              className="rounded-lg p-1.5 text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono text-[11px] text-[var(--ink-2)] tabular-nums w-11 text-center">
              %{Math.round(viewState.zoom * 100)}
            </span>
            <button
              type="button"
              aria-label="Yakınlaştır"
              onClick={() => setViewState((v) => ({ ...v, zoom: clampZoom(v.zoom + 0.15) }))}
              className="rounded-lg p-1.5 text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 dark:hover:bg-[var(--surface-2)]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleExportSvg}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] ml-1"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>SVG</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)]"
            >
              <span>JSON</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px]">
          <div
            className="relative h-[500px] sm:h-[560px] overflow-hidden canvas-grid"
            style={{ backgroundSize: `${20 * viewState.zoom}px ${20 * viewState.zoom}px` }}
          >
            <svg
              ref={svgRef}
              data-testid="diagram-canvas-surface"
              data-node-count={elements.length}
              className="w-full h-full touch-none select-none"
              style={{
                cursor: tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair',
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onDoubleClick={handleDoubleClick}
            >
              <defs>
                <marker id="meridyenArrow" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
                  <polygon points="0 0, 10 3.5, 0 7" fill="#334155" />
                </marker>
              </defs>
              <g transform={`translate(${viewState.offsetX}, ${viewState.offsetY}) scale(${viewState.zoom})`}>
                {elements.map((el) => renderElement(el))}
                {draftElement && renderElement(draftElement, true)}
              </g>
            </svg>

            {editingEl && editOverlayPos && (
              <textarea
                autoFocus
                aria-label="Öğe metnini düzenle"
                value={editingText}
                onChange={(e) => setEditingText(e.target.value)}
                onBlur={finishInlineEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingNodeId(null);
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') finishInlineEdit();
                }}
                style={{
                  left: `${editOverlayPos.left}px`,
                  top: `${editOverlayPos.top}px`,
                  width: `${editOverlayPos.width}px`,
                  height: `${editOverlayPos.height}px`,
                }}
                className="absolute z-20 rounded-lg border-2 border-[var(--wood-dark)] bg-white text-[var(--ink)] text-xs font-medium text-center p-2 shadow-lg outline-none resize-none"
              />
            )}

            <div className="pointer-events-none absolute bottom-3 left-3 text-xs font-mono text-[var(--muted)] tabular-nums bg-white/85 dark:bg-[var(--surface)]/85 px-2.5 py-1 rounded-md border border-[var(--line)]">
              {elements.length} öğe · {activeVis === 'personal' ? 'Kişisel' : 'Ortak'} · {activeDiagram?.title ?? 'Boş kanvas'}
            </div>
          </div>

          <aside className="border-t lg:border-t-0 lg:border-l border-[var(--line)] p-4 space-y-5 bg-[var(--surface)]">
            <div>
              <div className="text-xs font-semibold text-[var(--ink-2)] mb-2">Çizgi Rengi</div>
              <div className="flex flex-wrap gap-2">
                {STROKE_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Çizgi rengi ${hex}`}
                    onClick={() => {
                      setStrokeColor(hex);
                      if (selectedElement) {
                        commitElements(elements.map((el) => (el.id === selectedElement.id ? { ...el, stroke: hex } : el)));
                      }
                    }}
                    className={`h-6 w-6 rounded-full border-2 ${strokeColor === hex ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-[var(--ink-2)] mb-2">Dolgu Rengi</div>
              <div className="flex flex-wrap gap-2">
                {FILL_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Dolgu rengi ${hex}`}
                    onClick={() => {
                      setFillColor(hex);
                      if (selectedElement && selectedElement.type !== 'arrow' && selectedElement.type !== 'freedraw') {
                        commitElements(elements.map((el) => (el.id === selectedElement.id ? { ...el, fill: hex } : el)));
                      }
                    }}
                    className={`h-6 w-6 rounded-full border ${fillColor === hex ? 'border-[var(--wood-dark)] ring-2 ring-[var(--focus)]/40' : 'border-[var(--line)] dark:border-slate-600'}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {selectedElement ? (
              <div className="border-t border-[var(--line)] pt-4 space-y-3">
                <div className="text-xs font-semibold text-[var(--ink-2)]">Seçili Öğe</div>
                <div>
                  <label htmlFor="canvas-el-text" className="block text-[11px] text-[var(--muted)] mb-1">
                    Etiket Metni
                  </label>
                  <textarea
                    id="canvas-el-text"
                    rows={3}
                    value={selectedElement.text ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHistory((h) => ({
                        ...h,
                        present: h.present.map((el) => (el.id === selectedElement.id ? { ...el, text: val } : el)),
                      }));
                    }}
                    onBlur={() => activeDiagram && onSaveDiagram(activeDiagram.id, { elements, viewState })}
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                  />
                </div>

                {selectedElement.type !== 'arrow' && selectedElement.type !== 'freedraw' && (
                  <div className="space-y-1.5">
                    <label htmlFor="canvas-stage-link" className="flex items-center gap-1 text-[11px] text-[var(--muted)]">
                      <Link2 className="h-3 w-3" aria-hidden="true" />
                      <span>Bağlı Proje Aşaması</span>
                    </label>
                    <select
                      id="canvas-stage-link"
                      value={selectedElement.linkedStageId ?? ''}
                      onChange={(e) => {
                        const stageId = e.target.value ? Number(e.target.value) : null;
                        commitElements(
                          elements.map((el) =>
                            el.id === selectedElement.id ? { ...el, linkedStageId: stageId } : el
                          )
                        );
                      }}
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 py-1.5 text-xs text-[var(--ink)]"
                    >
                      <option value="">Bağlantı yok</option>
                      {allStages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.projectTitle.slice(0, 18)} — {st.title}
                        </option>
                      ))}
                    </select>
                    {selectedElement.linkedStageId && stageById.get(selectedElement.linkedStageId) && onOpenProject && (
                      <button
                        type="button"
                        onClick={() => {
                          const st = stageById.get(selectedElement.linkedStageId!);
                          if (st) onOpenProject(st.projectId);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] dark:text-[var(--accent)] hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        <span>Bağlı projeyi aç</span>
                      </button>
                    )}
                  </div>
                )}

                {selectedElement.type === 'arrow' && (
                  <p className="text-[11px] text-[var(--muted)]">
                    Okun başlangıç (beyaz) veya bitiş (mavi) ucunu sürükleyip başka bir şekle yeniden bağlayabilirsiniz.
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    commitElements(elements.filter((el) => el.id !== selectedElement.id));
                    setSelectedId(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Öğeyi Sil</span>
                </button>
              </div>
            ) : (
              <div className="border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)] leading-relaxed">
                Bir şekle tıklayıp aşamaya bağlayın, çift tıklayıp metnini doğrudan değiştirin veya üstten <strong>Plan B Şablonu</strong> ekleyin.
              </div>
            )}

            {activeDiagram && diagrams.length > 1 && (
              <div className="border-t border-[var(--line)] pt-4">
                <button
                  type="button"
                  onClick={() => onDeleteDiagram(activeDiagram.id)}
                  className="text-xs text-[var(--muted)] hover:text-red-600 dark:hover:text-red-400"
                >
                  Bu diyagramı sil
                </button>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};
