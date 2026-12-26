import * as THREE from 'three';
import type { CarVisuals, RimStyle, SpoilerStyle } from '../types/game';

export interface CarRig {
  root: THREE.Group;
  bodyTilt: THREE.Group; // suspension pitch & roll pivot
  wheels: Array<{
    pivot: THREE.Group; // steering pivot (front)
    spin: THREE.Group; // rolling wheel + rim
    rimGroup: THREE.Group;
  }>;
  spoilerGroup: THREE.Group;
  flameLeft: THREE.Mesh;
  flameRight: THREE.Mesh;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  paintMat: THREE.MeshPhysicalMaterial;
  caliperMats: THREE.MeshStandardMaterial[];
  glassMat: THREE.MeshPhysicalMaterial;
  rimMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.Mesh[];
  applyVisuals: (visuals: CarVisuals) => void;
  setLights: (headlightsOn: boolean, braking: boolean, nitro: boolean, hitFlash: number) => void;
  setGhost: (enabled: boolean) => void;
}

interface SharedCarAssets {
  bodyGeo: THREE.ExtrudeGeometry;
  shadowPlaneGeo: THREE.PlaneGeometry;
  splitterGeo: THREE.BoxGeometry;
  skirtGeo: THREE.BoxGeometry;
  hoodVentGeo: THREE.BoxGeometry;
  canopyGeo: THREE.BoxGeometry;
  windshieldGeo: THREE.BoxGeometry;
  rearGlassGeo: THREE.BoxGeometry;
  roofScoopGeo: THREE.BoxGeometry;
  mirrorGeo: THREE.BoxGeometry;
  diffuserGeo: THREE.BoxGeometry;
  exhaustGeo: THREE.CylinderGeometry;
  flameGeo: THREE.ConeGeometry;
  hlGeo: THREE.BoxGeometry;
  tailBarGeo: THREE.BoxGeometry;
  beamGeo: THREE.ConeGeometry;
  tireGeo: THREE.CylinderGeometry;
  discGeo: THREE.CylinderGeometry;
  caliperGeo: THREE.BoxGeometry;
  rimHubGeo: THREE.CylinderGeometry;
  rimRingGeo: THREE.TorusGeometry;
  carbonMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  exhaustMat: THREE.MeshStandardMaterial;
  rotorMat: THREE.MeshStandardMaterial;
  flameMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial;
}

let sharedAssets: SharedCarAssets | null = null;

function getSharedCarAssets(): SharedCarAssets {
  if (sharedAssets) return sharedAssets;

  const profile = new THREE.Shape();
  profile.moveTo(-2.22, 0.28);
  profile.lineTo(-2.24, 0.82);
  profile.lineTo(-1.45, 0.89);
  profile.lineTo(-0.52, 1.24);
  profile.lineTo(0.45, 1.22);
  profile.lineTo(1.18, 0.83);
  profile.lineTo(2.12, 0.62);
  profile.lineTo(2.26, 0.34);
  profile.lineTo(2.18, 0.22);
  profile.lineTo(-2.14, 0.22);
  profile.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.07,
    bevelSegments: 3,
  });
  bodyGeo.translate(0, 0, -0.86);
  bodyGeo.rotateY(-Math.PI / 2);

  const exhaustGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.24, 12);
  exhaustGeo.rotateX(Math.PI / 2);

  const flameGeo = new THREE.ConeGeometry(0.11, 1.15, 10);
  flameGeo.rotateX(-Math.PI / 2);

  const beamGeo = new THREE.ConeGeometry(1.8, 14, 12, 1, true);
  beamGeo.rotateX(Math.PI / 2);

  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.31, 20);
  tireGeo.rotateZ(Math.PI / 2);

  const discGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.05, 16);
  discGeo.rotateZ(Math.PI / 2);

  const rimHubGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.29, 12);
  rimHubGeo.rotateZ(Math.PI / 2);

  const rimRingGeo = new THREE.TorusGeometry(0.255, 0.026, 8, 22);
  rimRingGeo.rotateY(Math.PI / 2);

  sharedAssets = {
    bodyGeo,
    shadowPlaneGeo: new THREE.PlaneGeometry(2.65, 5.15),
    splitterGeo: new THREE.BoxGeometry(2.04, 0.06, 0.42),
    skirtGeo: new THREE.BoxGeometry(2.06, 0.12, 2.45),
    hoodVentGeo: new THREE.BoxGeometry(0.88, 0.06, 0.66),
    canopyGeo: new THREE.BoxGeometry(1.52, 0.4, 1.58),
    windshieldGeo: new THREE.BoxGeometry(1.48, 0.05, 0.92),
    rearGlassGeo: new THREE.BoxGeometry(1.44, 0.05, 0.98),
    roofScoopGeo: new THREE.BoxGeometry(0.42, 0.12, 0.64),
    mirrorGeo: new THREE.BoxGeometry(0.26, 0.09, 0.16),
    diffuserGeo: new THREE.BoxGeometry(1.78, 0.24, 0.26),
    exhaustGeo,
    flameGeo,
    hlGeo: new THREE.BoxGeometry(0.42, 0.09, 0.14),
    tailBarGeo: new THREE.BoxGeometry(1.74, 0.085, 0.1),
    beamGeo,
    tireGeo,
    discGeo,
    caliperGeo: new THREE.BoxGeometry(0.11, 0.16, 0.12),
    rimHubGeo,
    rimRingGeo,
    carbonMat: new THREE.MeshStandardMaterial({ color: 0x151922, roughness: 0.42, metalness: 0.35 }),
    tireMat: new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.88, metalness: 0.05 }),
    exhaustMat: new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.92, roughness: 0.22 }),
    rotorMat: new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.35 }),
    flameMat: new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
    beamMat: new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.032,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
  return sharedAssets;
}

