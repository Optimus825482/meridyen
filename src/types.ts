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

export type WorkspaceModule = 'shared' | 'dev1' | 'dev2';

export type NavSection =
  | 'overview'
  | 'projects'
  | 'notes'
  | 'timeline'
  | 'canvas'
  | 'call'
  | 'google'
  | 'assistant'
  | 'settings';

export interface PersonalAssistantAction {
  id: string;
  type: 'add_personal_note' | 'add_personal_reminder' | 'draft_to_shared_desk';
  label: string;
  title: string;
  content?: string;
  dueDate?: string;
  applied?: boolean;
}

export type PersonalResearchMode = 'chat' | 'web_search' | 'deep_research';

export interface WebSourceCitation {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
}

export interface ResearchAngleSummary {
  angle: string;
  query: string;
  sourceCount: number;
}

export type AssistantAttachmentKind = 'image' | 'pdf' | 'text';

export interface AssistantAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: AssistantAttachmentKind;
  sizeBytes: number;
  dataBase64?: string;
  textContent?: string;
}

export interface PersonalAssistantMessage {
  id: string;
  devKey: DevKey;
  role: 'user' | 'assistant';
  content: string;
  inputMode?: 'text' | 'voice';
  researchMode?: PersonalResearchMode;
  modelUsed?: string;
  actions?: PersonalAssistantAction[];
  sources?: WebSourceCitation[];
  searchQueries?: string[];
  researchAngles?: ResearchAngleSummary[];
  attachments?: Array<{
    id: string;
    name: string;
    mimeType: string;
    kind: AssistantAttachmentKind;
    sizeBytes: number;
    previewDataUrl?: string;
  }>;
  createdAt: string;
}

export interface AuthUser {
  id: number;
  uid: string;
  username: string;
  email: string;
  displayName: string;
  devSlot: DevKey;
  avatarUrl?: string;
}

export interface WorkspaceMember {
  userId: number;
  username?: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  role: 'owner' | 'member';
  devSlot: DevKey;
}

