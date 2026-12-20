import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          compact
            ? 'pro-btn h-8 px-3 text-xs w-full justify-start'
            : 'pro-btn pro-btn-primary'
        }
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Uygulamayı Yükle</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={
          compact
            ? 'pro-btn h-8 px-3 text-xs w-full justify-start'
            : 'pro-btn'
        }
      >
        <Smartphone className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        <span>{isIOS ? 'iOS’a Yükle' : 'Cihaza Yükle (PWA)'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#161a2b]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="pro-card w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-4">
              <h3 id="pwa-guide-title" className="font-head font-bold text-lg text-[var(--ink)]">
                Meridyen’i Cihazınıza Yükleyin
              </h3>
              <button
                type="button"
                aria-label="Yükleme rehberini kapat"
                onClick={() => setShowGuide(false)}
                className="pro-icon-btn w-8 h-8"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-4 space-y-2 text-sm leading-relaxed text-[var(--ink-2)] list-decimal list-inside">
                <li>Safari araç çubuğundaki <strong>Paylaş</strong> düğmesine dokunun.</li>
                <li>Aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğini seçin.</li>
                <li>Sağ üstten <strong>Ekle</strong> diyerek tam ekran uygulama olarak açın.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2 text-sm leading-relaxed text-[var(--ink-2)] list-decimal list-inside">
                <li>Tarayıcı adres çubuğunun sağındaki <strong>Yükle</strong> simgesine tıklayın.</li>
                <li>Veya tarayıcı menüsünden <strong>Uygulamayı yükle / Ana ekrana ekle</strong> seçeneğini kullanın.</li>
                <li>Çevrimdışı destek ve masaüstü kısayolu otomatik etkinleşir.</li>
              </ol>
            )}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="pro-btn pro-btn-primary"
              >
                Tamam
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
