import React, { useState } from 'react';
import { CheckCircle2, Circle, Lock, Plus } from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  STAGE_STATUS_LABELS,
  type DevKey,
  type NoteRecord,
  type ProjectRecord,
  type ReminderRecord,
  type WorkspaceSettings,
} from '../types';
import { formatTurkishShortDate } from '../utils/projectMetrics';
import { AvatarImage } from './AvatarImage';

interface DeveloperPanelsViewProps {
  projects: ProjectRecord[];
  notes: NoteRecord[];
  reminders: ReminderRecord[];
  settings: WorkspaceSettings;
  currentDevSlot: DevKey;
  onAddPersonalNote: (authorDev: DevKey, title: string, content: string) => void;
  onToggleReminder: (reminderId: number) => void;
  onOpenProject: (projectId: number) => void;
}

export const DeveloperPanelsView: React.FC<DeveloperPanelsViewProps> = ({
  projects,
  notes,
  reminders,
  settings,
  currentDevSlot,
  onAddPersonalNote,
  onToggleReminder,
  onOpenProject,
}) => {
  const [drafts, setDrafts] = useState<Record<DevKey, { title: string; content: string }>>({
    dev1: { title: '', content: '' },
    dev2: { title: '', content: '' },
  });

  const renderPanel = (devKey: DevKey, name: string, role: string, avatar: string, indexLabel: string) => {
    const isOwn = devKey === currentDevSlot;
    const assignedStages = projects.flatMap((p) =>
      p.stages
        .filter((s) => (s.assignee === devKey || s.assignee === 'both') && s.status !== 'done')
        .map((s) => ({ project: p, stage: s }))
    );
    const personalNotes = isOwn
      ? notes.filter((n) => n.authorDev === devKey && n.scope === 'personal')
      : [];
    const devReminders = reminders.filter((r) => {
      if (r.completed) return false;
      if (r.visibility === 'personal' && !isOwn) return false;
      return r.assignee === devKey || r.assignee === 'both';
    });
    const draft = drafts[devKey];

    const submitNote = (e: React.FormEvent) => {
      e.preventDefault();
      if (!isOwn || !draft.title.trim()) return;
      onAddPersonalNote(devKey, draft.title.trim(), draft.content.trim());
      setDrafts((prev) => ({ ...prev, [devKey]: { title: '', content: '' } }));
    };

    return (
      <section className="pro-card flex flex-col overflow-hidden">
        <div className="flex items-center gap-4 border-b border-[var(--line)] px-6 py-5 bg-[var(--surface-2)]/40">
          <AvatarImage src={avatar} alt={name} fallbackText={name} sizeClass="h-12 w-12" />
          <div className="min-w-0 flex-1">
            <div className="pro-eyebrow mb-1">
              <span className="pro-eyebrow-num">{indexLabel} /</span>
              <span>{isOwn ? 'BENİM MASAM' : 'ORTAK ÖZET'}</span>
            </div>
            <h2 className="font-head font-bold text-[20px] text-[var(--ink)]">{name} Paneli</h2>
            <p className="text-[13px] text-[var(--muted)]">
              {role} · {assignedStages.length} aktif aşama · {devReminders.length} hatırlatıcı
            </p>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          <div>
            <h3 className="pro-label mb-3">Üzerindeki Açık Aşamalar</h3>
            {assignedStages.length === 0 ? (
              <p className="text-[13px] text-[var(--muted)]">Şu an atanmış açık aşama yok.</p>
            ) : (
              <div className="divide-y divide-[var(--line)] border-t border-b border-[var(--line)]">
                {assignedStages.map(({ project, stage }) => (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="w-full py-3 text-left hover:bg-[var(--surface-2)]/60 transition-colors px-1 rounded"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14.5px] font-semibold text-[var(--ink)] truncate">
                        {stage.title}
                      </span>
                      <span className="pro-chip text-[11.5px] py-0.5 px-2 shrink-0">
                        {STAGE_STATUS_LABELS[stage.status]}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--muted)] tabular-nums">
                      {project.title} · {formatTurkishShortDate(stage.endDate)}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="pro-label mb-3">Hatırlatıcılar</h3>
            {devReminders.length === 0 ? (
              <p className="text-[13px] text-[var(--muted)]">Açık hatırlatıcı bulunmuyor.</p>
            ) : (
              <div className="space-y-2">
                {devReminders.map((rem) => (
                  <button
                    key={rem.id}
                    type="button"
                    onClick={() => onToggleReminder(rem.id)}
                    className="w-full flex items-start gap-2.5 text-left py-1.5 text-[13.5px] text-[var(--ink-2)] hover:text-[var(--accent)] transition-colors"
                  >
                    {rem.completed ? (
                      <CheckCircle2 className="h-4 w-4 mt-0.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4 w-4 mt-0.5 text-[var(--wood-dark)] shrink-0" aria-hidden="true" />
                    )}
                    <span className="flex-1 leading-relaxed">
                      {rem.title} <span className="text-[var(--muted)] tabular-nums">({formatTurkishShortDate(rem.dueDate)})</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="pro-label mb-3">Kişisel Not Defteri</h3>
            {isOwn ? (
              <>
                <div className="space-y-3 mb-4">
                  {personalNotes.length === 0 ? (
                    <p className="text-[13px] text-[var(--muted)]">Henüz kişisel not eklenmedi.</p>
                  ) : (
                    <ul className="pro-bullets space-y-3">
                      {personalNotes.map((n) => (
                        <li key={n.id} className="border-b border-[var(--line)] pb-3 last:border-b-0">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="font-head font-bold text-[14.5px] text-[var(--ink)]">{n.title}</h4>
                            <span className="text-xs text-[var(--muted)] tabular-nums shrink-0">
                              {formatTurkishShortDate(n.updatedAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] text-[var(--ink-2)] whitespace-pre-line leading-relaxed">
                            {n.content}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <form onSubmit={submitNote} className="space-y-2.5 border-t border-[var(--line)] pt-4">
                  <label className="sr-only" htmlFor={`note-title-${devKey}`}>{name} için not başlığı</label>
                  <input
                    id={`note-title-${devKey}`}
                    value={draft.title}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [devKey]: { ...prev[devKey], title: e.target.value } }))}
                    placeholder={`${name} için hızlı gizli not başlığı...`}
                    className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                  <label className="sr-only" htmlFor={`note-content-${devKey}`}>{name} için not içeriği</label>
                  <textarea
                    id={`note-content-${devKey}`}
                    rows={2}
                    value={draft.content}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [devKey]: { ...prev[devKey], content: e.target.value } }))}
                    placeholder="Yalnızca sana görünür fikir, risk veya kontrol maddesi..."
                    className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    className="pro-btn pro-btn-primary h-9 text-[13px]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gizli Not Ekle</span>
                  </button>
                </form>
              </>
            ) : (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-2)]/50 p-4 flex items-start gap-2.5 text-xs text-[var(--muted)]">
                <Lock className="h-4 w-4 text-[var(--accent)] mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  {name} için kişisel not defteri ve 2. katman dijital asistan gizlidir. Yalnızca ortak proje aşamaları ve paylaşılan hatırlatıcılar görünür.
                </span>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-7">
      <div className="pb-5">
        <div className="pro-eyebrow mb-2">
          <span className="pro-eyebrow-num">03 /</span>
          <span>İKİLİ ÇALIŞMA ALANI</span>
        </div>
        <h1 className="font-head font-bold text-[30px] text-[var(--ink)] tracking-[-0.02em]">
          Ekip Özeti
        </h1>
        <p className="mt-1.5 text-[15px] text-[var(--muted)] max-w-[64ch]">
          Ortak proje aşamaları ve paylaşılan iş yükü yan yana; kişisel not defteri ve dijital asistan yalnızca hesap sahibine açıktır.
        </p>
      </div>
      <hr className="pro-divider" />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        {renderPanel('dev1', settings.dev1Name, settings.dev1Role, settings.dev1AvatarUrl || AVATAR_DEV1, 'A')}
        {renderPanel('dev2', settings.dev2Name, settings.dev2Role, settings.dev2AvatarUrl || AVATAR_DEV2, 'B')}
      </div>
    </div>
  );
};
