export type DevKey = 'dev1' | 'dev2';
export type AssigneeKey = 'dev1' | 'dev2' | 'both';
export type ProjectStatus = 'idea' | 'planning' | 'active' | 'paused' | 'review' | 'done';
export type ProjectPriority = 'low' | 'medium' | 'high';
export type StageStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type NoteScope = 'personal' | 'project' | 'shared';
export type VisibilityScope = 'personal' | 'shared';
export type MemoryLayer = 'working' | 'decisions' | 'developer' | 'archive';
export type PlanKind = 'primary' | 'alternative';
export type PlanStatus = 'active' | 'standby' | 'archived';

export type ProviderType =
  | 'gemini_server'
  | 'openai_compatible'
  | 'anthropic_compatible'
  | 'local_ollama'
  | 'custom';

export type NavSection =
  | 'overview'
  | 'projects'
  | 'panels'
  | 'notes'
  | 'timeline'
  | 'canvas'
  | 'assistant'
  | 'settings';

export interface WorkspaceMember {
  userId: number;
  email: string;
  displayName: string;
  role: 'owner' | 'member';
  devSlot: DevKey;
}

export interface WorkspaceInfo {
  id: number;
  name: string;
  inviteCode: string;
  myUserId: number;
  myDevSlot: DevKey;
  myRole: 'owner' | 'member';
  members: WorkspaceMember[];
}

export interface ProjectPlan {
  id: number;
  projectId: number;
  name: string;
  kind: PlanKind;
  rationale: string;
  tradeoffs: string;
  status: PlanStatus;
  createdAt?: string;
}

export interface StageChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ProjectStage {
  id: number;
  projectId: number;
  planId: number | null;
  title: string;
  description: string;
  phaseOrder: number;
  status: StageStatus;
  assignee: AssigneeKey;
  startDate: string;
  endDate: string;
  acceptanceCriteria: string;
  nextStep: string;
  checklist?: StageChecklistItem[];
  updatedAt?: string;
}

export interface ProjectRecord {
  id: number;
  title: string;
  summary: string;
  goal: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  leadDev: AssigneeKey;
  category: string;
  targetDate: string;
  stalledReason: string;
  nextCheckpoint: string;
  visibility?: VisibilityScope;
  ownerId?: number;
  lastActivityAt: string;
  createdAt?: string;
  updatedAt?: string;
  plans: ProjectPlan[];
  stages: ProjectStage[];
}

