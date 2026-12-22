import type {
  DevKey,
  DiagramRecord,
  MemoryEntry,
  NoteRecord,
  PersonalAssistantAction,
  ProjectRecord,
  ProjectStage,
  ReminderRecord,
  WorkspaceSettings,
} from '../types.ts';
import { extractJsonObject } from './assistantActions.ts';

export interface PersonalModuleScopeData {
  devKey: DevKey;
  personName: string;
  personRole: string;
  partnerName: string;
  personalNotes: NoteRecord[];
  personalReminders: ReminderRecord[];
  assignedStages: Array<{ project: ProjectRecord; stage: ProjectStage }>;
  openReminderCount: number;
  openStageCount: number;
}

export interface SharedMemoryLayerContext {
  sharedProjects: Array<{
    title: string;
    status: string;
    goal: string;
    activePlan: string;
    altPlan: string;
    nextCheckpoint: string;
    openStages: string[];
  }>;
  sharedNotes: Array<{
    title: string;
    content: string;
    scope: string;
  }>;
  sharedDiagrams: Array<{
    title: string;
    description: string;
    nodeLabels: string[];
  }>;
  sharedMemories: Array<{
    layer: string;
    title: string;
    content: string;
  }>;
}

export function canAccessPersonalModule(viewerDevSlot: DevKey, targetDevSlot: DevKey): boolean {
  return viewerDevSlot === targetDevSlot;
}

export function filterVisibleNotesForUser(notes: NoteRecord[], viewerDevSlot: DevKey): NoteRecord[] {
  return notes.filter((n) => {
    const isPrivate = n.scope === 'personal' || n.visibility === 'personal';
    if (!isPrivate) return true;
    return n.authorDev === viewerDevSlot;
  });
}

export function filterVisibleRemindersForUser(
  reminders: ReminderRecord[],
  viewerDevSlot: DevKey
): ReminderRecord[] {
  return reminders.filter((r) => {
    if (r.visibility !== 'personal') return true;
    return r.assignee === viewerDevSlot;
  });
}

export function buildSharedMemoryLayerContext(
  projects: ProjectRecord[],
  notes: NoteRecord[],
  diagrams: DiagramRecord[],
  memories: MemoryEntry[]
): SharedMemoryLayerContext {
  const sharedProjects = projects
    .filter((p) => p.visibility !== 'personal')
    .slice(0, 12)
    .map((p) => {
      const activePlan = p.plans.find((pl) => pl.status === 'active' || pl.kind === 'primary')?.name ?? '';
      const altPlan = p.plans.find((pl) => pl.kind === 'alternative' && pl.status !== 'archived')?.name ?? '';
      const openStages = p.stages
        .filter((s) => s.status !== 'done')
        .slice(0, 6)
        .map((s) => `${s.title} (${s.status})`);
      return {
        title: p.title.slice(0, 140),
        status: p.status,
        goal: p.goal.slice(0, 260),
        activePlan: activePlan.slice(0, 140),
        altPlan: altPlan.slice(0, 140),
        nextCheckpoint: p.nextCheckpoint.slice(0, 200),
        openStages,
      };
    });

  const sharedNotes = notes
    .filter((n) => n.scope !== 'personal' && n.visibility !== 'personal')
    .slice(0, 14)
    .map((n) => ({
      title: n.title.slice(0, 140),
      content: n.content.slice(0, 500),
      scope: n.scope,
    }));

  const sharedDiagrams = diagrams
    .filter((d) => d.visibility !== 'personal')
    .slice(0, 10)
    .map((d) => ({
      title: d.title.slice(0, 140),
      description: d.description.slice(0, 240),
      nodeLabels: d.elements
        .map((el) => (typeof el.text === 'string' ? el.text.trim() : ''))
        .filter(Boolean)
        .slice(0, 12),
    }));

  const sharedMemories = memories.slice(0, 12).map((m) => ({
    layer: m.layer,
    title: m.title.slice(0, 140),
    content: m.content.slice(0, 360),
  }));

  return {
    sharedProjects,
    sharedNotes,
    sharedDiagrams,
    sharedMemories,
  };
}

