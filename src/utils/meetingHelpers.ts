import type {
  AssigneeKey,
  DevKey,
  DevPresenceStatus,
  ExtractedMeetingAction,
  ExtractedMeetingDecision,
  ExtractedMeetingDiagram,
  ExtractedMeetingProject,
  FocusTimerMode,
  FocusTimerState,
  MeetingExtractionResult,
  StudioLiveState,
} from '../types.ts';

export interface PresenceStatusMeta {
  id: DevPresenceStatus;
  label: string;
  shortLabel: string;
  dotColor: string;
  lampHex: string;
  lampBoost: number;
}

export const PRESENCE_STATUS_META: Record<DevPresenceStatus, PresenceStatusMeta> = {
  available: {
    id: 'available',
    label: 'Müsait',
    shortLabel: 'MÜSAİT',
    dotColor: '#4f8a5b',
    lampHex: '#ffd099',
    lampBoost: 1.0,
  },
  focus: {
    id: 'focus',
    label: 'Odakta',
    shortLabel: 'ODAKTA',
    dotColor: '#2c7a7b',
    lampHex: '#9de5d8',
    lampBoost: 1.32,
  },
  meeting: {
    id: 'meeting',
    label: 'Toplantıda',
    shortLabel: 'TOPLANTIDA',
    dotColor: '#c2593f',
    lampHex: '#ff9b6a',
    lampBoost: 1.38,
  },
  break: {
    id: 'break',
    label: 'Molada',
    shortLabel: 'MOLADA',
    dotColor: '#8d7b68',
    lampHex: '#d9aa7e',
    lampBoost: 0.62,
  },
};

export interface FocusModePreset {
  id: FocusTimerMode;
  label: string;
  shortLabel: string;
  durationSec: number;
  isBreak: boolean;
}

export const FOCUS_MODE_PRESETS: Record<FocusTimerMode, FocusModePreset> = {
  focus_25: {
    id: 'focus_25',
    label: '25 dk Odak',
    shortLabel: '25 dk',
    durationSec: 25 * 60,
    isBreak: false,
  },
  deep_50: {
    id: 'deep_50',
    label: '50 dk Derin',
    shortLabel: '50 dk',
    durationSec: 50 * 60,
    isBreak: false,
  },
  short_break: {
    id: 'short_break',
    label: '5 dk Mola',
    shortLabel: '5 dk',
    durationSec: 5 * 60,
    isBreak: true,
  },
  long_break: {
    id: 'long_break',
    label: '15 dk Uzun Mola',
    shortLabel: '15 dk',
    durationSec: 15 * 60,
    isBreak: true,
  },
};

export function createInitialStudioLiveState(nowIso = new Date().toISOString()): StudioLiveState {
  return {
    presence: {
      dev1: {
        devKey: 'dev1',
        status: 'available',
        statusText: '',
        activeZone: 'overview',
        online: true,
        updatedAt: nowIso,
      },
      dev2: {
        devKey: 'dev2',
        status: 'available',
        statusText: '',
        activeZone: 'overview',
        online: false,
        updatedAt: nowIso,
      },
    },
    focus: {
      mode: 'focus_25',
      running: false,
      durationSec: FOCUS_MODE_PRESETS.focus_25.durationSec,
      remainingSec: FOCUS_MODE_PRESETS.focus_25.durationSec,
      startedAtMs: null,
      startedBy: null,
      completedSessions: 0,
      updatedAt: nowIso,
    },
    activeCall: null,
  };
}

export function computeFocusRemainingSec(focus: FocusTimerState, nowMs = Date.now()): number {
  if (!focus.running || !focus.startedAtMs) {
    return Math.max(0, Math.round(focus.remainingSec));
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - focus.startedAtMs) / 1000));
  return Math.max(0, Math.round(focus.remainingSec) - elapsedSec);
}

export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getDefaultDueDateIso(offsetDays = 3, baseDate = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function normalizeAssignee(raw: unknown): AssigneeKey {
  if (raw === 'dev1' || raw === 'dev2' || raw === 'both') return raw;
  const str = typeof raw === 'string' ? raw.toLowerCase() : '';
  if (str.includes('erkan') || str.includes('dev1')) return 'dev1';
  if (str.includes('yiğit') || str.includes('yigit') || str.includes('dev2')) return 'dev2';
  return 'both';
}

function normalizeDueDate(raw: unknown, fallbackIso: string): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return fallbackIso;
}

