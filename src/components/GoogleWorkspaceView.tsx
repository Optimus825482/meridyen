import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  ExternalLink,
  Inbox,
  LogOut,
  Mail,
  MailOpen,
  NotebookPen,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Star,
  StickyNote,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  GoogleWorkspaceAuthError,
  connectGoogleWorkspace,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  disconnectGoogleWorkspace,
  getGoogleWorkspaceAccessToken,
  getGoogleWorkspaceEmail,
  initGoogleWorkspaceAuth,
  listGmailMessages,
  listGoogleCalendarEvents,
  listGoogleCalendars,
  modifyGmailMessageLabels,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageSummary,
  type GoogleCalendarEvent,
  type GoogleCalendarListItem,
} from '../lib/googleWorkspace';
import {
  buildGmailRawMessage,
  extractSenderEmail,
  extractSenderName,
  formatEventTimeRange,
  formatShortTurkishDate,
  parseGmailMessage,
} from '../utils/googleWorkspaceHelpers';
import type { AssigneeKey, DevKey, NoteRecord } from '../types';

interface GoogleWorkspaceViewProps {
  currentDevSlot: DevKey;
  notes: NoteRecord[];
  onSaveNote: (payload: {
    projectId: number | null;
    stageId: null;
    authorDev: DevKey;
    scope: 'personal' | 'project' | 'shared';
    title: string;
    content: string;
    pinned?: boolean;
  }) => Promise<void> | void;
  onAddReminder: (payload: {
    projectId: number | null;
    stageId: null;
    assignee: AssigneeKey;
    visibility: 'shared' | 'personal';
    title: string;
    dueDate: string;
    completed?: boolean;
  }) => Promise<void> | void;
  onOpenCallRoom: () => void;
  onToast: (message: string) => void;
}

type GoogleTab = 'gmail' | 'calendar' | 'keep';

interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

function GoogleMarkIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function GoogleWorkspaceView({
  currentDevSlot,
  notes,
  onSaveNote,
  onAddReminder,
  onOpenCallRoom,
  onToast,
}: GoogleWorkspaceViewProps) {
  const [activeTab, setActiveTab] = useState<GoogleTab>('gmail');
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [connectedEmail, setConnectedEmail] = useState<string | null>(() => getGoogleWorkspaceEmail());
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getGoogleWorkspaceAccessToken()));
  const [isConnecting, setIsConnecting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Gmail state
  const [gmailLabel, setGmailLabel] = useState<'INBOX' | 'SENT' | 'STARRED'>('INBOX');
  const [gmailQuery, setGmailQuery] = useState('');
  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailError, setGmailError] = useState('');
  const [selectedMailId, setSelectedMailId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeThreadId, setComposeThreadId] = useState<string | undefined>(undefined);

  // Calendar state
  const [calendars, setCalendars] = useState<GoogleCalendarListItem[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState('primary');
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState('');
  const [newEventOpen, setNewEventOpen] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventStartTime, setEventStartTime] = useState('10:00');
  const [eventEndTime, setEventEndTime] = useState('11:00');
  const [eventLocation, setEventLocation] = useState('');
  const [eventDescription, setEventDescription] = useState('');

  // Quick Nexus Note state for the Keep tab
  const [quickNoteTitle, setQuickNoteTitle] = useState('');
  const [quickNoteBody, setQuickNoteBody] = useState('');
  const [quickNoteScope, setQuickNoteScope] = useState<'personal' | 'shared'>('personal');
  const [quickNoteSaving, setQuickNoteSaving] = useState(false);

  useEffect(() => {
    const unsub = initGoogleWorkspaceAuth(
      (user) => {
        setHasToken(true);
        setConnectedEmail(user.email ?? null);
        setIsCheckingAuth(false);
      },
      () => {
        setHasToken(Boolean(getGoogleWorkspaceAccessToken()));
        if (!getGoogleWorkspaceAccessToken()) {
          setConnectedEmail(null);
        }
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  const handleAuthLoss = useCallback((err: unknown) => {
    if (err instanceof GoogleWorkspaceAuthError) {
      setHasToken(false);
      setConnectedEmail(null);
      setAuthError(err.message);
      return true;
    }
    return false;
  }, []);

  const fetchGmail = useCallback(
    async (labelOverride?: 'INBOX' | 'SENT' | 'STARRED', queryOverride?: string) => {
      if (!getGoogleWorkspaceAccessToken()) return;
      setGmailLoading(true);
      setGmailError('');
      try {
        const raw = await listGmailMessages({
          labelId: labelOverride ?? gmailLabel,
          query: queryOverride ?? gmailQuery,
          maxResults: 20,
        });
        const parsed = raw.map(parseGmailMessage);
        setGmailMessages(parsed);
        setSelectedMailId((prev) =>
          prev && parsed.some((m) => m.id === prev) ? prev : parsed[0]?.id ?? null
        );
      } catch (err) {
        if (!handleAuthLoss(err)) {
          setGmailError(err instanceof Error ? err.message : 'E-postalar yüklenemedi.');
        }
      } finally {
        setGmailLoading(false);
      }
    },
    [gmailLabel, gmailQuery, handleAuthLoss]
  );

  const fetchCalendarData = useCallback(
    async (calendarIdOverride?: string) => {
      if (!getGoogleWorkspaceAccessToken()) return;
      setCalendarLoading(true);
      setCalendarError('');
      try {
        const targetCal = calendarIdOverride ?? selectedCalendarId;
        const [calList, evList] = await Promise.all([
          listGoogleCalendars().catch(() => [] as GoogleCalendarListItem[]),
          listGoogleCalendarEvents({ calendarId: targetCal, maxResults: 40 }),
        ]);
        if (calList.length > 0) setCalendars(calList);
        setEvents(evList.filter((e) => e.status !== 'cancelled'));
      } catch (err) {
        if (!handleAuthLoss(err)) {
          setCalendarError(err instanceof Error ? err.message : 'Takvim etkinlikleri yüklenemedi.');
        }
      } finally {
        setCalendarLoading(false);
      }
    },
    [selectedCalendarId, handleAuthLoss]
  );

  useEffect(() => {
    if (!hasToken) return;
    if (activeTab === 'gmail') {
      void fetchGmail();
    } else if (activeTab === 'calendar') {
      void fetchCalendarData();
    }
  }, [hasToken, activeTab, fetchGmail, fetchCalendarData]);

  const handleConnect = useCallback(async () => {
    setIsConnecting(true);
    setAuthError('');
    try {
      const session = await connectGoogleWorkspace();
      setHasToken(true);
      setConnectedEmail(session.user.email ?? null);
      onToast('Google Workspace bağlantısı kuruldu.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google hesabı bağlanamadı.');
    } finally {
      setIsConnecting(false);
    }
  }, [onToast]);

  const handleDisconnect = useCallback(async () => {
    await disconnectGoogleWorkspace();
    setHasToken(false);
    setConnectedEmail(null);
    setGmailMessages([]);
    setSelectedMailId(null);
    setEvents([]);
    setCalendars([]);
    onToast('Google bağlantısı kesildi.');
  }, [onToast]);

  const runConfirmedAction = useCallback(async () => {
    if (!confirmRequest || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } catch (err) {
      if (!handleAuthLoss(err)) {
        onToast(err instanceof Error ? err.message : 'İşlem tamamlanamadı.');
      }
      setConfirmRequest(null);
    } finally {
      setConfirmBusy(false);
    }
  }, [confirmRequest, confirmBusy, handleAuthLoss, onToast]);

  const selectedMail = useMemo(
    () => gmailMessages.find((m) => m.id === selectedMailId) ?? null,
    [gmailMessages, selectedMailId]
  );

  const handleRequestSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const to = composeTo.trim();
    const subject = composeSubject.trim();
    const body = composeBody.trim();
    if (!to || !body) {
      onToast('Lütfen alıcı e-posta ve mesaj içeriğini girin.');
      return;
    }
    setConfirmRequest({
      title: 'E-posta gönderilsin mi?',
      description: `"${to}" adresine "${subject || '(Konu yok)'}" başlıklı e-posta hesabınız üzerinden gönderilecektir.`,
      confirmLabel: 'Gönder',
      onConfirm: async () => {
        const raw = buildGmailRawMessage({ to, subject, body });
        await sendGmailMessage(raw, composeThreadId);
        setComposeOpen(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setComposeThreadId(undefined);
        onToast('E-posta gönderildi.');
        if (gmailLabel === 'SENT') void fetchGmail('SENT');
      },
    });
  };

  const handleRequestTrashEmail = (mail: GmailMessageSummary) => {
    setConfirmRequest({
      title: 'E-posta çöp kutusuna taşınsın mı?',
      description: `"${mail.subject}" başlıklı ileti (${extractSenderName(mail.from)}) Gmail çöp kutusuna taşınacaktır.`,
      confirmLabel: 'Çöp Kutusuna Taşı',
      danger: true,
      onConfirm: async () => {
        await trashGmailMessage(mail.id);
        setGmailMessages((prev) => prev.filter((m) => m.id !== mail.id));
        setSelectedMailId((prev) => (prev === mail.id ? null : prev));
        onToast('E-posta çöp kutusuna taşındı.');
      },
    });
  };

  const handleToggleMailRead = async (mail: GmailMessageSummary) => {
    try {
      if (mail.unread) {
        await modifyGmailMessageLabels(mail.id, [], ['UNREAD']);
      } else {
        await modifyGmailMessageLabels(mail.id, ['UNREAD'], []);
      }
      setGmailMessages((prev) =>
        prev.map((m) => (m.id === mail.id ? { ...m, unread: !mail.unread } : m))
      );
    } catch (err) {
      if (!handleAuthLoss(err)) {
        onToast('Okundu durumu güncellenemedi.');
      }
    }
  };

  const handleToggleMailStar = async (mail: GmailMessageSummary) => {
    try {
      if (mail.starred) {
        await modifyGmailMessageLabels(mail.id, [], ['STARRED']);
      } else {
        await modifyGmailMessageLabels(mail.id, ['STARRED'], []);
      }
      setGmailMessages((prev) =>
        prev.map((m) => (m.id === mail.id ? { ...m, starred: !mail.starred } : m))
      );
    } catch (err) {
      if (!handleAuthLoss(err)) {
        onToast('Yıldız durumu güncellenemedi.');
      }
    }
  };

  const handleRequestCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const title = eventTitle.trim();
    if (!title || !eventDate) {
      onToast('Etkinlik başlığı ve tarihi gerekli.');
      return;
    }
    const startIso = new Date(`${eventDate}T${eventStartTime}:00`).toISOString();
    const endIso = new Date(`${eventDate}T${eventEndTime}:00`).toISOString();
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      onToast('Bitiş saati başlangıç saatinden sonra olmalıdır.');
      return;
    }

    setConfirmRequest({
      title: 'Takvim etkinliği oluşturulsun mu?',
      description: `"${title}" etkinliği ${eventDate} günü ${eventStartTime}–${eventEndTime} saatleri arasında Google Takvim hesabınıza eklenecektir.`,
      confirmLabel: 'Etkinlik Ekle',
      onConfirm: async () => {
        await createGoogleCalendarEvent(selectedCalendarId, {
          summary: title,
          description: eventDescription.trim() || undefined,
          location: eventLocation.trim() || undefined,
          startDateTime: startIso,
          endDateTime: endIso,
        });
        setNewEventOpen(false);
        setEventTitle('');
        setEventLocation('');
        setEventDescription('');
        onToast('Etkinlik Google Takvim’e eklendi.');
        void fetchCalendarData(selectedCalendarId);
      },
    });
  };

  const handleRequestDeleteEvent = (ev: GoogleCalendarEvent) => {
    setConfirmRequest({
      title: 'Etkinlik silinsin mi?',
      description: `"${ev.summary || 'Başlıksız etkinlik'}" Google Takvim hesabınızdan kalıcı olarak silinecektir.`,
      confirmLabel: 'Sil',
      danger: true,
      onConfirm: async () => {
        await deleteGoogleCalendarEvent(selectedCalendarId, ev.id);
        setEvents((prev) => prev.filter((item) => item.id !== ev.id));
        onToast('Etkinlik silindi.');
      },
    });
  };

  const groupedEvents = useMemo(() => {
    const map = new Map<string, GoogleCalendarEvent[]>();
    for (const ev of events) {
      const rawKey = ev.start?.dateTime || ev.start?.date || '';
      const dayKey = rawKey ? rawKey.slice(0, 10) : 'Tarihsiz';
      const list = map.get(dayKey) ?? [];
      list.push(ev);
      map.set(dayKey, list);
    }
    return Array.from(map.entries());
  }, [events]);

  const quickNotesList = useMemo(
    () =>
      notes
        .filter((n) => (quickNoteScope === 'personal' ? n.scope === 'personal' && n.authorDev === currentDevSlot : n.scope === 'shared'))
        .slice(0, 12),
    [notes, quickNoteScope, currentDevSlot]
  );

  const handleAddQuickNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickNoteTitle.trim();
    const content = quickNoteBody.trim();
    if (!title && !content) return;
    setQuickNoteSaving(true);
    try {
      await onSaveNote({
        projectId: null,
        stageId: null,
        authorDev: currentDevSlot,
        scope: quickNoteScope,
        title: title || content.slice(0, 48),
        content: content || title,
      });
      setQuickNoteTitle('');
      setQuickNoteBody('');
      onToast(quickNoteScope === 'personal' ? 'Kişisel notlara kaydedildi.' : 'Ortak notlara kaydedildi.');
    } finally {
      setQuickNoteSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* HEADER BAR */}
      <section className="rounded-[15px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-[11px] bg-[var(--bg)] border border-[var(--line)] flex items-center justify-center shrink-0">
            <GoogleMarkIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-head font-bold text-[17px] text-[var(--ink)] tracking-tight leading-tight">
              Google Workspace
            </h1>
            <p className="text-[12px] text-[var(--muted)] truncate">
              {connectedEmail
                ? `Bağlı hesap: ${connectedEmail}`
                : 'Gmail, Google Takvim ve Google Keep bağlantısını Nexus içinden yönetin'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div className="inline-flex rounded-[10px] border border-[var(--line)] bg-[var(--bg)] p-0.5">
            {(
              [
                { id: 'gmail', label: 'Gmail', icon: Mail },
                { id: 'calendar', label: 'Takvim', icon: Calendar },
                { id: 'keep', label: 'Keep', icon: StickyNote },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-pressed={activeTab === id}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-semibold transition-colors ${
                  activeTab === id
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {hasToken && (
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:border-rose-400 hover:text-rose-600 text-[var(--muted)] text-xs font-semibold transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bağlantıyı Kes</span>
            </button>
          )}
        </div>
      </section>

      {/* GOOGLE KEEP TAB (Available whether connected or not, honestly explains enterprise restriction) */}
      {activeTab === 'keep' ? (
        <section className="space-y-4">
          <div className="rounded-[15px] border border-amber-500/35 bg-amber-500/10 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4.5 w-4.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-[13px] font-semibold text-[var(--ink)]">
                  Google Keep API yalnızca kurumsal hesaplarda desteklenir
                </p>
                <p className="text-[12px] text-[var(--ink-2)] leading-relaxed">
                  Google, Keep API erişimini sadece yönetici onaylı kurumsal Google Workspace hesaplarına açar; bireysel <strong>@gmail.com</strong> hesaplarıyla uygulama içinden doğrudan Keep senkronizasyonu yapılamaz. Keep notlarınıza aşağıdan tek tıkla ulaşabilir veya Nexus’un kendi Hızlı Notlarını kullanabilirsiniz.
                </p>
              </div>
            </div>
            <a
              href="https://keep.google.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Google Keep’i Aç</span>
            </a>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form
              onSubmit={(e) => void handleAddQuickNote(e)}
              className="rounded-[15px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-head font-semibold text-sm text-[var(--ink)]">Hızlı Not Bırak</h2>
                <select
                  aria-label="Not kapsamı"
                  value={quickNoteScope}
                  onChange={(e) => setQuickNoteScope(e.target.value as 'personal' | 'shared')}
                  className="h-7 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 text-[11px] font-semibold text-[var(--ink)]"
                >
                  <option value="personal">Kişisel</option>
                  <option value="shared">Ortak</option>
                </select>
              </div>
              <input
                type="text"
                value={quickNoteTitle}
                onChange={(e) => setQuickNoteTitle(e.target.value)}
                placeholder="Başlık"
                className="w-full h-9 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
              <textarea
                rows={4}
                value={quickNoteBody}
                onChange={(e) => setQuickNoteBody(e.target.value)}
                placeholder="Hızlı not veya Keep’ten kopyaladığınız metin..."
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg)] p-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)] resize-none"
              />
              <button
                type="submit"
                disabled={quickNoteSaving || (!quickNoteTitle.trim() && !quickNoteBody.trim())}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-[10px] bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold transition-opacity disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{quickNoteSaving ? 'Kaydediliyor...' : 'Nexus Notlarına Ekle'}</span>
              </button>
            </form>

            <div className="lg:col-span-2 rounded-[15px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-head font-semibold text-sm text-[var(--ink)]">
                  {quickNoteScope === 'personal' ? 'Kişisel Hızlı Notlarım' : 'Ortak Ekip Notları'}
                </h2>
                <span className="text-[11px] text-[var(--muted)]">{quickNotesList.length} kayıt</span>
              </div>
              {quickNotesList.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-[var(--line)] p-8 text-center text-xs text-[var(--muted)]">
                  Henüz bu alanda hızlı not bulunmuyor. Soldaki formdan ekleyebilirsiniz.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {quickNotesList.map((note) => (
                    <article
                      key={note.id}
                      className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-3 space-y-1.5"
                    >
                      <h3 className="text-xs font-semibold text-[var(--ink)] truncate">{note.title}</h3>
                      <p className="text-[11.5px] text-[var(--ink-2)] line-clamp-3 whitespace-pre-line">
                        {note.content}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : isCheckingAuth ? (
        <div className="rounded-[15px] border border-[var(--line)] bg-[var(--surface)] p-10 text-center text-xs text-[var(--muted)]">
          Google Workspace bağlantısı kontrol ediliyor...
        </div>
      ) : !hasToken ? (
        /* OFFICIAL-STYLE SIGNED-OUT CONNECT SCREEN */
        <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-8 sm:p-10 flex flex-col items-center text-center">
          <div className="h-14 w-14 rounded-[16px] bg-[var(--bg)] border border-[var(--line)] flex items-center justify-center mb-4">
            <GoogleMarkIcon className="h-7 w-7" />
          </div>
          <h2 className="font-head font-bold text-xl text-[var(--ink)] tracking-tight">
            Google Hesabınızı Bağlayın
          </h2>
          <p className="mt-2 max-w-md text-[13px] text-[var(--muted)] leading-relaxed">
            Nexus oturumunuzdan çıkmadan <strong>Gmail</strong> e-postalarınızı okuyup yanıtlayabilir ve <strong>Google Takvim</strong> etkinliklerinizi yönetebilirsiniz. Erişim belirteci yalnızca bu oturum süresince bellekte tutulur.
          </p>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-md text-left">
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-3 flex items-start gap-2.5">
              <Mail className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[var(--ink)]">Gmail</div>
                <div className="text-[11px] text-[var(--muted)]">Okuma, arama, yanıt, onaylı gönderme ve notlara aktarma</div>
              </div>
            </div>
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-3 flex items-start gap-2.5">
              <Calendar className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[var(--ink)]">Google Takvim</div>
                <div className="text-[11px] text-[var(--muted)]">Yaklaşan etkinlikler, onaylı ekleme/silme ve hatırlatıcıya aktarma</div>
              </div>
            </div>
          </div>

          {authError && (
            <div className="mt-4 max-w-md w-full rounded-[10px] border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={isConnecting}
            className="mt-6 inline-flex items-center gap-3 h-11 px-5 rounded-[8px] border border-[#747775] bg-white hover:bg-[#f8f9fa] text-[#1f1f1f] text-[14px] font-medium shadow-sm transition-colors disabled:opacity-60"
          >
            <GoogleMarkIcon className="h-4.5 w-4.5" />
            <span>{isConnecting ? 'Bağlanılıyor...' : 'Sign in with Google'}</span>
          </button>
        </section>
      ) : activeTab === 'gmail' ? (
        /* GMAIL TAB */
        <section className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] overflow-hidden">
          <div className="border-b border-[var(--line)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'INBOX', label: 'Gelen Kutusu', icon: Inbox },
                  { id: 'STARRED', label: 'Yıldızlı', icon: Star },
                  { id: 'SENT', label: 'Gönderilen', icon: Send },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setGmailLabel(id);
                    void fetchGmail(id, gmailQuery);
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                    gmailLabel === id
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-1 sm:flex-none min-w-[220px]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void fetchGmail(gmailLabel, gmailQuery);
                }}
                className="relative flex-1"
              >
                <Search className="h-3.5 w-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={gmailQuery}
                  onChange={(e) => setGmailQuery(e.target.value)}
                  placeholder="E-posta ara..."
                  className="w-full h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] pl-8 pr-2.5 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </form>
              <button
                type="button"
                onClick={() => void fetchGmail(gmailLabel, gmailQuery)}
                aria-label="Yenile"
                className="h-8 w-8 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${gmailLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setComposeTo('');
                  setComposeSubject('');
                  setComposeBody('');
                  setComposeThreadId(undefined);
                  setComposeOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yeni E-posta</span>
              </button>
            </div>
          </div>

          {gmailError && (
            <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{gmailError}</span>
              <button type="button" onClick={() => void fetchGmail()} className="underline font-semibold">
                Tekrar Dene
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[460px]">
            {/* MESSAGE LIST */}
            <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[var(--line)] overflow-y-auto max-h-[540px] divide-y divide-[var(--line)]">
              {gmailLoading && gmailMessages.length === 0 ? (
                <div className="p-6 space-y-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="h-14 rounded-lg bg-[var(--surface-2)] animate-pulse" />
                  ))}
                </div>
              ) : gmailMessages.length === 0 ? (
                <div className="p-10 text-center text-xs text-[var(--muted)]">
                  Bu görünümde e-posta bulunamadı.
                </div>
              ) : (
                gmailMessages.map((mail) => {
                  const selected = mail.id === selectedMailId;
                  return (
                    <button
                      key={mail.id}
                      type="button"
                      onClick={() => setSelectedMailId(mail.id)}
                      className={`w-full text-left px-3.5 py-3 transition-colors space-y-1 ${
                        selected ? 'bg-[var(--surface-2)]' : 'hover:bg-[var(--bg)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs truncate ${
                            mail.unread ? 'font-bold text-[var(--ink)]' : 'font-medium text-[var(--ink-2)]'
                          }`}
                        >
                          {extractSenderName(gmailLabel === 'SENT' ? mail.to || mail.from : mail.from)}
                        </span>
                        <span className="text-[10.5px] text-[var(--muted)] shrink-0 tabular-nums">
                          {formatShortTurkishDate(mail.date)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {mail.unread && <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] shrink-0" />}
                        <span
                          className={`text-xs truncate ${
                            mail.unread ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-2)]'
                          }`}
                        >
                          {mail.subject}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--muted)] line-clamp-1">{mail.snippet}</p>
                    </button>
                  );
                })
              )}
            </div>

            {/* MESSAGE READER / COMPOSER */}
            <div className="lg:col-span-7 p-4 sm:p-5 flex flex-col">
              {composeOpen ? (
                <form onSubmit={handleRequestSendEmail} className="space-y-3 flex-1 flex flex-col">
                  <div className="flex items-center justify-between">
                    <h3 className="font-head font-semibold text-sm text-[var(--ink)]">
                      {composeThreadId ? 'E-postayı Yanıtla' : 'Yeni E-posta'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setComposeOpen(false)}
                      aria-label="Kapat"
                      className="h-7 w-7 rounded-lg hover:bg-[var(--surface-2)] flex items-center justify-center text-[var(--muted)]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <input
                    type="email"
                    required
                    value={composeTo}
                    onChange={(e) => setComposeTo(e.target.value)}
                    placeholder="Alıcı e-posta"
                    className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder="Konu"
                    className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <textarea
                    required
                    rows={8}
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    placeholder="Mesajınızı yazın..."
                    className="flex-1 min-h-[180px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] p-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)] resize-y"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setComposeOpen(false)}
                      className="h-9 px-3 rounded-[10px] border border-[var(--line)] text-xs font-semibold text-[var(--ink-2)]"
                    >
                      İptal
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-[var(--accent)] text-white text-xs font-semibold"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Gönder</span>
                    </button>
                  </div>
                </form>
              ) : selectedMail ? (
                <div className="space-y-4">
                  <div className="space-y-1.5 border-b border-[var(--line)] pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-head font-bold text-base text-[var(--ink)] leading-snug">
                        {selectedMail.subject}
                      </h3>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleMailStar(selectedMail)}
                          aria-label={selectedMail.starred ? 'Yıldızı kaldır' : 'Yıldızla'}
                          className={`h-8 w-8 rounded-lg hover:bg-[var(--surface-2)] flex items-center justify-center ${
                            selectedMail.starred ? 'text-amber-500' : 'text-[var(--muted)]'
                          }`}
                        >
                          <Star className={`h-4 w-4 ${selectedMail.starred ? 'fill-amber-400' : ''}`} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleMailRead(selectedMail)}
                          title={selectedMail.unread ? 'Okundu olarak işaretle' : 'Okunmadı yap'}
                          aria-label={selectedMail.unread ? 'Okundu olarak işaretle' : 'Okunmadı yap'}
                          className="h-8 w-8 rounded-lg hover:bg-[var(--surface-2)] flex items-center justify-center text-[var(--muted)]"
                        >
                          {selectedMail.unread ? <MailOpen className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRequestTrashEmail(selectedMail)}
                          title="Çöp kutusuna taşı"
                          aria-label="Çöp kutusuna taşı"
                          className="h-8 w-8 rounded-lg hover:bg-rose-500/10 text-[var(--muted)] hover:text-rose-600 flex items-center justify-center"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11.5px] text-[var(--muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-[var(--ink-2)]">{selectedMail.from}</span>
                      <span>·</span>
                      <span>{selectedMail.date}</span>
                    </div>
                  </div>

                  <div className="text-[13px] text-[var(--ink-2)] whitespace-pre-wrap leading-relaxed max-h-[340px] overflow-y-auto pr-1">
                    {selectedMail.bodyText}
                  </div>

                  <div className="pt-2 border-t border-[var(--line)] flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setComposeTo(extractSenderEmail(selectedMail.from));
                        setComposeSubject(
                          selectedMail.subject.startsWith('Re:')
                            ? selectedMail.subject
                            : `Re: ${selectedMail.subject}`
                        );
                        setComposeBody('');
                        setComposeThreadId(selectedMail.threadId);
                        setComposeOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                    >
                      <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Yanıtla</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onSaveNote({
                          projectId: null,
                          stageId: null,
                          authorDev: currentDevSlot,
                          scope: 'shared',
                          title: `E-posta: ${selectedMail.subject}`,
                          content: `Gönderen: ${selectedMail.from}\nTarih: ${selectedMail.date}\n\n${selectedMail.bodyText.slice(0, 3000)}`,
                        });
                        onToast('E-posta ortak notlara kaydedildi.');
                      }}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--line)] hover:bg-[var(--surface-2)] text-xs font-semibold text-[var(--ink-2)]"
                    >
                      <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ortak Nota Kaydet</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-[var(--muted)]">
                  Okumak için soldan bir e-posta seçin.
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        /* GOOGLE CALENDAR TAB */
        <section className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] overflow-hidden">
          <div className="border-b border-[var(--line)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <select
                aria-label="Google Takvim seçimi"
                value={selectedCalendarId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedCalendarId(id);
                  void fetchCalendarData(id);
                }}
                className="h-8 max-w-[240px] rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)]"
              >
                {calendars.length === 0 ? (
                  <option value="primary">Birincil Takvim</option>
                ) : (
                  calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.summary}{c.primary ? ' (Birincil)' : ''}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={() => void fetchCalendarData(selectedCalendarId)}
                aria-label="Takvimi yenile"
                className="h-8 w-8 rounded-lg border border-[var(--line)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${calendarLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setNewEventOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--accent)] hover:opacity-90 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{newEventOpen ? 'Formu Kapat' : 'Yeni Etkinlik'}</span>
            </button>
          </div>

          {newEventOpen && (
            <form
              onSubmit={handleRequestCreateEvent}
              className="border-b border-[var(--line)] bg-[var(--bg)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
            >
              <input
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                placeholder="Etkinlik başlığı"
                className="sm:col-span-2 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)]"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="time"
                  required
                  value={eventStartTime}
                  onChange={(e) => setEventStartTime(e.target.value)}
                  className="flex-1 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)]"
                />
                <span className="text-xs text-[var(--muted)]">–</span>
                <input
                  type="time"
                  required
                  value={eventEndTime}
                  onChange={(e) => setEventEndTime(e.target.value)}
                  className="flex-1 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs text-[var(--ink)]"
                />
              </div>
              <input
                type="text"
                value={eventLocation}
                onChange={(e) => setEventLocation(e.target.value)}
                placeholder="Konum veya bağlantı (isteğe bağlı)"
                className="sm:col-span-2 h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)]"
              />
              <input
                type="text"
                value={eventDescription}
                onChange={(e) => setEventDescription(e.target.value)}
                placeholder="Kısa açıklama (isteğe bağlı)"
                className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)]"
              />
              <button
                type="submit"
                className="h-9 rounded-[10px] bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
              >
                Takvime Ekle
              </button>
            </form>
          )}

          {calendarError && (
            <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{calendarError}</span>
              <button type="button" onClick={() => void fetchCalendarData()} className="underline font-semibold">
                Tekrar Dene
              </button>
            </div>
          )}

          <div className="p-4 space-y-5 max-h-[540px] overflow-y-auto">
            {calendarLoading && events.length === 0 ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-[var(--surface-2)] animate-pulse" />
                ))}
              </div>
            ) : groupedEvents.length === 0 ? (
              <div className="p-10 text-center text-xs text-[var(--muted)]">
                Yaklaşan etkinlik bulunamadı.
              </div>
            ) : (
              groupedEvents.map(([dayKey, dayEvents]) => {
                const parsedDay = dayKey !== 'Tarihsiz' ? new Date(`${dayKey}T12:00:00`) : null;
                const dayLabel =
                  parsedDay && !Number.isNaN(parsedDay.getTime())
                    ? parsedDay.toLocaleDateString('tr-TR', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })
                    : dayKey;
                return (
                  <div key={dayKey} className="space-y-2">
                    <h3 className="text-[11px] font-mono uppercase tracking-wider text-[var(--muted)]">
                      {dayLabel}
                    </h3>
                    <div className="space-y-2">
                      {dayEvents.map((ev) => (
                        <article
                          key={ev.id}
                          className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)] p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[11px] font-mono font-semibold text-[var(--accent)] tabular-nums">
                                {formatEventTimeRange(ev)}
                              </span>
                              <h4 className="text-xs font-semibold text-[var(--ink)] truncate">
                                {ev.summary || '(Başlıksız etkinlik)'}
                              </h4>
                            </div>
                            {(ev.location || ev.description) && (
                              <p className="text-[11.5px] text-[var(--muted)] line-clamp-1">
                                {ev.location || ev.description}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            {ev.hangoutLink ? (
                              <a
                                href={ev.hangoutLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold"
                              >
                                <Video className="h-3 w-3" aria-hidden="true" />
                                <span>Meet</span>
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={onOpenCallRoom}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-[var(--line)] hover:bg-[var(--surface)] text-[11px] font-semibold text-[var(--ink-2)]"
                              >
                                <Video className="h-3 w-3" aria-hidden="true" />
                                <span>Oda</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const due = (ev.start?.dateTime || ev.start?.date || new Date().toISOString()).slice(0, 10);
                                void onAddReminder({
                                  projectId: null,
                                  stageId: null,
                                  assignee: currentDevSlot,
                                  visibility: 'personal',
                                  title: ev.summary || 'Takvim etkinliği',
                                  dueDate: due,
                                  completed: false,
                                });
                                onToast('Etkinlik kişisel hatırlatıcılarınıza eklendi.');
                              }}
                              title="Hatırlatıcıya aktar"
                              className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-[var(--line)] hover:bg-[var(--surface)] text-[11px] font-semibold text-[var(--ink-2)]"
                            >
                              <Bell className="h-3 w-3" aria-hidden="true" />
                              <span>Hatırlat</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRequestDeleteEvent(ev)}
                              aria-label="Etkinliği sil"
                              className="inline-flex items-center justify-center h-7 w-7 rounded-lg hover:bg-rose-500/10 text-[var(--muted)] hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* EXPLICIT CONFIRMATION MODAL FOR ALL MUTATING / DESTRUCTIVE WORKSPACE ACTIONS */}
      {confirmRequest && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-2xl space-y-4">
            <div className="space-y-1.5">
              <h3 className="font-head font-bold text-base text-[var(--ink)]">{confirmRequest.title}</h3>
              <p className="text-[12.5px] text-[var(--ink-2)] leading-relaxed">
                {confirmRequest.description}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmRequest(null)}
                className="h-9 px-3.5 rounded-[10px] border border-[var(--line)] text-xs font-semibold text-[var(--ink-2)]"
              >
                İptal
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void runConfirmedAction()}
                className={`h-9 px-4 rounded-[10px] text-xs font-semibold text-white disabled:opacity-60 ${
                  confirmRequest.danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[var(--accent)] hover:opacity-90'
                }`}
              >
                {confirmBusy ? 'İşleniyor...' : confirmRequest.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
