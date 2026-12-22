import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, FileText, Lock, Mic, Pin, Plus, Trash2, Users } from 'lucide-react';
import type {
  AssigneeKey,
  DevKey,
  NoteRecord,
  NoteScope,
  ProjectRecord,
  ReminderRecord,
  VisibilityScope,
  WorkspaceSettings,
} from '../types';
import { formatTurkishShortDate } from '../utils/projectMetrics';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { VoiceNoteRecorder } from './VoiceNoteRecorder';

function getTomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface NotesRemindersViewProps {
  isAuthenticated?: boolean;
  currentDevSlot?: DevKey;
  notes: NoteRecord[];
  reminders: ReminderRecord[];
  projects: ProjectRecord[];
  settings: WorkspaceSettings;
  onAddNote: (note: {
    projectId: number | null;
    stageId: number | null;
    authorDev: DevKey;
    scope: NoteScope;
    title: string;
    content: string;
    audioDataUrl?: string;
    audioDurationSec?: number;
    pinned?: boolean;
  }) => void;
  onUpdateNote: (id: number, patch: { title?: string; content?: string }) => void;
  onTogglePinNote: (id: number) => void;
  onDeleteNote: (id: number) => void;
  onAddReminder: (rem: {
    projectId: number | null;
    assignee: AssigneeKey;
    visibility: VisibilityScope;
    title: string;
    dueDate: string;
  }) => void;
  onToggleReminder: (id: number) => void;
  onDeleteReminder: (id: number) => void;
}

