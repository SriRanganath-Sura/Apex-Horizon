import * as THREE from 'three';
import type { CompiledTrack } from './math';
import {
  createAsphaltTextures,
  createBuildingWindowTexture,
  createCheckeredStripTexture,
  createStartBannerTexture,
  createTerrainTexture,
} from './textures';

export interface BuiltTrackScene {
  group: THREE.Group;
  checkpointRings: THREE.Mesh[];
  startLights: THREE.MeshStandardMaterial[];
  roadMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function buildRibbonGeometry(
  track: CompiledTrack,
  offsetLeft: number,
  offsetRight: number,
  yOffset: number,
  uvRepeatLen: number
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const hw = s.width * 0.5;
    const lx = s.pos.x + s.right.x * (-hw + offsetLeft);
    const ly = s.pos.y + s.right.y * (-hw + offsetLeft) + yOffset;
    const lz = s.pos.z + s.right.z * (-hw + offsetLeft);

    const rx = s.pos.x + s.right.x * (hw + offsetRight);
    const ry = s.pos.y + s.right.y * (hw + offsetRight) + yOffset;
    const rz = s.pos.z + s.right.z * (hw + offsetRight);

    positions.push(lx, ly, lz, rx, ry, rz);
    const v = ((i === n ? track.totalLength : s.s) / uvRepeatLen);
    uvs.push(0, v, 1, v);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRailWallGeometry(
  track: CompiledTrack,
  side: -1 | 1,
  height: number,
  extraOffset: number
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const dist = side * (s.width * 0.5 + extraOffset);
    const bx = s.pos.x + s.right.x * dist;
    const by = s.pos.y + s.right.y * dist - 0.15;
    const bz = s.pos.z + s.right.z * dist;

    positions.push(bx, by, bz, bx, by + height, bz);
    if (i < n) {
      const base = i * 2;
      if (side === 1) {
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      } else {
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCurbTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = colorB;
  ctx.fillRect(0, 64, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function isTooCloseToTrack(track: CompiledTrack, x: number, z: number, pad: number): boolean {
  for (let i = 0; i < track.samples.length; i += 4) {
    const s = track.samples[i];
    const minDist = s.width * 0.5 + pad;
    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    if (dx * dx + dz * dz < minDist * minDist) return true;
  }
  return false;
}

/**
 * Constructs a rich 3D racing circuit with asphalt ribbon, curbing, guardrails,
 * start/finish gantry, checkpoint arches, terrain horizon skirt, and instanced
 * biome-specific scenery for Neon Bay, Alpine Pass, and Desert Circuit.
 */
export function buildTrackEnvironment(
  track: CompiledTrack,
  maxAnisotropy: number
): BuiltTrackScene {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const { def } = track;
  const asphalt = createAsphaltTextures(def.surfaceColor, def.accentColor, maxAnisotropy);
  disposables.push(asphalt.map, asphalt.bumpMap, asphalt.roughnessMap);

  const roadGeo = buildRibbonGeometry(track, 0, 0, 0, 18);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    bumpMap: asphalt.bumpMap,
    bumpScale: 0.04,
    roughnessMap: asphalt.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.2,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // Extended road apron skirt so banking/hills never reveal floating road underside
  const apronGeo = buildRibbonGeometry(track, -2.6, 2.6, -0.35, 22);
  const apronMat = new THREE.MeshStandardMaterial({
    color: def.id === 'desert-circuit' ? 0x6b533b : def.id === 'alpine-pass' ? 0x454f46 : 0x111927,
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.15,
    side: THREE.DoubleSide,
  });
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.receiveShadow = true;
  group.add(apronMesh);
  disposables.push(apronGeo, apronMat);

  // Red/white (or cyan/white) curbing strips along both edges
  const curbTex = createCurbTexture(def.curbColorA, def.curbColorB);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  const leftCurbGeo = buildRibbonGeometry(track, -1.2, 0.25 - track.samples[0].width, 0.06, 6);
  const rightCurbGeo = buildRibbonGeometry(track, track.samples[0].width - 0.25, 1.2, 0.06, 6);
  // Build clean fixed-width curb strips directly
  leftCurbGeo.dispose();
  rightCurbGeo.dispose();
  const buildSideCurb = (side: -1 | 1): THREE.BufferGeometry => {
    const n = track.samples.length;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = track.samples[i % n];
      const hw = s.width * 0.5;
      const d0 = side * (hw - 0.25);
      const d1 = side * (hw + 1.05);
      pos.push(
        s.pos.x + s.right.x * d0,
        s.pos.y + s.right.y * d0 + 0.04,
        s.pos.z + s.right.z * d0,
        s.pos.x + s.right.x * d1,
        s.pos.y + s.right.y * d1 + 0.04,
        s.pos.z + s.right.z * d1
      );
      const v = (i === n ? track.totalLength : s.s) / 5.5;
      uv.push(0, v, 1, v);
      if (i < n) {
        const b = i * 2;
        if (side === 1) idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        else idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const cL = buildSideCurb(-1);
  const cR = buildSideCurb(1);
  group.add(new THREE.Mesh(cL, curbMat), new THREE.Mesh(cR, curbMat));
  disposables.push(curbTex, curbMat, cL, cR);

  // Guardrail barriers on both edges
  const railMat = new THREE.MeshStandardMaterial({
    color: def.id === 'neon-bay' ? 0x1e293b : 0xb8c0cc,
    roughness: 0.45,
    metalness: 0.5,
    envMapIntensity: 0.35,
    side: THREE.DoubleSide,
  });
  const railL = buildRailWallGeometry(track, -1, 1.15, 0.9);
  const railR = buildRailWallGeometry(track, 1, 1.15, 0.9);
  const railMeshL = new THREE.Mesh(railL, railMat);
  const railMeshR = new THREE.Mesh(railR, railMat);
  group.add(railMeshL, railMeshR);
  disposables.push(railMat, railL, railR);

  // Accent guardrail top reflector rail
  const stripMat = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    emissive: def.accentColor,
    emissiveIntensity: def.id === 'neon-bay' ? 1.5 : 0.2,
    roughness: 0.3,
  });
  const dummy = new THREE.Object3D();
  const postGeo = new THREE.BoxGeometry(0.28, 1.25, 0.28);
  const postCount = Math.floor(track.samples.length / 4) * 2;
  const posts = new THREE.InstancedMesh(postGeo, stripMat, postCount);
  let pIdx = 0;
  for (let i = 0; i < track.samples.length; i += 4) {
    const s = track.samples[i];
    for (const side of [-1, 1] as const) {
      const dist = side * (s.width * 0.5 + 1.1);
      dummy.position.set(
        s.pos.x + s.right.x * dist,
        s.pos.y + 0.55,
        s.pos.z + s.right.z * dist
      );
      dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  posts.computeBoundingSphere();
  group.add(posts);
  disposables.push(postGeo, stripMat);

  // Start / finish checkered strip on road (elevated cleanly with polygonOffset to avoid z-fighting)
  const s0 = track.samples[0];
  const checkerTex = createCheckeredStripTexture();
  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(s0.width - 1.2, 3.0),
    new THREE.MeshBasicMaterial({
      map: checkerTex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  startStrip.position.set(s0.pos.x, s0.pos.y + 0.09, s0.pos.z);
  startStrip.rotation.order = 'YXZ';
  startStrip.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z);
  startStrip.rotation.x = -Math.PI / 2;
  group.add(startStrip);
  disposables.push(checkerTex);

  // Overhead Start / Finish gantry arch + starting countdown lights
  const gantry = new THREE.Group();
  gantry.position.set(s0.pos.x, s0.pos.y, s0.pos.z);
  gantry.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z);

  const gantrySpan = s0.width + 4.4;
  const pillarGeo = new THREE.BoxGeometry(1.4, 9.6, 1.4);
  const gantryMat = new THREE.MeshStandardMaterial({
    color: 0x151e2e,
    metalness: 0.65,
    roughness: 0.35,
    envMapIntensity: 0.45,
  });
  const gpL = new THREE.Mesh(pillarGeo, gantryMat);
  gpL.position.set(-gantrySpan / 2, 4.8, 0);
  gpL.castShadow = true;
  const gpR = gpL.clone();
  gpR.position.x = gantrySpan / 2;
  gantry.add(gpL, gpR);

  const bannerTex = createStartBannerTexture(def.name, def.accentColor);
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(gantrySpan + 1.2, 3.1, 1.3),
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissiveMap: bannerTex,
      emissive: 0xffffff,
      emissiveIntensity: def.id === 'neon-bay' ? 0.25 : 0.05,
      roughness: 0.42,
      metalness: 0.2,
    })
  );
  banner.position.set(0, 8.6, 0);
  gantry.add(banner);

  // 4 Starting countdown lights
  const startLights: THREE.MeshStandardMaterial[] = [];
  const lightGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12);
  lightGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const lMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      emissive: 0xef4444,
      emissiveIntensity: 0.1,
      roughness: 0.2,
    });
    startLights.push(lMat);
    const lMesh = new THREE.Mesh(lightGeo, lMat);
    lMesh.position.set(-3.3 + i * 2.2, 6.5, -0.78);
    gantry.add(lMesh);
  }
  group.add(gantry);
  disposables.push(pillarGeo, gantryMat, bannerTex, lightGeo);

  // Checkpoint arches
  const checkpointRings: THREE.Mesh[] = [];
  const cpMatBase = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    emissive: def.accentColor,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.45,
    roughness: 0.2,
  });
  for (const cpIdx of track.checkpointIndices) {
    const s = track.samples[cpIdx];
    const cpArch = new THREE.Mesh(
      new THREE.TorusGeometry(s.width * 0.56, 0.22, 8, 28, Math.PI),
      cpMatBase.clone()
    );
    cpArch.position.set(s.pos.x, s.pos.y, s.pos.z);
    cpArch.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    group.add(cpArch);
    checkpointRings.push(cpArch);
  }
  disposables.push(cpMatBase);

  // Extended world terrain / water floor so scene never floats in empty void
  const centerX = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const centerZ = (track.bounds.minZ + track.bounds.maxZ) * 0.5;
  const groundTex =
    def.id === 'desert-circuit'
      ? createTerrainTexture('#c2915d', '#a67446', '#7d5634')
      : def.id === 'alpine-pass'
      ? createTerrainTexture('#3b5241', '#4d6150', '#2b3b2f')
      : createTerrainTexture('#061224', '#081b36', '#0c274d');
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: def.id === 'neon-bay' ? 0.82 : 0.95,
    metalness: def.id === 'neon-bay' ? 0.08 : 0.02,
    envMapIntensity: def.id === 'neon-bay' ? 0.12 : 0.15,
  });
  const groundGeo = new THREE.PlaneGeometry(1800, 1800);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(centerX, -1.6, centerZ);
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(groundTex, groundMat, groundGeo);

  // Biome-specific instanced scenery
  const colorTmp = new THREE.Color();

  if (def.id === 'neon-bay') {
    // Illuminated skyscraper skyline surrounding the coastal bay
    const winTex = createBuildingWindowTexture();
    const bMat = new THREE.MeshStandardMaterial({
      map: winTex,
      emissiveMap: winTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.78,
      roughness: 0.5,
      metalness: 0.35,
      envMapIntensity: 0.2,
    });
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const bCount = 68;
    const towers = new THREE.InstancedMesh(bGeo, bMat, bCount);
    let placed = 0;
    for (let attempt = 0; attempt < 600 && placed < bCount; attempt++) {
      const x = centerX + (Math.random() - 0.5) * 740;
      const z = centerZ + (Math.random() - 0.5) * 740;
      if (isTooCloseToTrack(track, x, z, 54)) continue;
      const w = 16 + Math.random() * 24;
      const d = 16 + Math.random() * 24;
      const h = 38 + Math.random() * 115;
      dummy.position.set(x, h / 2 - 1.6, z);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      towers.setMatrixAt(placed, dummy.matrix);
      colorTmp.setHSL(0.56 + Math.random() * 0.08, 0.25, 0.65 + Math.random() * 0.2);
      towers.setColorAt(placed, colorTmp);
      placed++;
    }
    towers.count = placed;
    towers.instanceMatrix.needsUpdate = true;
    if (towers.instanceColor) towers.instanceColor.needsUpdate = true;
    towers.computeBoundingSphere();
    group.add(towers);
    disposables.push(winTex, bMat, bGeo);

    // Streetlamps lining the coastal expressway
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 8.5, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 });
    const bulbGeo = new THREE.BoxGeometry(1.4, 0.22, 0.4);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
    const lampSamples = Math.floor(track.samples.length / 8);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSamples);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampSamples);
    for (let i = 0; i < lampSamples; i++) {
      const s = track.samples[i * 8];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = side * (s.width * 0.5 + 2.4);
      const px = s.pos.x + s.right.x * dist;
      const pz = s.pos.z + s.right.z * dist;
      dummy.position.set(px, s.pos.y + 4.1, pz);
      dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(
        s.pos.x + s.right.x * (dist - side * 1.1),
        s.pos.y + 8.2,
        s.pos.z + s.right.z * (dist - side * 1.1)
      );
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    }
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    group.add(poles, bulbs);
    disposables.push(poleGeo, poleMat, bulbGeo, bulbMat);
  } else if (def.id === 'alpine-pass') {
    // Distant alpine peaks & instanced pine tree groves
    const peakGeo = new THREE.ConeGeometry(1, 1, 7);
    const peakMat = new THREE.MeshStandardMaterial({ color: 0x4f5d6b, roughness: 0.9, metalness: 0.05 });
    const peaks = new THREE.InstancedMesh(peakGeo, peakMat, 28);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = 340 + Math.random() * 210;
      const h = 95 + Math.random() * 145;
      const rad = 55 + Math.random() * 65;
      dummy.position.set(centerX + Math.cos(a) * r, h / 2 - 4, centerZ + Math.sin(a) * r);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(rad, h, rad);
      dummy.updateMatrix();
      peaks.setMatrixAt(i, dummy.matrix);
      colorTmp.setHex(i % 2 === 0 ? 0x5c6b7a : 0x7a8a99);
      peaks.setColorAt(i, colorTmp);
    }
    peaks.computeBoundingSphere();
    if (peaks.instanceColor) peaks.instanceColor.needsUpdate = true;
    group.add(peaks);

    // Pine trees (trunk + layered cone foliage via two InstancedMeshes)
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 4.5, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.95 });
    const coneGeo = new THREE.ConeGeometry(2.6, 8.8, 7);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0x264a32, roughness: 0.85 });
    const treeMax = 160;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeMax);
    const crowns = new THREE.InstancedMesh(coneGeo, coneMat, treeMax);
    let placed = 0;
    for (let attempt = 0; attempt < 900 && placed < treeMax; attempt++) {
      const x = centerX + (Math.random() - 0.5) * 620;
      const z = centerZ + (Math.random() - 0.5) * 620;
      if (isTooCloseToTrack(track, x, z, 24)) continue;
      const scale = 0.85 + Math.random() * 0.7;
      dummy.position.set(x, 0.5 * scale, z);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, 6.2 * scale, z);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);
      colorTmp.setHSL(0.35 + (Math.random() - 0.5) * 0.06, 0.34, 0.24 + Math.random() * 0.12);
      crowns.setColorAt(placed, colorTmp);
      placed++;
    }
    trunks.count = placed;
    crowns.count = placed;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    group.add(trunks, crowns);
    disposables.push(peakGeo, peakMat, trunkGeo, trunkMat, coneGeo, coneMat);
  } else {
    // Redrock Desert Circuit: sandstone mesas, boulders & grandstands along start straight
    const mesaGeo = new THREE.CylinderGeometry(0.65, 1.0, 1, 7);
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0xa45435, roughness: 0.92, metalness: 0.02 });
    const mesas = new THREE.InstancedMesh(mesaGeo, mesaMat, 22);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const r = 300 + Math.random() * 190;
      const h = 38 + Math.random() * 68;
      const rad = 32 + Math.random() * 48;
      dummy.position.set(centerX + Math.cos(a) * r, h / 2 - 2, centerZ + Math.sin(a) * r);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(rad, h, rad * 0.8);
      dummy.updateMatrix();
      mesas.setMatrixAt(i, dummy.matrix);
      colorTmp.setHSL(0.05 + Math.random() * 0.02, 0.5, 0.4 + Math.random() * 0.12);
      mesas.setColorAt(i, colorTmp);
    }
    mesas.computeBoundingSphere();
    if (mesas.instanceColor) mesas.instanceColor.needsUpdate = true;
    group.add(mesas);

    // Pro grandstands beside start/finish straight
    const standMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.45 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.2 });
    const standGroup = new THREE.Group();
    standGroup.position.set(s0.pos.x + s0.right.x * 23, s0.pos.y, s0.pos.z + s0.right.z * 23);
    standGroup.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z);
    const baseStand = new THREE.Mesh(new THREE.BoxGeometry(10, 7, 54), standMat);
    baseStand.position.y = 3.5;
    baseStand.castShadow = true;
    const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(14, 0.8, 56), roofMat);
    canopyRoof.position.set(-2.5, 9.5, 0);
    standGroup.add(baseStand, canopyRoof);
    group.add(standGroup);

    // Pit garages across the straight
    const pitGroup = new THREE.Group();
    pitGroup.position.set(s0.pos.x - s0.right.x * 22, s0.pos.y, s0.pos.z - s0.right.z * 22);
    pitGroup.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z);
    const pitBldg = new THREE.Mesh(new THREE.BoxGeometry(10, 5.5, 48), standMat);
    pitBldg.position.y = 2.75;
    const pitStripe = new THREE.Mesh(
      new THREE.BoxGeometry(10.3, 0.7, 48.2),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.3 })
    );
    pitStripe.position.y = 4.9;
    pitGroup.add(pitBldg, pitStripe);
    group.add(pitGroup);

    // Desert rocks scattered away from track
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x9c6644, roughness: 0.94 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 90);
    let rPlaced = 0;
    for (let attempt = 0; attempt < 450 && rPlaced < 90; attempt++) {
      const x = centerX + (Math.random() - 0.5) * 560;
      const z = centerZ + (Math.random() - 0.5) * 560;
      if (isTooCloseToTrack(track, x, z, 22)) continue;
      const sc = 1.6 + Math.random() * 4.2;
      dummy.position.set(x, sc * 0.35 - 1.4, z);
      dummy.rotation.set(Math.random(), Math.random(), Math.random());
      dummy.scale.set(sc * 1.2, sc * 0.7, sc);
      dummy.updateMatrix();
      rocks.setMatrixAt(rPlaced++, dummy.matrix);
    }
    rocks.count = rPlaced;
    rocks.computeBoundingSphere();
    group.add(rocks);
    disposables.push(mesaGeo, mesaMat, standMat, roofMat, rockGeo, rockMat);
  }

  return {
    group,
    checkpointRings,
    startLights,
    roadMat,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
