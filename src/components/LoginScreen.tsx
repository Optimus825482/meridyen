import React, { useRef, useState } from 'react';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, RotateCcw } from 'lucide-react';
import { loginWithGoogle, loginWithPassword } from '../lib/firebase';
import { AVATAR_DEV1, AVATAR_DEV2, type AuthUser } from '../types';
import { AvatarImage } from './AvatarImage';
import { NexusLogo } from './NexusLogo';

interface LoginScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

type AccountKey = 'erkan' | 'yigit';

const REMEMBERED_USER_KEY = 'nexus_remembered_user_v1';

const ACCOUNTS = [
  {
    username: 'erkan' as const,
    name: 'Erkan Erdem',
    shortName: 'Erkan',
    role: 'Sistem & Backend',
    avatar: AVATAR_DEV1,
  },
  {
    username: 'yigit' as const,
    name: 'Yiğit Avcı',
    shortName: 'Yiğit',
    role: 'Ürün & Arayüz',
    avatar: AVATAR_DEV2,
  },
];

function readRememberedUser(): AccountKey | null {
  try {
    const val = localStorage.getItem(REMEMBERED_USER_KEY);
    if (val === 'erkan' || val === 'yigit') return val;
    return null;
  } catch {
    return null;
  }
}

function saveRememberedUser(key: AccountKey): void {
  try {
    localStorage.setItem(REMEMBERED_USER_KEY, key);
  } catch {
    // Ignore storage issues
  }
}

function clearRememberedUser(): void {
  try {
    localStorage.removeItem(REMEMBERED_USER_KEY);
  } catch {
    // Ignore storage issues
  }
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [rememberedUsername, setRememberedUsername] = useState<AccountKey | null>(() =>
    readRememberedUser()
  );
  const [selectedUsername, setSelectedUsername] = useState<AccountKey>(
    () => readRememberedUser() ?? 'erkan'
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const selectedAccount =
    ACCOUNTS.find((a) => a.username === (rememberedUsername ?? selectedUsername)) ?? ACCOUNTS[0];

  const handleSelectAccount = (nextUsername: AccountKey) => {
    setSelectedUsername(nextUsername);
    setPassword('');
    setError('');
    window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  };

  const handleForgetUser = () => {
    clearRememberedUser();
    setRememberedUsername(null);
    setPassword('');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Lütfen şifrenizi girin.');
      passwordInputRef.current?.focus();
      return;
    }
    const targetUser = rememberedUsername ?? selectedUsername;
    setSubmitting(true);
    setError('');
    try {
      const authedUser = await loginWithPassword(targetUser, password);
      saveRememberedUser(targetUser);
      setRememberedUsername(targetUser);
      onAuthenticated(authedUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    setError('');
    try {
      const authedUser = await loginWithGoogle();
      onAuthenticated(authedUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google ile giriş yapılamadı.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-[440px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <NexusLogo size={44} />
        </div>

        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 sm:p-7 space-y-5">
          {rememberedUsername ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <AvatarImage
                  src={selectedAccount.avatar}
                  alt={selectedAccount.name}
                  fallbackText={selectedAccount.name}
                  sizeClass="h-12 w-12 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--ink)] truncate">
                    {selectedAccount.name}
                  </div>
                  <div className="text-xs text-[var(--muted)] truncate">{selectedAccount.role}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleForgetUser}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--ink)]/40 transition-colors shrink-0"
                title="Seçili kullanıcıyı unut ve değiştir"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unut</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Hesap seçimi">
              {ACCOUNTS.map((acct) => {
                const selected = selectedUsername === acct.username;
                return (
                  <button
                    key={acct.username}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectAccount(acct.username)}
                    className={`rounded-2xl border p-3.5 transition-all flex flex-col items-center justify-center text-center gap-2.5 ${
                      selected
                        ? 'border-[var(--ink)] bg-[var(--surface-2)] ring-2 ring-[var(--ink)]/15'
                        : 'border-[var(--line)] bg-[var(--bg)] hover:border-[var(--ink)]/35 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <AvatarImage
                      src={acct.avatar}
                      alt={acct.name}
                      fallbackText={acct.name}
                      sizeClass="h-12 w-12"
                    />
                    <div className="min-w-0 w-full text-center">
                      <div className="text-sm font-semibold text-[var(--ink)] text-center truncate">
                        {acct.name}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] truncate mt-0.5">
                        {acct.role}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--muted)]"
                aria-hidden="true"
              />
              <input
                ref={passwordInputRef}
                id="login-password"
                aria-label={`${selectedAccount.name} şifresi`}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder={`${selectedAccount.shortName} şifresi`}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] pl-10 pr-11 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--ink)] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300 leading-relaxed"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || googleLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--ink)] px-4 py-3 text-sm font-semibold text-[var(--bg)] hover:opacity-92 disabled:opacity-55 transition-opacity"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Giriş yapılıyor...</span>
                </>
              ) : (
                <>
                  <span>Giriş Yap</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div className="pt-1 border-t border-[var(--line)] flex items-center justify-center">
            <button
              type="button"
              disabled={submitting || googleLoading}
              onClick={() => {
                void handleGoogleLogin();
              }}
              className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50 transition-colors"
            >
              {googleLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <span>Alternatif: Google hesabı ile giriş yap</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
