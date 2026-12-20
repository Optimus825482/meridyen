import type { AssistantActionProposal, AssistantActionType, CanvasElement, MemoryLayer } from '../types.ts';

export interface ParsedAssistantEnvelope {
  reply: string;
  memoryCandidate: {
    layer: MemoryLayer;
    title: string;
    content: string;
  } | null;
  actions: AssistantActionProposal[];
}

const VALID_ACTION_TYPES = new Set<AssistantActionType>([
  'create_project',
  'create_plan',
  'create_stage',
  'create_note',
  'create_reminder',
  'create_diagram',
]);

const VALID_LAYERS = new Set<MemoryLayer>(['working', 'decisions', 'developer', 'archive']);

function asNonEmptyString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    candidates.unshift(fenced[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next extraction candidate
    }
  }
  return null;
}

export function buildAutoDiagramElements(rawNodes: unknown, rawEdges: unknown): CanvasElement[] {
  const nodeInputs = Array.isArray(rawNodes) ? rawNodes.slice(0, 10) : [];
  const edgeInputs = Array.isArray(rawEdges) ? rawEdges.slice(0, 14) : [];

  const nodes: CanvasElement[] = [];
  const keyToId = new Map<string, string>();

  nodeInputs.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const rawId = asNonEmptyString(obj.id, 40) || `n${idx + 1}`;
    const label = asNonEmptyString(obj.label, 80) || `Adım ${idx + 1}`;
    const kind = asNonEmptyString(obj.kind, 20);

    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = 60 + col * 240;
    const y = 60 + row * 150;

    let type: CanvasElement['type'] = 'rect';
    let stroke = '#0F62FE';
    let fill = '#EFF6FF';
    let width = 180;
    let height = 74;

    if (kind === 'decision' || kind === 'diamond') {
      type = 'diamond';
      stroke = '#B45309';
      fill = '#FEF3C7';
      width = 160;
      height = 104;
    } else if (kind === 'outcome' || kind === 'ellipse') {
      type = 'ellipse';
      stroke = '#15803D';
      fill = '#DCFCE7';
      width = 176;
      height = 76;
    } else if (kind === 'plan_b' || kind === 'sticky') {
      type = 'sticky';
      stroke = '#CA8A04';
      fill = '#FEF9C3';
      width = 186;
      height = 96;
    } else if (kind === 'risk') {
      type = 'rect';
      stroke = '#B91C1C';
      fill = '#FEE2E2';
    }

    const id = `ai-node-${idx + 1}`;
    keyToId.set(rawId, id);
    nodes.push({
      id,
      type,
      x,
      y,
      width,
      height,
      text: label,
      stroke,
      fill,
      strokeWidth: 2,
    });
  });

  if (nodes.length === 0) {
    return [
      {
        id: 'ai-node-1',
        type: 'rect',
        x: 60,
        y: 80,
        width: 180,
        height: 74,
        text: 'Fikir & Hedef',
        stroke: '#0F62FE',
        fill: '#EFF6FF',
        strokeWidth: 2,
      },
      {
        id: 'ai-node-2',
        type: 'diamond',
        x: 300,
        y: 65,
        width: 160,
        height: 104,
        text: 'Plan A\nYeterli mi?',
        stroke: '#B45309',
        fill: '#FEF3C7',
        strokeWidth: 2,
      },
      {
        id: 'ai-node-3',
        type: 'ellipse',
        x: 520,
        y: 78,
        width: 170,
        height: 76,
        text: 'Uygulama & Yayın',
        stroke: '#15803D',
        fill: '#DCFCE7',
        strokeWidth: 2,
      },
      {
        id: 'ai-node-4',
        type: 'sticky',
        x: 290,
        y: 220,
        width: 186,
        height: 94,
        text: 'Plan B:\nAlternatif kapsamı\ndevreye al.',
        stroke: '#CA8A04',
        fill: '#FEF9C3',
        strokeWidth: 2,
      },
      {
        id: 'ai-edge-1',
        type: 'arrow',
        x: 240,
        y: 117,
        width: 60,
        height: 0,
        endX: 300,
        endY: 117,
        fromId: 'ai-node-1',
        toId: 'ai-node-2',
        stroke: '#1E3A5F',
        fill: 'none',
        strokeWidth: 2,
      },
      {
        id: 'ai-edge-2',
        type: 'arrow',
        x: 460,
        y: 117,
        width: 60,
        height: 0,
        endX: 520,
        endY: 117,
        fromId: 'ai-node-2',
        toId: 'ai-node-3',
        text: 'Evet',
        stroke: '#15803D',
        fill: 'none',
        strokeWidth: 2,
      },
      {
        id: 'ai-edge-3',
        type: 'arrow',
        x: 380,
        y: 169,
        width: 0,
        height: 51,
        endX: 380,
        endY: 220,
        fromId: 'ai-node-2',
        toId: 'ai-node-4',
        text: 'Hayır',
        stroke: '#B45309',
        fill: 'none',
        strokeWidth: 2,
      },
    ];
  }

  const edges: CanvasElement[] = [];
  edgeInputs.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const fromKey = asNonEmptyString(obj.from, 40);
    const toKey = asNonEmptyString(obj.to, 40);
    const fromId = keyToId.get(fromKey);
    const toId = keyToId.get(toKey);
    if (!fromId || !toId || fromId === toId) return;

    const fromNode = nodes.find((n) => n.id === fromId);
    const toNode = nodes.find((n) => n.id === toId);
    if (!fromNode || !toNode) return;

    const label = asNonEmptyString(obj.label, 36);
    edges.push({
      id: `ai-edge-${idx + 1}`,
      type: 'arrow',
      x: fromNode.x + fromNode.width / 2,
      y: fromNode.y + fromNode.height / 2,
      width: 0,
      height: 0,
      endX: toNode.x + toNode.width / 2,
      endY: toNode.y + toNode.height / 2,
      fromId,
      toId,
      text: label || undefined,
      stroke: label.toLowerCase().includes('hayır') || label.toLowerCase().includes('risk') ? '#B91C1C' : '#1E3A5F',
      fill: 'none',
      strokeWidth: 2,
    });
  });

  return [...nodes, ...edges];
}

