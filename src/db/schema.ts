import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  username: text('username').unique(),
  email: text('email').notNull(),
  displayName: text('display_name').default(''),
  passwordHash: text('password_hash').default(''),
  avatarDataUrl: text('avatar_data_url').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().default('Meridyen Ortak Alan'),
  inviteCode: text('invite_code').notNull().unique(),
  createdById: integer('created_by_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  demoDataCleared: boolean('demo_data_cleared').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaceMembers = pgTable('workspace_members', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  role: text('role').notNull().default('owner'),
  devSlot: text('dev_slot').notNull().default('dev1'),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
});

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  dev1Name: text('dev1_name').notNull().default('Erkan Erdem'),
  dev1Role: text('dev1_role').notNull().default('Sistem & Backend'),
  dev2Name: text('dev2_name').notNull().default('Yiğit Avcı'),
  dev2Role: text('dev2_role').notNull().default('Ürün & Arayüz'),
  activeModelId: text('active_model_id').notNull().default('gemini-helium'),
  activeVoice: text('active_voice').notNull().default('Kore'),
  assistantPersona: text('assistant_persona')
    .notNull()
    .default(
      'İki yazılım geliştiriciye fikir aşamasından canlıya almaya kadar eşlik eden, yarım kalan işleri tespit eden, alternatif planları kıyaslayan ve kararları katmanlı hafızada tutan Türkçe proje asistanısın.'
    ),
  autoSaveMemory: boolean('auto_save_memory').notNull().default(true),
  autoApplyActions: boolean('auto_apply_actions').notNull().default(false),
  personalAssistantEnabled: boolean('personal_assistant_enabled').notNull().default(true),
  theme: text('theme').notNull().default('light'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  visibility: text('visibility').notNull().default('shared'),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  goal: text('goal').notNull().default(''),
  status: text('status').notNull().default('idea'),
  priority: text('priority').notNull().default('medium'),
  leadDev: text('lead_dev').notNull().default('both'),
  category: text('category').notNull().default('Yazılım'),
  targetDate: text('target_date').notNull().default(''),
  stalledReason: text('stalled_reason').notNull().default(''),
  nextCheckpoint: text('next_checkpoint').notNull().default(''),
  lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projectPlans = pgTable('project_plans', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('primary'),
  rationale: text('rationale').notNull().default(''),
  tradeoffs: text('tradeoffs').notNull().default(''),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projectStages = pgTable('project_stages', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  planId: integer('plan_id').references(() => projectPlans.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  phaseOrder: integer('phase_order').notNull().default(1),
  status: text('status').notNull().default('todo'),
  assignee: text('assignee').notNull().default('both'),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  acceptanceCriteria: text('acceptance_criteria').notNull().default(''),
  nextStep: text('next_step').notNull().default(''),
  checklistJson: text('checklist_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notes = pgTable('notes', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  stageId: integer('stage_id').references(() => projectStages.id, { onDelete: 'set null' }),
  authorDev: text('author_dev').notNull().default('dev1'),
  scope: text('scope').notNull().default('project'),
  visibility: text('visibility').notNull().default('shared'),
  title: text('title').notNull(),
  content: text('content').notNull().default(''),
  audioDataUrl: text('audio_data_url').notNull().default(''),
  audioDurationSec: integer('audio_duration_sec').notNull().default(0),
  pinned: boolean('pinned').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const reminders = pgTable('reminders', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  stageId: integer('stage_id').references(() => projectStages.id, { onDelete: 'set null' }),
  assignee: text('assignee').notNull().default('both'),
  visibility: text('visibility').notNull().default('shared'),
  title: text('title').notNull(),
  dueDate: text('due_date').notNull(),
  completed: boolean('completed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const diagrams = pgTable('diagrams', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  visibility: text('visibility').notNull().default('shared'),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  elementsJson: text('elements_json').notNull().default('[]'),
  appStateJson: text('app_state_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const assistantProviders = pgTable('assistant_providers', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  providerType: text('provider_type').notNull().default('gemini_server'),
  baseUrl: text('base_url').notNull().default(''),
  envKeyRef: text('env_key_ref').notNull().default(''),
  notes: text('notes').notNull().default(''),
  isBuiltIn: boolean('is_built_in').notNull().default(false),
  isEnabled: boolean('is_enabled').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assistantModels = pgTable('assistant_models', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  providerId: integer('provider_id')
    .references(() => assistantProviders.id, { onDelete: 'cascade' })
    .notNull(),
  modelId: text('model_id').notNull(),
  displayName: text('display_name').notNull(),
  roleTag: text('role_tag').notNull().default('general'),
  thinkingLevel: text('thinking_level').notNull().default('medium'),
  contextWindow: integer('context_window').notNull().default(128000),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assistantMemories = pgTable('assistant_memories', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  layer: text('layer').notNull().default('decisions'),
  title: text('title').notNull(),
  content: text('content').notNull(),
  pinned: boolean('pinned').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const assistantMessages = pgTable('assistant_messages', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  inputMode: text('input_mode').notNull().default('text'),
  modelUsed: text('model_used').notNull().default('gemini-helium'),
  memoryRefsJson: text('memory_refs_json').notNull().default('[]'),
  actionsJson: text('actions_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  entityType: text('entity_type').notNull().default('project'),
  entityTitle: text('entity_title').notNull().default(''),
  action: text('action').notNull().default('updated'),
  actorName: text('actor_name').notNull().default('Geliştirici'),
  detail: text('detail').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const personalAssistantMessages = pgTable('personal_assistant_messages', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  devSlot: text('dev_slot').notNull().default('dev1'),
  role: text('role').notNull(),
  content: text('content').notNull(),
  modelUsed: text('model_used').notNull().default('gemini-helium'),
  actionsJson: text('actions_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiUsageLogs = pgTable('ai_usage_logs', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  ownerId: integer('owner_id').references(() => users.id, { onDelete: 'set null' }),
  devSlot: text('dev_slot').notNull().default('dev1'),
  feature: text('feature').notNull().default('shared_assistant'),
  modelId: text('model_id').notNull().default('gemini-helium'),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  imageCount: integer('image_count').notNull().default(0),
  estimatedCostUsdMicros: integer('estimated_cost_usd_micros').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});


export const usersRelations = relations(users, ({ many, one }) => ({
  settings: one(userSettings),
  membership: one(workspaceMembers),
  projects: many(projects),
  notes: many(notes),
  reminders: many(reminders),
  diagrams: many(diagrams),
  providers: many(assistantProviders),
  memories: many(assistantMemories),
  messages: many(assistantMessages),
  personalMessages: many(personalAssistantMessages),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.ownerId], references: [users.id] }),
  plans: many(projectPlans),
  stages: many(projectStages),
  notes: many(notes),
  reminders: many(reminders),
  diagrams: many(diagrams),
}));
