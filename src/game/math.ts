import type {
  TrackControlPoint,
  TrackDefinition,
  TrackLookupResult,
  TrackSample,
  Vec3,
} from '../types/game';

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = wrapAngle(target - current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

export interface CompiledTrack {
  def: TrackDefinition;
  samples: TrackSample[];
  totalLength: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  checkpointIndices: number[];
}

export function compileTrack(def: TrackDefinition, sampleCount = 320): CompiledTrack {
  const pts: TrackControlPoint[] = def.controlPoints;
  const n = pts.length;
  const raw: Array<{ pos: Vec3; width: number; bank: number; s: number }> = [];

  // Oversample first to measure accurate arc length
  const denseCount = sampleCount * 3;
  let accumLen = 0;
  for (let i = 0; i < denseCount; i++) {
    const u = (i / denseCount) * n;
    const seg = Math.floor(u) % n;
    const lt = u - Math.floor(u);

    const p0 = pts[(seg - 1 + n) % n];
    const p1 = pts[seg];
    const p2 = pts[(seg + 1) % n];
    const p3 = pts[(seg + 2) % n];

    const pos: Vec3 = {
      x: catmullRom(p0.x, p1.x, p2.x, p3.x, lt),
      y: catmullRom(p0.y, p1.y, p2.y, p3.y, lt),
      z: catmullRom(p0.z, p1.z, p2.z, p3.z, lt),
    };
    const width = catmullRom(p0.width, p1.width, p2.width, p3.width, lt);
    const bank = catmullRom(p0.bank ?? 0, p1.bank ?? 0, p2.bank ?? 0, p3.bank ?? 0, lt);

    if (i > 0) {
      const prev = raw[i - 1].pos;
      accumLen += Math.hypot(pos.x - prev.x, pos.y - prev.y, pos.z - prev.z);
    }
    raw.push({ pos, width, bank, s: accumLen });
  }
  // Closing segment length
  const closingDist = Math.hypot(
    raw[0].pos.x - raw[raw.length - 1].pos.x,
    raw[0].pos.y - raw[raw.length - 1].pos.y,
    raw[0].pos.z - raw[raw.length - 1].pos.z
  );
  const totalLength = accumLen + closingDist;

  // Resample uniformly by arc length
  const samples: TrackSample[] = [];
  let rawIdx = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const targetS = (i / sampleCount) * totalLength;
    while (rawIdx < raw.length - 1 && raw[rawIdx + 1].s < targetS) {
      rawIdx++;
    }
    const a = raw[rawIdx];
    const b = raw[(rawIdx + 1) % raw.length];
    const segLen = b.s > a.s ? b.s - a.s : closingDist;
    const alpha = segLen > 1e-5 ? clamp((targetS - a.s) / segLen, 0, 1) : 0;

    const pos: Vec3 = {
      x: lerp(a.pos.x, b.pos.x, alpha),
      y: lerp(a.pos.y, b.pos.y, alpha),
      z: lerp(a.pos.z, b.pos.z, alpha),
    };
    const width = lerp(a.width, b.width, alpha);
    const bank = lerp(a.bank, b.bank, alpha);

    minX = Math.min(minX, pos.x);
    maxX = Math.max(maxX, pos.x);
    minZ = Math.min(minZ, pos.z);
    maxZ = Math.max(maxZ, pos.z);

    samples.push({
      s: targetS,
      t: i / sampleCount,
      pos,
      tangent: { x: 0, y: 0, z: 1 },
      normal: { x: 0, y: 1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      width,
      bank,
      curvature: 0,
    });
  }

  // Compute tangents, right vectors, normals (with banking), and signed curvature
  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 1 + sampleCount) % sampleCount];
    const next = samples[(i + 1) % sampleCount];

    const tx = next.pos.x - prev.pos.x;
    const ty = next.pos.y - prev.pos.y;
    const tz = next.pos.z - prev.pos.z;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const tangent = { x: tx / tLen, y: ty / tLen, z: tz / tLen };

    // World-up cross tangent -> right vector in XZ plane (heading right = cross(tangent, up))
    // Right = normalize(tangent x (0,1,0)) = (-tangent.z, 0, tangent.x)
    const rx = -tangent.z;
    const rz = tangent.x;
    const rLen = Math.hypot(rx, rz) || 1;
    const flatRight = { x: rx / rLen, y: 0, z: rz / rLen };

    // Apply banking roll around tangent
    const bankSin = Math.sin(samples[i].bank);
    const bankCos = Math.cos(samples[i].bank);
    const flatUp = {
      x: flatRight.y * tangent.z - flatRight.z * tangent.y,
      y: flatRight.z * tangent.x - flatRight.x * tangent.z,
      z: flatRight.x * tangent.y - flatRight.y * tangent.x,
    };
    const upLen = Math.hypot(flatUp.x, flatUp.y, flatUp.z) || 1;
    flatUp.x /= upLen;
    flatUp.y /= upLen;
    flatUp.z /= upLen;

    const right = {
      x: flatRight.x * bankCos + flatUp.x * bankSin,
      y: flatRight.y * bankCos + flatUp.y * bankSin,
      z: flatRight.z * bankCos + flatUp.z * bankSin,
    };
    const normal = {
      x: flatUp.x * bankCos - flatRight.x * bankSin,
      y: flatUp.y * bankCos - flatRight.y * bankSin,
      z: flatUp.z * bankCos - flatRight.z * bankSin,
    };

    samples[i].tangent = tangent;
    samples[i].right = right;
    samples[i].normal = normal;
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 2 + sampleCount) % sampleCount];
    const next = samples[(i + 2) % sampleCount];
    const hPrev = Math.atan2(prev.tangent.x, prev.tangent.z);
    const hNext = Math.atan2(next.tangent.x, next.tangent.z);
    const dh = wrapAngle(hNext - hPrev);
    const ds = (4 / sampleCount) * totalLength;
    samples[i].curvature = ds > 0 ? dh / ds : 0;
  }

  const checkpointIndices: number[] = [];
  for (let c = 1; c <= def.checkpointCount; c++) {
    const idx = Math.floor((c / (def.checkpointCount + 1)) * sampleCount) % sampleCount;
    checkpointIndices.push(idx);
  }

  return {
    def,
    samples,
    totalLength,
    bounds: { minX, maxX, minZ, maxZ },
    checkpointIndices,
  };
}

/**
 * Find closest sample on the compiled track using a fast local window search
 * with automatic global fallback when far from the hint.
 */
export function lookupTrackPoint(
  track: CompiledTrack,
  x: number,
  z: number,
  hintIndex?: number
): TrackLookupResult {
  const samples = track.samples;
  const count = samples.length;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < count) {
    const window = 26;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hintIndex + offset + count) % count;
      const p = samples[idx].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  // Fallback to full search if too far or no hint
  if (bestDistSq > 45 * 45) {
    for (let i = 0; i < count; i++) {
      const p = samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  const sample = samples[bestIdx];
  const dx = x - sample.pos.x;
  const dz = z - sample.pos.z;
  const lateralOffset = dx * sample.right.x + dz * sample.right.z;

  return {
    index: bestIdx,
    sample,
    lateralOffset,
    distanceSq: bestDistSq,
    progress: sample.t,
  };
}

export function getSampleAtDistance(track: CompiledTrack, s: number): TrackSample {
  const len = track.totalLength;
  const wrapped = ((s % len) + len) % len;
  const fIdx = (wrapped / len) * track.samples.length;
  const i0 = Math.floor(fIdx) % track.samples.length;
  return track.samples[i0];
}
