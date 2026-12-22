import type {
  AssigneeKey,
  DiagramRecord,
  NoteRecord,
  ProjectRecord,
  ReminderRecord,
} from '../types.ts';
import { computeChecklistProgress, computeDeskSummary } from './deskHelpers.ts';

export type OfficeHotspotId =
  | 'overview'
  | 'shared_desk'
  | 'dev1_desk'
  | 'dev2_desk'
  | 'projects_board'
  | 'timeline_board'
  | 'todo_board';

export type InteractiveOfficeZone = Exclude<OfficeHotspotId, 'overview'>;

export interface CameraPreset {
  id: OfficeHotspotId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export function shortDeskLabel(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return 'MASA';
  const firstWord = trimmed.split(/\s+/)[0] || trimmed;
  return firstWord.slice(0, 12);
}

export const OFFICE_CAMERA_PRESETS: Record<OfficeHotspotId, CameraPreset> = {
  overview: {
    id: 'overview',
    label: 'Genel',
    position: [0, 7.6, 12.1],
    target: [0, 1.55, -0.8],
  },
  shared_desk: {
    id: 'shared_desk',
    label: 'Ortak Masa',
    position: [0.3, 4.1, 4.8],
    target: [0, 0.85, 0.4],
  },
  dev1_desk: {
    id: 'dev1_desk',
    label: 'Erkan',
    position: [-2.4, 3.2, 4.5],
    target: [-4.6, 1.0, 0.3],
  },
  dev2_desk: {
    id: 'dev2_desk',
    label: 'Yiğit',
    position: [2.4, 3.2, 4.5],
    target: [4.6, 1.0, 0.3],
  },
  projects_board: {
    id: 'projects_board',
    label: 'Projeler',
    position: [-4.1, 2.8, -0.65],
    target: [-4.15, 2.75, -4.82],
  },
  timeline_board: {
    id: 'timeline_board',
    label: 'Çizelge',
    position: [0, 2.8, -0.35],
    target: [0, 2.75, -4.82],
  },
  todo_board: {
    id: 'todo_board',
    label: 'To-Do',
    position: [4.1, 2.8, -0.65],
    target: [4.15, 2.75, -4.82],
  },
};

export interface HotspotMeta {
  id: InteractiveOfficeZone;
  title: string;
  subtitle: string;
  count: number;
  badgeText: string;
}

export function computeOfficeHotspotStats(
  projects: ProjectRecord[],
  notes: NoteRecord[],
  diagrams: DiagramRecord[],
  reminders: ReminderRecord[],
  dev1Name: string,
  dev2Name: string,
  referenceIso = '2026-12-19T12:00:00Z'
): Record<InteractiveOfficeZone, HotspotMeta> {
  const desk = computeDeskSummary(notes, diagrams, projects, referenceIso);
  const dev1Notes = notes.filter((n) => n.scope === 'personal' && n.authorDev === 'dev1').length;
  const dev2Notes = notes.filter((n) => n.scope === 'personal' && n.authorDev === 'dev2').length;

  let dev1Stages = 0;
  let dev2Stages = 0;
  let totalStages = 0;
  let openStages = 0;

  for (const p of projects) {
    for (const s of p.stages) {
      totalStages += 1;
      if (s.status !== 'done') {
        openStages += 1;
        if (s.assignee === 'dev1' || s.assignee === 'both') dev1Stages += 1;
        if (s.assignee === 'dev2' || s.assignee === 'both') dev2Stages += 1;
      }
    }
  }

  const openReminders = reminders.filter((r) => !r.completed).length;
  const todoTotal = openStages + openReminders;

  return {
    shared_desk: {
      id: 'shared_desk',
      title: 'Ortak Masa',
      subtitle: `${desk.looseNotes.length} not · ${desk.looseDiagrams.length} taslak çizim`,
      count: desk.looseNotes.length + desk.looseDiagrams.length,
      badgeText: `${desk.looseNotes.length + desk.looseDiagrams.length} bekleyen`,
    },
    dev1_desk: {
      id: 'dev1_desk',
      title: `${dev1Name}'ın Masası`,
      subtitle: `${dev1Notes} kişisel not · ${dev1Stages} açık aşama`,
      count: dev1Notes + dev1Stages,
      badgeText: `${dev1Notes} not`,
    },
    dev2_desk: {
      id: 'dev2_desk',
      title: `${dev2Name}'in Masası`,
      subtitle: `${dev2Notes} kişisel not · ${dev2Stages} açık aşama`,
      count: dev2Notes + dev2Stages,
      badgeText: `${dev2Notes} not`,
    },
    projects_board: {
      id: 'projects_board',
      title: 'Proje Tahtası',
      subtitle: `${projects.length} proje · ${desk.stalledProjects.length} dikkat`,
      count: projects.length,
      badgeText: `${projects.length} proje`,
    },
    timeline_board: {
      id: 'timeline_board',
      title: 'Zaman Çizelgesi',
      subtitle: `${totalStages} aşama planlı`,
      count: totalStages,
      badgeText: `${totalStages} aşama`,
    },
    todo_board: {
      id: 'todo_board',
      title: 'To-Do Tahtası',
      subtitle: `${openStages} aşama · ${openReminders} hatırlatma`,
      count: todoTotal,
      badgeText: `${todoTotal} açık`,
    },
  };
}

export type TodoColumnKey = 'todo' | 'in_progress' | 'done';

export interface TodoBoardItem {
  id: string;
  kind: 'stage' | 'reminder';
  sourceId: number;
  projectId: number | null;
  projectTitle: string;
  title: string;
  subtitle: string;
  assignee: AssigneeKey;
  column: TodoColumnKey;
  blocked: boolean;
  checklistDone: number;
  checklistTotal: number;
  dueDate: string;
}

export interface TodoBoardGrouped {
  todo: TodoBoardItem[];
  in_progress: TodoBoardItem[];
  done: TodoBoardItem[];
  totalOpen: number;
}

export function buildTodoBoardItems(
  projects: ProjectRecord[],
  reminders: ReminderRecord[],
  assigneeFilter: 'all' | 'dev1' | 'dev2' | 'both' = 'all'
): TodoBoardGrouped {
  const projectMap = new Map(projects.map((p) => [p.id, p.title]));
  const items: TodoBoardItem[] = [];

  for (const project of projects) {
    for (const stage of project.stages) {
      const chk = computeChecklistProgress(stage.checklist);
      const column: TodoColumnKey =
        stage.status === 'done'
          ? 'done'
          : stage.status === 'in_progress' || stage.status === 'blocked'
            ? 'in_progress'
            : 'todo';
      items.push({
        id: `stage-${stage.id}`,
        kind: 'stage',
        sourceId: stage.id,
        projectId: project.id,
        projectTitle: project.title,
        title: stage.title,
        subtitle: stage.description || stage.acceptanceCriteria || `${project.title} aşaması`,
        assignee: stage.assignee,
        column,
        blocked: stage.status === 'blocked',
        checklistDone: chk.done,
        checklistTotal: chk.total,
        dueDate: stage.endDate,
      });
    }
  }

  for (const rem of reminders) {
    items.push({
      id: `rem-${rem.id}`,
      kind: 'reminder',
      sourceId: rem.id,
      projectId: rem.projectId,
      projectTitle: rem.projectId ? projectMap.get(rem.projectId) ?? 'Proje' : 'Genel Hatırlatma',
      title: rem.title,
      subtitle: 'Hatırlatıcı',
      assignee: rem.assignee,
      column: rem.completed ? 'done' : 'todo',
      blocked: false,
      checklistDone: 0,
      checklistTotal: 0,
      dueDate: rem.dueDate,
    });
  }

  const filtered = items.filter((item) => {
    if (assigneeFilter === 'all') return true;
    if (assigneeFilter === 'both') return item.assignee === 'both';
    return item.assignee === assigneeFilter || item.assignee === 'both';
  });

  const grouped: TodoBoardGrouped = {
    todo: [],
    in_progress: [],
    done: [],
    totalOpen: 0,
  };

  for (const item of filtered) {
    grouped[item.column].push(item);
    if (item.column !== 'done') grouped.totalOpen += 1;
  }

  const byDue = (a: TodoBoardItem, b: TodoBoardItem) => a.dueDate.localeCompare(b.dueDate);
  grouped.todo.sort(byDue);
  grouped.in_progress.sort(byDue);
  grouped.done.sort(byDue);

  return grouped;
}

export interface OfficeLightingPreset {
  background: number;
  fog: number;
  wallColor: number;
  baseboardColor: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  fillColor: number;
  fillIntensity: number;
  rimColor: number;
  rimIntensity: number;
  lampIntensity: number;
  lampColor: number;
  windowGlowColor: number;
}

export function computeOfficeLightingPreset(theme: 'light' | 'dark'): OfficeLightingPreset {
  if (theme === 'dark') {
    return {
      background: 0x161a2b,
      fog: 0x161a2b,
      wallColor: 0x262c44,
      baseboardColor: 0x191d30,
      hemiSky: 0x6f84c2,
      hemiGround: 0x2a241f,
      hemiIntensity: 0.72,
      keyColor: 0xffd2a1,
      keyIntensity: 1.05,
      fillColor: 0x7aa2f7,
      fillIntensity: 0.65,
      rimColor: 0x9cb3ff,
      rimIntensity: 0.55,
      lampIntensity: 4.2,
      lampColor: 0xffb978,
      windowGlowColor: 0x27355c,
    };
  }
  return {
    background: 0xede2ce,
    fog: 0xede2ce,
    wallColor: 0xe6d8c0,
    baseboardColor: 0xb79a76,
    hemiSky: 0xdfeaf5,
    hemiGround: 0x9c7f60,
    hemiIntensity: 0.78,
    keyColor: 0xffe8c6,
    keyIntensity: 1.32,
    fillColor: 0xc5daf2,
    fillIntensity: 0.36,
    rimColor: 0xffd7ab,
    rimIntensity: 0.28,
    lampIntensity: 0.85,
    lampColor: 0xffc684,
    windowGlowColor: 0xcde2f7,
  };
}
