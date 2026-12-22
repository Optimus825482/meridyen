import React, { useEffect, useRef } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type { PendingAppUpdate } from '../utils/appUpdater';

interface AppUpdateDialogProps {
  update: PendingAppUpdate | null;
  isUpdating: boolean;
  onConfirm: () => void;
}

export const AppUpdateDialog: React.FC<AppUpdateDialogProps> = ({
  update,
  isUpdating,
  onConfirm,
}) => {
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!update) return;
    const focusTimer = window.setTimeout(() => {
      confirmBtnRef.current?.focus();
    }, 30);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !isUpdating) {
        event.preventDefault();
        onConfirm();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [update, isUpdating, onConfirm]);

  if (!update) return null;

  const hasVersionTransition =
    Boolean(update.previousVersion) && update.previousVersion !== update.version;
  const versionLabel = hasVersionTransition
    ? `v${update.previousVersion} → v${update.version}`
    : `v${update.version}`;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[3px]"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="app-update-dialog-title"
      aria-describedby="app-update-dialog-description"
    >
      <div
        className="pro-card meridyen-panel-enter w-full max-w-md p-6 space-y-5 border-[var(--accent)]/40 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/12 text-[var(--accent)]">
            <RefreshCw
              className={`h-5 w-5 ${isUpdating ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2
                id="app-update-dialog-title"
                className="text-base font-semibold tracking-tight text-[var(--ink)]"
              >
                Uygulama Güncellendi
              </h2>
              <span className="font-mono text-xs font-semibold text-[var(--accent)] tabular-nums">
                {versionLabel}
              </span>
            </div>
            <p
              id="app-update-dialog-description"
              className="text-sm leading-relaxed text-[var(--muted)]"
            >
              Yeni bir sürüm hazır. &ldquo;Tamam&rdquo; butonuna bastığınızda önbellek ve Service
              Worker sıfırlanarak uygulama güncel haliyle yeniden yüklenir.
            </p>
            <p className="text-xs text-[var(--muted)]/85">
              Oturumunuz ve kayıtlı verileriniz korunur.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[var(--line)] pt-4">
          <button
            ref={confirmBtnRef}
            type="button"
            disabled={isUpdating}
            onClick={onConfirm}
            className="inline-flex h-9 min-w-[104px] items-center justify-center gap-2 rounded-[12px] bg-[var(--accent)] px-5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
          >
            {isUpdating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Yenileniyor...</span>
              </>
            ) : (
              <span>Tamam</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