function buildRimMesh(style: RimStyle, rimMat: THREE.MeshStandardMaterial): THREE.Group {
  const shared = getSharedCarAssets();
  const g = new THREE.Group();
  const radius = 0.255;

  g.add(new THREE.Mesh(shared.rimHubGeo, rimMat));

  const outerRing = new THREE.Mesh(shared.rimRingGeo, rimMat);
  outerRing.position.x = 0.158;
  g.add(outerRing);
  const outerRingIn = outerRing.clone();
  outerRingIn.position.x = -0.158;
  g.add(outerRingIn);

  if (style === 'turbo-fan') {
    const discGeo = new THREE.CylinderGeometry(radius - 0.015, radius - 0.015, 0.05, 18);
    discGeo.rotateZ(Math.PI / 2);
    const disc = new THREE.Mesh(discGeo, rimMat);
    disc.position.x = 0.145;
    g.add(disc);
    const finGeo = new THREE.BoxGeometry(0.035, 0.13, 0.024);
    for (let i = 0; i < 8; i++) {
      const fin = new THREE.Mesh(finGeo, rimMat);
      const a = (i / 8) * Math.PI * 2;
      fin.position.set(0.165, Math.sin(a) * 0.14, Math.cos(a) * 0.14);
      fin.rotation.x = -a + 0.35;
      g.add(fin);
    }
  } else {
    const spokeCount = style === 'blade-5' ? 5 : style === 'split-spoke' ? 10 : 12;
    const spokeW = style === 'blade-5' ? 0.06 : style === 'split-spoke' ? 0.03 : 0.024;
    const spokeGeo = new THREE.BoxGeometry(0.04, radius * 1.9, spokeW);
    for (let i = 0; i < spokeCount / 2; i++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.position.x = 0.152;
      sp.rotation.x = (i / (spokeCount / 2)) * Math.PI + (style === 'split-spoke' && i % 2 === 0 ? 0.12 : 0);
      g.add(sp);
    }
  }

  return g;
}