export const NotesRemindersView: React.FC<NotesRemindersViewProps> = ({
  isAuthenticated = false,
  currentDevSlot = 'dev1',
  notes,
  reminders,
  projects,
  settings,
  onAddNote,
  onUpdateNote,
  onTogglePinNote,
  onDeleteNote,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
}) => {
  const [scopeFilter, setScopeFilter] = useState<'all' | NoteScope | 'voice'>('all');
  const [composerMode, setComposerMode] = useState<'text' | 'voice'>('text');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [scope, setScope] = useState<NoteScope>('project');
  const [authorDev, setAuthorDev] = useState<DevKey>(currentDevSlot);
  const [projectId, setProjectId] = useState<string>('');

  const [remTitle, setRemTitle] = useState('');
  const [remDue, setRemDue] = useState(() => getTomorrowIso());
  const [remAssignee, setRemAssignee] = useState<AssigneeKey>('both');
  const [remVisibility, setRemVisibility] = useState<VisibilityScope>('shared');
  const [remProjectId, setRemProjectId] = useState<string>('');

  useEffect(() => {
    setAuthorDev(currentDevSlot);
  }, [currentDevSlot]);

  const voiceNotesCount = notes.filter((n) => Boolean(n.audioDataUrl)).length;
  const filteredNotes = notes.filter((n) => {
    if (scopeFilter === 'all') return true;
    if (scopeFilter === 'voice') return Boolean(n.audioDataUrl);
    return n.scope === scopeFilter;
  });

  const projectTitle = (id: number | null) =>
    id ? (projects.find((p) => p.id === id)?.title ?? 'Proje') : 'Genel';

  const scopeLabel = (s: NoteScope) =>
    s === 'personal' ? 'Kişisel' : s === 'shared' ? 'Ortak' : 'Proje';

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddNote({
      projectId: projectId ? Number(projectId) : null,
      stageId: null,
      authorDev,
      scope,
      title: title.trim(),
      content: content.trim(),
    });
    setTitle('');
    setContent('');
  };

  const handleRemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    onAddReminder({
      projectId: remProjectId ? Number(remProjectId) : null,
      assignee: remAssignee,
      visibility: remVisibility,
      title: remTitle.trim(),
      dueDate: remDue,
    });
    setRemTitle('');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--line)] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
          Not Defteri &amp; Hatırlatıcılar
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Yazılı veya sesli notlar alın, tek tıkla yazıya dökün ve ortak ya da kişisel hatırlatmaları yönetin.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-6">
          <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--ink)]">Yeni Not Ekle</h2>
              <div
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-2)] p-1"
                role="tablist"
                aria-label="Not oluşturma türü"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={composerMode === 'text'}
                  onClick={() => setComposerMode('text')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    composerMode === 'text'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Yazılı Not</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={composerMode === 'voice'}
                  onClick={() => setComposerMode('voice')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    composerMode === 'voice'
                      ? 'bg-[var(--surface)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sesli Not</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                aria-label="Not kapsamı"
                value={scope}
                onChange={(e) => setScope(e.target.value as NoteScope)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              >
                <option value="project">Proje Notu</option>
                <option value="personal">Kişisel Not</option>
                <option value="shared">Ortak Not</option>
              </select>
              <select
                aria-label="Yazar geliştirici"
                value={authorDev}
                onChange={(e) => setAuthorDev(e.target.value as DevKey)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              >
                <option value="dev1">{settings.dev1Name}</option>
                <option value="dev2">{settings.dev2Name}</option>
              </select>
              <select
                aria-label="İlgili proje"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              >
                <option value="">Genel (Projeden bağımsız)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>

            {composerMode === 'text' ? (
              <form onSubmit={handleNoteSubmit} className="space-y-3">
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Not başlığı"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
                <textarea
                  rows={3}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Gerekçe, sonraki adım veya hatırlanması gereken teknik detay..."
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 transition-colors"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Notu Kaydet</span>
                  </button>
                </div>
              </form>
            ) : (
              <VoiceNoteRecorder
                defaultOpen
                isAuthenticated={isAuthenticated}
                onSaveVoiceNote={(payload) => {
                  onAddNote({
                    projectId: projectId ? Number(projectId) : null,
                    stageId: null,
                    authorDev,
                    scope,
                    title: payload.title,
                    content: payload.content,
                    audioDataUrl: payload.audioDataUrl,
                    audioDurationSec: payload.audioDurationSec,
                  });
                }}
              />
            )}
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-2)] w-fit" role="tablist" aria-label="Not filtresi">
              {[
                { key: 'all', label: 'Tümü' },
                { key: 'project', label: 'Proje' },
                { key: 'personal', label: 'Kişisel' },
                { key: 'shared', label: 'Ortak' },
                { key: 'voice', label: voiceNotesCount > 0 ? `Sesli (${voiceNotesCount})` : 'Sesli' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={scopeFilter === opt.key}
                  onClick={() => setScopeFilter(opt.key as 'all' | NoteScope | 'voice')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    scopeFilter === opt.key
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] divide-y divide-[var(--line)]">
              {filteredNotes.length === 0 ? (
                <div className="p-8 text-sm text-[var(--muted)] text-center">Bu görünümde kayıtlı not yok.</div>
              ) : (
                filteredNotes.map((note) => (
                  <article key={note.id} className="p-5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--ink)] flex flex-wrap items-center gap-1.5">
                          <span>{note.title}</span>
                          {note.audioDataUrl && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--accent)]">
                              <Mic className="h-3 w-3" aria-hidden="true" />
                              Sesli
                            </span>
                          )}
                          {note.scope === 'personal' || note.visibility === 'personal' ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--accent)]">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Gizli
                            </span>
                          ) : (
                            <Users className="h-3 w-3 text-[var(--muted)] shrink-0" aria-label="Ortak" />
                          )}
                        </h3>
                        <div className="mt-1 text-xs text-[var(--muted)] tabular-nums">
                          {scopeLabel(note.scope)} · {note.authorDev === 'dev1' ? settings.dev1Name : settings.dev2Name} · {projectTitle(note.projectId)} · {formatTurkishShortDate(note.updatedAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={note.pinned ? 'Not sabitini kaldır' : 'Notu sabitle'}
                          onClick={() => onTogglePinNote(note.id)}
                          className={`rounded-lg p-1.5 transition-colors ${
                            note.pinned
                              ? 'text-[var(--accent)] bg-[var(--surface-2)] dark:bg-[var(--surface-2)]'
                              : 'text-[var(--muted)] hover:text-[var(--ink-2)] dark:hover:text-slate-200'
                          }`}
                        >
                          <Pin className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${note.title} notunu sil`}
                          onClick={() => onDeleteNote(note.id)}
                          className="rounded-lg p-1.5 text-[var(--muted)] hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {note.audioDataUrl && (
                      <VoiceNotePlayer
                        audioDataUrl={note.audioDataUrl}
                        durationSec={note.audioDurationSec}
                        hasTranscript={Boolean(note.content.trim())}
                        isAuthenticated={isAuthenticated}
                        onTranscribed={(transcript) =>
                          onUpdateNote(note.id, { content: transcript })
                        }
                      />
                    )}

                    {note.content.trim() ? (
                      <p className="text-sm leading-relaxed text-[var(--ink-2)] whitespace-pre-line">
                        {note.content}
                      </p>
                    ) : note.audioDataUrl ? (
                      <p className="text-xs italic text-[var(--muted)]">
                        Yalnızca ses kaydı olarak saklandı. Dilerseniz &ldquo;Yazıya Dök&rdquo; ile metne çevirebilirsiniz.
                      </p>
                    ) : null}
                  </article>
                ))
              )}
            </div>
          </div>
        </div>

        <aside className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]">
          <div className="border-b border-[var(--line)] px-5 py-4">
            <h2 className="text-sm font-semibold text-[var(--ink)]">Hatırlatıcılar</h2>
          </div>
          <form onSubmit={handleRemSubmit} className="border-b border-[var(--line)] p-5 space-y-3">
            <input
              required
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Hatırlatıcı başlığı..."
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Hatırlatma tarihi"
                value={remDue}
                onChange={(e) => setRemDue(e.target.value)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] tabular-nums"
              />
              <select
                aria-label="Hatırlatma sorumlusu"
                value={remAssignee}
                onChange={(e) => setRemAssignee(e.target.value as AssigneeKey)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="both">Ortak</option>
                <option value="dev1">{settings.dev1Name}</option>
                <option value="dev2">{settings.dev2Name}</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Hatırlatıcı gizlilik alanı"
                value={remVisibility}
                onChange={(e) => setRemVisibility(e.target.value as VisibilityScope)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="shared">Ortak Alan</option>
                <option value="personal">Kişisel (Gizli)</option>
              </select>
              <select
                aria-label="Hatırlatıcı projesi"
                value={remProjectId}
                onChange={(e) => setRemProjectId(e.target.value)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="">Genel hatırlatıcı</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-[var(--ink)] py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:opacity-90 transition-colors"
            >
              Hatırlatıcı Ekle
            </button>
          </form>

          <div className="divide-y divide-[var(--line)]">
            {reminders.map((rem) => (
              <div key={rem.id} className="flex items-start gap-2.5 px-5 py-3.5">
                <button
                  type="button"
                  aria-label={rem.completed ? `${rem.title} yeniden aç` : `${rem.title} tamamlandı`}
                  onClick={() => onToggleReminder(rem.id)}
                  className="mt-0.5 shrink-0"
                >
                  {rem.completed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Circle className="h-4 w-4 text-[var(--muted)]" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className={`text-xs leading-relaxed flex items-center gap-1 ${rem.completed ? 'line-through text-[var(--muted)]' : 'text-[var(--ink)]'}`}>
                    <span className="truncate">{rem.title}</span>
                    {rem.visibility === 'personal' && (
                      <Lock className="h-3 w-3 text-[var(--accent)] shrink-0" aria-label="Kişisel hatırlatıcı" />
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--muted)] tabular-nums mt-0.5">
                    {formatTurkishShortDate(rem.dueDate)} · {rem.visibility === 'personal' ? 'Kişisel' : rem.assignee === 'dev1' ? settings.dev1Name : rem.assignee === 'dev2' ? settings.dev2Name : 'Ortak'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`${rem.title} hatırlatıcısını sil`}
                  onClick={() => onDeleteReminder(rem.id)}
                  className="text-[var(--muted)] hover:text-red-600 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
};
