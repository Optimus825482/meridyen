import React, { useRef, useState } from 'react';
import { ArrowRight, Eye, EyeOff, Loader2, Lock } from 'lucide-react';
import { loginWithPassword } from '../lib/firebase';
import { AVATAR_DEV1, AVATAR_DEV2, type AuthUser } from '../types';
import { AvatarImage } from './AvatarImage';
import { NexusLogo } from './NexusLogo';

interface LoginScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

const ACCOUNTS = [
  {
    username: 'erkan',
    name: 'Erkan Erdem',
    shortName: 'Erkan',
    role: 'Sistem & Backend',
    city: 'İstanbul',
    avatar: AVATAR_DEV1,
  },
  {
    username: 'yigit',
    name: 'Yiğit Avcı',
    shortName: 'Yiğit',
    role: 'Ürün & Arayüz',
    city: 'Lefkoşa',
    avatar: AVATAR_DEV2,
  },
] as const;

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [selectedUsername, setSelectedUsername] = useState<'erkan' | 'yigit'>('erkan');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const selectedAccount = ACCOUNTS.find((a) => a.username === selectedUsername) ?? ACCOUNTS[0];

  const handleSelectAccount = (nextUsername: 'erkan' | 'yigit') => {
    setSelectedUsername(nextUsername);
    setPassword('');
    setError('');
    window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Lütfen şifrenizi girin.');
      passwordInputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const authedUser = await loginWithPassword(selectedUsername, password);
      onAuthenticated(authedUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-[440px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <NexusLogo size={44} />
        </div>

        <div className="rounded-[22px] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)] p-6 sm:p-7 space-y-5">
          <div>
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
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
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
                  placeholder="Şifrenizi girin"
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
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--ink)] px-4 py-3 text-sm font-semibold text-[var(--bg)] hover:opacity-92 disabled:opacity-55 transition-opacity"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Giriş yapılıyor...</span>
                </>
              ) : (
                <>
                  <span>LOGIN</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
