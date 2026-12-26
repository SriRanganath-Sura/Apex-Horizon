import { WEATHER_PRESETS } from './constants';
import { clamp } from './math';
import type { CarTuning, DerivedCarPhysics, SpoilerStyle, WeatherId } from '../types/game';

const SPOILER_DOWNFORCE: Record<SpoilerStyle, number> = {
  none: 0,
  ducktail: 0.35,
  'gt-wing': 0.72,
  'hyper-aero': 1.0,
};

/**
 * Pure conversion from Garage tuning sliders + spoiler aero + weather conditions
 * into real driving physics parameters and 0..100 UI ratings.
 */
export function computeCarPhysics(
  tuning: CarTuning,
  spoiler: SpoilerStyle = 'gt-wing',
  weatherId: WeatherId = 'day'
): DerivedCarPhysics {
  const weather = WEATHER_PRESETS[weatherId] ?? WEATHER_PRESETS.day;
  const aero = SPOILER_DOWNFORCE[spoiler] ?? 0;

  const g = clamp(tuning.gearRatio, 0, 1);
  const s = clamp(tuning.suspensionStiffness, 0, 1);
  const tp = clamp(tuning.tirePressure, 0, 1);
  const bb = clamp(tuning.brakeBias, 0, 1);
  const nc = clamp(tuning.nitroCapacity, 0, 1);

  // Tall gear ratio increases top speed (~265 to 342 km/h) but trims low-end acceleration
  const maxSpeed = 73.5 + g * 21.5 - aero * 2.2;
  const accelForce = 29.5 + (1 - g) * 9.5 + aero * 0.4;

  // Tire pressure: lower = stickier cornering; higher = easier drift/slip angle
  const baseGripLat = 13.8 + (1 - tp) * 4.2 + s * 1.4 + aero * 2.1;
  const gripLat = baseGripLat * weather.gripMultiplier;
  const gripLong = (11.5 + (1 - tp) * 2.0 + aero * 0.8) * weather.gripMultiplier;

  // Stiffer suspension sharpens turn-in yaw authority
  const turnRate = 2.05 + s * 0.55 + (1 - bb) * 0.22;

  // Brake bias: higher front bias = stronger straight-line braking & stability
  const brakeForce = (34.0 + bb * 8.0 + aero * 2.8) * weather.brakeMultiplier;
  const brakeBiasFront = 0.35 + bb * 0.4;

  // Drift factor: higher tire pressure makes tail slide further cleanly
  const driftFactor = 0.32 + tp * 0.16;

  // Nitro tuning: larger tank lasts longer, smaller tank charges faster and hits slightly harder
  const nitroMax = 75 + nc * 75; // 75..150 units
  const nitroPower = 18.5 + (1 - nc) * 5.0; // m/s^2 boost
  const nitroDrainRate = 28 - nc * 7.5; // units/s
  const nitroRechargeRate = 17 + (1 - nc) * 8.0; // units/s while drifting

  const suspensionFreq = 5.5 + s * 6.5;
  const suspensionDamp = 0.9 + s * 0.55;

  // 0..100 Ratings normalized against practical limits
  const ratings = {
    topSpeed: Math.round(clamp(((maxSpeed - 68) / 30) * 100, 18, 99)),
    acceleration: Math.round(clamp(((accelForce - 24) / 18) * 100, 20, 99)),
    handling: Math.round(clamp(((baseGripLat - 12) / 10.5) * 100, 22, 99)),
    braking: Math.round(clamp(((34 + bb * 8 + aero * 2.8 - 30) / 18) * 100, 24, 99)),
    nitro: Math.round(clamp(((nitroMax - 65) / 95) * 100, 25, 99)),
  };

  return {
    maxSpeed,
    accelForce,
    brakeForce,
    gripLat,
    gripLong,
    turnRate,
    driftFactor,
    nitroMax,
    nitroPower,
    nitroRechargeRate,
    nitroDrainRate,
    suspensionFreq,
    suspensionDamp,
    brakeBiasFront,
    ratings,
  };
}

export function formatTimeMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00.00';
  const clamped = Math.max(0, Math.round(ms));
  const minutes = Math.floor(clamped / 60000);
  const seconds = Math.floor((clamped % 60000) / 1000);
  const hundredths = Math.floor((clamped % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}
