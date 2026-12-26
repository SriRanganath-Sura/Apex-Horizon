import { GRAPHICS_PRESETS } from '../game/constants';
import type { GraphicsQuality, GraphicsSettings } from '../types/game';

interface SettingsModalProps {
  settings: GraphicsSettings;
  driverName: string;
  onChangeSettings: (next: GraphicsSettings) => void;
  onChangeDriverName: (name: string) => void;
  onClose: () => void;
}

export function SettingsModal({
  settings,
  driverName,
  onChangeSettings,
  onChangeDriverName,
  onClose,
}: SettingsModalProps) {
  const applyPreset = (quality: GraphicsQuality) => {
    onChangeSettings({
      ...settings,
      ...GRAPHICS_PRESETS[quality],
    });
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div className="w-full max-w-lg rounded-lg border border-white/15 bg-[#0c1320] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-xl font-extrabold tracking-wide text-white">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-3 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* Driver profile name */}
          <div className="space-y-1.5">
            <label htmlFor="driver-name" className="text-xs font-medium text-slate-300">
              Driver Name
            </label>
            <input
              id="driver-name"
              type="text"
              maxLength={24}
              value={driverName}
              onChange={(e) => onChangeDriverName(e.target.value)}
              className="w-full rounded-md border border-white/15 bg-[#070b12] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          {/* Graphics quality presets */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-300">Graphics Preset</div>
            <div className="grid grid-cols-4 gap-2">
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => applyPreset(q)}
                  className={`rounded-md border py-2 text-xs font-semibold capitalize transition-colors ${
                    settings.quality === q
                      ? 'border-amber-400 bg-amber-500/20 text-white'
                      : 'border-white/12 bg-[#070b12] text-slate-300 hover:border-white/30'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Resolution scaling */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="res-scale" className="text-slate-300">
                Resolution Scale
              </label>
              <span className="font-display tabular-nums text-amber-400">
                {Math.round(settings.resolutionScale * 100)}%
              </span>
            </div>
            <input
              id="res-scale"
              type="range"
              min={0.6}
              max={1.4}
              step={0.05}
              value={settings.resolutionScale}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  resolutionScale: parseFloat(e.target.value),
                })
              }
              className="race-slider"
            />
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <ToggleOption
              label="Shadows"
              checked={settings.shadows}
              onChange={(v) => onChangeSettings({ ...settings, shadows: v })}
            />
            <ToggleOption
              label="Particles"
              checked={settings.particles}
              onChange={(v) => onChangeSettings({ ...settings, particles: v })}
            />
            <ToggleOption
              label="Reflections"
              checked={settings.reflections}
              onChange={(v) => onChangeSettings({ ...settings, reflections: v })}
            />
            <div className="flex items-center justify-between rounded-md border border-white/10 bg-[#070b12] px-3 py-2">
              <span className="text-slate-300">Speed Unit</span>
              <button
                type="button"
                onClick={() =>
                  onChangeSettings({
                    ...settings,
                    speedUnit: settings.speedUnit === 'kmh' ? 'mph' : 'kmh',
                  })
                }
                className="font-display font-bold text-amber-400"
              >
                {settings.speedUnit === 'kmh' ? 'KM/H' : 'MPH'}
              </button>
            </div>
          </div>

          {/* Audio sliders */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor="vol-master" className="text-slate-300">
                  Master Volume
                </label>
                <span className="tabular-nums text-slate-400">
                  {Math.round(settings.masterVolume * 100)}%
                </span>
              </div>
              <input
                id="vol-master"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(e) =>
                  onChangeSettings({ ...settings, masterVolume: parseFloat(e.target.value) })
                }
                className="race-slider"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <label htmlFor="vol-sfx" className="text-slate-300">
                  Engine & SFX
                </label>
                <span className="tabular-nums text-slate-400">
                  {Math.round(settings.sfxVolume * 100)}%
                </span>
              </div>
              <input
                id="vol-sfx"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sfxVolume}
                onChange={(e) =>
                  onChangeSettings({ ...settings, sfxVolume: parseFloat(e.target.value) })
                }
                className="race-slider"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ToggleOption({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between rounded-md border border-white/10 bg-[#070b12] px-3 py-2 text-left transition-colors hover:border-white/25"
    >
      <span className="text-slate-300">{label}</span>
      <span className={`font-semibold ${checked ? 'text-amber-400' : 'text-slate-500'}`}>
        {checked ? 'On' : 'Off'}
      </span>
    </button>
  );
}