function buildSpoilerMesh(
  style: SpoilerStyle,
  paintMat: THREE.MeshPhysicalMaterial,
  carbonMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();
  if (style === 'none') return g;

  if (style === 'ducktail') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.14, 0.36), carbonMat);
    lip.position.set(0, 0.94, -2.02);
    lip.rotation.x = 0.42;
    lip.castShadow = true;
    g.add(lip);
    return g;
  }

  const wingHeight = style === 'hyper-aero' ? 1.3 : 1.18;
  const wingWidth = style === 'hyper-aero' ? 2.06 : 1.9;

  // Dual pylons
  const pylonGeo = new THREE.BoxGeometry(0.07, style === 'hyper-aero' ? 0.46 : 0.34, 0.36);
  const pL = new THREE.Mesh(pylonGeo, carbonMat);
  pL.position.set(-0.52, wingHeight - 0.18, -1.94);
  pL.rotation.x = -0.18;
  pL.castShadow = true;
  const pR = pL.clone();
  pR.position.x = 0.52;
  g.add(pL, pR);

  // Main airfoil blade
  const blade = new THREE.Mesh(new THREE.BoxGeometry(wingWidth, 0.06, 0.36), style === 'hyper-aero' ? paintMat : carbonMat);
  blade.position.set(0, wingHeight, -2.04);
  blade.rotation.x = -0.14;
  blade.castShadow = true;
  g.add(blade);

  // Endplates
  const plateGeo = new THREE.BoxGeometry(0.05, style === 'hyper-aero' ? 0.34 : 0.24, 0.48);
  const epL = new THREE.Mesh(plateGeo, paintMat);
  epL.position.set(-wingWidth / 2, wingHeight, -2.04);
  const epR = epL.clone();
  epR.position.x = wingWidth / 2;
  g.add(epL, epR);

  if (style === 'hyper-aero') {
    const upperBlade = new THREE.Mesh(new THREE.BoxGeometry(wingWidth - 0.12, 0.045, 0.2), carbonMat);
    upperBlade.position.set(0, wingHeight + 0.12, -2.18);
    upperBlade.rotation.x = -0.26;
    g.add(upperBlade);
  }

  return g;
}

/**
 * Composite 12+ part procedural GT supercar built facing +Z (forward), bottom pivot at y = 0.
 * Reuses shared geometries and static materials across all 8 cars for locked 60 FPS rendering.
 */
