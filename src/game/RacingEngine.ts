import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeAIInput } from './ai';
import { RacingAudio } from './audio';
import { buildSupercar, type CarRig } from './carBuilder';
import {
  AI_OPPONENT_CONFIGS,
  TRACKS,
  WEATHER_PRESETS,
} from './constants';
import {
  clamp,
  compileTrack,
  damp,
  dampAngle,
  type CompiledTrack,
} from './math';
import {
  createVehicleState,
  resolveCarCollision,
  stepVehiclePhysics,
} from './physics';
import {
  DISTINCT_RACER_COLORS,
  MAX_ROOM_PLAYERS,
} from './roomUtils';
import { loadGhostFrames, saveGhostFrames } from './storage';
import { createContactShadowTexture, createSkyDomeMaterial } from './textures';
import { buildTrackEnvironment, type BuiltTrackScene } from './trackBuilder';
import { computeCarPhysics } from './tuning';
import type {
  AIProfile,
  CameraMode,
  CarConfig,
  GameScreen,
  GhostFrame,
  GraphicsSettings,
  InputState,
  PlayerConnectionStatus,
  RaceHudSnapshot,
  RaceResultsSnapshot,
  RemoteTelemetry,
  RoomState,
  TrackId,
  VehicleState,
  WeatherId,
} from '../types/game';

interface ParticleItem {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  color: THREE.Color;
}

export interface RacingEngineCallbacks {
  onHudUpdate: (snapshot: RaceHudSnapshot) => void;
  onRaceFinished: (results: RaceResultsSnapshot, ghostFrames: GhostFrame[]) => void;
  onLocalTelemetry?: (telemetry: RemoteTelemetry) => void;
  onWebglError?: (msg: string) => void;
}

const _camDesired = new THREE.Vector3();
const _camLookDesired = new THREE.Vector3();
const _camLookCurrent = new THREE.Vector3();
const _dummy = new THREE.Object3D();

export class RacingEngine {
  private container: HTMLElement;
  private callbacks: RacingEngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private maxAnisotropy: number;
  private pmremEnv: THREE.Texture | null = null;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyMat: THREE.ShaderMaterial;
  private contactShadowTex: THREE.CanvasTexture;

  private currentTrackId: TrackId;
  private currentWeatherId: WeatherId;
  private compiledTrack: CompiledTrack;
  private builtTrack: BuiltTrackScene | null = null;

  private playerCarConfig: CarConfig;
  private graphics: GraphicsSettings;
  private audio = new RacingAudio();

  private screen: GameScreen = 'title';
  private cameraMode: CameraMode = 'chase';
  private cameraShake = 0;
  private smoothedHeading = 0;

  private vehicles: VehicleState[] = [];
  private rigs: Map<string, CarRig> = new Map();
  private aiProfiles: Map<string, AIProfile> = new Map();

  // Online multiplayer state
  private roomCode: string | undefined;
  private localPlayerId = 'player';
  private multiplayerRoom: RoomState | null = null;
  private remotePlayerIds = new Set<string>();
  private remoteTargets: Map<string, { data: RemoteTelemetry; receivedAtMs: number }> = new Map();
  private playerStatuses: Map<string, { status: PlayerConnectionStatus; aiControlled?: boolean }> = new Map();
  private telemetryEmitTimer = 0;

  // Ghost replay state
  private ghostRig: CarRig | null = null;
  private savedGhostFrames: GhostFrame[] = [];
  private recordingFrames: GhostFrame[] = [];
  private bestLapRecording: GhostFrame[] = [];
  private recordTimer = 0;

  // Pooled particles (drift smoke + nitro sparks)
  private particleCount = 120;
  private particlePool: ParticleItem[] = [];
  private particleCursor = 0;
  private particleMesh: THREE.InstancedMesh;

  // Rain streaks
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private rainDropCount = 360;

  // Simulation timers
  private raceTimeMs = 0;
  private countdownTimer = 0; // 3..0
  private lastCountdownInt = 4;
  private hudEmitTimer = 0;
  private checkpointFlash = 0;
  private activeBanner = '';
  private bannerTimer = 0;
  private orbitAngle = 0.65;
  private garageManualYaw = 0;
  private garageDragging = false;
  private garageLastX = 0;

  // Input state
  private keys = new Set<string>();
  private touchInput: Partial<InputState> = {};
  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private resizeObserver: ResizeObserver;
  private syncPendingCount = 0;
  private isOnline = true;
  private currentCarSpeed = 0;

