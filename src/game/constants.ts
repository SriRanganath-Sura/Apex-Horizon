import type {
  CarConfig,
  GraphicsQuality,
  GraphicsSettings,
  RimStyle,
  SpoilerStyle,
  TrackDefinition,
  TrackId,
  WeatherId,
} from '../types/game';

export const WEATHER_PRESETS: Record<
  WeatherId,
  {
    id: WeatherId;
    label: string;
    skyTop: string;
    skyHorizon: string;
    fogColor: string;
    fogDensity: number;
    sunColor: string;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    envIntensity: number;
    exposure: number;
    gripMultiplier: number;
    brakeMultiplier: number;
    rainIntensity: number;
    headlightsOn: boolean;
  }
> = {
  day: {
    id: 'day',
    label: 'Clear Day',
    skyTop: '#2b63a3',
    skyHorizon: '#b9d8f0',
    fogColor: '#b7d4ec',
    fogDensity: 0.0018,
    sunColor: '#fff3d6',
    sunIntensity: 2.6,
    sunPos: [90, 120, 60],
    hemiSky: '#9ecbff',
    hemiGround: '#544d41',
    hemiIntensity: 1.05,
    envIntensity: 0.85,
    exposure: 1.08,
    gripMultiplier: 1.0,
    brakeMultiplier: 1.0,
    rainIntensity: 0,
    headlightsOn: false,
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset',
    skyTop: '#2e2b5f',
    skyHorizon: '#e98b55',
    fogColor: '#d9885c',
    fogDensity: 0.0023,
    sunColor: '#ffb36b',
    sunIntensity: 2.35,
    sunPos: [-110, 36, 95],
    hemiSky: '#ff9d7a',
    hemiGround: '#2f2930',
    hemiIntensity: 0.9,
    envIntensity: 0.8,
    exposure: 1.12,
    gripMultiplier: 0.98,
    brakeMultiplier: 0.98,
    rainIntensity: 0,
    headlightsOn: true,
  },
  night: {
    id: 'night',
    label: 'Night',
    skyTop: '#070f24',
    skyHorizon: '#233b66',
    fogColor: '#13223d',
    fogDensity: 0.0024,
    sunColor: '#90b8f8',
    sunIntensity: 0.62,
    sunPos: [85, 135, 90],
    hemiSky: '#3b5d96',
    hemiGround: '#0c1220',
    hemiIntensity: 0.52,
    envIntensity: 0.45,
    exposure: 1.0,
    gripMultiplier: 0.96,
    brakeMultiplier: 0.96,
    rainIntensity: 0,
    headlightsOn: true,
  },
  rain: {
    id: 'rain',
    label: 'Rain & Fog',
    skyTop: '#263344',
    skyHorizon: '#596b80',
    fogColor: '#56677b',
    fogDensity: 0.0044,
    sunColor: '#c3d3e5',
    sunIntensity: 1.15,
    sunPos: [40, 100, 30],
    hemiSky: '#7d92ab',
    hemiGround: '#252c36',
    hemiIntensity: 0.92,
    envIntensity: 0.75,
    exposure: 1.05,
    gripMultiplier: 0.72,
    brakeMultiplier: 0.76,
    rainIntensity: 1.0,
    headlightsOn: true,
  },
};

export const PAINT_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Solar Amber', hex: '#f59e0b' },
  { name: 'Corsa Red', hex: '#dc2626' },
  { name: 'Glacier White', hex: '#e5e9f0' },
  { name: 'Obsidian Slate', hex: '#1e2530' },
  { name: 'Azure Drift', hex: '#0284c7' },
  { name: 'Emerald GT', hex: '#059669' },
  { name: 'Titanium Silver', hex: '#94a3b8' },
  { name: 'Burnt Copper', hex: '#c2410c' },
  { name: 'Cobalt Night', hex: '#1d4ed8' },
  { name: 'Champagne Gold', hex: '#d4a359' },
];

export const RIM_OPTIONS: Array<{ id: RimStyle; label: string }> = [
  { id: 'split-spoke', label: 'Split 10-Spoke' },
  { id: 'blade-5', label: 'Forged 5-Blade' },
  { id: 'mesh-gt', label: 'GT Mesh' },
  { id: 'turbo-fan', label: 'Aero Turbofan' },
];

export const SPOILER_OPTIONS: Array<{ id: SpoilerStyle; label: string }> = [
  { id: 'none', label: 'Clean Deck' },
  { id: 'ducktail', label: 'Carbon Ducktail' },
  { id: 'gt-wing', label: 'GT Wing' },
  { id: 'hyper-aero', label: 'Hyper Aero' },
];