export function buildPersonalModuleScope(
  devKey: DevKey,
  settings: WorkspaceSettings,
  projects: ProjectRecord[],
  notes: NoteRecord[],
  reminders: ReminderRecord[]
): PersonalModuleScopeData {
  const personName = devKey === 'dev1' ? settings.dev1Name : settings.dev2Name;
  const personRole = devKey === 'dev1' ? settings.dev1Role : settings.dev2Role;
  const partnerName = devKey === 'dev1' ? settings.dev2Name : settings.dev1Name;

  const personalNotes = notes
    .filter((n) => n.scope === 'personal' && n.authorDev === devKey)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  const personalReminders = reminders
    .filter((r) => r.assignee === devKey)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || a.dueDate.localeCompare(b.dueDate));

  const assignedStages: Array<{ project: ProjectRecord; stage: ProjectStage }> = [];
  for (const project of projects) {
    for (const stage of project.stages) {
      if (stage.assignee === devKey || stage.assignee === 'both') {
        assignedStages.push({ project, stage });
      }
    }
  }
  assignedStages.sort((a, b) => {
    const doneDiff = Number(a.stage.status === 'done') - Number(b.stage.status === 'done');
    if (doneDiff !== 0) return doneDiff;
    return a.stage.endDate.localeCompare(b.stage.endDate);
  });

  return {
    devKey,
    personName,
    personRole,
    partnerName,
    personalNotes,
    personalReminders,
    assignedStages,
    openReminderCount: personalReminders.filter((r) => !r.completed).length,
    openStageCount: assignedStages.filter((x) => x.stage.status !== 'done').length,
  };
}

export interface ParsedPersonalAssistantReply {
  reply: string;
  actions: PersonalAssistantAction[];
}

const VALID_PERSONAL_ACTION_TYPES = new Set<PersonalAssistantAction['type']>([
  'add_personal_note',
  'add_personal_reminder',
  'draft_to_shared_desk',
]);

export function parsePersonalAssistantEnvelope(rawText: string): ParsedPersonalAssistantReply {
  const trimmed = (rawText || '').trim();
  const parsed = extractJsonObject(trimmed);

  if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
    const rawActions = Array.isArray(parsed.actions) ? parsed.actions : [];
    const actions: PersonalAssistantAction[] = [];

    for (let i = 0; i < Math.min(rawActions.length, 4); i++) {
      const candidate = rawActions[i];
      if (!candidate || typeof candidate !== 'object') continue;
      const obj = candidate as Record<string, unknown>;
      const type = obj.type as PersonalAssistantAction['type'];
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      if (!VALID_PERSONAL_ACTION_TYPES.has(type) || !title) continue;

      const label =
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim()
          : type === 'add_personal_note'
            ? 'Kişisel Not Olarak Kaydet'
            : type === 'add_personal_reminder'
              ? 'Hatırlatma Ekle'
              : 'Ortak Masaya Taslak Bırak';

      const content = typeof obj.content === 'string' ? obj.content.trim() : '';
      const dueDate =
        typeof obj.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dueDate.trim())
          ? obj.dueDate.trim()
          : undefined;

      actions.push({
        id: `pact-${Date.now()}-${i}`,
        type,
        label,
        title: title.slice(0, 140),
        content: content.slice(0, 2000),
        dueDate,
        applied: false,
      });
    }

    return {
      reply: parsed.reply.trim(),
      actions,
    };
  }

  return {
    reply: trimmed || 'Şu an yanıt üretilemedi. Sorunuzu biraz daha netleştirerek tekrar deneyebilirsiniz.',
    actions: [],
  };
}

export function migrateLegacyDefaultSettings(settings: WorkspaceSettings): WorkspaceSettings {
  return {
    ...settings,
    dev1Name: settings.dev1Name === 'Erkan' ? 'Erkan Erdem' : settings.dev1Name,
    dev2Name: settings.dev2Name === 'Deniz' ? 'Yiğit Avcı' : settings.dev2Name,
    personalAssistantEnabled: settings.personalAssistantEnabled ?? true,
  };
}
