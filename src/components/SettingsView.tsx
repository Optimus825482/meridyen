import React, { useState } from 'react';
import { Check, Copy, Moon, Plus, RefreshCw, Sun, Trash2, UserPlus, Users } from 'lucide-react';
import type {
  ModelRecord,
  ProviderRecord,
  ProviderType,
  WorkspaceInfo,
  WorkspaceSettings,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  isAuthenticated?: boolean;
  workspaceInfo?: WorkspaceInfo;
  settings: WorkspaceSettings;
  providers: ProviderRecord[];
  models: ModelRecord[];
  onRequireSignIn?: () => void;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => void;
  onJoinWorkspace?: (inviteCode: string) => Promise<void>;
  onRegenerateInvite?: () => Promise<void>;
  onRenameWorkspace?: (name: string) => Promise<void>;
  onAddProvider: (provider: {
    name: string;
    providerType: ProviderType;
    baseUrl: string;
    envKeyRef: string;
    notes: string;
  }) => void;
  onDeleteProvider: (id: number) => void;
  onAddModel: (model: {
    providerId: number;
    modelId: string;
    displayName: string;
    roleTag: string;
    thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
    contextWindow: number;
  }) => void;
  onDeleteModel: (id: number) => void;
}

const VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  isAuthenticated = false,
  workspaceInfo,
  settings,
  providers,
  models,
  onRequireSignIn,
  onUpdateSettings,
  onJoinWorkspace,
  onRegenerateInvite,
  onRenameWorkspace,
  onAddProvider,
  onDeleteProvider,
  onAddModel,
  onDeleteModel,
}) => {
  const [dev1Name, setDev1Name] = useState(settings.dev1Name);
  const [dev1Role, setDev1Role] = useState(settings.dev1Role);
  const [dev2Name, setDev2Name] = useState(settings.dev2Name);
  const [dev2Role, setDev2Role] = useState(settings.dev2Role);
  const [persona, setPersona] = useState(settings.assistantPersona);

  const [provName, setProvName] = useState('');
  const [provType, setProvType] = useState<ProviderType>('openai_compatible');
  const [provUrl, setProvUrl] = useState('');
  const [provEnvRef, setProvEnvRef] = useState('');
  const [provNotes, setProvNotes] = useState('');

  const [modProviderId, setModProviderId] = useState<string>(String(providers[0]?.id ?? 1));
  const [modId, setModId] = useState('');
  const [modName, setModName] = useState('');
  const [modRole, setModRole] = useState('general');
  const [modThinking, setModThinking] = useState<'minimal' | 'low' | 'medium' | 'high'>('medium');
  const [savedBanner, setSavedBanner] = useState('');
  const [wsName, setWsName] = useState(workspaceInfo?.name ?? 'Ortak Çalışma Alanı');
  const [joinCode, setJoinCode] = useState('');
  const [wsBusy, setWsBusy] = useState(false);
  const [wsError, setWsError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const showSaved = (msg: string) => {
    setSavedBanner(msg);
    setTimeout(() => setSavedBanner(''), 2500);
  };

  const handleCopyInvite = async () => {
    if (!workspaceInfo?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(workspaceInfo.inviteCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setWsError('Kod kopyalanamadı, lütfen elle seçin.');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRenameWorkspace || !wsName.trim()) return;
    setWsError('');
    setWsBusy(true);
    try {
      await onRenameWorkspace(wsName.trim());
      showSaved('Çalışma alanı adı güncellendi.');
    } catch (err) {
      setWsError(err instanceof Error ? err.message : 'Ad güncellenemedi.');
    } finally {
      setWsBusy(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onJoinWorkspace || !joinCode.trim()) return;
    setWsError('');
    setWsBusy(true);
    try {
      await onJoinWorkspace(joinCode.trim().toUpperCase());
      setJoinCode('');
      showSaved('Ortak çalışma alanına katıldınız.');
    } catch (err) {
      setWsError(err instanceof Error ? err.message : 'Davet kodu geçersiz veya alan dolu.');
    } finally {
      setWsBusy(false);
    }
  };

  const handleRegenInvite = async () => {
    if (!onRegenerateInvite) return;
    setWsError('');
    setWsBusy(true);
    try {
      await onRegenerateInvite();
      showSaved('Yeni davet kodu üretildi.');
    } catch (err) {
      setWsError(err instanceof Error ? err.message : 'Kod yenilenemedi.');
    } finally {
      setWsBusy(false);
    }
  };

  const handleProfileSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      dev1Name: dev1Name.trim() || 'Erkan',
      dev1Role: dev1Role.trim(),
      dev2Name: dev2Name.trim() || 'Deniz',
      dev2Role: dev2Role.trim(),
      assistantPersona: persona.trim(),
    });
    showSaved('Profil ve asistan ayarları kaydedildi.');
  };

  const handleProviderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!provName.trim()) return;
    onAddProvider({
      name: provName.trim(),
      providerType: provType,
      baseUrl: provUrl.trim(),
      envKeyRef: provEnvRef.trim(),
      notes: provNotes.trim(),
    });
    setProvName('');
    setProvUrl('');
    setProvEnvRef('');
    setProvNotes('');
    showSaved('Sağlayıcı kaydı eklendi.');
  };

  const handleModelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modId.trim() || !modName.trim()) return;
    onAddModel({
      providerId: Number(modProviderId),
      modelId: modId.trim(),
      displayName: modName.trim(),
      roleTag: modRole,
      thinkingLevel: modThinking,
      contextWindow: 128000,
    });
    setModId('');
    setModName('');
    showSaved('Model kaydı eklendi.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--line)] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Ayarlar, Sağlayıcılar & PWA
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Sağlayıcı ve model kayıtlarını, sesli asistan tercihlerini, ekip profillerini ve tema görünümünü yönetin.
          </p>
        </div>
        {savedBanner && (
          <div className="text-xs font-medium text-[var(--accent)]">
            {savedBanner}
          </div>
        )}
      </div>

      <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-[var(--accent)] dark:text-[var(--accent)]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Ortak Çalışma Alanı & Davet
              </h2>
              <p className="text-xs text-[var(--muted)]">
                İki ayrı Google hesabıyla projeleri ve ortak diyagramları paylaşın; kişisel notlar ve gizli diyagramlar yalnızca size görünür.
              </p>
            </div>
          </div>
          {workspaceInfo && (
            <span className="text-xs font-medium text-[var(--muted)] tabular-nums whitespace-nowrap shrink-0">
              {workspaceInfo.members.length} / 2 geliştirici
            </span>
          )}
        </div>

        {!isAuthenticated || !workspaceInfo ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3">
            <p className="text-xs text-[var(--ink-2)]">
              Gerçek iki hesaplı paylaşım ve davet kodu oluşturmak için Google hesabınızla giriş yapın.
            </p>
            {onRequireSignIn && (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="rounded-lg bg-[var(--ink)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Google ile Giriş Yap
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                <label className="sr-only" htmlFor="ws-name-input">Çalışma alanı adı</label>
                <input
                  id="ws-name-input"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
                <button
                  type="submit"
                  disabled={wsBusy}
                  className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
                >
                  Adı Kaydet
                </button>
              </form>

              <div className="rounded-lg border border-[var(--line)] divide-y divide-[var(--line)]">
                {workspaceInfo.members.map((m) => (
                  <div key={m.userId} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--ink)] truncate">
                        {m.displayName || m.email}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] truncate">
                        {m.email}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--ink-2)] shrink-0">
                      {m.devSlot === 'dev1' ? '1. Geliştirici' : '2. Geliştirici'} · {m.role === 'owner' ? 'Kurucu' : 'Üye'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 space-y-2.5">
                <div className="text-xs font-semibold text-[var(--ink-2)]">
                  Arkadaşınızı Davet Edin
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm font-mono tracking-wider text-[var(--ink)]">
                    {workspaceInfo.inviteCode}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    aria-label="Davet kodunu kopyala"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-[var(--ink)] px-3 py-2 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap shrink-0"
                  >
                    {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedCode ? 'Kopyalandı' : 'Kopyala'}</span>
                  </button>
                  {workspaceInfo.myRole === 'owner' && (
                    <button
                      type="button"
                      disabled={wsBusy}
                      onClick={handleRegenInvite}
                      aria-label="Yeni davet kodu üret"
                      className="rounded-lg border border-[var(--line)] p-2 text-[var(--ink-2)] hover:bg-[var(--surface-2)] shrink-0"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <form onSubmit={handleJoinSubmit} className="space-y-2">
                <label htmlFor="join-invite-input" className="block text-xs font-medium text-[var(--muted)]">
                  Arkadaşınızın Davet Koduyla Katıl
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="join-invite-input"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    placeholder="Örn. MRD-AB12CD"
                    className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm font-mono uppercase text-[var(--ink)]"
                  />
                  <button
                    type="submit"
                    disabled={wsBusy || !joinCode.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Katıl</span>
                  </button>
                </div>
              </form>

              {wsError && (
                <div role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {wsError}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <form onSubmit={handleProfileSave} className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--ink)]">Ekip & Görünüm</h2>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)]"
            >
              {settings.theme === 'light' ? (
                <>
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Koyu Tema</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Açık Tema</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-dev1" className="block text-xs font-medium text-[var(--muted)] mb-1">1. Geliştirici Adı</label>
              <input
                id="set-dev1"
                value={dev1Name}
                onChange={(e) => setDev1Name(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="set-dev1-role" className="block text-xs font-medium text-[var(--muted)] mb-1">Uzmanlık / Rol</label>
              <input
                id="set-dev1-role"
                value={dev1Role}
                onChange={(e) => setDev1Role(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="set-dev2" className="block text-xs font-medium text-[var(--muted)] mb-1">2. Geliştirici Adı</label>
              <input
                id="set-dev2"
                value={dev2Name}
                onChange={(e) => setDev2Name(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
            <div>
              <label htmlFor="set-dev2-role" className="block text-xs font-medium text-[var(--muted)] mb-1">Uzmanlık / Rol</label>
              <input
                id="set-dev2-role"
                value={dev2Role}
                onChange={(e) => setDev2Role(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-voice" className="block text-xs font-medium text-[var(--muted)] mb-1">Sesli Asistan Tonu</label>
              <select
                id="set-voice"
                value={settings.activeVoice}
                onChange={(e) => onUpdateSettings({ activeVoice: e.target.value })}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              >
                {VOICES.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink-2)] pt-5">
              <input
                type="checkbox"
                checked={settings.autoSaveMemory}
                onChange={(e) => onUpdateSettings({ autoSaveMemory: e.target.checked })}
                className="h-4 w-4 rounded border-[var(--line)] text-[var(--accent)]"
              />
              <span>Karar cümlelerini otomatik hafızaya al</span>
            </label>
          </div>

          <div>
            <label htmlFor="set-persona" className="block text-xs font-medium text-[var(--muted)] mb-1">Asistan Sistem Talimatı</label>
            <textarea
              id="set-persona"
              rows={3}
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>

          <div className="flex justify-end">
            <button type="submit" className="rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90">
              Ayarları Kaydet
            </button>
          </div>
        </form>

        <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Cihaza Kurulum (PWA)
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)] leading-relaxed">
              Meridyen’i masaüstüne veya telefonunuza uygulama olarak kurarak tam ekran ve çevrimdışı önbellekle kullanın.
            </p>
            <div className="mt-4">
              <PWAInstallButton />
            </div>
          </div>

          <div className="border-t border-[var(--line)] pt-5 space-y-2">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Sunucu Anahtarı & Güvenlik Bilgisi
            </h3>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Birincil Gemini yapay zeka, ses çözümleme ve ses sentez işlemleri sunucu tarafında güvenli ortam değişkeni (<code className="font-mono text-[11px]">GEMINI_API_KEY</code>) üzerinden çalışır. Harici sağlayıcı eklerken ham anahtar yerine sunucu ortam değişkeni referans adını kaydedebilirsiniz.
            </p>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]">
          <div className="border-b border-[var(--line)] px-6 py-4">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Kayıtlı Sağlayıcılar ({providers.length})
            </h2>
          </div>
          <div className="divide-y divide-[var(--line)]">
            {providers.map((p) => (
              <div key={p.id} className="px-6 py-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)]">{p.name}</div>
                  <div className="mt-0.5 text-xs text-[var(--muted)] font-mono truncate">
                    {p.baseUrl || p.providerType} · Anahtar ref: {p.envKeyRef || '—'}
                  </div>
                  {p.notes && <p className="mt-1 text-xs text-[var(--muted)]">{p.notes}</p>}
                </div>
                {!p.isBuiltIn && (
                  <button
                    type="button"
                    aria-label={`${p.name} sağlayıcısını sil`}
                    onClick={() => onDeleteProvider(p.id)}
                    className="p-1.5 text-[var(--muted)] hover:text-red-600 shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleProviderSubmit} className="border-t border-[var(--line)] p-5 space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-2)]">Yeni Sağlayıcı Kaydı</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={provName}
                onChange={(e) => setProvName(e.target.value)}
                placeholder="Sağlayıcı adı"
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <select
                aria-label="Sağlayıcı tipi"
                value={provType}
                onChange={(e) => setProvType(e.target.value as ProviderType)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                <option value="openai_compatible">OpenAI Uyumlu</option>
                <option value="anthropic_compatible">Anthropic Uyumlu</option>
                <option value="local_ollama">Yerel Ollama</option>
                <option value="custom">Özel REST</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={provUrl}
                onChange={(e) => setProvUrl(e.target.value)}
                placeholder="https://api.saglayici.com/v1"
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] font-mono"
              />
              <input
                value={provEnvRef}
                onChange={(e) => setProvEnvRef(e.target.value)}
                placeholder="Env değişken adı (örn. OPENAI_API_KEY)"
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] font-mono"
              />
            </div>
            <input
              value={provNotes}
              onChange={(e) => setProvNotes(e.target.value)}
              placeholder="Kısa not"
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-[var(--ink)] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:opacity-90">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sağlayıcı Ekle</span>
            </button>
          </form>
        </section>

        <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]">
          <div className="border-b border-[var(--line)] px-6 py-4">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Kayıtlı Modeller & Aktif Seçim ({models.length})
            </h2>
          </div>
          <div className="divide-y divide-[var(--line)]">
            {models.map((m) => {
              const isSelected = settings.activeModelId === m.modelId;
              const providerName = providers.find((p) => p.id === m.providerId)?.name ?? 'Sağlayıcı';
              return (
                <div key={m.id} className="px-6 py-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--ink)]">{m.displayName}</div>
                    <div className="mt-0.5 text-xs text-[var(--muted)] font-mono">
                      {m.modelId} · {providerName} · {m.roleTag}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({ activeModelId: m.modelId });
                        showSaved(`Aktif model: ${m.displayName}`);
                      }}
                      className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-[var(--ink)] text-[var(--bg)]'
                          : 'border border-[var(--line)] text-[var(--ink-2)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      {isSelected ? 'Aktif' : 'Seç'}
                    </button>
                    {m.id > 3 && (
                      <button
                        type="button"
                        aria-label={`${m.displayName} modelini sil`}
                        onClick={() => onDeleteModel(m.id)}
                        className="p-1 text-[var(--muted)] hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleModelSubmit} className="border-t border-[var(--line)] p-5 space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-2)]">Yeni Model Kaydı</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                aria-label="Model sağlayıcısı"
                value={modProviderId}
                onChange={(e) => setModProviderId(e.target.value)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                required
                value={modId}
                onChange={(e) => setModId(e.target.value)}
                placeholder="Model ID (örn. gpt-4.1-mini)"
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={modName}
                onChange={(e) => setModName(e.target.value)}
                placeholder="Görünen ad"
                className="sm:col-span-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              />
              <select
                aria-label="Görev profili"
                value={modRole}
                onChange={(e) => setModRole(e.target.value)}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                <option value="general">Genel</option>
                <option value="planning">Planlama</option>
                <option value="summary">Özet</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-3">
              <select
                aria-label="Düşünme derinliği"
                value={modThinking}
                onChange={(e) => setModThinking(e.target.value as 'minimal' | 'low' | 'medium' | 'high')}
                className="rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                <option value="low">Hızlı yanıt</option>
                <option value="medium">Dengeli</option>
                <option value="high">Derin analiz</option>
              </select>
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-[var(--ink)] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:opacity-90">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Model Ekle</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