export const RIM_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Graphite', hex: '#333b47' },
  { name: 'Alloy Silver', hex: '#cbd5e1' },
  { name: 'Bronze', hex: '#a47e4f' },
  { name: 'Satin Black', hex: '#17191f' },
  { name: 'Racing Gold', hex: '#d9a441' },
];

export const DEFAULT_CAR_CONFIG: CarConfig = {
  id: 'apex-gt-r',
  name: 'Valkyrie GT-R',
  visuals: {
    paintColor: '#f59e0b',
    accentColor: '#111827',
    finish: 'metallic',
    rimStyle: 'split-spoke',
    rimColor: '#cbd5e1',
    caliperColor: '#ef4444',
    spoiler: 'gt-wing',
    windowTint: 0.72,
  },
  tuning: {
    gearRatio: 0.52,
    suspensionStiffness: 0.62,
    tirePressure: 0.42,
    brakeBias: 0.55,
    nitroCapacity: 0.58,
  },
};

export const AI_OPPONENT_CONFIGS: Array<{
  id: string;
  name: string;
  paintColor: string;
  rimColor: string;
  spoiler: SpoilerStyle;
  personality: 'apex' | 'brawler' | 'sprinter';
  skill: number;
}> = [
  {
    id: 'ai-kuro',
    name: 'K. Takahashi',
    paintColor: '#0284c7',
    rimColor: '#cbd5e1',
    spoiler: 'hyper-aero',
    personality: 'apex',
    skill: 0.99,
  },
  {
    id: 'ai-vega',
    name: 'M. Vega',
    paintColor: '#dc2626',
    rimColor: '#d9a441',
    spoiler: 'gt-wing',
    personality: 'sprinter',
    skill: 0.95,
  },
  {
    id: 'ai-lind',
    name: 'E. Lindqvist',
    paintColor: '#e5e9f0',
    rimColor: '#333b47',
    spoiler: 'ducktail',
    personality: 'brawler',
    skill: 0.91,
  },
  {
    id: 'ai-park',
    name: 'S. Park',
    paintColor: '#059669',
    rimColor: '#cbd5e1',
    spoiler: 'gt-wing',
    personality: 'apex',
    skill: 0.97,
  },
  {
    id: 'ai-rossi',
    name: 'L. Rossi',
    paintColor: '#a855f7',
    rimColor: '#d9a441',
    spoiler: 'hyper-aero',
    personality: 'sprinter',
    skill: 0.94,
  },
  {
    id: 'ai-moreau',
    name: 'A. Moreau',
    paintColor: '#ec4899',
    rimColor: '#17191f',
    spoiler: 'ducktail',
    personality: 'brawler',
    skill: 0.92,
  },
  {
    id: 'ai-novak',
    name: 'D. Novak',
    paintColor: '#14b8a6',
    rimColor: '#cbd5e1',
    spoiler: 'gt-wing',
    personality: 'apex',
    skill: 0.89,
  },
];

export const GRAPHICS_PRESETS: Record<GraphicsQuality, Omit<GraphicsSettings, 'masterVolume' | 'sfxVolume' | 'speedUnit'>> = {
  low: {
    quality: 'low',
    resolutionScale: 0.75,
    shadows: false,
    particles: false,
    reflections: false,
    antialiasing: false,
  },
  medium: {
    quality: 'medium',
    resolutionScale: 1.0,
    shadows: true,
    particles: true,
    reflections: false,
    antialiasing: true,
  },
  high: {
    quality: 'high',
    resolutionScale: 1.0,
    shadows: true,
    particles: true,
    reflections: true,
    antialiasing: true,
  },
  ultra: {
    quality: 'ultra',
    resolutionScale: 1.25,
    shadows: true,
    particles: true,
    reflections: true,
    antialiasing: true,
  },
};

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  ...GRAPHICS_PRESETS.high,
  masterVolume: 0.7,
  sfxVolume: 0.85,
  speedUnit: 'kmh',
};

/**
 * Three handcrafted closed-loop racing circuits with generous widths (18-24m),
 * realistic sweeping corners, elevation changes, banking, and zero self-intersections.
 */