export function sanitizeActionProposals(rawActions: unknown): AssistantActionProposal[] {
  if (!Array.isArray(rawActions)) return [];
  const results: AssistantActionProposal[] = [];

  for (let i = 0; i < Math.min(rawActions.length, 4); i += 1) {
    const item = rawActions[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const type = asNonEmptyString(obj.type, 32) as AssistantActionType;
    if (!VALID_ACTION_TYPES.has(type)) continue;

    const rawPayload =
      obj.payload && typeof obj.payload === 'object' && !Array.isArray(obj.payload)
        ? (obj.payload as Record<string, unknown>)
        : {};

    const label = asNonEmptyString(obj.label, 80) || getDefaultActionLabel(type);
    const summary = asNonEmptyString(obj.summary, 180) || label;

    results.push({
      id: `act-${Date.now()}-${i + 1}`,
      type,
      label,
      summary,
      status: 'pending',
      payload: rawPayload,
    });
  }

  return results;
}

export function getDefaultActionLabel(type: AssistantActionType): string {
  switch (type) {
    case 'create_project':
      return 'Yeni Proje Oluştur';
    case 'create_plan':
      return 'Alternatif Plan Ekle';
    case 'create_stage':
      return 'Proje Aşaması Ekle';
    case 'create_note':
      return 'Not Kaydet';
    case 'create_reminder':
      return 'Hatırlatıcı Ekle';
    case 'create_diagram':
      return 'Akış Diyagramı Üret';
  }
}

export function parseAssistantEnvelope(rawText: string): ParsedAssistantEnvelope {
  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    return {
      reply: rawText.trim() || 'Yanıt oluşturulamadı.',
      memoryCandidate: null,
      actions: [],
    };
  }

  const reply = asNonEmptyString(parsed.reply, 6000) || rawText.trim() || 'İşleminiz değerlendirildi.';

  let memoryCandidate: ParsedAssistantEnvelope['memoryCandidate'] = null;
  if (parsed.memoryCandidate && typeof parsed.memoryCandidate === 'object') {
    const m = parsed.memoryCandidate as Record<string, unknown>;
    const layerRaw = asNonEmptyString(m.layer, 20) as MemoryLayer;
    const title = asNonEmptyString(m.title, 120);
    const content = asNonEmptyString(m.content, 1000);
    if (title && content) {
      memoryCandidate = {
        layer: VALID_LAYERS.has(layerRaw) ? layerRaw : 'decisions',
        title,
        content,
      };
    }
  }

  return {
    reply,
    memoryCandidate,
    actions: sanitizeActionProposals(parsed.actions),
  };
}