  constructor(
    container: HTMLElement,
    initialTrack: TrackId,
    initialWeather: WeatherId,
    initialCar: CarConfig,
    initialGraphics: GraphicsSettings,
    callbacks: RacingEngineCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentTrackId = initialTrack;
    this.currentWeatherId = initialWeather;
    this.playerCarConfig = initialCar;
    this.graphics = initialGraphics;
    this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) for frame pacing & cost guard
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const w = Math.max(container.clientWidth || window.innerWidth, 320);
    const h = Math.max(container.clientHeight || window.innerHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && initialGraphics.antialiasing,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && initialGraphics.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(w, h);
    this.applyResolutionScale();
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'racing-canvas');

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.25, 1600);

    // Zero-dependency procedural studio environment reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.pmremEnv;
    pmrem.dispose();

    // Sky gradient dome
    this.skyMat = createSkyDomeMaterial('#2b63a3', '#b9d8f0');
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(950, 24, 16), this.skyMat);
    this.scene.add(skyDome);

    // Warm/cool 3-point outdoor lighting rig (single shadow caster)
    this.hemiLight = new THREE.HemisphereLight(0x9ecbff, 0x544d41, 1.0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff3d6, 2.4);
    this.sunLight.position.set(90, 120, 60);
    this.sunLight.castShadow = !this.isSoftwareGl && initialGraphics.shadows;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    const d = 55;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.contactShadowTex = createContactShadowTexture();

    // Pooled instanced particle system (smoke & sparks)
    const pGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.particleCount);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < this.particleCount; i++) {
      this.particlePool.push({
        active: false,
        life: 0,
        maxLife: 0.5,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }

    // Rain streak pool
    this.rainPositions = new Float32Array(this.rainDropCount * 6);
    for (let i = 0; i < this.rainDropCount; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 34;
      const rz = (Math.random() - 0.5) * 90;
      this.rainPositions[i * 6] = rx;
      this.rainPositions[i * 6 + 1] = ry;
      this.rainPositions[i * 6 + 2] = rz;
      this.rainPositions[i * 6 + 3] = rx;
      this.rainPositions[i * 6 + 4] = ry - 2.2;
      this.rainPositions[i * 6 + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.42,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // Compile initial track & build scene
    this.compiledTrack = compileTrack(TRACKS[this.currentTrackId]);
    this.rebuildTrackAndVehicles();
    this.applyWeather(this.currentWeatherId);
    this.audio.setVolumes(this.graphics.masterVolume, this.graphics.sfxVolume);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event bindings
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Position camera cleanly on initial frame
    this.snapCameraForScreen();
    this.emitHud();

    // Start loop
    this.lastTime = performance.now();
    if (this.isSoftwareGl) {
      this.tick();
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  public getCompiledTrack(): CompiledTrack {
    return this.compiledTrack;
  }

  public setSyncStatus(pendingCount: number, online: boolean): void {
    this.syncPendingCount = pendingCount;
    this.isOnline = online;
  }

  public setScreen(screen: GameScreen, skipCountdown = false): void {
    const prev = this.screen;
    this.screen = screen;
    document.body.dataset.state =
      screen === 'playing'
        ? 'playing'
        : screen === 'paused'
        ? 'paused'
        : screen === 'gameover'
        ? 'gameover'
        : 'title';

    if (screen !== 'playing') {
      this.audio.silenceLoops();
      this.keys.clear();
    }
    if (screen === 'garage') {
      this.garageManualYaw = 0;
    }
    if (screen === 'playing' && (prev === 'title' || prev === 'garage' || prev === 'gameover')) {
      if (!skipCountdown) this.audio.unlock();
      if (!this.multiplayerRoom) {
        this.resetRaceState(skipCountdown);
      }
      this.snapCameraForScreen();
    }
    this.emitHud();
  }

  public startMultiplayerRace(room: RoomState, localSocketId: string): void {
    this.audio.unlock();
    this.keys.clear();
    this.roomCode = room.code;
    this.multiplayerRoom = room;
    this.localPlayerId = localSocketId;
    this.remoteTargets.clear();
    this.playerStatuses.clear();
    for (const p of room.players) {
      this.playerStatuses.set(p.id, { status: p.status, aiControlled: p.aiControlled });
    }
    this.telemetryEmitTimer = 0;

    this.currentTrackId = room.trackId;
    this.currentWeatherId = room.weatherId;
    this.compiledTrack = compileTrack(TRACKS[this.currentTrackId]);

    this.screen = 'playing';
    document.body.dataset.state = 'playing';
    this.rebuildTrackAndVehicles();
    this.applyWeather(this.currentWeatherId);
    this.countdownTimer = 2.4;
    this.lastCountdownInt = 4;
    this.snapCameraForScreen();
    this.emitHud();
  }

  public leaveMultiplayer(): void {
    if (!this.multiplayerRoom && !this.roomCode) return;
    this.roomCode = undefined;
    this.multiplayerRoom = null;
    this.localPlayerId = 'player';
    this.remotePlayerIds.clear();
    this.remoteTargets.clear();
    this.playerStatuses.clear();
    this.telemetryEmitTimer = 0;
    this.rebuildTrackAndVehicles();
    this.applyWeather(this.currentWeatherId);
    this.snapCameraForScreen();
    this.emitHud();
  }

  public applyRemoteTelemetry(data: RemoteTelemetry): void {
    if (!this.multiplayerRoom || data.id === this.localPlayerId) return;
    const st = this.playerStatuses.get(data.id);
    if (st?.aiControlled || st?.status === 'left') return;
    this.remoteTargets.set(data.id, { data, receivedAtMs: performance.now() });
  }

  public setRemotePlayerStatus(
    playerId: string,
    status: PlayerConnectionStatus,
    aiControlled?: boolean
  ): void {
    if (!this.multiplayerRoom || playerId === this.localPlayerId) return;
    this.playerStatuses.set(playerId, { status, aiControlled });

    const rig = this.rigs.get(playerId);

    if (status === 'reconnecting') {
      // Ghost the lagging car so it never causes unfair mid-race wrecks
      if (rig) rig.setGhost(true);
      this.emitHud();
      return;
    }

    if (status === 'disconnected' && aiControlled) {
      // Smoothly convert timed-out mid-race driver into an AI bot (marked AI/DC)
      if (rig) rig.setGhost(false);
      this.remotePlayerIds.delete(playerId);
      this.remoteTargets.delete(playerId);
      if (!this.aiProfiles.has(playerId) && this.vehicles.some((v) => v.id === playerId)) {
        this.aiProfiles.set(playerId, {
          skill: 0.9,
          aggression: 0.45,
          preferredLane: 0,
          laneTimer: 1,
          personality: 'apex',
        });
      }
      this.emitHud();
      return;
    }

    if (status === 'connected') {
      // Player reclaimed their car slot — restore solid mesh and remote control
      if (rig) rig.setGhost(false);
      this.aiProfiles.delete(playerId);
      if (this.vehicles.some((v) => v.id === playerId)) {
        this.remotePlayerIds.add(playerId);
      }
      this.emitHud();
      return;
    }

    if (status === 'left') {
      const car = this.vehicles.find((v) => v.id === playerId);
      if (car && !car.finished && this.screen === 'playing') {
        this.removeRemotePlayer(playerId);
      } else {
        this.emitHud();
      }
      return;
    }

    this.emitHud();
  }

  public removeRemotePlayer(id: string): void {
    this.remoteTargets.delete(id);
    this.remotePlayerIds.delete(id);
    this.aiProfiles.delete(id);
    const rig = this.rigs.get(id);
    if (rig) {
      this.scene.remove(rig.root);
      this.rigs.delete(id);
    }
    this.vehicles = this.vehicles.filter((v) => v.id !== id);
    if (this.multiplayerRoom) {
      this.multiplayerRoom = {
        ...this.multiplayerRoom,
        players: this.multiplayerRoom.players.filter((p) => p.id !== id),
      };
    }
    this.emitHud();
  }

  public setTrack(trackId: TrackId, matchDefaultWeather = false): void {
    if (trackId === this.currentTrackId && !matchDefaultWeather) return;
    this.currentTrackId = trackId;
    if (matchDefaultWeather) {
      this.currentWeatherId = TRACKS[trackId].defaultWeather;
    }
    this.compiledTrack = compileTrack(TRACKS[trackId]);
    this.rebuildTrackAndVehicles();
    this.applyWeather(this.currentWeatherId);
    this.snapCameraForScreen();
    this.emitHud();
  }

  public setWeather(weatherId: WeatherId): void {
    this.currentWeatherId = weatherId;
    this.applyWeather(weatherId);
    this.emitHud();
  }

  public updatePlayerCar(config: CarConfig): void {
    this.playerCarConfig = config;
    const playerRig = this.rigs.get('player');
    if (playerRig) {
      playerRig.applyVisuals(config.visuals);
    }
    // Keep player physics nitro max synchronized if not mid-race
    const p = this.getPlayerVehicle();
    if (p && this.screen !== 'playing') {
      const phys = computeCarPhysics(config.tuning, config.visuals.spoiler, this.currentWeatherId);
      p.nitro = phys.nitroMax * 0.85;
    }
  }

  public updateGraphics(settings: GraphicsSettings): void {
    this.graphics = settings;
    this.applyResolutionScale();
    const shadowsOn = !this.isSoftwareGl && settings.shadows;
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    this.scene.environment = settings.reflections ? this.pmremEnv : null;
    this.particleMesh.visible = settings.particles;
    this.audio.setVolumes(settings.masterVolume, settings.sfxVolume);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'hood', 'bumper'];
    const nextIdx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[nextIdx];
    this.showBanner(`Camera: ${this.cameraMode.toUpperCase()}`, 1.0);
    this.emitHud();
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  public isMuted(): boolean {
    return this.audio.isMuted();
  }

  public restartRace(): void {
    if (this.multiplayerRoom) return;
    this.audio.unlock();
    this.keys.clear();
    this.resetRaceState();
    this.screen = 'playing';
    document.body.dataset.state = 'playing';
    this.snapCameraForScreen();
    this.emitHud();
  }

  public setTouchInput(partial: Partial<InputState>): void {
    this.touchInput = { ...this.touchInput, ...partial };
  }

  public getPlayerVehicle(): VehicleState | undefined {
    return this.vehicles.find((v) => v.isPlayer);
  }

  private applyResolutionScale(): void {
    const baseRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const scale = clamp(this.graphics.resolutionScale, 0.6, 1.5);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(baseRatio * scale, 2));
  }

  private applyWeather(weatherId: WeatherId): void {
    const w = WEATHER_PRESETS[weatherId];
    this.skyMat.uniforms.topColor.value.set(w.skyTop);
    this.skyMat.uniforms.horizonColor.value.set(w.skyHorizon);
    this.scene.fog = new THREE.FogExp2(w.fogColor, w.fogDensity);
    this.scene.background = new THREE.Color(w.fogColor);

    this.sunLight.color.set(w.sunColor);
    this.sunLight.intensity = w.sunIntensity;
    this.sunLight.position.set(w.sunPos[0], w.sunPos[1], w.sunPos[2]);

    this.hemiLight.color.set(w.hemiSky);
    this.hemiLight.groundColor.set(w.hemiGround);
    this.hemiLight.intensity = w.hemiIntensity;

    this.renderer.toneMappingExposure = w.exposure;
    this.rainLines.visible = w.rainIntensity > 0;
    this.scene.environmentIntensity = w.envIntensity;

    if (this.builtTrack) {
      // Wet asphalt shines noticeably more during rain without blowing out at night
      this.builtTrack.roadMat.roughness = weatherId === 'rain' ? 0.42 : 1.0;
      this.builtTrack.roadMat.metalness = weatherId === 'rain' ? 0.18 : 0.0;
      this.builtTrack.roadMat.envMapIntensity = weatherId === 'rain' ? 0.38 : 0.12;
      this.builtTrack.roadMat.needsUpdate = true;
    }
  }

  private rebuildTrackAndVehicles(): void {
    if (this.builtTrack) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
    }
    this.rigs.forEach((rig) => this.scene.remove(rig.root));
    this.rigs.clear();
    if (this.ghostRig) {
      this.scene.remove(this.ghostRig.root);
      this.ghostRig = null;
    }

    this.builtTrack = buildTrackEnvironment(this.compiledTrack, this.maxAnisotropy);
    this.scene.add(this.builtTrack.group);

    // Build player + remote/AI supercars
    const playerRig = buildSupercar(this.playerCarConfig.visuals, this.contactShadowTex);
    this.scene.add(playerRig.root);
    this.rigs.set('player', playerRig);

    this.aiProfiles.clear();
    this.remotePlayerIds.clear();

    if (this.multiplayerRoom) {
      const remotePlayers = this.multiplayerRoom.players.filter(
        (p) => p.id !== this.localPlayerId
      );
      remotePlayers.forEach((rp) => {
        const rig = buildSupercar(rp.carVisuals, this.contactShadowTex);
        this.scene.add(rig.root);
        this.rigs.set(rp.id, rig);
        this.remotePlayerIds.add(rp.id);
      });

      const botsNeeded = this.multiplayerRoom.includeBots
        ? Math.max(0, MAX_ROOM_PLAYERS - this.multiplayerRoom.players.length)
        : 0;
      AI_OPPONENT_CONFIGS.slice(0, botsNeeded).forEach((aiCfg) => {
        const rig = buildSupercar(
          {
            paintColor: aiCfg.paintColor,
            accentColor: '#111827',
            finish: 'metallic',
            rimStyle: 'blade-5',
            rimColor: aiCfg.rimColor,
            caliperColor: '#f59e0b',
            spoiler: aiCfg.spoiler,
            windowTint: 0.75,
          },
          this.contactShadowTex
        );
        this.scene.add(rig.root);
        this.rigs.set(aiCfg.id, rig);
        this.aiProfiles.set(aiCfg.id, {
          skill: aiCfg.skill,
          aggression: 0.5,
          preferredLane: 0,
          laneTimer: 1,
          personality: aiCfg.personality,
        });
      });
    } else {
      AI_OPPONENT_CONFIGS.slice(0, 3).forEach((aiCfg) => {
        const rig = buildSupercar(
          {
            paintColor: aiCfg.paintColor,
            accentColor: '#111827',
            finish: 'metallic',
            rimStyle: 'blade-5',
            rimColor: aiCfg.rimColor,
            caliperColor: '#f59e0b',
            spoiler: aiCfg.spoiler,
            windowTint: 0.75,
          },
          this.contactShadowTex
        );
        this.scene.add(rig.root);
        this.rigs.set(aiCfg.id, rig);
        this.aiProfiles.set(aiCfg.id, {
          skill: aiCfg.skill,
          aggression: 0.5,
          preferredLane: 0,
          laneTimer: 1,
          personality: aiCfg.personality,
        });
      });
    }

    // Ghost car rig from saved local best lap
    this.savedGhostFrames = loadGhostFrames(this.currentTrackId);
    this.ghostRig = buildSupercar(
      { ...this.playerCarConfig.visuals, paintColor: '#38bdf8' },
      this.contactShadowTex
    );
    this.ghostRig.setGhost(true);
    this.ghostRig.root.visible = false;
    this.scene.add(this.ghostRig.root);

    this.resetRaceState();
  }

  private resetRaceState(skipCountdown = false): void {
    const playerPhys = computeCarPhysics(
      this.playerCarConfig.tuning,
      this.playerCarConfig.visuals.spoiler,
      this.currentWeatherId
    );

    if (this.multiplayerRoom) {
      const localRoomPlayer = this.multiplayerRoom.players.find(
        (p) => p.id === this.localPlayerId
      );
      const localSlot = localRoomPlayer ? localRoomPlayer.gridSlot : 0;
      const remotePlayers = this.multiplayerRoom.players.filter(
        (p) => p.id !== this.localPlayerId
      );
      const botsNeeded = this.multiplayerRoom.includeBots
        ? Math.max(0, MAX_ROOM_PLAYERS - this.multiplayerRoom.players.length)
        : 0;
      const usedSlots = new Set<number>([localSlot, ...remotePlayers.map((p) => p.gridSlot)]);
      const botSlots: number[] = [];
      for (let s = 0; s < MAX_ROOM_PLAYERS && botSlots.length < botsNeeded; s++) {
        if (!usedSlots.has(s)) botSlots.push(s);
      }

      this.vehicles = [
        createVehicleState(
          'player',
          localRoomPlayer?.name || this.playerCarConfig.name,
          this.playerCarConfig.visuals.paintColor,
          true,
          this.compiledTrack,
          localSlot,
          playerPhys.nitroMax
        ),
        ...remotePlayers.map((rp) =>
          createVehicleState(
            rp.id,
            rp.name,
            rp.carVisuals.paintColor,
            false,
            this.compiledTrack,
            rp.gridSlot,
            110
          )
        ),
        ...AI_OPPONENT_CONFIGS.slice(0, botsNeeded).map((ai, i) =>
          createVehicleState(
            ai.id,
            ai.name,
            ai.paintColor,
            false,
            this.compiledTrack,
            botSlots[i] ?? this.multiplayerRoom!.players.length + i,
            110
          )
        ),
      ];
    } else {
      this.vehicles = [
        createVehicleState(
          'player',
          this.playerCarConfig.name,
          this.playerCarConfig.visuals.paintColor,
          true,
          this.compiledTrack,
          0,
          playerPhys.nitroMax
        ),
        ...AI_OPPONENT_CONFIGS.slice(0, 3).map((ai, i) =>
          createVehicleState(ai.id, ai.name, ai.paintColor, false, this.compiledTrack, i + 1, 110)
        ),
      ];
    }

    this.raceTimeMs = 0;
    // Brief exciting countdown when starting a live race (skipped for ?autostart=1)
    this.countdownTimer = this.screen === 'playing' && !skipCountdown ? 2.4 : 0;
    this.lastCountdownInt = 4;
    this.checkpointFlash = 0;
    this.activeBanner = '';
    this.bannerTimer = 0;
    this.recordingFrames = [];
    this.bestLapRecording = [];
    this.recordTimer = 0;
    this.cameraShake = 0;

    // Sync mesh transforms immediately
    this.syncVehicleMeshes();
    const p = this.getPlayerVehicle();
    if (p) this.smoothedHeading = p.heading;
  }

  private snapCameraForScreen(): void {
    const p = this.getPlayerVehicle();
    if (!p) return;
    if (this.screen === 'playing' || this.screen === 'paused') {
      const dist = 8.2;
      this.camera.position.set(
        p.x - Math.sin(p.heading) * dist,
        p.y + 3.25,
        p.z - Math.cos(p.heading) * dist
      );
      _camLookCurrent.set(p.x + Math.sin(p.heading) * 6, p.y + 1.2, p.z + Math.cos(p.heading) * 6);
      this.camera.lookAt(_camLookCurrent);
    } else if (this.screen === 'garage') {
      const angle = 0.92;
      this.camera.position.set(
        p.x + Math.sin(angle) * 7.8,
        p.y + 2.1,
        p.z + Math.cos(angle) * 7.8
      );
      _camLookCurrent.set(p.x, p.y - 0.28, p.z);
      this.camera.lookAt(_camLookCurrent);
    } else {
      // Hero 3/4 front-quarter view framing player car cleanly on the RIGHT side clear of Title UI
      this.camera.position.set(p.x - 4.4, p.y + 1.95, p.z + 6.8);
      _camLookCurrent.set(p.x - 2.35, p.y + 0.85, p.z - 1.3);
      this.camera.lookAt(_camLookCurrent);
    }
  }

  private readPlayerInput(): InputState {
    let throttle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    let brake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    let steer =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    let handbrake = this.keys.has('Space');
    let nitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyN');
    const reset = this.keys.has('KeyR');

    // Merge mobile touch controls
    if (this.touchInput.throttle) throttle = Math.max(throttle, this.touchInput.throttle);
    if (this.touchInput.brake) brake = Math.max(brake, this.touchInput.brake);
    if (this.touchInput.steer) steer = this.touchInput.steer;
    if (this.touchInput.handbrake) handbrake = true;
    if (this.touchInput.nitro) nitro = true;

    // Gamepad API polling (Xbox / PlayStation controllers)
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const pads = navigator.getGamepads();
      const pad = pads?.[0];
      if (pad) {
        const axisX = Math.abs(pad.axes[0] ?? 0) > 0.14 ? pad.axes[0] : 0;
        if (axisX !== 0) steer = clamp(axisX, -1, 1);
        const rt = pad.buttons[7]?.value ?? 0;
        const lt = pad.buttons[6]?.value ?? 0;
        if (rt > 0.1) throttle = Math.max(throttle, rt);
        if (lt > 0.1) brake = Math.max(brake, lt);
        if (pad.buttons[0]?.pressed) handbrake = true; // A / Cross
        if (pad.buttons[2]?.pressed || pad.buttons[1]?.pressed) nitro = true; // X / B
      }
    }

    return { throttle, brake, steer, handbrake, nitro, reset };
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    maxLife: number,
    hex: number
  ): void {
    if (!this.graphics.particles) return;
    const p = this.particlePool[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particleCount;
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.scale = scale;
    p.color.setHex(hex);
  }

  private showBanner(text: string, duration = 1.4): void {
    this.activeBanner = text;
    this.bannerTimer = duration;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = clamp(rawDt, 0.004, 0.05);

    this.stepSimulation(dt);
    this.updateCamera(dt);
    this.updateParticlesAndRain(dt);
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepSimulation(dt: number): void {
    this.checkpointFlash = Math.max(0, this.checkpointFlash - dt * 2.2);
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.activeBanner = '';
    }
    this.cameraShake = Math.max(0, this.cameraShake - dt * 3.2);

    const player = this.getPlayerVehicle();
    if (!player) return;

    if (this.screen === 'playing') {
      // Countdown phase
      const allowMove = this.countdownTimer <= 0;
      if (this.countdownTimer > 0) {
        this.countdownTimer = Math.max(0, this.countdownTimer - dt);
        const cInt = Math.ceil(this.countdownTimer);
        if (cInt < this.lastCountdownInt && cInt > 0) {
          this.lastCountdownInt = cInt;
          this.audio.playBeep(440, 0.14, 0.12);
        }
        if (this.countdownTimer === 0) {
          this.audio.playBeep(880, 0.25, 0.15);
          this.showBanner('GO!', 0.9);
        }
      } else {
        this.raceTimeMs += dt * 1000;
      }

      // Update gantry start lights
      if (this.builtTrack) {
        this.builtTrack.startLights.forEach((mat, i) => {
          if (this.countdownTimer <= 0) {
            mat.emissive.setHex(0x22c55e);
            mat.emissiveIntensity = 2.6;
          } else {
            const threshold = 2.4 - i * 0.55;
            mat.emissive.setHex(0xef4444);
            mat.emissiveIntensity = this.countdownTimer <= threshold ? 2.8 : 0.15;
          }
        });
      }

      const playerInput = this.readPlayerInput();
      const playerPhys = computeCarPhysics(
        this.playerCarConfig.tuning,
        this.playerCarConfig.visuals.spoiler,
        this.currentWeatherId
      );
      const aiPhys = computeCarPhysics(
        { gearRatio: 0.55, suspensionStiffness: 0.65, tirePressure: 0.4, brakeBias: 0.55, nitroCapacity: 0.55 },
        'gt-wing',
        this.currentWeatherId
      );

      const nowPerf = performance.now();
      for (const car of this.vehicles) {
        if (this.remotePlayerIds.has(car.id)) {
          const entry = this.remoteTargets.get(car.id);
          if (entry) {
            const target = entry.data;
            // Velocity-based dead-reckoning extrapolation (capped at 160ms to prevent overshoot on packet drop)
            const ageSec = clamp((nowPerf - entry.receivedAtMs) / 1000, 0, 0.16);
            const extX = target.x + target.vx * ageSec;
            const extZ = target.z + target.vz * ageSec;
            const dx = extX - car.x;
            const dz = extZ - car.z;
            if (dx * dx + dz * dz > 18 * 18) {
              // Large divergence (e.g., reset): snap cleanly instead of smearing across map
              car.x = extX;
              car.y = target.y;
              car.z = extZ;
              car.heading = target.heading;
            } else {
              car.x = damp(car.x, extX, 16, dt);
              car.y = damp(car.y, target.y, 14, dt);
              car.z = damp(car.z, extZ, 16, dt);
              car.heading = dampAngle(car.heading, target.heading, 15, dt);
            }
            car.vx = target.vx;
            car.vz = target.vz;
            car.speed = damp(car.speed, target.speed, 12, dt);
            car.steerAngle = damp(car.steerAngle, target.steerAngle, 14, dt);
            car.wheelSpin = target.wheelSpin + (target.speed / 0.36) * ageSec;
            car.pitch = damp(car.pitch, target.pitch, 12, dt);
            car.roll = damp(car.roll, target.roll, 12, dt);
            car.isBraking = target.isBraking;
            car.isNitro = target.isNitro;
            car.isDrifting = target.isDrifting;
            car.lap = target.lap;
            car.totalProgress = target.totalProgress;
            car.finished = target.finished;
            car.finishTimeMs = target.finishTimeMs;
          }
          continue;
        }

        const aiProfile = this.aiProfiles.get(car.id);
        const input = car.isPlayer
          ? playerInput
          : computeAIInput(
              car,
              aiProfile!,
              this.vehicles,
              player,
              this.compiledTrack,
              dt
            );
        const ev = stepVehiclePhysics(
          car,
          input,
          car.isPlayer ? playerPhys : aiPhys,
          this.compiledTrack,
          dt,
          this.raceTimeMs,
          allowMove
        );

        if (car.isPlayer) {
          if (ev.collisionIntensity > 0.12) {
            this.cameraShake = Math.min(1, this.cameraShake + ev.collisionIntensity * 0.65);
            this.audio.playCollision(ev.collisionIntensity);
          }
          if (ev.turboBlowOff) this.audio.playTurboBlowOff();
          if (ev.checkpointCrossed) {
            this.checkpointFlash = 1;
            this.audio.playCheckpoint();
          }
          if (ev.lapCompleted && !ev.raceFinished) {
            this.audio.playLapComplete();
            this.showBanner(`Lap ${car.lap} / ${this.compiledTrack.def.laps}`, 1.6);
            if (this.recordingFrames.length > 10) {
              if (
                this.bestLapRecording.length === 0 ||
                car.lapTimesMs[car.lapTimesMs.length - 1] <= car.bestLapMs
              ) {
                this.bestLapRecording = [...this.recordingFrames];
              }
            }
            this.recordingFrames = [];
          }
          if (ev.raceFinished) {
            const finalRank = this.computeRank(car);
            this.audio.playFinishFanfare(finalRank === 1);
            if (this.recordingFrames.length > 10 && this.bestLapRecording.length === 0) {
              this.bestLapRecording = [...this.recordingFrames];
            }
            if (this.bestLapRecording.length > 10) {
              saveGhostFrames(this.currentTrackId, this.bestLapRecording);
            }
            this.finishRace(finalRank);
          }
        }
      }

      // Two-pass car-to-car collision relaxation so 8-car pileups separate smoothly
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < this.vehicles.length; i++) {
          const a = this.vehicles[i];
          const aStatus = this.playerStatuses.get(a.id);
          if (aStatus?.status === 'reconnecting') continue;
          const aRemote = this.remotePlayerIds.has(a.id);
          for (let j = i + 1; j < this.vehicles.length; j++) {
            const b = this.vehicles[j];
            const bStatus = this.playerStatuses.get(b.id);
            if (bStatus?.status === 'reconnecting') continue;
            const bRemote = this.remotePlayerIds.has(b.id);
            const hit = resolveCarCollision(a, b, aRemote, bRemote);
            if (pass === 0 && hit > 0.12 && (a.isPlayer || b.isPlayer)) {
              this.cameraShake = Math.min(1, this.cameraShake + hit * 0.55);
              this.audio.playCollision(hit);
            }
          }
        }
      }

      // Record player ghost frames @ 10Hz (single-player only)
      if (!this.multiplayerRoom && allowMove && !player.finished) {
        this.recordTimer += dt;
        if (this.recordTimer >= 0.1) {
          this.recordTimer = 0;
          this.recordingFrames.push({
            t: Math.round(this.raceTimeMs - player.lapStartTimeMs),
            x: Number(player.x.toFixed(2)),
            y: Number(player.y.toFixed(2)),
            z: Number(player.z.toFixed(2)),
            h: Number(player.heading.toFixed(3)),
          });
        }
      }

      // Emit local telemetry @ fixed 20Hz in multiplayer rooms
      if (this.multiplayerRoom && this.callbacks.onLocalTelemetry) {
        this.telemetryEmitTimer += dt;
        if (this.telemetryEmitTimer >= 0.05) {
          this.telemetryEmitTimer -= 0.05;
          if (this.telemetryEmitTimer > 0.05) this.telemetryEmitTimer = 0;
          this.callbacks.onLocalTelemetry({
            id: this.localPlayerId,
            x: Number(player.x.toFixed(2)),
            y: Number(player.y.toFixed(2)),
            z: Number(player.z.toFixed(2)),
            vx: Number(player.vx.toFixed(2)),
            vz: Number(player.vz.toFixed(2)),
            heading: Number(player.heading.toFixed(3)),
            speed: Number(player.speed.toFixed(2)),
            steerAngle: Number(player.steerAngle.toFixed(3)),
            wheelSpin: Number(player.wheelSpin.toFixed(3)),
            pitch: Number(player.pitch.toFixed(3)),
            roll: Number(player.roll.toFixed(3)),
            isBraking: player.isBraking,
            isNitro: player.isNitro,
            isDrifting: player.isDrifting,
            lap: player.lap,
            totalProgress: Number(player.totalProgress.toFixed(4)),
            finished: player.finished,
            finishTimeMs: Math.round(player.finishTimeMs),
          });
        }
      }

      // Playback best ghost car (hidden during online multiplayer)
      if (this.multiplayerRoom) {
        if (this.ghostRig) this.ghostRig.root.visible = false;
      } else {
        this.updateGhostPlayback(player);
      }

      // Drift smoke & nitro exhaust sparks
      for (const car of this.vehicles) {
        if (car.isDrifting && Math.random() < 0.7) {
          const bx = car.x - Math.sin(car.heading) * 1.5;
          const bz = car.z - Math.cos(car.heading) * 1.5;
          const side = (Math.random() > 0.5 ? 1 : -1) * 0.85;
          const rx = -Math.cos(car.heading) * side;
          const rz = Math.sin(car.heading) * side;
          this.spawnParticle(
            bx + rx,
            car.y + 0.25,
            bz + rz,
            (Math.random() - 0.5) * 1.5,
            0.9 + Math.random() * 1.2,
            (Math.random() - 0.5) * 1.5,
            0.95 + Math.random() * 0.5,
            0.55,
            0xdbeafe
          );
        }
        if (car.isNitro && Math.random() < 0.8) {
          const bx = car.x - Math.sin(car.heading) * 2.5;
          const bz = car.z - Math.cos(car.heading) * 2.5;
          this.spawnParticle(
            bx + (Math.random() - 0.5) * 0.6,
            car.y + 0.4,
            bz + (Math.random() - 0.5) * 0.6,
            -Math.sin(car.heading) * 6,
            0.5,
            -Math.cos(car.heading) * 6,
            0.65,
            0.25,
            0x38bdf8
          );
        }
      }

      this.currentCarSpeed = Math.abs(player.speed);

      // Update Web Audio synth
      this.audio.update({
        active: true,
        rpm: player.rpm,
        speedKmh: Math.abs(player.speed) * 3.6,
        driftSlip: player.driftSlip,
        isNitro: player.isNitro,
        rainIntensity: WEATHER_PRESETS[this.currentWeatherId].rainIntensity,
        dt,
      });

      this.syncVehicleMeshes();

      // Throttle HUD updates to ~14 Hz so React never churns at 60 FPS
      this.hudEmitTimer += dt;
      if (this.hudEmitTimer >= 0.07) {
        this.hudEmitTimer = 0;
        this.emitHud();
      }
    } else {
      // Gentle idle world orbit for title/garage/settings/leaderboard
      this.orbitAngle += dt * (this.screen === 'garage' ? 0.12 : 0.18);
      if (this.ghostRig) this.ghostRig.root.visible = false;
      this.syncVehicleMeshes();
    }

    // Keep shadow frustum centered on player car
    this.sunLight.target.position.set(player.x, player.y, player.z);
    const w = WEATHER_PRESETS[this.currentWeatherId];
    this.sunLight.position.set(player.x + w.sunPos[0] * 0.6, player.y + w.sunPos[1] * 0.7, player.z + w.sunPos[2] * 0.6);
  }

  private updateGhostPlayback(player: VehicleState): void {
    if (!this.ghostRig) return;
    if (this.savedGhostFrames.length < 4 || this.raceTimeMs <= 0) {
      this.ghostRig.root.visible = false;
      return;
    }
    const lapMs = this.raceTimeMs - player.lapStartTimeMs;
    const frames = this.savedGhostFrames;
    const lastFrame = frames[frames.length - 1];
    if (lapMs > lastFrame.t) {
      this.ghostRig.root.visible = false;
      return;
    }
    let idx = 0;
    while (idx < frames.length - 2 && frames[idx + 1].t < lapMs) {
      idx++;
    }
    const a = frames[idx];
    const b = frames[idx + 1];
    const alpha = clamp((lapMs - a.t) / Math.max(1, b.t - a.t), 0, 1);
    this.ghostRig.root.visible = true;
    this.ghostRig.root.position.set(
      a.x + (b.x - a.x) * alpha,
      a.y + (b.y - a.y) * alpha,
      a.z + (b.z - a.z) * alpha
    );
    this.ghostRig.root.rotation.y = a.h;
  }

  private syncVehicleMeshes(): void {
    const headlightsOn = WEATHER_PRESETS[this.currentWeatherId].headlightsOn;
    for (const car of this.vehicles) {
      const rig = this.rigs.get(car.id);
      if (!rig) continue;
      rig.root.position.set(car.x, car.y, car.z);
      rig.root.rotation.y = car.heading;
      rig.bodyTilt.rotation.x = car.pitch;
      rig.bodyTilt.rotation.z = car.roll;

      rig.wheels.forEach((w, idx) => {
        if (idx < 2) w.pivot.rotation.y = car.steerAngle;
        w.spin.rotation.x = car.wheelSpin;
      });
      rig.setLights(headlightsOn, car.isBraking, car.isNitro, car.hitFlash);
    }
  }

  private updateCamera(dt: number): void {
    const player = this.getPlayerVehicle();
    if (!player) return;

    if (this.screen === 'garage') {
      const angle = 0.92 + this.orbitAngle * 0.45 + this.garageManualYaw;
      _camDesired.set(
        player.x + Math.sin(angle) * 7.8,
        player.y + 2.1,
        player.z + Math.cos(angle) * 7.8
      );
      _camLookDesired.set(player.x, player.y - 0.28, player.z);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-7 * dt));
      _camLookCurrent.lerp(_camLookDesired, 1 - Math.exp(-9 * dt));
      this.camera.lookAt(_camLookCurrent);
      this.camera.fov = damp(this.camera.fov, 48, 6, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (
      this.screen === 'title' ||
      this.screen === 'settings' ||
      this.screen === 'leaderboard' ||
      this.screen === 'multiplayer'
    ) {
      // Gentle cinematic sway around 3/4 hero front-quarter view keeping player car on right side
      const sway = Math.sin(this.orbitAngle * 0.9) * 0.65;
      _camDesired.set(
        player.x - 4.4 + sway,
        player.y + 1.95 + Math.sin(this.orbitAngle * 0.55) * 0.16,
        player.z + 6.8
      );
      _camLookDesired.set(player.x - 2.35, player.y + 0.85, player.z - 1.3);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-3.5 * dt));
      _camLookCurrent.lerp(_camLookDesired, 1 - Math.exp(-4.5 * dt));
      this.camera.lookAt(_camLookCurrent);
      this.camera.fov = damp(this.camera.fov, 48, 4, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Active racing camera modes
    this.smoothedHeading = dampAngle(this.smoothedHeading, player.heading, 6.2, dt);
    const speedRatio = clamp(this.currentCarSpeed / 85, 0, 1);

    if (this.cameraMode === 'chase') {
      const dist = 7.8 + speedRatio * 1.45 + (player.isNitro ? 0.65 : 0);
      const height = 3.25 + speedRatio * 0.3;
      _camDesired.set(
        player.x - Math.sin(this.smoothedHeading) * dist,
        player.y + height,
        player.z - Math.cos(this.smoothedHeading) * dist
      );
      _camLookDesired.set(
        player.x + Math.sin(player.heading) * 6.5,
        player.y + 1.25,
        player.z + Math.cos(player.heading) * 6.5
      );
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-10 * dt));
      _camLookCurrent.lerp(_camLookDesired, 1 - Math.exp(-12 * dt));
    } else if (this.cameraMode === 'hood') {
      _camDesired.set(
        player.x + Math.sin(player.heading) * 0.55,
        player.y + 1.38,
        player.z + Math.cos(player.heading) * 0.55
      );
      _camLookDesired.set(
        player.x + Math.sin(player.heading) * 20,
        player.y + 1.05,
        player.z + Math.cos(player.heading) * 20
      );
      this.camera.position.copy(_camDesired);
      _camLookCurrent.copy(_camLookDesired);
    } else {
      _camDesired.set(
        player.x + Math.sin(player.heading) * 2.15,
        player.y + 0.72,
        player.z + Math.cos(player.heading) * 2.15
      );
      _camLookDesired.set(
        player.x + Math.sin(player.heading) * 22,
        player.y + 0.65,
        player.z + Math.cos(player.heading) * 22
      );
      this.camera.position.copy(_camDesired);
      _camLookCurrent.copy(_camLookDesired);
    }

    // Impact trauma shake
    if (this.cameraShake > 0.01) {
      const mag = this.cameraShake * this.cameraShake * 0.45;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
    }

    // Dynamic FOV kick with speed & nitro
    const targetFov = 62 + speedRatio * 14 + (player.isNitro ? 9 : 0);
    this.camera.fov = damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(_camLookCurrent);
  }

  private updateParticlesAndRain(dt: number): void {
    // Update pooled particles
    let dirty = false;
    for (let i = 0; i < this.particleCount; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -50, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      const sc = p.scale * t;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.set(sc, sc, sc);
      _dummy.rotation.set(p.life * 2, p.life * 1.4, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Update rain streaks following camera
    if (this.rainLines.visible) {
      const attr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      const dropSpeed = 48;
      for (let i = 0; i < this.rainDropCount; i++) {
        const b = i * 6;
        arr[b + 1] -= dropSpeed * dt;
        arr[b + 4] -= dropSpeed * dt;
        if (arr[b + 1] < -2) {
          const rx = cx + (Math.random() - 0.5) * 90;
          const rz = cz + (Math.random() - 0.5) * 90;
          const ry = 26 + Math.random() * 14;
          arr[b] = rx;
          arr[b + 1] = ry;
          arr[b + 2] = rz;
          arr[b + 3] = rx;
          arr[b + 4] = ry - 2.4;
          arr[b + 5] = rz;
        }
      }
      attr.needsUpdate = true;
    }
  }

  private computeRank(target: VehicleState): number {
    const sorted = [...this.vehicles].sort((a, b) => b.totalProgress - a.totalProgress);
    return sorted.findIndex((v) => v.id === target.id) + 1;
  }

  private finishRace(position: number): void {
    const player = this.getPlayerVehicle();
    if (!player) return;
    this.screen = 'gameover';
    document.body.dataset.state = 'gameover';
    this.audio.silenceLoops();

    const standings = [...this.vehicles]
      .sort((a, b) => b.totalProgress - a.totalProgress)
      .map((v) => {
        const st = v.isPlayer
          ? this.playerStatuses.get(this.localPlayerId)
          : this.playerStatuses.get(v.id);
        return {
          id: v.isPlayer ? this.localPlayerId : v.id,
          name: v.name,
          isPlayer: v.isPlayer,
          color: v.color,
          finishTimeMs: v.finished ? v.finishTimeMs : this.raceTimeMs + (this.compiledTrack.def.laps - v.totalProgress) * 32000,
          totalProgress: v.totalProgress,
          status: st?.status,
          aiControlled: st?.aiControlled,
          dnf: !v.finished && (st?.status === 'left' || (st?.status === 'disconnected' && !st?.aiControlled)),
        };
      });

    const results: RaceResultsSnapshot = {
      trackId: this.currentTrackId,
      trackName: this.compiledTrack.def.name,
      weatherId: this.currentWeatherId,
      position,
      totalRacers: this.vehicles.length,
      totalTimeMs: player.finishTimeMs,
      bestLapMs: player.bestLapMs || player.finishTimeMs,
      topSpeedKmh: Math.round(player.topSpeedKmh),
      driftScore: Math.round(player.driftScore),
      isNewRecord: false,
      lapTimesMs: [...player.lapTimesMs],
      roomCode: this.roomCode,
      standings,
    };

    if (this.multiplayerRoom && this.callbacks.onLocalTelemetry) {
      this.callbacks.onLocalTelemetry({
        id: this.localPlayerId,
        x: Number(player.x.toFixed(2)),
        y: Number(player.y.toFixed(2)),
        z: Number(player.z.toFixed(2)),
        vx: Number(player.vx.toFixed(2)),
        vz: Number(player.vz.toFixed(2)),
        heading: Number(player.heading.toFixed(3)),
        speed: Number(player.speed.toFixed(2)),
        steerAngle: Number(player.steerAngle.toFixed(3)),
        wheelSpin: Number(player.wheelSpin.toFixed(3)),
        pitch: Number(player.pitch.toFixed(3)),
        roll: Number(player.roll.toFixed(3)),
        isBraking: false,
        isNitro: false,
        isDrifting: false,
        lap: player.lap,
        totalProgress: Number(player.totalProgress.toFixed(4)),
        finished: true,
        finishTimeMs: Math.round(player.finishTimeMs),
      });
    }

    this.callbacks.onRaceFinished(results, [...this.bestLapRecording]);
    this.emitHud();
  }

  private emitHud(): void {
    const player = this.getPlayerVehicle();
    if (!player) return;
    const phys = computeCarPhysics(
      this.playerCarConfig.tuning,
      this.playerCarConfig.visuals.spoiler,
      this.currentWeatherId
    );
    const speedKmh = Math.round(Math.abs(player.speed) * 3.6);
    const snapshot: RaceHudSnapshot = {
      screen: this.screen,
      trackId: this.currentTrackId,
      weatherId: this.currentWeatherId,
      speedKmh,
      speedMph: Math.round(speedKmh * 0.621371),
      gear: player.gear,
      rpm: player.rpm,
      nitroRatio: clamp(player.nitro / phys.nitroMax, 0, 1),
      isNitro: player.isNitro,
      isDrifting: player.isDrifting,
      driftCombo: Math.round(player.driftCombo),
      driftScore: Math.round(player.driftScore),
      position: this.computeRank(player),
      totalRacers: this.vehicles.length,
      lap: Math.min(player.lap, this.compiledTrack.def.laps),
      totalLaps: this.compiledTrack.def.laps,
      raceTimeMs: this.raceTimeMs,
      currentLapMs: Math.max(0, this.raceTimeMs - player.lapStartTimeMs),
      bestLapMs: player.bestLapMs,
      countdown: this.countdownTimer,
      wrongWay: player.wrongWay,
      checkpointFlash: this.checkpointFlash,
      cameraMode: this.cameraMode,
      minimapRacers: this.vehicles.map((v, idx) => {
        const st = v.isPlayer
          ? this.playerStatuses.get(this.localPlayerId)
          : this.playerStatuses.get(v.id);
        return {
          id: v.id,
          isPlayer: v.isPlayer,
          x: v.x,
          z: v.z,
          color: v.isPlayer
            ? DISTINCT_RACER_COLORS[0]
            : DISTINCT_RACER_COLORS[(idx % (DISTINCT_RACER_COLORS.length - 1)) + 1],
          status: st?.status,
          aiControlled: st?.aiControlled,
        };
      }),
      activeBanner: this.activeBanner,
      syncPendingCount: this.syncPendingCount,
      online: this.isOnline,
      roomCode: this.roomCode,
    };
    this.callbacks.onHudUpdate(snapshot);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (this.screen === 'playing') e.preventDefault();
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) this.keys.clear();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.screen === 'garage') {
      this.garageDragging = true;
      this.garageLastX = e.clientX;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.garageDragging && this.screen === 'garage') {
      const dx = e.clientX - this.garageLastX;
      this.garageLastX = e.clientX;
      this.garageManualYaw -= dx * 0.008;
    }
  };

  private handlePointerUp = (): void => {
    this.garageDragging = false;
  };

  private handleResize = (): void => {
    const w = Math.max(this.container.clientWidth || window.innerWidth, 320);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 240);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.applyResolutionScale();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebglError?.('WebGL rendering context was interrupted.');
  };

  private handleContextRestored = (): void => {
    this.applyWeather(this.currentWeatherId);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.resizeObserver.disconnect();

    this.audio.dispose();
    if (this.builtTrack) this.builtTrack.dispose();
    this.contactShadowTex.dispose();
    if (this.pmremEnv) this.pmremEnv.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
