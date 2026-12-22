import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Check,
  LampDesk,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  OFFICE_CAMERA_PRESETS,
  shortDeskLabel,
  type OfficeHotspotId,
} from '../../utils/officeSceneData';
import {
  countActiveAccessories,
  DESK_FINISH_OPTIONS,
  LIGHTING_MOOD_OPTIONS,
  type CustomCameraPreset,
  type DeskWoodFinish,
  type LightingMoodPreset,
  type OfficeAccessoriesConfig,
  type OfficeCustomizationConfig,
} from '../../utils/officeCustomization';

interface OfficeCustomizationModalProps {
  open: boolean;
  config: OfficeCustomizationConfig;
  activePreset: OfficeHotspotId;
  dev1Name: string;
  dev2Name: string;
  onClose: () => void;
  onChange: (next: OfficeCustomizationConfig) => void;
  onReset: () => void;
  onPreviewPreset: (presetId: OfficeHotspotId) => void;
  onPreviewCustomCamera: (preset: CustomCameraPreset) => void;
  onCaptureCurrentCamera: (label: string) => void;
}

type ModalTab = 'lighting' | 'camera' | 'accessories';

const ACCESSORY_ITEMS: Array<{
  key: keyof OfficeAccessoriesConfig;
  label: string;
  description: string;
}> = [
  {
    key: 'dualMonitors',
    label: 'Çift Monitör Kurulumu',
    description: 'Kişisel masalara dikey ikinci geliştirici ekranı ekler',
  },
  {
    key: 'deskSpeaker',
    label: 'Stüdyo Hoparlörü',
    description: 'Ortak masa köşesinde ceviz-pirinç Bluetooth hoparlör',
  },
  {
    key: 'deskLamps',
    label: 'Masa Lambaları',
    description: 'Ortak masa mimar lambası ve kişisel çalışma lambaları',
  },
  {
    key: 'coffeeMugs',
    label: 'Kahve Kupaları & Buhar',
    description: 'Masalardaki seramik kupalar ve yükselen sıcak buhar',
  },
  {
    key: 'blueprintRoll',
    label: 'Çizim Rulosu & Kağıtlar',
    description: 'Ortak masadaki proje rulosu ve taslak desteleri',
  },
  {
    key: 'studioPlants',
    label: 'Ofis Bitkileri & Sukulentler',
    description: 'Köşe saksı bitkileri ve masaüstü sukulentler',
  },
  {
    key: 'bookshelfVinyl',
    label: 'Kitaplık & Plak Çalar',
    description: 'Sol duvardaki kitaplık ve dönen pikap ünitesi',
  },
  {
    key: 'studioCat',
    label: 'Stüdyo Kedisi',
    description: 'Halı köşesinde uyuyan tekir ofis kedisi',
  },
  {
    key: 'pendantLamp',
    label: 'Tavan Sarkıt Lamba',
    description: 'Ortak masa üzerindeki pirinç tavan lambası',
  },
  {
    key: 'wallClock',
    label: 'Duvar Saati',
    description: 'Sol duvardaki hareketli analog stüdyo saati',
  },
];

const CAMERA_PRESET_ORDER: OfficeHotspotId[] = [
  'overview',
  'shared_desk',
  'dev1_desk',
  'dev2_desk',
  'projects_board',
  'timeline_board',
  'todo_board',
];

