import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bot,
  Camera,
  Check,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Plus,
  Power,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserCircle2,
  Users,
} from 'lucide-react';
import {
  AVATAR_DEV1,
  AVATAR_DEV2,
  type AuthUser,
  type DevKey,
  type ModelRecord,
  type ProviderRecord,
  type ProviderType,
  type WorkspaceInfo,
  type WorkspaceSettings,
} from '../types';
import { changeUserPassword, updateUserProfile } from '../lib/firebase';
import {
  ALLOWED_ASSISTANT_VOICES,
  ASSISTANT_PROFILE_LIMITS,
  getAssistantProfile,
  VOICE_STYLE_LABELS,
} from '../utils/assistantProfileHelpers';
import { AvatarImage } from './AvatarImage';
import { VoicePreviewButton } from './VoicePreviewButton';
import { ConfirmDialog } from './ConfirmDialog';
import { PWAInstallButton } from './PWAInstallButton';
import { UsageCostPanel } from './UsageCostPanel';

type SettingsTabKey = 'profile' | 'general' | 'workspace' | 'models' | 'usage';

interface SettingsViewProps {
  isAuthenticated?: boolean;
  currentUser?: AuthUser | null;
  currentDevSlot?: DevKey;
  workspaceInfo?: WorkspaceInfo;
  settings: WorkspaceSettings;
  personalAssistantEnabled?: boolean;
  providers: ProviderRecord[];
  models: ModelRecord[];
  onProfileUpdated?: (user: AuthUser) => void;
  onSignOut?: () => void;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => void;
  onTogglePersonalAssistant?: (enabled: boolean) => void;
  onRenameWorkspace?: (name: string) => Promise<void>;
  onClearDemoData?: () => Promise<void>;
  appVersion?: string;
  checkingUpdate?: boolean;
  onCheckForUpdate?: () => Promise<'updated' | 'latest' | 'offline'>;
  onResetCache?: () => Promise<void>;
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

const VOICES = ALLOWED_ASSISTANT_VOICES;

const SETTINGS_TABS: Array<{
  key: SettingsTabKey;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { key: 'profile', label: 'Profil & Güvenlik', icon: UserCircle2 },
  { key: 'general', label: 'Genel & Ekip', icon: SlidersHorizontal },
  { key: 'workspace', label: 'Ortak Alan', icon: Users },
  { key: 'models', label: 'Sağlayıcılar & Modeller', icon: Cpu },
  { key: 'usage', label: 'Kullanım & Maliyetler', icon: BarChart3 },
];

async function cropAndCompressAvatarFile(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Lütfen JPG, PNG veya WebP formatında bir görsel seçin.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Görsel boyutu en fazla 10 MB olabilir.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Görsel okunamadı.'));
      el.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.max(0, Math.floor((img.naturalWidth - side) / 2));
    const sy = Math.max(0, Math.floor((img.naturalHeight - side) / 2));
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Görsel işlenemedi.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    if (dataUrl.length > 420_000) {
      return canvas.toDataURL('image/jpeg', 0.72);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  isAuthenticated = false,
  currentUser = null,
  currentDevSlot = 'dev1',
  workspaceInfo,
  settings,
  personalAssistantEnabled = settings.personalAssistantEnabled ?? true,
  providers,
  models,
  onProfileUpdated,
  onSignOut,
  onUpdateSettings,
  onTogglePersonalAssistant,
  onRenameWorkspace,
  onClearDemoData,
  appVersion,
  checkingUpdate = false,
  onCheckForUpdate,
  onResetCache,
  onAddProvider,
  onDeleteProvider,
  onAddModel,
  onDeleteModel,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('profile');
  const [demoClearConfirmOpen, setDemoClearConfirmOpen] = useState(false);
  const [demoClearBusy, setDemoClearBusy] = useState(false);
  const [demoClearError, setDemoClearError] = useState('');

  // Profile & Security state
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const [profileDisplayName, setProfileDisplayName] = useState(
    currentUser?.displayName || (currentDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name)
  );
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const [dev1Name, setDev1Name] = useState(settings.dev1Name);
  const [dev1Role, setDev1Role] = useState(settings.dev1Role);
  const [dev2Name, setDev2Name] = useState(settings.dev2Name);
  const [dev2Role, setDev2Role] = useState(settings.dev2Role);
  const [persona, setPersona] = useState(settings.assistantPersona);

  const myAssistantProfile = getAssistantProfile(settings, currentDevSlot);
  const partnerDevSlot: DevKey = currentDevSlot === 'dev2' ? 'dev1' : 'dev2';
  const partnerAssistantProfile = getAssistantProfile(settings, partnerDevSlot);
  const partnerDisplayName = partnerDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name;
  const [soulName, setSoulName] = useState(myAssistantProfile.name);
  const [soulRole, setSoulRole] = useState(myAssistantProfile.role);
  const [soulText, setSoulText] = useState(myAssistantProfile.soul);
  const [soulVoice, setSoulVoice] = useState(myAssistantProfile.voice);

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
  const [wsBusy, setWsBusy] = useState(false);
  const [wsError, setWsError] = useState('');

  useEffect(() => {
    setDev1Name(settings.dev1Name);
    setDev1Role(settings.dev1Role);
    setDev2Name(settings.dev2Name);
    setDev2Role(settings.dev2Role);
    setPersona(settings.assistantPersona);
  }, [
    settings.dev1Name,
    settings.dev1Role,
    settings.dev2Name,
    settings.dev2Role,
    settings.assistantPersona,
  ]);

  useEffect(() => {
    setSoulName(myAssistantProfile.name);
    setSoulRole(myAssistantProfile.role);
    setSoulText(myAssistantProfile.soul);
    setSoulVoice(myAssistantProfile.voice);
  }, [
    currentDevSlot,
    myAssistantProfile.name,
    myAssistantProfile.role,
    myAssistantProfile.soul,
    myAssistantProfile.voice,
  ]);

  useEffect(() => {
    if (workspaceInfo?.name) {
      setWsName(workspaceInfo.name);
    }
  }, [workspaceInfo?.name]);

  useEffect(() => {
    setProfileDisplayName(
      currentUser?.displayName || (currentDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name)
    );
  }, [currentUser?.displayName, currentDevSlot, settings.dev1Name, settings.dev2Name]);

  const showSaved = (msg: string) => {
    setSavedBanner(msg);
    setTimeout(() => setSavedBanner(''), 2800);
  };

  const activeAvatarSrc =
    currentUser?.avatarUrl ||
    (currentDevSlot === 'dev2'
      ? settings.dev2AvatarUrl || AVATAR_DEV2
      : settings.dev1AvatarUrl || AVATAR_DEV1);
  const hasCustomAvatar = Boolean(
    currentUser?.avatarUrl ||
      (currentDevSlot === 'dev2' ? settings.dev2AvatarUrl : settings.dev1AvatarUrl)
  );

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileError('');
    setAvatarBusy(true);
    try {
      const dataUrl = await cropAndCompressAvatarFile(file);
      const updated = await updateUserProfile({ avatarDataUrl: dataUrl });
      onProfileUpdated?.(updated);
      showSaved('Profil fotoğrafınız güncellendi.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Profil fotoğrafı yüklenemedi.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setProfileError('');
    setAvatarBusy(true);
    try {
      const updated = await updateUserProfile({ avatarDataUrl: '' });
      onProfileUpdated?.(updated);
      showSaved('Varsayılan profil fotoğrafına dönüldü.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Fotoğraf kaldırılamadı.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleMyProfileNameSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = profileDisplayName.trim();
    if (!trimmed) {
      setProfileError('Görünen ad boş bırakılamaz.');
      return;
    }
    setProfileError('');
    setProfileBusy(true);
    try {
      const updated = await updateUserProfile({ displayName: trimmed });
      onProfileUpdated?.(updated);
      showSaved('Profil adınız güncellendi.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Profil adı güncellenemedi.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');
    if (!currentPassword || !newPassword) {
      setPasswordError('Lütfen mevcut ve yeni şifrenizi girin.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('Yeni şifre en az 6 karakter olmalıdır.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Yeni şifre ve tekrar alanı eşleşmiyor.');
      return;
    }
    setPasswordBusy(true);
    try {
      const msg = await changeUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(msg);
      showSaved(msg);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Şifre değiştirilemedi.');
    } finally {
      setPasswordBusy(false);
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

  const handleProfileSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      dev1Name: dev1Name.trim() || 'Erkan Erdem',
      dev1Role: dev1Role.trim(),
      dev2Name: dev2Name.trim() || 'Yiğit Avcı',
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
      {/* Header + Clean Horizontal Tab Strip */}
      <div className="space-y-4 border-b border-[var(--line)]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
              Ayarlar
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Ekip profilleri, ortak çalışma alanı, yapay zeka modelleri ve şeffaf maliyet takibi.
            </p>
          </div>
          {savedBanner && (
            <div role="status" className="text-xs font-medium text-[var(--accent)]">
              {savedBanner}
            </div>
          )}
        </div>

        <nav
          role="tablist"
          aria-label="Ayarlar sekmeleri"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px"
        >
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`settings-tab-${tab.key}`}
                aria-selected={isActive}
                aria-controls={`settings-panel-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-[var(--accent)] text-[var(--ink)]'
                    : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--line)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB 0: Profil & Güvenlik (Fotoğraf Yükleme + Şifre Değiştirme) */}
      {activeTab === 'profile' && (
        <div
          id="settings-panel-profile"
          role="tabpanel"
          aria-labelledby="settings-tab-profile"
          className="grid grid-cols-1 xl:grid-cols-2 gap-6"
        >
          {/* Left card: Profile Photo & Identity */}
          <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-4 sm:p-6 space-y-5 sm:space-y-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink)]">Profil Fotoğrafı &amp; Hesap</h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Yüklediğiniz fotoğraf stüdyo genelinde, toplantı odasında ve asistan ekranlarında anında görünür.
                </p>
              </div>
              <span className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-2.5 py-1 text-[11px] font-mono text-[var(--ink-2)] shrink-0">
                @{currentUser?.username || (currentDevSlot === 'dev2' ? 'yigit' : 'erkan')}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-5 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4">
              <div className="relative shrink-0">
                <AvatarImage
                  src={activeAvatarSrc}
                  alt={profileDisplayName}
                  fallbackText={profileDisplayName}
                  sizeClass="h-24 w-24"
                />
                {avatarBusy && (
                  <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center">
                    <Loader2 className="h-5 w-5 text-white animate-spin" />
                  </div>
                )}
              </div>

              <div className="flex-1 text-center sm:text-left space-y-2.5 min-w-0">
                <div>
                  <div className="text-sm font-semibold text-[var(--ink)] truncate">
                    {profileDisplayName}
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    {currentDevSlot === 'dev2'
                      ? '2. Geliştirici · Girne / Lefkoşa'
                      : '1. Geliştirici · Sakarya / İstanbul'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <input
                    ref={avatarFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => avatarFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] hover:opacity-90 disabled:opacity-50"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Fotoğraf Yükle</span>
                  </button>
                  {hasCustomAvatar && (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={handleRemoveAvatar}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Varsayılana Dön</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  JPG, PNG veya WebP · otomatik kare kırpma ve optimizasyon uygulanır.
                </p>
              </div>
            </div>

            <form onSubmit={handleMyProfileNameSave} className="space-y-3">
              <div>
                <label htmlFor="profile-display-name" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Görünen Adınız
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="profile-display-name"
                    value={profileDisplayName}
                    onChange={(e) => setProfileDisplayName(e.target.value)}
                    className="flex-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                  />
                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="rounded-lg bg-[var(--ink)] px-4 py-2 text-xs font-semibold text-[var(--bg)] hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {profileBusy ? 'Kaydediliyor...' : 'Adı Kaydet'}
                  </button>
                </div>
              </div>

              {profileError && (
                <div role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                  {profileError}
                </div>
              )}
            </form>

            {onSignOut && (
              <div className="pt-4 border-t border-[var(--line)] flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--muted)]">
                  Farklı hesapla giriş yapmak için oturumu kapatabilirsiniz.
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Çıkış Yap</span>
                </button>
              </div>
            )}
          </section>

          {/* Right card: Change Password */}
          <form
            onSubmit={handlePasswordSubmit}
            className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-5 w-5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-[var(--ink)]">Şifre Değiştir</h2>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    Şifreniz sunucuda güvenli şekilde özetlenerek saklanır ve dilediğiniz zaman değiştirilebilir.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                aria-label={showPasswords ? 'Şifreleri gizle' : 'Şifreleri göster'}
                className="rounded-lg border border-[var(--line)] p-1.5 text-[var(--muted)] hover:text-[var(--ink)] shrink-0"
              >
                {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label htmlFor="pw-current" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Mevcut Şifre
                </label>
                <input
                  id="pw-current"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (passwordError) setPasswordError('');
                  }}
                  placeholder="Mevcut şifrenizi girin"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label htmlFor="pw-new" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Yeni Şifre
                </label>
                <input
                  id="pw-new"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (passwordError) setPasswordError('');
                  }}
                  placeholder="En az 6 karakter"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label htmlFor="pw-confirm" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Yeni Şifre (Tekrar)
                </label>
                <input
                  id="pw-confirm"
                  type={showPasswords ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (passwordError) setPasswordError('');
                  }}
                  placeholder="Yeni şifrenizi tekrar girin"
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
            </div>

            {passwordError && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/8 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {passwordError}
              </div>
            )}

            {passwordSuccess && (
              <div
                role="status"
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"
              >
                {passwordSuccess}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={passwordBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--bg)] hover:opacity-90 disabled:opacity-50"
              >
                {passwordBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>Şifreyi Güncelle</span>
              </button>
            </div>
          </form>

          {onClearDemoData && workspaceInfo && !workspaceInfo.demoDataCleared && (
            <section className="xl:col-span-2 rounded-[18px] border border-red-500/30 bg-[var(--surface)] shadow-[var(--shadow)] p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <h2 className="text-base font-semibold text-[var(--ink)]">
                  Demo Verileri Temizle
                </h2>
                <p className="text-xs text-[var(--muted)] leading-relaxed max-w-2xl">
                  Başlangıçta eklenen örnek projeleri, planları, aşamaları, notları, hatırlatıcıları, diyagramları, hafıza kayıtlarını ve sohbet geçmişini tek seferde kalıcı olarak siler. Hesaplarınız, profil fotoğraflarınız, şifreleriniz ve model ayarlarınız korunur. Temizlendikten sonra bu buton kalıcı olarak gizlenir.
                </p>
                {demoClearError && (
                  <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400 pt-1">
                    {demoClearError}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={demoClearBusy}
                onClick={() => {
                  setDemoClearError('');
                  setDemoClearConfirmOpen(true);
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-55 shrink-0 whitespace-nowrap"
              >
                {demoClearBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Demo Verileri Temizle</span>
              </button>
            </section>
          )}

          {(appVersion || onCheckForUpdate || onResetCache) && (
            <section className="xl:col-span-2 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-base font-semibold text-[var(--ink)]">
                    Uygulama Sürümü &amp; Önbellek
                  </h2>
                  {appVersion && (
                    <span className="font-mono text-xs font-semibold text-[var(--accent)] tabular-nums">
                      v{appVersion}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--muted)] leading-relaxed max-w-2xl">
                  Yeni bir sürüm algılandığında onay penceresi açılır; &ldquo;Tamam&rdquo; dediğinizde önbellek ve Service Worker sıfırlanarak güncel sürüm yüklenir. Oturumunuz ve kayıtlı verileriniz korunur.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onCheckForUpdate && (
                  <button
                    type="button"
                    disabled={checkingUpdate}
                    onClick={() => {
                      void onCheckForUpdate();
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-2)] disabled:opacity-55 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{checkingUpdate ? 'Kontrol ediliyor...' : 'Güncellemeyi Kontrol Et'}</span>
                  </button>
                )}
                {onResetCache && (
                  <button
                    type="button"
                    onClick={() => {
                      void onResetCache();
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--accent)] hover:text-white transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Önbelleği Sıfırla &amp; Yenile</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 1: Genel & Ekip */}
      {activeTab === 'general' && (
        <div
          id="settings-panel-general"
          role="tabpanel"
          aria-labelledby="settings-tab-general"
          className="grid grid-cols-1 xl:grid-cols-3 gap-6"
        >
          <form
            onSubmit={handleProfileSave}
            className="xl:col-span-2 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink)]">Ekip Profilleri &amp; Asistan</h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  İki geliştiricinin görünen adları, uzmanlık rolleri ve ortak asistan davranışı.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] whitespace-nowrap shrink-0"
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
                <label htmlFor="set-dev1" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  1. Geliştirici Adı
                </label>
                <input
                  id="set-dev1"
                  value={dev1Name}
                  onChange={(e) => setDev1Name(e.target.value)}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label htmlFor="set-dev1-role" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Uzmanlık / Rol
                </label>
                <input
                  id="set-dev1-role"
                  value={dev1Role}
                  onChange={(e) => setDev1Role(e.target.value)}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label htmlFor="set-dev2" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  2. Geliştirici Adı
                </label>
                <input
                  id="set-dev2"
                  value={dev2Name}
                  onChange={(e) => setDev2Name(e.target.value)}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>
              <div>
                <label htmlFor="set-dev2-role" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Uzmanlık / Rol
                </label>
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
                <label htmlFor="set-voice" className="block text-xs font-medium text-[var(--muted)] mb-1">
                  Sesli Asistan Tonu
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="set-voice"
                    value={settings.activeVoice}
                    onChange={(e) => onUpdateSettings({ activeVoice: e.target.value })}
                    className="flex-1 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                  >
                    {VOICES.map((v) => (
                      <option key={v} value={v}>
                        {VOICE_STYLE_LABELS[v]}
                      </option>
                    ))}
                  </select>
                  <VoicePreviewButton
                    voice={settings.activeVoice}
                    isAuthenticated={isAuthenticated}
                    className="py-2 px-3 text-xs"
                  />
                </div>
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
              <label htmlFor="set-persona" className="block text-xs font-medium text-[var(--muted)] mb-1">
                Asistan Sistem Talimatı
              </label>
              <textarea
                id="set-persona"
                rows={3}
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
                className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-medium text-[var(--bg)] hover:opacity-90"
              >
                Ayarları Kaydet
              </button>
            </div>
          </form>

          <div className="space-y-6">
            <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                <Bot className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <span>2. Katman Kişisel Dijital Asistan</span>
                <Lock className="h-3.5 w-3.5 text-[var(--muted)] shrink-0" aria-hidden="true" />
              </div>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                {personalAssistantEnabled
                  ? 'Aktif (Açık) — yalnızca size özel kişisel asistanınız ortak proje hafızasıyla birlikte çalışır.'
                  : 'Pasif (Kapalı) — kişisel yapay zeka sohbeti durduruldu; özel notlarınız ve ortak hafıza erişilebilir kalır.'}
              </p>
              <button
                type="button"
                role="switch"
                aria-checked={personalAssistantEnabled}
                onClick={() => {
                  const next = !personalAssistantEnabled;
                  if (onTogglePersonalAssistant) {
                    onTogglePersonalAssistant(next);
                  } else {
                    onUpdateSettings({ personalAssistantEnabled: next });
                  }
                  showSaved(next ? 'Kişisel dijital asistan aktif edildi.' : 'Kişisel dijital asistan pasif yapıldı.');
                }}
                className={`w-full inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  personalAssistantEnabled
                    ? 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 border border-emerald-600/30 hover:bg-emerald-600/20'
                    : 'bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--line)] hover:text-[var(--ink)]'
                }`}
              >
                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{personalAssistantEnabled ? 'Aktif (Açık)' : 'Pasif (Kapalı)'}</span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const nextProfile = {
                    name: soulName.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxName) || myAssistantProfile.name,
                    role: soulRole.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxRole),
                    soul: soulText.trim().slice(0, ASSISTANT_PROFILE_LIMITS.maxSoul),
                    voice: soulVoice,
                  };
                  onUpdateSettings(
                    currentDevSlot === 'dev2'
                      ? { dev2Assistant: nextProfile }
                      : { dev1Assistant: nextProfile }
                  );
                  showSaved(`${nextProfile.name} kimlik ve karakter (Soul) ayarları kaydedildi.`);
                }}
                className="space-y-3 pt-3 border-t border-[var(--line)]"
              >
                <div className="text-xs font-semibold text-[var(--ink)]">
                  Asistan Kimliği &amp; Soul ({currentDevSlot === 'dev2' ? settings.dev2Name : settings.dev1Name})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="soul-name" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                      Asistan Adı
                    </label>
                    <input
                      id="soul-name"
                      maxLength={ASSISTANT_PROFILE_LIMITS.maxName}
                      value={soulName}
                      onChange={(e) => setSoulName(e.target.value)}
                      placeholder="Örn. Atlas, Nova..."
                      className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="soul-voice" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                      Ses Tonu (Toplantı &amp; TTS)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <select
                        id="soul-voice"
                        value={soulVoice}
                        onChange={(e) => setSoulVoice(e.target.value)}
                        className="flex-1 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                      >
                        {ALLOWED_ASSISTANT_VOICES.map((v) => (
                          <option key={v} value={v}>
                            {VOICE_STYLE_LABELS[v]}
                          </option>
                        ))}
                      </select>
                      <VoicePreviewButton
                        voice={soulVoice}
                        assistantName={soulName || myAssistantProfile.name}
                        isAuthenticated={isAuthenticated}
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <label htmlFor="soul-role" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Rol / Uzmanlık
                  </label>
                  <input
                    id="soul-role"
                    maxLength={ASSISTANT_PROFILE_LIMITS.maxRole}
                    value={soulRole}
                    onChange={(e) => setSoulRole(e.target.value)}
                    placeholder="Örn. Sistem Mimarı, Ürün Stratejisti..."
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label htmlFor="soul-text" className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Davranış Biçimi &amp; Karakter (Soul)
                  </label>
                  <textarea
                    id="soul-text"
                    rows={4}
                    maxLength={ASSISTANT_PROFILE_LIMITS.maxSoul}
                    value={soulText}
                    onChange={(e) => setSoulText(e.target.value)}
                    placeholder="Nasıl düşünsün, nasıl konuşsun, hangi konulara öncelik versin, kırmızı çizgileri neler olsun..."
                    className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-[var(--ink)] px-3.5 py-2 text-xs font-semibold text-[var(--bg)] hover:opacity-90"
                >
                  Kimliği &amp; Soul Bilgilerini Kaydet
                </button>
              </form>

              <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)]/60 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[var(--ink)]">
                    Ortağın Asistanı: {partnerAssistantProfile.name}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">
                    {partnerAssistantProfile.voice}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  {partnerDisplayName} · {partnerAssistantProfile.role} — Toplantıda ve ortak alanda doğrudan iletişim kurabilirsiniz.
                </div>
              </div>
            </section>

            <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--ink)]">Cihaza Kurulum (PWA)</h2>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Nexus’u masaüstüne veya telefonunuza uygulama olarak kurarak tam ekran ve çevrimdışı önbellekle kullanın.
              </p>
              <div className="pt-1">
                <PWAInstallButton />
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: Ortak Alan */}
      {activeTab === 'workspace' && (
        <div
          id="settings-panel-workspace"
          role="tabpanel"
          aria-labelledby="settings-tab-workspace"
          className="space-y-6"
        >
          <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-[var(--ink)]">
                    Ortak Çalışma Alanı
                  </h2>
                  <p className="text-xs text-[var(--muted)]">
                    Erkan ve Yiğit hesapları aynı ortak çalışma alanında projeleri, canlı toplantı odasını ve maliyet tablosunu paylaşır; kişisel notlar yalnızca hesap sahibine görünür.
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
              <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-xs text-[var(--ink-2)]">
                Ortak çalışma alanı verileri yükleniyor...
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                    <label className="sr-only" htmlFor="ws-name-input">
                      Çalışma alanı adı
                    </label>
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
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AvatarImage
                            src={m.avatarUrl || (m.devSlot === 'dev2' ? AVATAR_DEV2 : AVATAR_DEV1)}
                            alt={m.displayName}
                            fallbackText={m.displayName}
                            sizeClass="h-8 w-8"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--ink)] truncate">
                              {m.displayName || m.username || m.email}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--muted)] truncate">
                              {m.username ? `@${m.username}` : m.email}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--ink-2)] shrink-0">
                          {m.devSlot === 'dev1' ? '1. Geliştirici' : '2. Geliştirici'} ·{' '}
                          {m.role === 'owner' ? 'Kurucu' : 'Üye'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4 space-y-2">
                    <div className="text-xs font-semibold text-[var(--ink-2)]">
                      Doğrudan Ortak Erişim
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--muted)]">
                      Bu uygulama yalnızca <strong>Erkan Erdem</strong> ve <strong>Yiğit Avcı</strong> hesaplarına açıktır. Her iki hesap davet kodu gerekmeden doğrudan bu ortak alana bağlanır; kişisel notlar, hatırlatmalar ve kişisel asistan yalnızca hesap sahibine görünür.
                    </p>
                  </div>

                  {wsError && (
                    <div role="alert" className="text-xs text-red-600 dark:text-red-400">
                      {wsError}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 space-y-2">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Sunucu Anahtarı &amp; Güvenlik Mimarisi
            </h3>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Tüm Gemini yapay zeka, canlı ekran Vision, ses çözümleme ve ses sentez işlemleri yalnızca sunucu tarafındaki tek güvenli ortam değişkeni (<code className="font-mono text-[11px]">GEMINI_API_KEY</code>) üzerinden çalışır. Anahtar tarayıcıya gönderilmez; her iki geliştiricinin ortak kullanımı otomatik ölçülerek Kullanım &amp; Maliyetler sekmesinde şeffaf biçimde raporlanır.
            </p>
          </section>
        </div>
      )}

      {/* TAB 3: Sağlayıcılar & Modeller */}
      {activeTab === 'models' && (
        <div
          id="settings-panel-models"
          role="tabpanel"
          aria-labelledby="settings-tab-models"
          className="grid grid-cols-1 xl:grid-cols-2 gap-6"
        >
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
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-[var(--ink)] px-4 py-2 text-xs font-medium text-white dark:text-[var(--bg)] hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sağlayıcı Ekle</span>
              </button>
            </form>
          </section>

          <section className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]">
            <div className="border-b border-[var(--line)] px-6 py-4">
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Kayıtlı Modeller &amp; Aktif Seçim ({models.length})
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
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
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
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-[var(--ink)] px-4 py-2 text-xs font-medium text-white dark:text-[var(--bg)] hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Model Ekle</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* TAB 4: Kullanım & Maliyetler (Erkan & Yiğit ortak şeffaf panel) */}
      {activeTab === 'usage' && (
        <div
          id="settings-panel-usage"
          role="tabpanel"
          aria-labelledby="settings-tab-usage"
        >
          <UsageCostPanel
            settings={settings}
            currentDevSlot={currentDevSlot}
            isAuthenticated={isAuthenticated}
          />
        </div>
      )}
      <ConfirmDialog
        open={demoClearConfirmOpen}
        title="Tüm demo verileri temizlensin mi?"
        description="Mevcut projeler, planlar, aşamalar, notlar, hatırlatıcılar, diyagramlar, hafıza kayıtları ve sohbet geçmişi kalıcı olarak silinecek. Hesaplarınız, fotoğraflarınız ve ayarlarınız korunur. Bu işlem tek seferliktir; tamamlandıktan sonra bu buton kaybolacaktır."
        confirmLabel="Evet, Demo Verileri Temizle"
        cancelLabel="Vazgeç"
        onCancel={() => {
          if (!demoClearBusy) setDemoClearConfirmOpen(false);
        }}
        onConfirm={() => {
          if (!onClearDemoData || demoClearBusy) return;
          setDemoClearBusy(true);
          setDemoClearError('');
          void onClearDemoData()
            .then(() => {
              setDemoClearConfirmOpen(false);
              showSaved('Tüm demo verileri temizlendi.');
            })
            .catch((err) => {
              setDemoClearConfirmOpen(false);
              setDemoClearError(err instanceof Error ? err.message : 'Demo verileri temizlenemedi.');
            })
            .finally(() => {
              setDemoClearBusy(false);
            });
        }}
      />
    </div>
  );
};