export const TRACKS: Record<TrackId, TrackDefinition> = {
  'neon-bay': {
    id: 'neon-bay',
    name: 'Neon Bay Highway',
    region: 'Coastal Expressway',
    description: 'High-speed waterfront sweepers lit by skyline towers and sodium streetlamps.',
    defaultWeather: 'night',
    laps: 3,
    surfaceColor: '#1f2633',
    curbColorA: '#06b6d4',
    curbColorB: '#e2e8f0',
    accentColor: '#06b6d4',
    checkpointCount: 4,
    parLapMs: 36500,
    distanceLabel: '2.4 km',
    controlPoints: [
      { x: 0, y: 0, z: 0, width: 22, bank: 0 },
      { x: 0, y: 0, z: 130, width: 22, bank: 0 },
      { x: 20, y: 1.5, z: 250, width: 21, bank: 0.04 },
      { x: 110, y: 4, z: 325, width: 20, bank: 0.06 },
      { x: 230, y: 2.5, z: 315, width: 22, bank: 0.02 },
      { x: 300, y: 0, z: 230, width: 22, bank: 0.05 },
      { x: 285, y: 0, z: 110, width: 21, bank: 0 },
      { x: 205, y: 2, z: 45, width: 20, bank: -0.04 },
      { x: 235, y: 5, z: -60, width: 20, bank: 0.05 },
      { x: 185, y: 6, z: -175, width: 21, bank: 0.06 },
      { x: 70, y: 2.5, z: -205, width: 22, bank: 0.04 },
      { x: -10, y: 0, z: -120, width: 22, bank: 0 },
    ],
  },
  'alpine-pass': {
    id: 'alpine-pass',
    name: 'Stelvio Alpine Pass',
    region: 'High Mountain Ridge',
    description: 'Flowing elevation climbs, banked hairpins, and sweeping timberline straights.',
    defaultWeather: 'sunset',
    laps: 3,
    surfaceColor: '#2a2f38',
    curbColorA: '#ef4444',
    curbColorB: '#f8fafc',
    accentColor: '#f59e0b',
    checkpointCount: 4,
    parLapMs: 39000,
    distanceLabel: '2.5 km',
    controlPoints: [
      { x: 0, y: 0, z: 0, width: 20, bank: 0 },
      { x: 0, y: 2, z: 120, width: 20, bank: 0 },
      { x: 45, y: 9, z: 235, width: 19, bank: 0.05 },
      { x: 140, y: 18, z: 285, width: 19, bank: 0.07 },
      { x: 245, y: 24, z: 245, width: 19, bank: 0.06 },
      { x: 270, y: 20, z: 135, width: 18, bank: 0.05 },
      { x: 185, y: 14, z: 85, width: 19, bank: -0.04 },
      { x: 175, y: 18, z: -30, width: 19, bank: 0.04 },
      { x: 255, y: 14, z: -135, width: 19, bank: 0.07 },
      { x: 165, y: 6, z: -225, width: 20, bank: 0.05 },
      { x: 50, y: 1, z: -195, width: 20, bank: 0.04 },
      { x: -12, y: 0, z: -105, width: 20, bank: 0 },
    ],
  },
  'desert-circuit': {
    id: 'desert-circuit',
    name: 'Redrock Desert Circuit',
    region: 'Grand Prix Pro Track',
    description: 'Wide apex curbing, long DRS-style back straight, and fast technical esses.',
    defaultWeather: 'day',
    laps: 3,
    surfaceColor: '#2c2b2e',
    curbColorA: '#dc2626',
    curbColorB: '#fef3c7',
    accentColor: '#f97316',
    checkpointCount: 4,
    parLapMs: 35000,
    distanceLabel: '2.3 km',
    controlPoints: [
      { x: 0, y: 0, z: 0, width: 24, bank: 0 },
      { x: 0, y: 0, z: 145, width: 24, bank: 0 },
      { x: 25, y: 0.5, z: 260, width: 23, bank: 0.04 },
      { x: 120, y: 1, z: 300, width: 22, bank: 0.05 },
      { x: 220, y: 0.5, z: 255, width: 23, bank: 0.03 },
      { x: 260, y: 0, z: 160, width: 22, bank: 0 },
      { x: 260, y: 0, z: 40, width: 22, bank: 0 },
      { x: 280, y: 1, z: -90, width: 22, bank: 0.04 },
      { x: 210, y: 1.5, z: -195, width: 23, bank: 0.06 },
      { x: 90, y: 0.5, z: -210, width: 23, bank: 0.04 },
      { x: 10, y: 0, z: -130, width: 24, bank: 0 },
    ],
  },
};

export const TRACK_LIST: TrackDefinition[] = [
  TRACKS['neon-bay'],
  TRACKS['alpine-pass'],
  TRACKS['desert-circuit'],
];

export const WEATHER_LIST: WeatherId[] = ['day', 'sunset', 'night', 'rain'];