export function buildSupercar(
  visuals: CarVisuals,
  contactShadowTex: THREE.CanvasTexture
): CarRig {
  const shared = getSharedCarAssets();
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Soft contact shadow directly underneath chassis
  const shadowPlane = new THREE.Mesh(
    shared.shadowPlaneGeo,
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(visuals.paintColor),
    metalness: visuals.finish === 'matte' ? 0.18 : 0.72,
    roughness: visuals.finish === 'matte' ? 0.62 : visuals.finish === 'pearl' ? 0.16 : 0.26,
    clearcoat: visuals.finish === 'matte' ? 0.05 : 1.0,
    clearcoatRoughness: 0.08,
    iridescence: visuals.finish === 'pearl' ? 0.55 : 0,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(visuals.rimColor),
    roughness: 0.22,
    metalness: 0.9,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.45 + visuals.windowTint * 0.42,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xdbeafe,
    emissiveIntensity: 0.6,
    roughness: 0.1,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });

  // 1. Sculpted side-profile extruded chassis (shared geometry)
  const mainBody = new THREE.Mesh(shared.bodyGeo, paintMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyTilt.add(mainBody);

  // 2. Front carbon splitter & wide wheel fenders
  const splitter = new THREE.Mesh(shared.splitterGeo, shared.carbonMat);
  splitter.position.set(0, 0.23, 2.18);
  splitter.castShadow = true;
  bodyTilt.add(splitter);

  const sideSkirts = new THREE.Mesh(shared.skirtGeo, shared.carbonMat);
  sideSkirts.position.set(0, 0.26, 0);
  bodyTilt.add(sideSkirts);

  // 3. Sculpted hood aero vent & nose badge strip
  const hoodVent = new THREE.Mesh(shared.hoodVentGeo, shared.carbonMat);
  hoodVent.position.set(0, 0.75, 1.56);
  hoodVent.rotation.x = 0.22;
  bodyTilt.add(hoodVent);

  // 4. Glass canopy greenhouse
  const canopy = new THREE.Mesh(shared.canopyGeo, glassMat);
  canopy.position.set(0, 1.07, 0.05);
  canopy.scale.set(1, 0.92, 1);
  bodyTilt.add(canopy);

  const windshield = new THREE.Mesh(shared.windshieldGeo, glassMat);
  windshield.position.set(0, 1.02, 0.86);
  windshield.rotation.x = 0.46;
  bodyTilt.add(windshield);

  const rearGlass = new THREE.Mesh(shared.rearGlassGeo, glassMat);
  rearGlass.position.set(0, 1.05, -0.84);
  rearGlass.rotation.x = -0.34;
  bodyTilt.add(rearGlass);

  // 5. Roof scoop / intake accent
  const roofScoop = new THREE.Mesh(shared.roofScoopGeo, shared.carbonMat);
  roofScoop.position.set(0, 1.29, -0.05);
  bodyTilt.add(roofScoop);

  // 6. Side mirrors
  const mirrorL = new THREE.Mesh(shared.mirrorGeo, paintMat);
  mirrorL.position.set(1.06, 0.92, 0.62);
  const mirrorR = mirrorL.clone();
  mirrorR.position.x = -1.06;
  bodyTilt.add(mirrorL, mirrorR);

  // 7. Rear diffuser & twin exhaust cannons
  const diffuser = new THREE.Mesh(shared.diffuserGeo, shared.carbonMat);
  diffuser.position.set(0, 0.34, -2.24);
  bodyTilt.add(diffuser);

  const exL = new THREE.Mesh(shared.exhaustGeo, shared.exhaustMat);
  exL.position.set(-0.36, 0.36, -2.32);
  const exR = exL.clone();
  exR.position.x = 0.36;
  bodyTilt.add(exL, exR);

  // 8. Nitro afterburner flame cones
  const flameLeft = new THREE.Mesh(shared.flameGeo, shared.flameMat);
  flameLeft.position.set(-0.36, 0.36, -2.92);
  flameLeft.visible = false;
  const flameRight = flameLeft.clone();
  flameRight.position.x = 0.36;
  bodyTilt.add(flameLeft, flameRight);

  // 9. Headlights & taillight full-width blade
  const hlL = new THREE.Mesh(shared.hlGeo, headlightMat);
  hlL.position.set(-0.62, 0.56, 2.2);
  const hlR = hlL.clone();
  hlR.position.x = 0.62;
  bodyTilt.add(hlL, hlR);

  const tailBar = new THREE.Mesh(shared.tailBarGeo, brakeLightMat);
  tailBar.position.set(0, 0.72, -2.29);
  bodyTilt.add(tailBar);

  // Subtle volumetric headlight beams for night/rain
  const beamL = new THREE.Mesh(shared.beamGeo, shared.beamMat);
  beamL.position.set(-0.62, 0.45, 9.2);
  const beamR = beamL.clone();
  beamR.position.x = 0.62;
  beamL.visible = false;
  beamR.visible = false;
  bodyTilt.add(beamL, beamR);
  const headlightBeams = [beamL, beamR];

  // 10. Spoiler group
  let spoilerGroup = buildSpoilerMesh(visuals.spoiler, paintMat, shared.carbonMat);
  bodyTilt.add(spoilerGroup);

  // 11. Four articulated wheels with brake calipers & customizable rims
  const wheelCoords: Array<{ x: number; z: number; isFront: boolean; flip: boolean }> = [
    { x: 0.99, z: 1.38, isFront: true, flip: false },
    { x: -0.99, z: 1.38, isFront: true, flip: true },
    { x: 1.02, z: -1.36, isFront: false, flip: false },
    { x: -1.02, z: -1.36, isFront: false, flip: true },
  ];

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(visuals.caliperColor),
    roughness: 0.32,
    metalness: 0.4,
  });
  const caliperMats: THREE.MeshStandardMaterial[] = [caliperMat];

  const wheels = wheelCoords.map((wc) => {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, 0.36, wc.z);

    const caliper = new THREE.Mesh(shared.caliperGeo, caliperMat);
    caliper.position.set(wc.flip ? -0.02 : 0.02, 0.04, 0.14);
    pivot.add(caliper);

    const spin = new THREE.Group();
    const tire = new THREE.Mesh(shared.tireGeo, shared.tireMat);
    tire.castShadow = true;
    spin.add(tire);

    const rotor = new THREE.Mesh(shared.discGeo, shared.rotorMat);
    spin.add(rotor);

    const rimGroup = buildRimMesh(visuals.rimStyle, rimMat);
    if (wc.flip) {
      rimGroup.rotation.y = Math.PI;
    }
    spin.add(rimGroup);

    pivot.add(spin);
    root.add(pivot);
    return { pivot, spin, rimGroup };
  });

  let currentRimStyle = visuals.rimStyle;
  let currentSpoiler = visuals.spoiler;

  const applyVisuals = (next: CarVisuals) => {
    paintMat.color.set(next.paintColor);
    if (next.finish === 'matte') {
      paintMat.metalness = 0.18;
      paintMat.roughness = 0.62;
      paintMat.clearcoat = 0.05;
      paintMat.iridescence = 0;
    } else if (next.finish === 'pearl') {
      paintMat.metalness = 0.72;
      paintMat.roughness = 0.16;
      paintMat.clearcoat = 1.0;
      paintMat.iridescence = 0.55;
    } else {
      paintMat.metalness = 0.72;
      paintMat.roughness = 0.26;
      paintMat.clearcoat = 1.0;
      paintMat.iridescence = 0;
    }
    paintMat.needsUpdate = true;

    rimMat.color.set(next.rimColor);
    caliperMats.forEach((m) => m.color.set(next.caliperColor));
    glassMat.opacity = 0.45 + next.windowTint * 0.42;

    if (next.rimStyle !== currentRimStyle) {
      currentRimStyle = next.rimStyle;
      wheels.forEach((w, idx) => {
        w.spin.remove(w.rimGroup);
        const rebuilt = buildRimMesh(next.rimStyle, rimMat);
        if (wheelCoords[idx].flip) rebuilt.rotation.y = Math.PI;
        w.rimGroup = rebuilt;
        w.spin.add(rebuilt);
      });
    }

    if (next.spoiler !== currentSpoiler) {
      currentSpoiler = next.spoiler;
      bodyTilt.remove(spoilerGroup);
      spoilerGroup = buildSpoilerMesh(next.spoiler, paintMat, shared.carbonMat);
      bodyTilt.add(spoilerGroup);
    }
  };

  const setLights = (
    headlightsOn: boolean,
    braking: boolean,
    nitro: boolean,
    hitFlash: number
  ) => {
    headlightMat.emissiveIntensity = headlightsOn ? 3.2 : 0.7;
    headlightBeams.forEach((b) => {
      b.visible = headlightsOn;
    });
    brakeLightMat.emissiveIntensity = braking ? 3.8 : headlightsOn ? 1.2 : 0.45;
    flameLeft.visible = nitro;
    flameRight.visible = nitro;
    if (nitro) {
      const pulse = 0.85 + Math.random() * 0.45;
      flameLeft.scale.set(1, pulse, 1);
      flameRight.scale.set(1, pulse, 1);
    }
    if (hitFlash > 0.05) {
      paintMat.emissive.setHex(0xffffff);
      paintMat.emissiveIntensity = hitFlash * 0.35;
    } else {
      paintMat.emissiveIntensity = 0;
    }
  };

  const originalMeshState = new Map<THREE.Mesh, { material: THREE.Material; castShadow: boolean }>();
  const setGhost = (enabled: boolean) => {
    const ghostMatCache = new Map<THREE.Material, THREE.Material>();
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (mesh === shadowPlane || mesh === beamL || mesh === beamR) {
          mesh.visible = !enabled;
          return;
        }
        if (enabled) {
          if (!originalMeshState.has(mesh)) {
            originalMeshState.set(mesh, {
              material: mesh.material as THREE.Material,
              castShadow: mesh.castShadow,
            });
          }
          const base = originalMeshState.get(mesh)!.material;
          let cloned = ghostMatCache.get(base);
          if (!cloned) {
            cloned = base.clone();
            const m = cloned as THREE.Material & {
              transparent: boolean;
              opacity: number;
              depthWrite: boolean;
            };
            m.transparent = true;
            m.opacity = 0.36;
            m.depthWrite = false;
            ghostMatCache.set(base, cloned);
          }
          mesh.material = cloned;
          mesh.castShadow = false;
        } else {
          const orig = originalMeshState.get(mesh);
          if (orig) {
            mesh.material = orig.material;
            mesh.castShadow = orig.castShadow;
          }
        }
      }
    });
  };

  return {
    root,
    bodyTilt,
    wheels,
    spoilerGroup,
    flameLeft,
    flameRight,
    brakeLightMat,
    headlightMat,
    paintMat,
    caliperMats,
    glassMat,
    rimMat,
    headlightBeams,
    applyVisuals,
    setLights,
    setGhost,
  };
}
