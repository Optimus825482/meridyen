import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CalendarRange,
  FolderKanban,
  Lock,
  Moon,
  NotebookPen,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Sun,
  Video,
  X,
} from 'lucide-react';
import type {
  DiagramRecord,
  MemoryEntry,
  NavSection,
  NoteRecord,
  ProjectRecord,
  ReminderRecord,
} from '../types';

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  shortcut?: string;
  isPersonal?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  projects: ProjectRecord[];
  notes: NoteRecord[];
  reminders: ReminderRecord[];
  diagrams: DiagramRecord[];
  memories: MemoryEntry[];
  theme: 'light' | 'dark';
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenProject: (projectId: number) => void;
  onOpenDiagram: (diagramId: number) => void;
  onOpenPersonalModule?: () => void;
  onNewProject: () => void;
  onToggleTheme: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  projects,
  notes,
  reminders,
  diagrams,
  memories,
  theme,
  onClose,
  onNavigate,
  onOpenProject,
  onOpenDiagram,
  onOpenPersonalModule,
  onNewProject,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      {
        id: 'act-new-project',
        group: 'Hızlı Eylemler',
        title: 'Yeni Fikir / Proje Oluştur',
        subtitle: 'Plan A ve Plan B ile yeni bir proje döngüsü başlat',
        shortcut: 'N',
        icon: Plus,
        onSelect: () => {
          onClose();
          onNewProject();
        },
      },
      {
        id: 'act-canvas',
        group: 'Hızlı Eylemler',
        title: 'Diyagram Kanvasını Aç',
        subtitle: 'Çizim, Plan B şablonu ve yapay zeka diyagramları',
        shortcut: 'C',
        icon: PenTool,
        onSelect: () => {
          onClose();
          onNavigate('canvas');
        },
      },
      {
        id: 'act-timeline',
        group: 'Hızlı Eylemler',
        title: 'Zaman Çizelgesini Aç',
        subtitle: 'Aşamaları sürükleyerek yeniden takvimleyin',
        shortcut: 'T',
        icon: CalendarRange,
        onSelect: () => {
          onClose();
          onNavigate('timeline');
        },
      },
      {
        id: 'act-call',
        group: 'Hızlı Eylemler',
        title: 'Canlı Toplantı Odasını Aç',
        subtitle: 'Ekran paylaşımı, canlı çizim ve dijital asistan ile görüşme',
        shortcut: 'M',
        icon: Video,
        onSelect: () => {
          onClose();
          onNavigate('call');
        },
      },
      {
        id: 'act-assistant',
        group: 'Hızlı Eylemler',
        title: 'Dijital Asistanım · Ortak Proje Hafızası',
        subtitle: 'Paylaşılan projelerin ortak hafızasında soru sor veya dosya ekle',
        shortcut: 'A',
        icon: Bot,
        onSelect: () => {
          onClose();
          onNavigate('assistant');
        },
      },
      ...(onOpenPersonalModule
        ? [
            {
              id: 'act-personal-assistant',
              group: 'Hızlı Eylemler',
              title: 'Kişisel Dijital Asistanım & Web / Derin Araştırma',
              subtitle: 'Sana özel katmanlı hafıza, web arama ve araştırma raporları',
              shortcut: 'P',
              isPersonal: true,
              icon: Lock,
              onSelect: () => {
                onClose();
                onOpenPersonalModule();
              },
            },
          ]
        : []),
      {
        id: 'act-settings-usage',
        group: 'Hızlı Eylemler',
        title: 'Ayarlar · Kullanım & Maliyetler',
        subtitle: 'Erkan ve Yiğit yapay zeka kullanım ve maliyet özeti',
        icon: BarChart3,
        onSelect: () => {
          onClose();
          onNavigate('settings');
        },
      },
      {
        id: 'act-theme',
        group: 'Hızlı Eylemler',
        title: theme === 'light' ? 'Koyu Temaya Geç' : 'Açık Temaya Geç',
        subtitle: 'Çalışma alanı görünümünü değiştir',
        shortcut: 'D',
        icon: theme === 'light' ? Moon : Sun,
        onSelect: () => {
          onClose();
          onToggleTheme();
        },
      },
    ];

    // Cross-project open & blocked tasks prioritized first for instant keyboard tracking
    for (const p of projects) {
      for (const st of p.stages) {
        if (st.status === 'blocked' || st.status === 'in_progress') {
          items.push({
            id: `urgent-stage-${p.id}-${st.id}`,
            group: st.status === 'blocked' ? 'Takılan Görevler' : 'Aktif Görevler',
            title: st.title,
            subtitle: `${p.title} · ${st.status === 'blocked' ? 'Takıldı' : 'Sürüyor'} · Bitiş: ${st.endDate}`,
            icon: st.status === 'blocked' ? AlertTriangle : CalendarRange,
            onSelect: () => {
              onClose();
              onOpenProject(p.id);
            },
          });
        }
      }
    }

    for (const p of projects) {
      items.push({
        id: `proj-${p.id}`,
        group: 'Projeler',
        title: p.title,
        subtitle: p.goal || p.summary || 'Proje detayı',
        isPersonal: p.visibility === 'personal',
        icon: FolderKanban,
        onSelect: () => {
          onClose();
          onOpenProject(p.id);
        },
      });
      for (const st of p.stages) {
        if (st.status === 'blocked' || st.status === 'in_progress') continue;
        items.push({
          id: `stage-${p.id}-${st.id}`,
          group: 'Aşamalar',
          title: st.title,
          subtitle: `${p.title} · ${st.startDate} – ${st.endDate}`,
          icon: CalendarRange,
          onSelect: () => {
            onClose();
            onOpenProject(p.id);
          },
        });
      }
    }

    for (const d of diagrams) {
      items.push({
        id: `diag-${d.id}`,
        group: 'Diyagramlar',
        title: d.title,
        subtitle: d.description || `${d.elements.length} öğe`,
        isPersonal: d.visibility === 'personal',
        icon: PenTool,
        onSelect: () => {
          onClose();
          onOpenDiagram(d.id);
        },
      });
    }

    for (const n of notes) {
      items.push({
        id: `note-${n.id}`,
        group: 'Notlar',
        title: n.title,
        subtitle: n.content.slice(0, 80) || 'Not detayı',
        isPersonal: n.visibility === 'personal' || n.scope === 'personal',
        icon: NotebookPen,
        onSelect: () => {
          onClose();
          onNavigate('notes');
        },
      });
    }

    for (const r of reminders) {
      items.push({
        id: `rem-${r.id}`,
        group: 'Hatırlatıcılar',
        title: r.title,
        subtitle: `Son tarih: ${r.dueDate}${r.completed ? ' · Tamamlandı' : ''}`,
        isPersonal: r.visibility === 'personal',
        icon: NotebookPen,
        onSelect: () => {
          onClose();
          onNavigate('notes');
        },
      });
    }

    for (const m of memories) {
      items.push({
        id: `mem-${m.id}`,
        group: 'Hafıza',
        title: m.title,
        subtitle: m.content.slice(0, 80),
        icon: Sparkles,
        onSelect: () => {
          onClose();
          onNavigate('assistant');
        },
      });
    }

    return items;
  }, [projects, notes, reminders, diagrams, memories, theme, onClose, onNavigate, onOpenProject, onOpenDiagram, onOpenPersonalModule, onNewProject, onToggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    if (!q) return allItems.slice(0, 18);
    return allItems
      .filter(
        (item) =>
          item.title.toLocaleLowerCase('tr').includes(q) ||
          item.subtitle.toLocaleLowerCase('tr').includes(q) ||
          item.group.toLocaleLowerCase('tr').includes(q)
      )
      .slice(0, 24);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-[#161a2b]/55 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Hızlı arama ve komut paleti"
    >
      <div
        className="pro-card w-full max-w-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--line)]">
          <Search className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Proje, aşama, not, diyagram veya hafıza ara..."
            className="flex-1 bg-transparent border-0 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Arama paletini kapat"
            className="pro-icon-btn w-8 h-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--muted)]">
              “{query}” için eşleşen kayıt bulunamadı.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`w-full flex items-center gap-3 rounded-[11px] px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-[var(--surface-2)] text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]/60'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isSelected ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold truncate">{item.title}</span>
                      {item.isPersonal && (
                        <Lock className="h-3 w-3 text-[var(--accent)] shrink-0" aria-label="Kişisel" />
                      )}
                    </div>
                    <div className="text-[11.5px] text-[var(--muted)] truncate">
                      {item.group} · {item.subtitle}
                    </div>
                  </div>
                  {item.shortcut && (
                    <kbd className="rounded-[6px] border border-[var(--line)] bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--muted)] shrink-0">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--line)] px-4 py-2 text-[11px] text-[var(--muted)] bg-[var(--surface-2)]/50">
          <span>↑↓ gezin · Enter aç · Esc kapat</span>
          <span className="font-mono">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
