import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Circle,
  Diamond,
  Download,
  Grid,
  Hand,
  MousePointer2,
  PenTool,
  Redo2,
  Save,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CallBoardCursor,
  CallSharedBoardState,
  CanvasElement,
  CanvasElementType,
  CanvasPoint,
  CanvasViewState,
  DiagramRecord,
} from '../types';
import {
  GRID_SIZE,
  buildFreedrawPath,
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

type BoardTool = 'select' | 'pan' | CanvasElementType;

interface MeetingCollabBoardProps {
  board: CallSharedBoardState;
  cursors: CallBoardCursor[];
  diagrams: DiagramRecord[];
  selectedProjectId: number | null;
  myPeerId: string | null;
  onSyncBoard: (patch: {
    diagramId?: number | null;
    title?: string;
    elements: CanvasElement[];
  }) => void;
  onCursorMove: (point: { x: number; y: number }) => void;
  onSaveExisting: (
    id: number,
    patch: { title?: string; elements: CanvasElement[]; viewState?: CanvasViewState }
  ) => Promise<void> | void;
  onSaveAsNew: (
    title: string,
    projectId: number | null,
    elements: CanvasElement[],
    viewState: CanvasViewState
  ) => Promise<number | null>;
  onClose: () => void;
  onToast: (message: string) => void;
}

const MAX_SYNC_ELEMENTS = 200;
const MAX_SYNC_POINTS = 350;
const CURSOR_STALE_MS = 3500;

const STROKE_SWATCHES = ['#1E293B', '#0F62FE', '#EA580C', '#15803D', '#B91C1C', '#7C3AED'];
const FILL_SWATCHES = ['#EFF6FF', '#FEF9C3', '#DCFCE7', '#FEE2E2', '#F3E8FF', '#FFFFFF'];

function downsamplePoints(points: CanvasPoint[], maxPoints = MAX_SYNC_POINTS): CanvasPoint[] {
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const out: CanvasPoint[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}

function makeElementId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function createDefaultViewState(): CanvasViewState {
  return { offsetX: 60, offsetY: 50, zoom: 1, gridSnap: true, handDrawn: false };
}

function getCursorColor(devKey: string): string {
  return devKey === 'dev2' ? '#10B981' : '#FF7A45';
}

function resolveArrowEndpoints(
  el: CanvasElement,
  elements: CanvasElement[]
): { x1: number; y1: number; x2: number; y2: number } {
  let x1 = el.x;
  let y1 = el.y;
  let x2 = el.endX ?? el.x + el.width;
  let y2 = el.endY ?? el.y + el.height;

  const fromEl = el.fromId ? elements.find((item) => item.id === el.fromId) : undefined;
  const toEl = el.toId ? elements.find((item) => item.id === el.toId) : undefined;

  if (fromEl && toEl) {
    const startAnchor = getArrowAnchor(fromEl, getElementCenter(toEl));
    const endAnchor = getArrowAnchor(toEl, getElementCenter(fromEl));
    x1 = startAnchor.x;
    y1 = startAnchor.y;
    x2 = endAnchor.x;
    y2 = endAnchor.y;
  } else if (fromEl) {
    const startAnchor = getArrowAnchor(fromEl, { x: x2, y: y2 });
    x1 = startAnchor.x;
    y1 = startAnchor.y;
  } else if (toEl) {
    const endAnchor = getArrowAnchor(toEl, { x: x1, y: y1 });
    x2 = endAnchor.x;
    y2 = endAnchor.y;
  }

  return { x1, y1, x2, y2 };
}

function isBoxElement(type: CanvasElementType): boolean {
  return type === 'rect' || type === 'ellipse' || type === 'diamond' || type === 'sticky';
}

export function MeetingCollabBoard({
  board,
  cursors,
  diagrams,
  selectedProjectId,
  myPeerId,
  onSyncBoard,
  onCursorMove,
  onSaveExisting,
  onSaveAsNew,
  onClose,
  onToast,
}: MeetingCollabBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastRemoteVersionRef = useRef<number>(board.version);
  const lastCursorSentAtRef = useRef<number>(0);

  const [tool, setTool] = useState<BoardTool>('select');
  const [strokeColor, setStrokeColor] = useState<string>('#0F62FE');
  const [fillColor, setFillColor] = useState<string>('#EFF6FF');
  const [titleDraft, setTitleDraft] = useState<string>(board.title || 'Toplantı Diyagram Tahtası');
  const [linkedDiagramId, setLinkedDiagramId] = useState<number | null>(board.diagramId ?? null);
  const [view, setView] = useState<CanvasViewState>(createDefaultViewState);
  const [history, setHistory] = useState<HistoryState<CanvasElement[]>>(() => ({
    past: [],
    present: board.elements ?? [],
    future: [],
  }));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const dragRef = useRef<
    | { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
    | { kind: 'move'; id: string; startWorld: CanvasPoint; origEl: CanvasElement; dirty: boolean }
    | { kind: 'draw-box'; elId: string; type: CanvasElementType; startWorld: CanvasPoint }
    | { kind: 'draw-arrow'; elId: string; fromId?: string; startWorld: CanvasPoint }
    | { kind: 'freedraw'; elId: string; points: CanvasPoint[] }
    | null
  >(null);

  const elements = history.present;
  const elementsRef = useRef<CanvasElement[]>(elements);
  useEffect(() => {
    elementsRef.current = elements;
  }, [elements]);

  const titleRef = useRef(titleDraft);
  useEffect(() => {
    titleRef.current = titleDraft;
  }, [titleDraft]);

  const linkedDiagramIdRef = useRef(linkedDiagramId);
  useEffect(() => {
    linkedDiagramIdRef.current = linkedDiagramId;
  }, [linkedDiagramId]);

  // Periodically tick so stale remote cursors expire smoothly
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 900);
    return () => window.clearInterval(id);
  }, []);

  // Apply incoming remote updates WITHOUT re-emitting onSyncBoard (prevents echo loop)
  useEffect(() => {
    if (board.version === lastRemoteVersionRef.current) return;
    const isFromOtherPeer = !myPeerId || board.updatedByPeerId !== myPeerId;
    lastRemoteVersionRef.current = board.version;
    if (!isFromOtherPeer) return;

    setTitleDraft(board.title || 'Toplantı Diyagram Tahtası');
    setLinkedDiagramId(board.diagramId ?? null);
    if (!dragRef.current) {
      setHistory((prev) => ({
        past: prev.past,
        present: Array.isArray(board.elements) ? board.elements : [],
        future: [],
      }));
    }
  }, [board.version, board.updatedByPeerId, board.title, board.diagramId, board.elements, myPeerId]);

  const emitSync = useCallback(
    (nextElements: CanvasElement[], nextTitle?: string, nextDiagramId?: number | null) => {
      const capped = nextElements.slice(0, MAX_SYNC_ELEMENTS).map((el) =>
        el.type === 'freedraw' && el.points && el.points.length > MAX_SYNC_POINTS
          ? { ...el, points: downsamplePoints(el.points) }
          : el
      );
      onSyncBoard({
        title: nextTitle !== undefined ? nextTitle : titleRef.current,
        diagramId: nextDiagramId !== undefined ? nextDiagramId : linkedDiagramIdRef.current,
        elements: capped,
      });
    },
    [onSyncBoard]
  );

  const commitElements = useCallback(
    (nextElements: CanvasElement[], pushToHistory = true) => {
      const capped = nextElements.slice(0, MAX_SYNC_ELEMENTS);
      setHistory((prev) => (pushToHistory ? pushHistory(prev, capped) : { ...prev, present: capped }));
      emitSync(capped);
    },
    [emitSync]
  );

  const getLocalScreenPoint = useCallback((clientX: number, clientY: number): CanvasPoint => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (!prev.past.length) return prev;
      const next = undoHistory(prev);
      emitSync(next.present);
      return next;
    });
    setSelectedId(null);
  }, [emitSync]);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (!prev.future.length) return prev;
      const next = redoHistory(prev);
      emitSync(next.present);
      return next;
    });
    setSelectedId(null);
  }, [emitSync]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    const next = elementsRef.current.filter(
      (el) => el.id !== selectedId && el.fromId !== selectedId && el.toId !== selectedId
    );
    commitElements(next, true);
    setSelectedId(null);
    setEditingId(null);
  }, [selectedId, commitElements]);

  // Keyboard shortcuts while editing board
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput || editingId) return;

      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (ev.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedId) {
        ev.preventDefault();
        handleDeleteSelected();
      }
      if (ev.key === 'Escape') {
        setSelectedId(null);
        setTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingId, selectedId, handleUndo, handleRedo, handleDeleteSelected]);

  const startTextEdit = useCallback((el: CanvasElement) => {
    setSelectedId(el.id);
    setEditingId(el.id);
    setEditingText(el.text ?? '');
  }, []);

  const commitTextEdit = useCallback(() => {
    if (!editingId) return;
    const targetId = editingId;
    const trimmed = editingText;
    setEditingId(null);
    const next = elementsRef.current.map((el) => (el.id === targetId ? { ...el, text: trimmed } : el));
    commitElements(next, true);
  }, [editingId, editingText, commitElements]);

  const handlePointerDown = useCallback(
    (ev: React.PointerEvent<SVGSVGElement>) => {
      if (editingId) {
        commitTextEdit();
      }
      if (ev.button === 1 || tool === 'pan') {
        dragRef.current = {
          kind: 'pan',
          startX: ev.clientX,
          startY: ev.clientY,
          origX: view.offsetX,
          origY: view.offsetY,
        };
        ev.currentTarget.setPointerCapture(ev.pointerId);
        return;
      }

      const screenPt = getLocalScreenPoint(ev.clientX, ev.clientY);
      const rawWorld = screenToWorld(screenPt.x, screenPt.y, view);
      const world = {
        x: snapToGrid(rawWorld.x, view.gridSnap),
        y: snapToGrid(rawWorld.y, view.gridSnap),
      };

      if (tool === 'select') {
        const hit = findTopElementAt(elementsRef.current, rawWorld);
        if (hit) {
          setSelectedId(hit.id);
          dragRef.current = {
            kind: 'move',
            id: hit.id,
            startWorld: rawWorld,
            origEl: hit,
            dirty: false,
          };
          ev.currentTarget.setPointerCapture(ev.pointerId);
        } else {
          setSelectedId(null);
          dragRef.current = {
            kind: 'pan',
            startX: ev.clientX,
            startY: ev.clientY,
            origX: view.offsetX,
            origY: view.offsetY,
          };
          ev.currentTarget.setPointerCapture(ev.pointerId);
        }
        return;
      }

      if (tool === 'text') {
        const id = makeElementId('txt');
        const newEl: CanvasElement = {
          id,
          type: 'text',
          x: world.x,
          y: world.y,
          width: 140,
          height: 36,
          text: 'Başlık',
          stroke: strokeColor,
          fill: 'transparent',
          strokeWidth: 2,
        };
        commitElements([...elementsRef.current, newEl], true);
        setSelectedId(id);
        setEditingId(id);
        setEditingText('Başlık');
        setTool('select');
        return;
      }

      if (tool === 'freedraw') {
        const id = makeElementId('pen');
        const startPt = { x: Math.round(rawWorld.x), y: Math.round(rawWorld.y) };
        const newEl: CanvasElement = {
          id,
          type: 'freedraw',
          x: startPt.x,
          y: startPt.y,
          width: 0,
          height: 0,
          points: [startPt],
          stroke: strokeColor,
          fill: 'none',
          strokeWidth: 2.5,
        };
        setHistory((prev) => pushHistory(prev, [...prev.present, newEl]));
        dragRef.current = { kind: 'freedraw', elId: id, points: [startPt] };
        ev.currentTarget.setPointerCapture(ev.pointerId);
        return;
      }

      if (tool === 'arrow') {
        const id = makeElementId('arr');
        const hitFrom = findTopElementAt(
          elementsRef.current.filter((e) => isBoxElement(e.type)),
          rawWorld
        );
        const startPt = hitFrom ? getElementCenter(hitFrom) : world;
        const newEl: CanvasElement = {
          id,
          type: 'arrow',
          x: startPt.x,
          y: startPt.y,
          width: 0,
          height: 0,
          endX: world.x,
          endY: world.y,
          fromId: hitFrom?.id,
          stroke: strokeColor,
          fill: 'none',
          strokeWidth: 2,
        };
        setHistory((prev) => pushHistory(prev, [...prev.present, newEl]));
        dragRef.current = {
          kind: 'draw-arrow',
          elId: id,
          fromId: hitFrom?.id,
          startWorld: startPt,
        };
        setSelectedId(id);
        ev.currentTarget.setPointerCapture(ev.pointerId);
        return;
      }

      if (isBoxElement(tool)) {
        const id = makeElementId(tool);
        const defaultFill = tool === 'sticky' ? '#FEF9C3' : fillColor;
        const defaultStroke = tool === 'sticky' ? '#CA8A04' : strokeColor;
        const newEl: CanvasElement = {
          id,
          type: tool,
          x: world.x,
          y: world.y,
          width: 1,
          height: 1,
          text: '',
          stroke: defaultStroke,
          fill: defaultFill,
          strokeWidth: 2,
        };
        setHistory((prev) => pushHistory(prev, [...prev.present, newEl]));
        dragRef.current = { kind: 'draw-box', elId: id, type: tool, startWorld: world };
        setSelectedId(id);
        ev.currentTarget.setPointerCapture(ev.pointerId);
      }
    },
    [
      editingId,
      commitTextEdit,
      tool,
      view,
      getLocalScreenPoint,
      strokeColor,
      fillColor,
      commitElements,
    ]
  );

  const handlePointerMove = useCallback(
    (ev: React.PointerEvent<SVGSVGElement>) => {
      const screenPt = getLocalScreenPoint(ev.clientX, ev.clientY);
      const rawWorld = screenToWorld(screenPt.x, screenPt.y, view);

      // Throttled live cursor broadcast (~50ms)
      const now = Date.now();
      if (now - lastCursorSentAtRef.current >= 50) {
        lastCursorSentAtRef.current = now;
        onCursorMove({ x: rawWorld.x, y: rawWorld.y });
      }

      const drag = dragRef.current;
      if (!drag) return;

      if (drag.kind === 'pan') {
        setView((prev) => ({
          ...prev,
          offsetX: drag.origX + (ev.clientX - drag.startX),
          offsetY: drag.origY + (ev.clientY - drag.startY),
        }));
        return;
      }

      if (drag.kind === 'move') {
        const dx = rawWorld.x - drag.startWorld.x;
        const dy = rawWorld.y - drag.startWorld.y;
        const nextX = snapToGrid(drag.origEl.x + dx, view.gridSnap);
        const nextY = snapToGrid(drag.origEl.y + dy, view.gridSnap);
        drag.dirty = true;
        setHistory((prev) => ({
          ...prev,
          present: prev.present.map((el) => {
            if (el.id !== drag.id) return el;
            if (el.type === 'arrow') {
              const origEndX = drag.origEl.endX ?? drag.origEl.x + drag.origEl.width;
              const origEndY = drag.origEl.endY ?? drag.origEl.y + drag.origEl.height;
              return {
                ...el,
                x: nextX,
                y: nextY,
                endX: origEndX + (nextX - drag.origEl.x),
                endY: origEndY + (nextY - drag.origEl.y),
                fromId: undefined,
                toId: undefined,
              };
            }
            if (el.type === 'freedraw' && drag.origEl.points) {
              const offsetDx = nextX - drag.origEl.x;
              const offsetDy = nextY - drag.origEl.y;
              return {
                ...el,
                x: nextX,
                y: nextY,
                points: drag.origEl.points.map((pt) => ({ x: pt.x + offsetDx, y: pt.y + offsetDy })),
              };
            }
            return { ...el, x: nextX, y: nextY };
          }),
        }));
        return;
      }

      if (drag.kind === 'draw-box') {
        const curX = snapToGrid(rawWorld.x, view.gridSnap);
        const curY = snapToGrid(rawWorld.y, view.gridSnap);
        const x = Math.min(drag.startWorld.x, curX);
        const y = Math.min(drag.startWorld.y, curY);
        const w = Math.max(12, Math.abs(curX - drag.startWorld.x));
        const h = Math.max(12, Math.abs(curY - drag.startWorld.y));
        setHistory((prev) => ({
          ...prev,
          present: prev.present.map((el) =>
            el.id === drag.elId ? { ...el, x, y, width: w, height: h } : el
          ),
        }));
        return;
      }

      if (drag.kind === 'draw-arrow') {
        const endX = snapToGrid(rawWorld.x, view.gridSnap);
        const endY = snapToGrid(rawWorld.y, view.gridSnap);
        setHistory((prev) => ({
          ...prev,
          present: prev.present.map((el) =>
            el.id === drag.elId
              ? { ...el, endX, endY, width: endX - el.x, height: endY - el.y }
              : el
          ),
        }));
        return;
      }

      if (drag.kind === 'freedraw') {
        const last = drag.points[drag.points.length - 1];
        const pt = { x: Math.round(rawWorld.x), y: Math.round(rawWorld.y) };
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
          drag.points.push(pt);
          const nextPts =
            drag.points.length > MAX_SYNC_POINTS ? downsamplePoints(drag.points) : [...drag.points];
          setHistory((prev) => ({
            ...prev,
            present: prev.present.map((el) =>
              el.id === drag.elId ? { ...el, points: nextPts } : el
            ),
          }));
        }
      }
    },
    [getLocalScreenPoint, view, onCursorMove]
  );

  const handlePointerUp = useCallback(
    (ev: React.PointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      try {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }

      if (drag.kind === 'pan') return;

      if (drag.kind === 'move') {
        if (drag.dirty) {
          emitSync(elementsRef.current);
        }
        return;
      }

      if (drag.kind === 'draw-box') {
        const next = elementsRef.current.map((el) => {
          if (el.id !== drag.elId) return el;
          const tooSmall = Math.abs(el.width) < 28 || Math.abs(el.height) < 28;
          if (tooSmall) {
            return {
              ...el,
              width: el.type === 'sticky' ? 168 : el.type === 'diamond' ? 148 : 164,
              height: el.type === 'sticky' ? 104 : el.type === 'diamond' ? 104 : 76,
            };
          }
          return el;
        });
        setHistory((prev) => ({ ...prev, present: next }));
        emitSync(next);
        const created = next.find((e) => e.id === drag.elId);
        if (created) {
          setTool('select');
          startTextEdit(created);
        }
        return;
      }

      if (drag.kind === 'draw-arrow') {
        const screenPt = getLocalScreenPoint(ev.clientX, ev.clientY);
        const rawWorld = screenToWorld(screenPt.x, screenPt.y, view);
        const hitTo = findTopElementAt(
          elementsRef.current.filter((e) => isBoxElement(e.type) && e.id !== drag.fromId),
          rawWorld
        );
        const next = elementsRef.current.map((el) => {
          if (el.id !== drag.elId) return el;
          const endX = hitTo ? getElementCenter(hitTo).x : el.endX ?? el.x + 120;
          const endY = hitTo ? getElementCenter(hitTo).y : el.endY ?? el.y;
          const len = Math.hypot(endX - el.x, endY - el.y);
          if (len < 16 && !hitTo) {
            return { ...el, endX: el.x + 130, endY: el.y, width: 130, height: 0 };
          }
          return {
            ...el,
            toId: hitTo?.id,
            endX,
            endY,
            width: endX - el.x,
            height: endY - el.y,
          };
        });
        setHistory((prev) => ({ ...prev, present: next }));
        emitSync(next);
        setTool('select');
        return;
      }

      if (drag.kind === 'freedraw') {
        emitSync(elementsRef.current);
      }
    },
    [emitSync, getLocalScreenPoint, startTextEdit, view]
  );

  const handleLoadExistingDiagram = useCallback(
    (idStr: string) => {
      if (!idStr) return;
      const found = diagrams.find((d) => String(d.id) === idStr);
      if (!found) return;
      const nextElements = Array.isArray(found.elements) ? found.elements : [];
      setTitleDraft(found.title);
      setLinkedDiagramId(found.id);
      if (found.viewState) {
        setView(found.viewState);
      }
      setHistory((prev) => pushHistory(prev, nextElements));
      setSelectedId(null);
      setEditingId(null);
      emitSync(nextElements, found.title, found.id);
      onToast(`"${found.title}" ortak tahtaya yüklendi.`);
    },
    [diagrams, emitSync, onToast]
  );

  const handleSaveToWorkspace = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const cleanTitle = titleDraft.trim() || 'Toplantı Diyagram Tahtası';
      if (linkedDiagramId !== null) {
        await onSaveExisting(linkedDiagramId, {
          title: cleanTitle,
          elements: elementsRef.current,
          viewState: view,
        });
        emitSync(elementsRef.current, cleanTitle, linkedDiagramId);
        onToast(`"${cleanTitle}" güncellendi.`);
      } else {
        const newId = await onSaveAsNew(cleanTitle, selectedProjectId, elementsRef.current, view);
        if (newId !== null) {
          setLinkedDiagramId(newId);
          emitSync(elementsRef.current, cleanTitle, newId);
          onToast(`"${cleanTitle}" diyagramlara kaydedildi.`);
        } else {
          onToast('Diyagram kaydedilemedi.');
        }
      }
    } catch {
      onToast('Diyagram kaydedilirken bir hata oluştu.');
    } finally {
      setSaving(false);
    }
  }, [saving, titleDraft, linkedDiagramId, onSaveExisting, onSaveAsNew, selectedProjectId, view, emitSync, onToast]);

  const handleExportSvg = useCallback(() => {
    const svgText = serializeDiagramToSvg(titleDraft || 'Toplanti_Diyagram', elementsRef.current);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(titleDraft || 'toplanti-tahta').replace(/\s+/g, '_')}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast('SVG dosyası indirildi.');
  }, [titleDraft, onToast]);

  const handleWheel = useCallback((ev: React.WheelEvent<SVGSVGElement>) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.1 : 0.9;
    setView((prev) => ({ ...prev, zoom: clampZoom(prev.zoom * factor) }));
  }, []);

  const visibleCursors = useMemo(
    () =>
      cursors.filter(
        (c) => (!myPeerId || c.peerId !== myPeerId) && nowMs - c.updatedAt <= CURSOR_STALE_MS
      ),
    [cursors, myPeerId, nowMs]
  );

  const editingElement = useMemo(
    () => (editingId ? elements.find((e) => e.id === editingId) ?? null : null),
    [editingId, elements]
  );

  const tools: Array<{ id: BoardTool; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Seç / Taşı', icon: <MousePointer2 className="h-3.5 w-3.5" /> },
    { id: 'pan', label: 'Kaydır', icon: <Hand className="h-3.5 w-3.5" /> },
    { id: 'rect', label: 'Kutu', icon: <Square className="h-3.5 w-3.5" /> },
    { id: 'ellipse', label: 'Elips', icon: <Circle className="h-3.5 w-3.5" /> },
    { id: 'diamond', label: 'Karar', icon: <Diamond className="h-3.5 w-3.5" /> },
    { id: 'sticky', label: 'Not', icon: <StickyNote className="h-3.5 w-3.5" /> },
    { id: 'arrow', label: 'Ok', icon: <ArrowRight className="h-3.5 w-3.5" /> },
    { id: 'freedraw', label: 'Çizim', icon: <PenTool className="h-3.5 w-3.5" /> },
    { id: 'text', label: 'Metin', icon: <Type className="h-3.5 w-3.5" /> },
  ];

  const isEditingBox =
    editingElement &&
    (isBoxElement(editingElement.type) || editingElement.type === 'text' || editingElement.type === 'arrow');

  return (
    <div ref={containerRef} className="absolute inset-0 z-10 flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* BOARD HEADER */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-2.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <input
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => emitSync(elementsRef.current, titleDraft.trim() || 'Toplantı Diyagram Tahtası')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            aria-label="Ortak tahta başlığı"
            className="h-8 min-w-[140px] max-w-[240px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-900 focus:border-[#0F62FE] focus:bg-white focus:outline-none"
          />

          <select
            aria-label="Mevcut diyagram yükle"
            value=""
            onChange={(e) => handleLoadExistingDiagram(e.target.value)}
            className="h-8 max-w-[175px] rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11.5px] font-medium text-slate-700 focus:border-[#0F62FE] focus:outline-none"
          >
            <option value="">Diyagram Yükle...</option>
            {diagrams.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.title}
              </option>
            ))}
          </select>

          {board.updatedByName && (
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 whitespace-nowrap">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {board.updatedByName} düzenledi
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleSaveToWorkspace()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#0F62FE] hover:bg-blue-700 text-white text-[11.5px] font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Kaydediliyor...' : linkedDiagramId !== null ? 'Güncelle' : 'Kaydet'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            title="SVG indir"
            aria-label="SVG indir"
            className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Ortak tahtayı kapat"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-700 text-[11.5px] font-semibold transition-colors whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Kapat</span>
          </button>
        </div>
      </div>

      {/* TOOL PALETTE */}
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {tools.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTool(item.id)}
              title={item.label}
              aria-label={item.label}
              aria-pressed={tool === item.id}
              className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                tool === item.id
                  ? 'bg-[#141928] text-white'
                  : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span className="hidden md:inline">{item.label}</span>
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-slate-300" aria-hidden="true" />

          <div className="flex items-center gap-1" aria-label="Çizgi rengi">
            {STROKE_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setStrokeColor(c);
                  if (selectedId) {
                    const next = elementsRef.current.map((el) =>
                      el.id === selectedId ? { ...el, stroke: c } : el
                    );
                    commitElements(next, true);
                  }
                }}
                aria-label={`Çizgi rengi ${c}`}
                className={`h-4 w-4 rounded-full border transition-transform ${
                  strokeColor === c ? 'scale-125 border-slate-900 ring-1 ring-slate-400' : 'border-white'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <span className="mx-1 h-4 w-px bg-slate-300" aria-hidden="true" />

          <div className="flex items-center gap-1" aria-label="Dolgu rengi">
            {FILL_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setFillColor(c);
                  if (selectedId) {
                    const next = elementsRef.current.map((el) =>
                      el.id === selectedId && isBoxElement(el.type) ? { ...el, fill: c } : el
                    );
                    commitElements(next, true);
                  }
                }}
                aria-label={`Dolgu rengi ${c}`}
                className={`h-4 w-4 rounded border transition-transform ${
                  fillColor === c ? 'scale-125 border-slate-900' : 'border-slate-300'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!history.past.length}
            title="Geri al"
            aria-label="Geri al"
            className="inline-flex items-center justify-center h-7 w-7 rounded-md text-slate-600 hover:bg-slate-200 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!history.future.length}
            title="İleri al"
            aria-label="İleri al"
            className="inline-flex items-center justify-center h-7 w-7 rounded-md text-slate-600 hover:bg-slate-200 disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {selectedId && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              title="Seçili öğeyi sil"
              aria-label="Seçili öğeyi sil"
              className="inline-flex items-center justify-center h-7 w-7 rounded-md text-rose-600 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setView((prev) => ({ ...prev, gridSnap: !prev.gridSnap }))}
            title="Izgaraya hizala"
            aria-label="Izgaraya hizala"
            aria-pressed={view.gridSnap}
            className={`inline-flex items-center justify-center h-7 w-7 rounded-md ${
              view.gridSnap ? 'bg-blue-100 text-[#0F62FE]' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Grid className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setView((prev) => ({ ...prev, zoom: clampZoom(prev.zoom - 0.15) }))}
            aria-label="Uzaklaştır"
            className="inline-flex items-center justify-center h-7 w-7 rounded-md text-slate-600 hover:bg-slate-200"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setView(createDefaultViewState())}
            title="Görünümü sıfırla"
            className="h-7 px-1.5 rounded-md text-[10.5px] font-mono font-semibold text-slate-600 hover:bg-slate-200 tabular-nums"
          >
            {Math.round(view.zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setView((prev) => ({ ...prev, zoom: clampZoom(prev.zoom + 0.15) }))}
            aria-label="Yakınlaştır"
            className="inline-flex items-center justify-center h-7 w-7 rounded-md text-slate-600 hover:bg-slate-200"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {elements.length > 0 && (
            <>
              <span className="mx-0.5 h-4 w-px bg-slate-300" aria-hidden="true" />
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="h-7 px-2 rounded-md text-[11px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  Temizle
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    commitElements([], true);
                    setSelectedId(null);
                    setConfirmClear(false);
                  }}
                  onBlur={() => setConfirmClear(false)}
                  className="h-7 px-2 rounded-md bg-rose-600 text-white text-[11px] font-semibold"
                >
                  Emin misin?
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* SVG COLLABORATIVE CANVAS */}
      <div className="relative flex-1 min-h-0 overflow-hidden bg-[#F8FAFC] touch-none">
        <svg
          ref={svgRef}
          className={`block w-full h-full ${
            tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
        >
          <defs>
            <pattern
              id="meetingBoardGrid"
              width={GRID_SIZE * view.zoom}
              height={GRID_SIZE * view.zoom}
              patternUnits="userSpaceOnUse"
              x={view.offsetX % (GRID_SIZE * view.zoom)}
              y={view.offsetY % (GRID_SIZE * view.zoom)}
            >
              <circle cx="1" cy="1" r="1" fill="#CBD5E1" />
            </pattern>
            <marker id="collabArrowHead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#334155" />
            </marker>
          </defs>

          <rect width="100%" height="100%" fill="url(#meetingBoardGrid)" />

          <g transform={`translate(${view.offsetX}, ${view.offsetY}) scale(${view.zoom})`}>
            {elements.map((el) => {
              const isSelected = el.id === selectedId;
              const selectRing = isSelected ? '#0F62FE' : undefined;

              if (el.type === 'rect' || el.type === 'sticky') {
                const lines = (el.text ?? '').split('\n');
                return (
                  <g
                    key={el.id}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startTextEdit(el);
                    }}
                  >
                    <rect
                      x={el.x}
                      y={el.y}
                      width={el.width}
                      height={el.height}
                      rx={el.type === 'sticky' ? 5 : 10}
                      fill={el.fill}
                      stroke={selectRing ?? el.stroke}
                      strokeWidth={isSelected ? el.strokeWidth + 1.2 : el.strokeWidth}
                    />
                    {lines.map((line, i) => (
                      <text
                        key={i}
                        x={el.x + el.width / 2}
                        y={el.y + el.height / 2 + (i - (lines.length - 1) / 2) * 18 + 5}
                        textAnchor="middle"
                        fontSize="14"
                        fontWeight={el.type === 'sticky' ? 500 : 600}
                        fill="#0F172A"
                        className="select-none pointer-events-none"
                      >
                        {line}
                      </text>
                    ))}
                  </g>
                );
              }

              if (el.type === 'ellipse') {
                const cx = el.x + el.width / 2;
                const cy = el.y + el.height / 2;
                const lines = (el.text ?? '').split('\n');
                return (
                  <g
                    key={el.id}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startTextEdit(el);
                    }}
                  >
                    <ellipse
                      cx={cx}
                      cy={cy}
                      rx={Math.max(1, el.width / 2)}
                      ry={Math.max(1, el.height / 2)}
                      fill={el.fill}
                      stroke={selectRing ?? el.stroke}
                      strokeWidth={isSelected ? el.strokeWidth + 1.2 : el.strokeWidth}
                    />
                    {lines.map((line, i) => (
                      <text
                        key={i}
                        x={cx}
                        y={cy + (i - (lines.length - 1) / 2) * 18 + 5}
                        textAnchor="middle"
                        fontSize="14"
                        fontWeight={600}
                        fill="#0F172A"
                        className="select-none pointer-events-none"
                      >
                        {line}
                      </text>
                    ))}
                  </g>
                );
              }

              if (el.type === 'diamond') {
                const cx = el.x + el.width / 2;
                const cy = el.y + el.height / 2;
                const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
                const lines = (el.text ?? '').split('\n');
                return (
                  <g
                    key={el.id}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startTextEdit(el);
                    }}
                  >
                    <polygon
                      points={pts}
                      fill={el.fill}
                      stroke={selectRing ?? el.stroke}
                      strokeWidth={isSelected ? el.strokeWidth + 1.2 : el.strokeWidth}
                    />
                    {lines.map((line, i) => (
                      <text
                        key={i}
                        x={cx}
                        y={cy + (i - (lines.length - 1) / 2) * 16 + 5}
                        textAnchor="middle"
                        fontSize="13"
                        fontWeight={600}
                        fill="#0F172A"
                        className="select-none pointer-events-none"
                      >
                        {line}
                      </text>
                    ))}
                  </g>
                );
              }

              if (el.type === 'arrow') {
                const { x1, y1, x2, y2 } = resolveArrowEndpoints(el, elements);
                return (
                  <g
                    key={el.id}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startTextEdit(el);
                    }}
                  >
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={selectRing ?? el.stroke}
                      strokeWidth={isSelected ? el.strokeWidth + 1.2 : el.strokeWidth}
                      markerEnd="url(#collabArrowHead)"
                    />
                    {el.text && (
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 8}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight={600}
                        fill={el.stroke}
                        className="select-none pointer-events-none"
                      >
                        {el.text}
                      </text>
                    )}
                  </g>
                );
              }

              if (el.type === 'freedraw' && el.points) {
                return (
                  <path
                    key={el.id}
                    d={buildFreedrawPath(el.points)}
                    fill="none"
                    stroke={selectRing ?? el.stroke}
                    strokeWidth={isSelected ? el.strokeWidth + 1.2 : el.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              }

              return (
                <text
                  key={el.id}
                  x={el.x}
                  y={el.y + 18}
                  fontSize="16"
                  fontWeight={700}
                  fill={selectRing ?? el.stroke}
                  className="select-none cursor-text"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startTextEdit(el);
                  }}
                >
                  {el.text || 'Metin'}
                </text>
              );
            })}

            {/* LIVE REMOTE PEER CURSORS */}
            {visibleCursors.map((cursor) => {
              const color = getCursorColor(cursor.devKey);
              const firstName = (cursor.displayName || '').split(' ')[0] || 'Katılımcı';
              return (
                <g
                  key={cursor.peerId}
                  transform={`translate(${cursor.x}, ${cursor.y})`}
                  className="pointer-events-none"
                >
                  <path
                    d="M0 0 L0 16 L4.5 12 L8.5 19 L11 17.5 L7 10.5 L12.5 10.5 Z"
                    fill={color}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                  <rect x="10" y="13" width={Math.max(44, firstName.length * 7.5 + 14)} height="18" rx="9" fill={color} />
                  <text
                    x="17"
                    y="25"
                    fontSize="10.5"
                    fontWeight={700}
                    fill="#FFFFFF"
                    className="select-none"
                  >
                    {firstName}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* INLINE TEXT EDITOR OVERLAY */}
        {isEditingBox && editingElement && (
          <textarea
            autoFocus
            value={editingText}
            onChange={(e) => setEditingText(e.target.value)}
            onBlur={commitTextEdit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setEditingId(null);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitTextEdit();
              }
            }}
            style={{
              left: `${Math.max(8, editingElement.x * view.zoom + view.offsetX)}px`,
              top: `${Math.max(8, editingElement.y * view.zoom + view.offsetY)}px`,
              width: `${Math.max(120, (editingElement.type === 'arrow' ? 140 : Math.abs(editingElement.width)) * view.zoom)}px`,
              minHeight: `${Math.max(38, (editingElement.type === 'arrow' ? 34 : Math.abs(editingElement.height)) * view.zoom)}px`,
            }}
            className="absolute z-30 rounded-lg border-2 border-[#0F62FE] bg-white/95 p-2 text-center text-xs font-semibold text-slate-900 shadow-lg focus:outline-none resize-none"
          />
        )}

        {/* EMPTY HINT */}
        {elements.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="max-w-sm rounded-xl border border-dashed border-slate-300 bg-white/80 px-5 py-4 text-center backdrop-blur-sm">
              <p className="text-xs font-semibold text-slate-800">
                Ortak Diyagram Tahtası Hazır
              </p>
              <p className="mt-1 text-[11.5px] text-slate-500">
                Yukarıdan bir araç seçip çizin veya kayıtlı bir diyagram yükleyin. Her değişiklik ve imleç hareketi karşı tarafa anında yansır.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