export const OfficeCustomizationModal: React.FC<OfficeCustomizationModalProps> = ({
  open,
  config,
  activePreset,
  dev1Name,
  dev2Name,
  onClose,
  onChange,
  onReset,
  onPreviewPreset,
  onPreviewCustomCamera,
  onCaptureCurrentCamera,
}) => {
  const [tab, setTab] = useState<ModalTab>('lighting');
  const [customCamLabel, setCustomCamLabel] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const accessoryCounts = countActiveAccessories(config.accessories);

  const presetLabel = (id: OfficeHotspotId) => {
    if (id === 'dev1_desk') return `${shortDeskLabel(dev1Name)} Masası`;
    if (id === 'dev2_desk') return `${shortDeskLabel(dev2Name)} Masası`;
    return OFFICE_CAMERA_PRESETS[id].label;
  };

  const setLightingMood = (lightingMood: LightingMoodPreset) => {
    onChange({ ...config, lightingMood });
  };

  const setDeskFinish = (deskFinish: DeskWoodFinish) => {
    onChange({ ...config, deskFinish });
  };

  const toggleAccessory = (key: keyof OfficeAccessoriesConfig) => {
    onChange({
      ...config,
      accessories: {
        ...config.accessories,
        [key]: !config.accessories[key],
      },
    });
  };

  const setAllAccessories = (enabled: boolean) => {
    onChange({
      ...config,
      accessories: {
        deskLamps: enabled,
        coffeeMugs: enabled,
        blueprintRoll: enabled,
        studioPlants: enabled,
        bookshelfVinyl: enabled,
        studioCat: enabled,
        pendantLamp: enabled,
        wallClock: enabled,
        dualMonitors: enabled,
        deskSpeaker: enabled,
      },
    });
  };

  const handleSaveCustomCamera = (e: React.FormEvent) => {
    e.preventDefault();
    const label = customCamLabel.trim() || `Özel Açı #${config.customCameras.length + 1}`;
    onCaptureCurrentCamera(label);
    setCustomCamLabel('');
  };

  const handleDeleteCustomCamera = (id: string) => {
    onChange({
      ...config,
      customCameras: config.customCameras.filter((c) => c.id !== id),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-[#141726]/35 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="office-custom-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:w-[420px] max-h-[86dvh] sm:max-h-full flex flex-col rounded-t-[22px] sm:rounded-[20px] border border-[var(--line)] bg-[var(--surface)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
              <h2
                id="office-custom-modal-title"
                className="text-base font-semibold tracking-tight text-[var(--ink)]"
              >
                3D Ofis Özelleştirme
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Işık, kamera açıları ve masa aksesuarlarını canlı olarak değiştirin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Özelleştirme penceresini kapat"
            className="pro-icon-btn w-8 h-8 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Category Tabs */}
        <div className="px-5 pt-3.5 pb-2">
          <div
            className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-2)] p-1"
            role="tablist"
            aria-label="Özelleştirme kategorileri"
          >
            {[
              { id: 'lighting' as const, label: 'Işık', icon: Sun },
              { id: 'camera' as const, label: 'Kamera', icon: Camera },
              { id: 'accessories' as const, label: 'Aksesuar', icon: LampDesk },
            ].map((item) => {
              const Icon = item.icon;
              const selected = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-5">
          {/* TAB 1: LIGHTING */}
          {tab === 'lighting' && (
            <>
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[var(--ink)]">Işık Ortamı</div>
                <div className="space-y-2">
                  {LIGHTING_MOOD_OPTIONS.map((mood) => {
                    const selected = config.lightingMood === mood.id;
                    return (
                      <button
                        key={mood.id}
                        type="button"
                        onClick={() => setLightingMood(mood.id)}
                        className={`w-full flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--bg)]'
                            : 'border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--bg)]'
                        }`}
                      >
                        <div className="flex items-center -space-x-1.5 shrink-0" aria-hidden="true">
                          <span
                            className="h-5 w-5 rounded-full border border-black/15"
                            style={{ backgroundColor: mood.swatch[0] }}
                          />
                          <span
                            className="h-5 w-5 rounded-full border border-black/15"
                            style={{ backgroundColor: mood.swatch[1] }}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--ink)]">{mood.label}</div>
                          <div className="text-[11px] text-[var(--muted)] truncate">{mood.subtitle}</div>
                        </div>
                        {selected && <Check className="h-4 w-4 text-[var(--accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 border-t border-[var(--line)] pt-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="office-exposure-slider" className="font-medium text-[var(--ink)]">
                      Genel Pozlama
                    </label>
                    <span className="font-mono text-[var(--muted)] tabular-nums">
                      {Math.round(config.exposure * 100)}%
                    </span>
                  </div>
                  <input
                    id="office-exposure-slider"
                    type="range"
                    min={0.7}
                    max={1.3}
                    step={0.05}
                    value={config.exposure}
                    onChange={(e) => onChange({ ...config, exposure: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="office-lamp-slider" className="font-medium text-[var(--ink)]">
                      Masa &amp; Sarkıt Lamba Gücü
                    </label>
                    <span className="font-mono text-[var(--muted)] tabular-nums">
                      {config.lampIntensity === 0 ? 'Kapalı' : `${Math.round(config.lampIntensity * 100)}%`}
                    </span>
                  </div>
                  <input
                    id="office-lamp-slider"
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={config.lampIntensity}
                    onChange={(e) => onChange({ ...config, lampIntensity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2.5 cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--ink)]">
                      Pencere Işık Hüzmeleri &amp; Atmosfer
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Sağ pencereden süzülen ışık ve hafif toz zerreleri
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.sunbeamsEnabled}
                    onChange={(e) => onChange({ ...config, sunbeamsEnabled: e.target.checked })}
                    className="h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                  />
                </label>
              </div>
            </>
          )}

          {/* TAB 2: CAMERA PRESETS */}
          {tab === 'camera' && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--ink)]">Kamera Önayarları</span>
                  <span className="text-[11px] text-[var(--muted)]">Tıklayınca anında geçer</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {CAMERA_PRESET_ORDER.map((id) => {
                    const isCurrent = activePreset === id;
                    const isDefault = config.defaultCameraPreset === id;
                    return (
                      <div
                        key={id}
                        className={`rounded-xl border p-2.5 space-y-1.5 transition-colors ${
                          isCurrent
                            ? 'border-[var(--accent)] bg-[var(--bg)]'
                            : 'border-[var(--line)] bg-[var(--surface)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPreviewPreset(id)}
                          className="w-full text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)] transition-colors truncate"
                        >
                          {presetLabel(id)}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onChange({ ...config, defaultCameraPreset: id });
                            onPreviewPreset(id);
                          }}
                          className={`text-[11px] font-medium transition-colors ${
                            isDefault
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {isDefault ? 'Açılış açısı' : 'Açılış yap'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 border-t border-[var(--line)] pt-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="office-fov-slider" className="font-medium text-[var(--ink)]">
                      Lens Açısı (FOV)
                    </label>
                    <span className="font-mono text-[var(--muted)] tabular-nums">
                      {config.fovOffset > 0 ? `+${config.fovOffset}°` : `${config.fovOffset}°`}
                    </span>
                  </div>
                  <input
                    id="office-fov-slider"
                    type="range"
                    min={-10}
                    max={14}
                    step={1}
                    value={config.fovOffset}
                    onChange={(e) => onChange({ ...config, fovOffset: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                  <div className="flex justify-between text-[10px] text-[var(--muted)]">
                    <span>Dar / Odaklı</span>
                    <span>Standart</span>
                    <span>Geniş Stüdyo</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="office-orbit-slider" className="font-medium text-[var(--ink)]">
                      Yavaş Otomatik Dönüş
                    </label>
                    <span className="font-mono text-[var(--muted)] tabular-nums">
                      {config.autoOrbitSpeed === 0 ? 'Kapalı' : `${config.autoOrbitSpeed.toFixed(1)}x`}
                    </span>
                  </div>
                  <input
                    id="office-orbit-slider"
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.1}
                    value={config.autoOrbitSpeed}
                    onChange={(e) =>
                      onChange({ ...config, autoOrbitSpeed: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--ink)]">Özel Kayıtlı Açılar</span>
                  <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                    {config.customCameras.length} / 4
                  </span>
                </div>

                <form onSubmit={handleSaveCustomCamera} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customCamLabel}
                    onChange={(e) => setCustomCamLabel(e.target.value)}
                    placeholder="Örn. Tahta Yakın Çekim"
                    maxLength={32}
                    disabled={config.customCameras.length >= 4}
                    className="flex-1 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--ink)] disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={config.customCameras.length >= 4}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-medium text-[var(--bg)] hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Açıyı Kaydet</span>
                  </button>
                </form>

                {config.customCameras.length === 0 ? (
                  <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                    Ofisi fareyle istediğiniz açıya çevirip buradan özel kamera önayarı olarak kaydedebilirsiniz.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {config.customCameras.map((cam) => (
                      <div
                        key={cam.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => onPreviewCustomCamera(cam)}
                          className="min-w-0 flex-1 text-left text-xs font-medium text-[var(--ink)] hover:text-[var(--accent)] truncate"
                        >
                          {cam.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomCamera(cam.id)}
                          aria-label={`${cam.label} açısını sil`}
                          className="p-1 text-[var(--muted)] hover:text-red-600 rounded shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 3: DESK ACCESSORIES */}
          {tab === 'accessories' && (
            <>
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[var(--ink)]">Masa Yüzeyi</div>
                <div className="grid grid-cols-2 gap-2">
                  {DESK_FINISH_OPTIONS.map((finish) => {
                    const selected = config.deskFinish === finish.id;
                    return (
                      <button
                        key={finish.id}
                        type="button"
                        onClick={() => setDeskFinish(finish.id)}
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                          selected
                            ? 'border-[var(--accent)] bg-[var(--bg)]'
                            : 'border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--bg)]'
                        }`}
                      >
                        <span
                          className="h-5 w-5 rounded-md border border-black/15 shrink-0"
                          style={{ backgroundColor: finish.swatch }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-medium text-[var(--ink)] truncate flex-1">
                          {finish.label}
                        </span>
                        {selected && <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    Aksesuarlar ({accessoryCounts.active} / {accessoryCounts.total})
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setAllAccessories(true)}
                      className="font-medium text-[var(--accent)] hover:underline"
                    >
                      Hepsini Aç
                    </button>
                    <span className="text-[var(--muted)]" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setAllAccessories(false)}
                      className="font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      Minimal
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--bg)]">
                  {ACCESSORY_ITEMS.map((item) => {
                    const checked = config.accessories[item.key];
                    return (
                      <label
                        key={item.key}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-[var(--surface)]/70 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--ink)]">{item.label}</div>
                          <div className="text-[11px] text-[var(--muted)] leading-snug">
                            {item.description}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAccessory(item.key)}
                          className="h-4 w-4 rounded accent-[var(--accent)] shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--surface)] px-5 py-3.5">
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Varsayılana Sıfırla</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-4 py-1.5 text-xs font-semibold text-[var(--bg)] hover:opacity-90 transition-opacity"
          >
            <span>Tamam</span>
          </button>
        </div>
      </div>
    </div>
  );
};
