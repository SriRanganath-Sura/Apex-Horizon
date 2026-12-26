import { useState } from 'react';
import {
  PAINT_SWATCHES,
  RIM_COLORS,
  RIM_OPTIONS,
  SPOILER_OPTIONS,
} from '../game/constants';
import { computeCarPhysics } from '../game/tuning';
import type { CarConfig, PaintFinish, WeatherId } from '../types/game';

interface GaragePanelProps {
  car: CarConfig;
  weatherId: WeatherId;
  onChangeCar: (next: CarConfig) => void;
  onBack: () => void;
  onRace: () => void;
}

export function GaragePanel({
  car,
  weatherId,
  onChangeCar,
  onBack,
  onRace,
}: GaragePanelProps) {
  const [tab, setTab] = useState<'visuals' | 'tuning'>('visuals');
  const [collapsed, setCollapsed] = useState(false);

  const physics = computeCarPhysics(car.tuning, car.visuals.spoiler, weatherId);

  const updateVisual = <K extends keyof CarConfig['visuals']>(
    key: K,
    value: CarConfig['visuals'][K]
  ) => {
    onChangeCar({
      ...car,
      visuals: { ...car.visuals, [key]: value },
    });
  };

  const updateTuning = <K extends keyof CarConfig['tuning']>(
    key: K,
    value: CarConfig['tuning'][K]
  ) => {
    onChangeCar({
      ...car,
      tuning: { ...car.tuning, [key]: value },
    });
  };

  const stats = [
    { label: 'Top Speed', value: physics.ratings.topSpeed, detail: `${Math.round(physics.maxSpeed * 3.6)} km/h` },
    { label: 'Acceleration', value: physics.ratings.acceleration, detail: `${physics.accelForce.toFixed(1)} m/s²` },
    { label: 'Handling', value: physics.ratings.handling, detail: `${physics.gripLat.toFixed(1)} g` },
    { label: 'Braking', value: physics.ratings.braking, detail: `${Math.round(physics.brakeBiasFront * 100)}% F` },
    { label: 'Nitro', value: physics.ratings.nitro, detail: `${Math.round(physics.nitroMax)} cap` },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 md:p-6">
      {/* Minimal top header */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto">
          <div className="font-display text-2xl font-extrabold tracking-wide text-white hud-text-shadow">
            {car.name}
          </div>
          <div className="text-xs text-slate-300 hud-text-shadow">
            Drag viewport to orbit · Changes apply immediately
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="whitespace-nowrap shrink-0 rounded-md border border-white/20 bg-[#0b111c]/88 px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-white/40 hover:text-white"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onRace}
            className="whitespace-nowrap shrink-0 rounded-md bg-amber-500 px-5 py-2 font-display text-xs font-extrabold tracking-wider text-slate-950 transition-colors hover:bg-amber-400"
          >
            Save & Race
          </button>
        </div>
      </div>

      {/* Collapsible bottom dock keeping central 3D car 100% unobstructed */}
      <div className="pointer-events-auto mx-auto w-full max-w-4xl">
        <div className="mb-1.5 flex items-center justify-center">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-t-md border border-b-0 border-white/15 bg-[#0b111c]/90 px-4 py-1 text-xs font-medium text-slate-300 hover:text-white"
          >
            {collapsed ? '▴ Show Garage Controls' : '▾ Hide Controls'}
          </button>
        </div>

        {!collapsed && (
          <div className="rounded-lg border border-white/15 bg-[#0b111c]/92 p-4 shadow-2xl">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
              {/* Left: tabs + controls */}
              <div className="flex-1 space-y-4">
                <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
                  <button
                    type="button"
                    onClick={() => setTab('visuals')}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      tab === 'visuals'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    Visuals
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('tuning')}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      tab === 'tuning'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    Performance Tuning
                  </button>
                </div>

                {tab === 'visuals' ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {/* Paint swatches */}
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-slate-300">Body Paint</div>
                      <div className="flex flex-wrap gap-2">
                        {PAINT_SWATCHES.map((sw) => {
                          const active = car.visuals.paintColor.toLowerCase() === sw.hex.toLowerCase();
                          return (
                            <button
                              key={sw.hex}
                              type="button"
                              aria-label={`Paint ${sw.name}`}
                              title={sw.name}
                              onClick={() => updateVisual('paintColor', sw.hex)}
                              className={`h-7 w-7 rounded-md border-2 transition-transform hover:scale-110 ${
                                active ? 'border-white scale-110' : 'border-white/20'
                              }`}
                              style={{ backgroundColor: sw.hex }}
                            />
                          );
                        })}
                      </div>
                      <div className="flex gap-1.5 pt-1">
                        {(['metallic', 'matte', 'pearl'] as PaintFinish[]).map((fin) => (
                          <button
                            key={fin}
                            type="button"
                            onClick={() => updateVisual('finish', fin)}
                            className={`rounded px-2.5 py-1 text-xs capitalize transition-colors ${
                              car.visuals.finish === fin
                                ? 'bg-white/15 font-semibold text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {fin}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Rims & Spoiler */}
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-300">Rims</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {RIM_OPTIONS.map((rim) => (
                            <button
                              key={rim.id}
                              type="button"
                              onClick={() => updateVisual('rimStyle', rim.id)}
                              className={`rounded border px-2 py-1 text-xs transition-colors ${
                                car.visuals.rimStyle === rim.id
                                  ? 'border-amber-400 bg-amber-500/20 text-white'
                                  : 'border-white/10 text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {rim.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-1.5 pt-0.5">
                          {RIM_COLORS.map((rc) => (
                            <button
                              key={rc.hex}
                              type="button"
                              aria-label={`Rim color ${rc.name}`}
                              title={rc.name}
                              onClick={() => updateVisual('rimColor', rc.hex)}
                              className={`h-5 w-5 rounded border ${
                                car.visuals.rimColor.toLowerCase() === rc.hex.toLowerCase()
                                  ? 'border-white scale-110'
                                  : 'border-white/25'
                              }`}
                              style={{ backgroundColor: rc.hex }}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-300">Spoiler Aero</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {SPOILER_OPTIONS.map((sp) => (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => updateVisual('spoiler', sp.id)}
                              className={`rounded border px-2 py-1 text-xs transition-colors ${
                                car.visuals.spoiler === sp.id
                                  ? 'border-amber-400 bg-amber-500/20 text-white'
                                  : 'border-white/10 text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {sp.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <TuningSlider
                      id="tune-gear"
                      label="Gear Ratio"
                      leftLabel="Accel"
                      rightLabel="Top Speed"
                      value={car.tuning.gearRatio}
                      onChange={(v) => updateTuning('gearRatio', v)}
                    />
                    <TuningSlider
                      id="tune-susp"
                      label="Suspension Stiffness"
                      leftLabel="Soft"
                      rightLabel="Track Stiff"
                      value={car.tuning.suspensionStiffness}
                      onChange={(v) => updateTuning('suspensionStiffness', v)}
                    />
                    <TuningSlider
                      id="tune-tire"
                      label="Tire Pressure"
                      leftLabel="Max Grip"
                      rightLabel="Drift Slip"
                      value={car.tuning.tirePressure}
                      onChange={(v) => updateTuning('tirePressure', v)}
                    />
                    <TuningSlider
                      id="tune-brake"
                      label="Brake Bias"
                      leftLabel="Rear Loose"
                      rightLabel="Front Stable"
                      value={car.tuning.brakeBias}
                      onChange={(v) => updateTuning('brakeBias', v)}
                    />
                    <div className="sm:col-span-2">
                      <TuningSlider
                        id="tune-nitro"
                        label="Nitro Capacity"
                        leftLabel="Fast Refill"
                        rightLabel="Long Burn"
                        value={car.tuning.nitroCapacity}
                        onChange={(v) => updateTuning('nitroCapacity', v)}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Live performance ratings */}
              <div className="w-full space-y-2 border-t border-white/10 pt-3 lg:w-56 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                <div className="text-xs font-semibold text-slate-200">
                  Performance Specs
                </div>
                {stats.map((st) => (
                  <div key={st.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-slate-300">{st.label}</span>
                      <span className="font-display font-bold text-white">
                        {st.value} <span className="font-sans text-[11px] font-normal text-slate-400">· {st.detail}</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-white/10">
                      <div
                        className="h-full bg-amber-500 transition-all duration-150"
                        style={{ width: `${st.value}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TuningSlider({
  id,
  label,
  leftLabel,
  rightLabel,
  value,
  onChange,
}: {
  id: string;
  label: string;
  leftLabel: string;
  rightLabel: string;
  value: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium text-slate-200">
          {label}
        </label>
        <span className="font-display tabular-nums text-amber-400">
          {Math.round(value * 100)}%
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={0.02}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="race-slider"
      />
      <div className="flex justify-between text-[11px] text-slate-400">
        <span>{leftLabel}</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
}
