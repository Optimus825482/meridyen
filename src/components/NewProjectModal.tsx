import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { AssigneeKey, ProjectPriority, ProjectStatus, WorkspaceSettings } from '../types';

export interface NewProjectPayload {
  title: string;
  summary: string;
  goal: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  leadDev: AssigneeKey;
  category: string;
  targetDate: string;
  primaryPlanName: string;
  primaryPlanRationale: string;
  altPlanName: string;
  altPlanRationale: string;
}

interface NewProjectModalProps {
  open: boolean;
  settings: WorkspaceSettings;
  onClose: () => void;
  onCreate: (payload: NewProjectPayload) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  settings,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [goal, setGoal] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('idea');
  const [priority, setPriority] = useState<ProjectPriority>('medium');
  const [leadDev, setLeadDev] = useState<AssigneeKey>('both');
  const [category, setCategory] = useState('Geliştirici Aracı');
  const [targetDate, setTargetDate] = useState('2027-01-25');
  const [primaryPlanName, setPrimaryPlanName] = useState('');
  const [primaryPlanRationale, setPrimaryPlanRationale] = useState('');
  const [altPlanName, setAltPlanName] = useState('');
  const [altPlanRationale, setAltPlanRationale] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      setError('Lütfen en az 2 karakterlik bir proje başlığı girin.');
      return;
    }
    setError('');
    onCreate({
      title: title.trim(),
      summary: summary.trim(),
      goal: goal.trim(),
      status,
      priority,
      leadDev,
      category: category.trim() || 'Yazılım',
      targetDate,
      primaryPlanName: primaryPlanName.trim(),
      primaryPlanRationale: primaryPlanRationale.trim(),
      altPlanName: altPlanName.trim(),
      altPlanRationale: altPlanRationale.trim(),
    });
    setTitle('');
    setSummary('');
    setGoal('');
    setPrimaryPlanName('');
    setPrimaryPlanRationale('');
    setAltPlanName('');
    setAltPlanRationale('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161a2b]/55 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-modal-title"
    >
      <div className="pro-card w-full max-w-2xl p-6 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] pb-4">
          <div>
            <div className="pro-eyebrow mb-1.5">
              <span className="pro-eyebrow-num">+ /</span>
              <span>YENİ FİKİR</span>
            </div>
            <h2 id="new-project-modal-title" className="font-head font-bold text-xl text-[var(--ink)]">
              Yeni Fikir veya Proje Başlat
            </h2>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              Yarım kalmaması için fikre somut bir hedef ve isterseniz Alternatif Plan B ekleyin.
            </p>
          </div>
          <button
            type="button"
            aria-label="Modalı kapat"
            onClick={onClose}
            className="pro-icon-btn"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div role="alert" className="rounded-[10px] border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-xs text-[var(--accent)] font-medium">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="np-title" className="block pro-label mb-1.5">
              Proje / Fikir Başlığı *
            </label>
            <input
              id="np-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn. Rota — Mikroservis Maliyet Analizi"
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="np-goal" className="block pro-label mb-1.5">
              Somut Hedef
            </label>
            <input
              id="np-goal"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Başarı kriteri ve ulaşmak istediğiniz nokta..."
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="np-summary" className="block pro-label mb-1.5">
              Kısa Açıklama
            </label>
            <textarea
              id="np-summary"
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Bu fikir hangi problemi çözüyor?"
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="np-status" className="block pro-label mb-1">Aşama</label>
              <select
                id="np-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-xs"
              >
                <option value="idea">Fikir</option>
                <option value="planning">Planlama</option>
                <option value="active">Aktif</option>
                <option value="paused">Beklemede</option>
              </select>
            </div>
            <div>
              <label htmlFor="np-priority" className="block pro-label mb-1">Öncelik</label>
              <select
                id="np-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as ProjectPriority)}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-xs"
              >
                <option value="low">Düşük</option>
                <option value="medium">Orta</option>
                <option value="high">Yüksek</option>
              </select>
            </div>
            <div>
              <label htmlFor="np-lead" className="block pro-label mb-1">Lider</label>
              <select
                id="np-lead"
                value={leadDev}
                onChange={(e) => setLeadDev(e.target.value as AssigneeKey)}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-xs"
              >
                <option value="both">Ortak</option>
                <option value="dev1">{settings.dev1Name}</option>
                <option value="dev2">{settings.dev2Name}</option>
              </select>
            </div>
            <div>
              <label htmlFor="np-date" className="block pro-label mb-1">Hedef Tarih</label>
              <input
                id="np-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-2.5 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="border-t border-[var(--line)] pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="pro-label">Ana Plan</div>
              <input
                value={primaryPlanName}
                onChange={(e) => setPrimaryPlanName(e.target.value)}
                placeholder="Örn. Modüler Monolit MVP"
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs"
              />
              <input
                value={primaryPlanRationale}
                onChange={(e) => setPrimaryPlanRationale(e.target.value)}
                placeholder="Kısa gerekçe"
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs"
              />
            </div>
            <div className="space-y-2">
              <div className="pro-label text-[var(--accent)]">Alternatif Plan B</div>
              <input
                value={altPlanName}
                onChange={(e) => setAltPlanName(e.target.value)}
                placeholder="Örn. Hazır API Entegrasyonlu Hızlı Sürüm"
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs"
              />
              <input
                value={altPlanRationale}
                onChange={(e) => setAltPlanRationale(e.target.value)}
                placeholder="Ne zaman devreye alınır?"
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-[var(--line)]">
            <button type="button" onClick={onClose} className="pro-btn">
              İptal
            </button>
            <button type="submit" className="pro-btn pro-btn-primary">
              Oluştur
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
