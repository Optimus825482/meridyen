import {
  STAGE_STATUS_LABELS,
  STATUS_LABELS,
  type ActivityEntry,
  type DevKey,
  type DiagramRecord,
  type NoteRecord,
  type ProjectRecord,
  type RescuePlanDraft,
  type StageChecklistItem,
  type WorkspaceSettings,
} from '../types.ts';
import {
  addDaysIso,
  computeProjectProgress,
  daysBetweenIso,
  detectStalledProjects,
  formatTurkishShortDate,
  sortStagesByOrder,
} from './projectMetrics.ts';

export interface DeskSummary {
  looseNotes: NoteRecord[];
  looseDiagrams: DiagramRecord[];
  stalledProjects: ProjectRecord[];
  ideaProjects: ProjectRecord[];
  totalWaiting: number;
}

export function computeChecklistProgress(items: StageChecklistItem[] | undefined): {
  done: number;
  total: number;
  pct: number;
} {
  const list = items ?? [];
  const total = list.length;
  const done = list.filter((i) => i.done).length;
  return {
    done,
    total,
    pct: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

export function addChecklistItem(
  items: StageChecklistItem[] | undefined,
  text: string,
  id?: string
): StageChecklistItem[] {
  const trimmed = text.trim();
  if (!trimmed) return items ?? [];
  const nextId = id ?? `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return [...(items ?? []), { id: nextId, text: trimmed, done: false }];
}

export function toggleChecklistItem(
  items: StageChecklistItem[] | undefined,
  id: string
): StageChecklistItem[] {
  return (items ?? []).map((item) => (item.id === id ? { ...item, done: !item.done } : item));
}

export function deleteChecklistItem(
  items: StageChecklistItem[] | undefined,
  id: string
): StageChecklistItem[] {
  return (items ?? []).filter((item) => item.id !== id);
}

export function formatDeskNoteTitle(targetDev: DevKey, title: string): string {
  return `[MASA:${targetDev}] ${title.trim()}`;
}

export function parseDeskNote(
  note: Pick<NoteRecord, 'projectId' | 'scope' | 'title'>
): { targetDev: DevKey; displayTitle: string } | null {
  if (note.projectId !== null || note.scope === 'personal') return null;
  if (note.title.startsWith('[MASA:dev1] ')) {
    return { targetDev: 'dev1', displayTitle: note.title.slice('[MASA:dev1] '.length) };
  }
  if (note.title.startsWith('[MASA:dev2] ')) {
    return { targetDev: 'dev2', displayTitle: note.title.slice('[MASA:dev2] '.length) };
  }
  return null;
}

/**
 * Identifies loose notes, unlinked diagrams, ideas, and stalled projects
 * currently sitting on the shared studio desk awaiting triage or promotion.
 */
export function computeDeskSummary(
  notes: NoteRecord[],
  diagrams: DiagramRecord[],
  projects: ProjectRecord[],
  referenceDateIso: string
): DeskSummary {
  const looseNotes = notes.filter(
    (n) => n.projectId === null && n.scope !== 'personal' && !parseDeskNote(n)
  );
  const looseDiagrams = diagrams.filter((d) => d.projectId === null);
  const stalledIds = new Set(detectStalledProjects(projects, referenceDateIso, 7).map((s) => s.projectId));
  const stalledProjects = projects.filter((p) => stalledIds.has(p.id) && p.status !== 'idea');
  const ideaProjects = projects.filter((p) => p.status === 'idea');

  return {
    looseNotes,
    looseDiagrams,
    stalledProjects,
    ideaProjects,
    totalWaiting: looseNotes.length + looseDiagrams.length + stalledProjects.length + ideaProjects.length,
  };
}

export function formatRelativeTurkishTime(iso: string, referenceIso: string): string {
  const days = daysBetweenIso(iso, referenceIso);
  if (days <= 0) return 'Bugün';
  if (days === 1) return 'Dün';
  if (days < 7) return `${days} gün önce`;
  return formatTurkishShortDate(iso);
}

export function buildRescuePlanDraft(
  project: ProjectRecord,
  referenceDateIso: string
): RescuePlanDraft {
  const baseDate = referenceDateIso.slice(0, 10);
  const reasonSnippet = project.stalledReason.trim()
    ? ` (${project.stalledReason.trim()})`
    : '';
  const lead = project.leadDev === 'dev1' || project.leadDev === 'dev2' ? project.leadDev : 'both';

  return {
    planName: `Plan B — Sadeleştirilmiş Çıkış (${formatTurkishShortDate(baseDate)})`,
    rationale: `${project.title} için kapsamı küçültüp hızlı çalışan ilk parçayı çıkarmak üzere oluşturuldu${reasonSnippet}.`,
    tradeoffs: 'İleri seviye otomasyon ve ikincil ekranlar MVP sonrasına ertelenir.',
    nextCheckpoint: 'İlk küçük sürümü 3 gün içinde birlikte test edip devam/arşiv kararını netleştir.',
    stages: [
      {
        title: 'Daraltılmış Kapsam & Karar Notu',
        description: 'Tıkanan kısmı ayırıp 1 saatte bitirilebilecek en küçük çalışan hedefi yaz.',
        assignee: lead,
        startDate: baseDate,
        endDate: addDaysIso(baseDate, 2),
        acceptanceCriteria: 'Tek cümlelik yeni hedef ve vazgeçilen 2 madde notlara yazıldı.',
      },
      {
        title: 'Plan B Hızlı Prototip',
        description: 'Ana planı bekletmeden sade alternatif yolu uçtan uca ayağa kaldır.',
        assignee: lead,
        startDate: addDaysIso(baseDate, 3),
        endDate: addDaysIso(baseDate, 8),
        acceptanceCriteria: 'Temel akış gerçek veriyle hatasız çalışıyor.',
      },
      {
        title: 'Masada İnceleme & Karar',
        description: 'Prototipi birlikte dene; ana planı rafa kaldır veya devam et.',
        assignee: 'both',
        startDate: addDaysIso(baseDate, 9),
        endDate: addDaysIso(baseDate, 11),
        acceptanceCriteria: 'Bir sonraki hafta için net karar hafızaya kaydedildi.',
      },
    ],
  };
}

export function formatProjectMarkdown(
  project: ProjectRecord,
  notes: NoteRecord[],
  settings: WorkspaceSettings
): string {
  const devLabel = (key: string) =>
    key === 'dev1' ? settings.dev1Name : key === 'dev2' ? settings.dev2Name : `${settings.dev1Name} & ${settings.dev2Name}`;

  const progress = computeProjectProgress(project);
  const lines: string[] = [];

  lines.push(`# ${project.title}`);
  lines.push('');
  lines.push(`- **Durum:** ${STATUS_LABELS[project.status]}`);
  lines.push(`- **İlerleme:** %${progress}`);
  lines.push(`- **Sorumlu:** ${devLabel(project.leadDev)}`);
  lines.push(`- **Hedef Tarih:** ${project.targetDate ? formatTurkishShortDate(project.targetDate) : 'Belirtilmedi'}`);
  lines.push('');

  if (project.summary) {
    lines.push('## Özet');
    lines.push(project.summary);
    lines.push('');
  }

  lines.push('## Net Hedef');
  lines.push(project.goal || '_Henüz net hedef tanımlanmadı._');
  lines.push('');

  lines.push('## Kaldığımız Nokta');
  lines.push(project.nextCheckpoint || project.stalledReason || '_Sonraki adım belirtilmedi._');
  lines.push('');

  if (project.plans.length > 0) {
    lines.push('## Planlar & Alternatif Senaryolar');
    for (const pl of project.plans) {
      const tag = pl.kind === 'primary' ? 'Ana Plan' : 'Plan B';
      const status = pl.status === 'active' ? 'Aktif' : pl.status === 'standby' ? 'Yedekte' : 'Arşiv';
      lines.push(`### ${pl.name} (${tag} · ${status})`);
      if (pl.rationale) lines.push(`- **Gerekçe:** ${pl.rationale}`);
      if (pl.tradeoffs) lines.push(`- **Ödün / Risk:** ${pl.tradeoffs}`);
      lines.push('');
    }
  }

  if (project.stages.length > 0) {
    lines.push('## Aşamalar & Alt Görevler');
    for (const st of sortStagesByOrder(project.stages)) {
      lines.push(
        `### ${st.phaseOrder}. ${st.title} (${STAGE_STATUS_LABELS[st.status]} · ${devLabel(st.assignee)} · ${formatTurkishShortDate(st.startDate)} – ${formatTurkishShortDate(st.endDate)})`
      );
      if (st.description) lines.push(st.description);
      if (st.acceptanceCriteria) lines.push(`- **Kabul Kriteri:** ${st.acceptanceCriteria}`);
      if (st.checklist && st.checklist.length > 0) {
        for (const item of st.checklist) {
          lines.push(`  - [${item.done ? 'x' : ' '}] ${item.text}`);
        }
      }
      lines.push('');
    }
  }

  const projectNotes = notes.filter((n) => n.projectId === project.id);
  if (projectNotes.length > 0) {
    lines.push('## Proje Notları & Kararlar');
    for (const n of projectNotes) {
      lines.push(`### ${n.title} (${devLabel(n.authorDev)} · ${formatTurkishShortDate(n.updatedAt)})`);
      lines.push(n.content);
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function sortActivitiesDesc(activities: ActivityEntry[]): ActivityEntry[] {
  return [...activities].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}