export interface WorkspaceInfo {
  id: number;
  name: string;
  myUserId: number;
  myDevSlot: DevKey;
  myRole: 'owner' | 'member';
  demoDataCleared?: boolean;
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
  audioDataUrl?: string;
  audioDurationSec?: number;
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

export interface PersonalAssistantProfile {
  name: string;
  role: string;
  soul: string;
  voice: string;
}

export interface WorkspaceSettings {
  dev1Name: string;
  dev1Role: string;
  dev1AvatarUrl?: string;
  dev1Assistant?: PersonalAssistantProfile;
  dev2Name: string;
  dev2Role: string;
  dev2AvatarUrl?: string;
  dev2Assistant?: PersonalAssistantProfile;
  activeModelId: string;
  activeVoice: string;
  assistantPersona: string;
  autoSaveMemory: boolean;
  autoApplyActions?: boolean;
  personalAssistantEnabled?: boolean;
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

export type DevPresenceStatus = 'available' | 'focus' | 'meeting' | 'break';

export interface DevPresenceRecord {
  devKey: DevKey;
  status: DevPresenceStatus;
  statusText: string;
  activeZone: string;
  online: boolean;
  updatedAt: string;
}

export type FocusTimerMode = 'focus_25' | 'deep_50' | 'short_break' | 'long_break';

export interface FocusTimerState {
  mode: FocusTimerMode;
  running: boolean;
  durationSec: number;
  remainingSec: number;
  startedAtMs: number | null;
  startedBy: DevKey | null;
  completedSessions: number;
  updatedAt: string;
}

export type DirectCallMode = 'audio' | 'video';
export type DirectCallStatus = 'ringing' | 'accepted' | 'rejected' | 'cancelled' | 'missed';

export interface DirectCallInvite {
  callId: string;
  mode: DirectCallMode;
  fromDevKey: DevKey;
  fromName: string;
  toDevKey: DevKey;
  toName: string;
  status: DirectCallStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudioLiveState {
  presence: Record<DevKey, DevPresenceRecord>;
  focus: FocusTimerState;
  activeCall?: DirectCallInvite | null;
}

export interface ExtractedMeetingDecision {
  id: string;
  title: string;
  detail: string;
  selected: boolean;
}

export interface ExtractedMeetingAction {
  id: string;
  title: string;
  assignee: AssigneeKey;
  dueDate: string;
  kind: 'reminder' | 'stage';
  selected: boolean;
}

export interface ExtractedMeetingDiagram {
  title: string;
  summary: string;
  nodes: Array<{ id: string; label: string; kind: 'start' | 'process' | 'decision' | 'note' | 'end' }>;
  edges: Array<{ from: string; to: string }>;
  selected: boolean;
}

export interface ExtractedMeetingProject {
  title: string;
  summary: string;
  goal: string;
  leadDev: AssigneeKey;
  selected: boolean;
}

export interface MeetingExtractionResult {
  meetingTitle: string;
  summary: string;
  keyTakeaways: string[];
  decisions: ExtractedMeetingDecision[];
  actions: ExtractedMeetingAction[];
  diagram: ExtractedMeetingDiagram | null;
  suggestedProject: ExtractedMeetingProject | null;
  modelUsed?: string;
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

export type CallAiRole = 'shared' | 'personal';

export interface CallAiParticipantConfig {
  id: string;
  role: CallAiRole;
  name: string;
  ownerDevKey: DevKey | null;
  included: boolean;
  noteTakingEnabled: boolean;
  privacyScope: 'room' | 'private';
}

export interface CallParticipant {
  peerId: string;
  devKey: DevKey;
  displayName: string;
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  cameraStreamId: string;
  screenStreamId: string;
  personalAiActive: boolean;
  personalAiTakingNotes: boolean;
  joinedAt: string;
}

export interface CallChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderType: 'human' | 'ai_shared' | 'ai_personal' | 'system';
  visibility: 'room' | 'private';
  ownerDevKey?: DevKey | null;
  voice?: string;
  text: string;
  createdAt: string;
}

export interface CallTranscriptEntry {
  id: string;
  speakerDevKey: DevKey | 'system';
  speakerName: string;
  text: string;
  createdAt: string;
}

export interface CallAiNoteItem {
  id: string;
  aiId: string;
  aiName: string;
  aiRole: CallAiRole;
  ownerDevKey: DevKey | null;
  privacyScope: 'room' | 'private';
  title: string;
  summary: string;
  bullets: string[];
  decisions: string[];
  actions: Array<{
    title: string;
    assignee: AssigneeKey;
    dueDate: string;
  }>;
  createdAt: string;
}

export type CallAnnotationTool = 'pen' | 'arrow' | 'box' | 'highlight';

export interface CallAnnotationPoint {
  x: number;
  y: number;
}

export interface CallAnnotationStroke {
  id: string;
  authorDevKey: DevKey;
  authorName: string;
  tool: CallAnnotationTool;
  color: string;
  strokeWidth: number;
  points: CallAnnotationPoint[];
  createdAt: string;
}

export interface CallSharedBoardState {
  open: boolean;
  diagramId: number | null;
  title: string;
  elements: CanvasElement[];
  version: number;
  updatedByPeerId: string | null;
  updatedByName: string;
  updatedAt: string;
}

export interface CallBoardCursor {
  peerId: string;
  devKey: DevKey;
  displayName: string;
  x: number;
  y: number;
  updatedAt: number;
}

export interface CallRoomSnapshot {
  roomKey: string;
  startedAt: string | null;
  participants: CallParticipant[];
  sharedAi: CallAiParticipantConfig;
  messages: CallChatMessage[];
  transcript: CallTranscriptEntry[];
  aiNotes: CallAiNoteItem[];
  annotations?: CallAnnotationStroke[];
  sharedBoard?: CallSharedBoardState;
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
  personalMessages?: PersonalAssistantMessage[];
  activities?: ActivityEntry[];
  settings: WorkspaceSettings;
}

export const AVATAR_DEV1 = '/assets/aistudio/image_210da8ee.png';
export const AVATAR_DEV2 = '/assets/aistudio/image_a5360348.png';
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