export function normalizeMeetingExtraction(
  raw: unknown,
  fallbackTitle: string,
  hasLinkedProject: boolean,
  modelUsed?: string
): MeetingExtractionResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaultDue = getDefaultDueDateIso(3);

  const meetingTitle =
    typeof obj.meetingTitle === 'string' && obj.meetingTitle.trim().length >= 2
      ? obj.meetingTitle.trim().slice(0, 140)
      : fallbackTitle.trim() || 'Ortak Masa Toplantısı';

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim().length > 0
      ? obj.summary.trim().slice(0, 2400)
      : 'Toplantı notlarından özet oluşturuldu.';

  const keyTakeaways = Array.isArray(obj.keyTakeaways)
    ? obj.keyTakeaways
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().slice(0, 260))
        .slice(0, 6)
    : [];

  const decisions: ExtractedMeetingDecision[] = Array.isArray(obj.decisions)
    ? obj.decisions
        .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
        .map((d, idx) => ({
          id: `dec-${idx + 1}`,
          title:
            typeof d.title === 'string' && d.title.trim()
              ? d.title.trim().slice(0, 140)
              : `Karar #${idx + 1}`,
          detail: typeof d.detail === 'string' ? d.detail.trim().slice(0, 600) : '',
          selected: true,
        }))
        .filter((d) => d.title.length >= 2)
        .slice(0, 8)
    : [];

  const actions: ExtractedMeetingAction[] = Array.isArray(obj.actions)
    ? obj.actions
        .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object')
        .map((a, idx) => {
          const requestedKind: 'reminder' | 'stage' =
            a.kind === 'stage' && hasLinkedProject ? 'stage' : 'reminder';
          return {
            id: `act-${idx + 1}`,
            title:
              typeof a.title === 'string' && a.title.trim()
                ? a.title.trim().slice(0, 180)
                : '',
            assignee: normalizeAssignee(a.assignee),
            dueDate: normalizeDueDate(a.dueDate, defaultDue),
            kind: requestedKind,
            selected: true,
          };
        })
        .filter((a) => a.title.length >= 2)
        .slice(0, 10)
    : [];

  let diagram: ExtractedMeetingDiagram | null = null;
  if (obj.diagram && typeof obj.diagram === 'object') {
    const d = obj.diagram as Record<string, unknown>;
    const rawNodes = Array.isArray(d.nodes) ? d.nodes : [];
    const nodes = rawNodes
      .filter((n): n is Record<string, unknown> => Boolean(n) && typeof n === 'object')
      .map((n, idx) => {
        const rawKind = typeof n.kind === 'string' ? n.kind : 'process';
        const kind: 'start' | 'process' | 'decision' | 'note' | 'end' =
          rawKind === 'start' ||
          rawKind === 'process' ||
          rawKind === 'decision' ||
          rawKind === 'note' ||
          rawKind === 'end'
            ? rawKind
            : 'process';
        return {
          id: typeof n.id === 'string' && n.id.trim() ? n.id.trim().slice(0, 40) : `n${idx + 1}`,
          label:
            typeof n.label === 'string' && n.label.trim()
              ? n.label.trim().slice(0, 80)
              : `Adım ${idx + 1}`,
          kind,
        };
      })
      .slice(0, 8);

    if (nodes.length >= 2) {
      const nodeIds = new Set(nodes.map((n) => n.id));
      const rawEdges = Array.isArray(d.edges) ? d.edges : [];
      const edges = rawEdges
        .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object')
        .map((e) => ({
          from: typeof e.from === 'string' ? e.from.trim() : '',
          to: typeof e.to === 'string' ? e.to.trim() : '',
        }))
        .filter((e) => e.from && e.to && e.from !== e.to && nodeIds.has(e.from) && nodeIds.has(e.to))
        .slice(0, 12);

      diagram = {
        title:
          typeof d.title === 'string' && d.title.trim()
            ? d.title.trim().slice(0, 140)
            : `${meetingTitle} — Akış`,
        summary: typeof d.summary === 'string' ? d.summary.trim().slice(0, 300) : '',
        nodes,
        edges,
        selected: true,
      };
    }
  }

  let suggestedProject: ExtractedMeetingProject | null = null;
  if (!hasLinkedProject && obj.suggestedProject && typeof obj.suggestedProject === 'object') {
    const sp = obj.suggestedProject as Record<string, unknown>;
    if (typeof sp.title === 'string' && sp.title.trim().length >= 3) {
      suggestedProject = {
        title: sp.title.trim().slice(0, 140),
        summary: typeof sp.summary === 'string' ? sp.summary.trim().slice(0, 500) : summary,
        goal: typeof sp.goal === 'string' ? sp.goal.trim().slice(0, 400) : '',
        leadDev: normalizeAssignee(sp.leadDev),
        selected: false,
      };
    }
  }

  return {
    meetingTitle,
    summary,
    keyTakeaways,
    decisions,
    actions,
    diagram,
    suggestedProject,
    modelUsed,
  };
}

export function formatMeetingSummaryMarkdown(
  extraction: MeetingExtractionResult,
  dev1Name: string,
  dev2Name: string
): string {
  const lines: string[] = [];
  lines.push(extraction.summary);

  if (extraction.keyTakeaways.length > 0) {
    lines.push('');
    lines.push('Öne Çıkanlar:');
    for (const item of extraction.keyTakeaways) {
      lines.push(`- ${item}`);
    }
  }

  const chosenDecisions = extraction.decisions.filter((d) => d.selected);
  if (chosenDecisions.length > 0) {
    lines.push('');
    lines.push('Alınan Kararlar:');
    for (const d of chosenDecisions) {
      lines.push(`- ${d.title}${d.detail ? `: ${d.detail}` : ''}`);
    }
  }

  const chosenActions = extraction.actions.filter((a) => a.selected);
  if (chosenActions.length > 0) {
    lines.push('');
    lines.push('Aksiyonlar:');
    for (const a of chosenActions) {
      const owner =
        a.assignee === 'dev1'
          ? dev1Name
          : a.assignee === 'dev2'
          ? dev2Name
          : `${dev1Name} & ${dev2Name}`;
      lines.push(`- [${owner} · ${a.dueDate}] ${a.title}`);
    }
  }

  return lines.join('\n').trim();
}

export function formatPresenceDeskBadge(
  baseName: string,
  status: DevPresenceStatus | undefined,
  online: boolean | undefined
): string {
  const cleanName = baseName.trim().toLocaleUpperCase('tr-TR');
  if (!status || (status === 'available' && !online)) {
    return cleanName;
  }
  const meta = PRESENCE_STATUS_META[status];
  return `${cleanName} · ${meta.shortLabel}`;
}