export interface NoteRecord {
  id: number;
  projectId: number | null;
  stageId: number | null;
  authorDev: DevKey;
  scope: NoteScope;
  visibility?: VisibilityScope;
  ownerId?: number;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderRecord {
  id: number;
  projectId: number | null;
  stageId: number | null;
  assignee: AssigneeKey;
  visibility?: VisibilityScope;
  ownerId?: number;
  title: string;
  dueDate: string;
  completed: boolean;
  createdAt?: string;
}

export type CanvasElementType =
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'sticky'
  | 'text'
  | 'arrow'
  | 'freedraw';

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasElement {
  id: string;
  type: CanvasElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  stroke: string;
  fill: string;
  strokeWidth: number;
  points?: CanvasPoint[];
  endX?: number;
  endY?: number;
  fromId?: string;
  toId?: string;
  linkedStageId?: number | null;
  roughness?: number;
}

export interface CanvasViewState {
  offsetX: number;
  offsetY: number;
  zoom: number;
  gridSnap: boolean;
  handDrawn: boolean;
}

export interface DiagramRecord {
  id: number;
  projectId: number | null;
  visibility?: VisibilityScope;
  ownerId?: number;
  title: string;
  description: string;
  elements: CanvasElement[];
  viewState: CanvasViewState;
  updatedAt: string;
}

export interface ProviderRecord {
  id: number;
  name: string;
  providerType: ProviderType;
  baseUrl: string;
  envKeyRef: string;
  notes: string;
  isBuiltIn: boolean;
  isEnabled: boolean;
}

export interface ModelRecord {
  id: number;
  providerId: number;
  modelId: string;
  displayName: string;
  roleTag: string;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  contextWindow: number;
  isDefault: boolean;
}

export interface MemoryEntry {
  id: number;
  projectId: number | null;
  layer: MemoryLayer;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AssistantActionType =
  | 'create_project'
  | 'create_plan'
  | 'create_stage'
  | 'create_note'
  | 'create_reminder'
  | 'create_diagram';

export interface AssistantActionProposal {
  id: string;
  type: AssistantActionType;
  label: string;
  summary: string;
  status: 'pending' | 'applied' | 'dismissed';
  payload: Record<string, unknown>;
  createdEntityId?: number;
}

export interface AssistantMessage {
  id: number;
  projectId: number | null;
  role: 'user' | 'assistant';
  content: string;
  inputMode: 'text' | 'voice';
  modelUsed: string;
  memoryRefs: number[];
  actions?: AssistantActionProposal[];
  createdAt: string;
}

export interface WorkspaceSettings {
  dev1Name: string;
  dev1Role: string;
  dev2Name: string;
  dev2Role: string;
  activeModelId: string;
  activeVoice: string;
  assistantPersona: string;
  autoSaveMemory: boolean;
  autoApplyActions?: boolean;
  theme: 'light' | 'dark';
}

export type ActivityEntityType =
  | 'project'
  | 'stage'
  | 'plan'
  | 'note'
  | 'diagram'
  | 'reminder'
  | 'desk';

export type ActivityActionType =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'promoted'
  | 'rescued'
  | 'reordered'
  | 'triaged';

export interface ActivityEntry {
  id: number;
  projectId: number | null;
  entityType: ActivityEntityType;
  entityTitle: string;
  action: ActivityActionType;
  actorName: string;
  detail: string;
  createdAt: string;
}

export interface RescuePlanDraft {
  planName: string;
  rationale: string;
  tradeoffs: string;
  nextCheckpoint: string;
  stages: Array<{
    title: string;
    description: string;
    assignee: AssigneeKey;
    startDate: string;
    endDate: string;
    acceptanceCriteria: string;
  }>;
}

export interface WorkspaceSnapshot {
  workspaceInfo?: WorkspaceInfo;
  projects: ProjectRecord[];
  notes: NoteRecord[];
  reminders: ReminderRecord[];
  diagrams: DiagramRecord[];
  providers: ProviderRecord[];
  models: ModelRecord[];
  memories: MemoryEntry[];
  messages: AssistantMessage[];
  activities?: ActivityEntry[];
  settings: WorkspaceSettings;
}

export const AVATAR_DEV1 = '/src/assets/images/avatar_dev_erkan_1797739366644.jpg';
export const AVATAR_DEV2 = '/src/assets/images/avatar_dev_deniz_1797739366133.jpg';
export const AVATAR_ASSISTANT = '/src/assets/images/avatar_meridyen_ai_1797739365006.jpg';

export const STATUS_LABELS: Record<ProjectStatus, string> = {
  idea: 'Fikir',
  planning: 'Planlama',
  active: 'Aktif',
  paused: 'Beklemede',
  review: 'İnceleme',
  done: 'Tamamlandı',
};

export const STAGE_STATUS_LABELS: Record<StageStatus, string> = {
  todo: 'Planlandı',
  in_progress: 'Sürüyor',
  blocked: 'Takıldı',
  done: 'Tamam',
};

export const PRIORITY_LABELS: Record<ProjectPriority, string> = {
  low: 'Düşük',
  medium: 'Orta',
  high: 'Yüksek',
};

export const MEMORY_LAYER_META: Record<
  MemoryLayer,
  { label: string; description: string; short: string }
> = {
  working: {
    label: 'Çalışma Bağlamı',
    short: 'Aktif',
    description: 'Şu an üzerinde konuşulan hedefler, geçici varsayımlar ve oturum özeti.',
  },
  decisions: {
    label: 'Proje Kararları',
    short: 'Kararlar',
    description: 'Seçilen mimari yaklaşımlar, elenen alternatif planlar ve gerekçeleri.',
  },
  developer: {
    label: 'Geliştirici Hafızası',
    short: 'Ekip',
    description: 'İki geliştiricinin çalışma alışkanlıkları, teknoloji tercihleri ve rol paylaşımı.',
  },
  archive: {
    label: 'Uzun Vadeli Özet',
    short: 'Arşiv',
    description: 'Tamamlanan veya duraklatılan projelerden damıtılmış dersler ve kilometre taşları.',
  },
};
