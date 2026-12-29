import { newMatchId } from './leaderboard';
import * as THREE from 'three';
import { OrbitalMaterialDetail, createOrbitalEnvironment } from './orbitalMaterials';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GRAPHICS_QUALITY, type GraphicsPreset, type GraphicsTier } from './graphics';
import { InputManager, type InputSampleResult } from './input';
import { MissionManager } from './missions';
import { ThrusterParticleSystem } from './particles';
import {
  createShipPhysics,
  getShipAltitudeKm,
  resetShipPhysics,
  updatePlayerCamera,
  updateShipPhysics,
  type ShipPhysics,
} from './physics';
import { soundManager } from './sound';
import { createSpacecraftModel, type SpacecraftModel } from './spacecraft';
import type {
  GameMode,
  HudSnapshot,
  MenuNavigationInput,
  PlayerCount,
  PlayerState,
} from './types';
import { createOrbitalWorld, ISS_POSITION, type OrbitalWorld } from './world';

const P1_SPAWN = new THREE.Vector3(-12, 274, 16);
const P1_SOLO_SPAWN = new THREE.Vector3(0, 274, 16);
const P2_SPAWN = new THREE.Vector3(12, 274, 16);
export const MATCH_DURATION_SECONDS = 90;

const _invQuat = new THREE.Quaternion();
const _relTarget = new THREE.Vector3();
const _viewportSize = new THREE.Vector2();

/** Only active matches should pause when the browser tab is hidden. */
export function shouldAutoPauseForVisibility(
  hidden: boolean,
  mode: GameMode,
  paused: boolean,
): boolean {
  return hidden && !paused && (mode === 'mission' || mode === 'flight-test');
}

let integratedUHD = false;
export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    integratedUHD = /Intel.*UHD/i.test(gpu);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camP1: THREE.PerspectiveCamera;
  private camP2: THREE.PerspectiveCamera;
  private world: OrbitalWorld;
  private missions: MissionManager;
  private ship1Model: SpacecraftModel;
  private ship2Model: SpacecraftModel;
  private particles1: ThrusterParticleSystem;
  private particles2: ThrusterParticleSystem;
  private ship1: ShipPhysics;
  private ship2: ShipPhysics;
  private input: InputManager;
  private sampled: InputSampleResult;
  private pilotNames = ['Player 1', 'Player 2'];
  private isSoftwareGl: boolean;
  private environment: THREE.WebGLRenderTarget;
  private orbitalMaterials: OrbitalMaterialDetail;
  private orbitalReflections = false;

  private mode: GameMode = 'menu';
  private activePlayMode: 'flight-test' | 'mission' = 'mission';
  private playerCount: PlayerCount = 2;
  private paused = false;
  private elapsed = 0;
  private timeRemaining = MATCH_DURATION_SECONDS;
  private launchRemaining = 0;
  private matchId = '';
  private winner: 1 | 2 | 'tie' | null = null;
  private eventP1: string | null = null;
  private eventP2: string | null = null;
  private eventTimerP1 = 0;
  private eventTimerP2 = 0;

  private rafId = 0;
  private contextLost = false;
  private graphicsPreset: GraphicsPreset;
  private graphicsTier: GraphicsTier = 'medium';
  private slowSeconds = 0;
  private disposed = false;
  private lastTime = 0;
  private hudAcc = 0;
  private fpsSamples = 0;
  private fpsAcc = 0;
  private currentFps = 60;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onMenuNav?: (nav: [MenuNavigationInput, MenuNavigationInput], p1Connected: boolean, p2Connected: boolean) => void;
  private onContextLostCb?: (lost: boolean) => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onContextLost?: (lost: boolean) => void,
    onMenuNav?: (nav: [MenuNavigationInput, MenuNavigationInput], p1Connected: boolean, p2Connected: boolean) => void,
    graphicsPreset: GraphicsPreset = 'auto',
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLostCb = onContextLost;
    this.onMenuNav = onMenuNav;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.graphicsPreset = graphicsPreset;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !integratedUHD,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setScissorTest(true);

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x010205);

    this.environment = this.createEnvironment();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.46;

    const maxAnisotropy = Math.min(
      8,
      this.renderer.capabilities.getMaxAnisotropy() || 1,
    );

    const halfW = Math.floor(w / 2);
    this.camP1 = new THREE.PerspectiveCamera(64, halfW / h, 0.09, 2600);
    this.camP2 = new THREE.PerspectiveCamera(64, (w - halfW) / h, 0.09, 2600);
    this.camP1.layers.enable(1);
    this.camP2.layers.enable(2);

    this.world = createOrbitalWorld(this.scene, this.isSoftwareGl, maxAnisotropy);
    this.missions = new MissionManager(this.scene, maxAnisotropy);

    this.ship1Model = createSpacecraftModel(1, this.isSoftwareGl, maxAnisotropy);
    this.ship2Model = createSpacecraftModel(2, this.isSoftwareGl, maxAnisotropy);
    this.scene.add(this.ship1Model.root);
    this.scene.add(this.ship2Model.root);
    this.orbitalMaterials = new OrbitalMaterialDetail([this.world.issGroup, this.ship1Model.root, this.ship2Model.root], maxAnisotropy);

    this.particles1 = new ThrusterParticleSystem(this.scene, 0x7dd3fc);
    this.particles2 = new ThrusterParticleSystem(this.scene, 0xfdba74);

    this.setGraphicsPreset(graphicsPreset);

    this.ship1 = createShipPhysics(1, P1_SPAWN, ISS_POSITION);
    this.ship2 = createShipPhysics(2, P2_SPAWN, ISS_POSITION);

    this.syncShipMeshes(0, 0, 0, 0, 0);

    this.input = new InputManager();
    this.input.attach();
    this.sampled = this.input.poll();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camP1);
    }

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private createEnvironment() {
    if (this.orbitalReflections) {
      try { return createOrbitalEnvironment(this.renderer); } catch { /* Retain the original environment if HDR is unavailable. */ }
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    try {
      return pmrem.fromScene(room, 0.16, 0.1, 100, { size: 128 });
    } finally {
      room.dispose();
      pmrem.dispose();
    }
  }

  public setMenuNavHandler(cb: (nav: [MenuNavigationInput, MenuNavigationInput], p1Connected: boolean, p2Connected: boolean) => void) {
    this.onMenuNav = cb;
  }

  public setPilotNames(player1: string, player2: string) {
    this.pilotNames = [player1.trim() || 'Player 1', player2.trim() || 'Player 2'];
  }

  public setPlayerCount(count: PlayerCount) {
    this.playerCount = count;
    this.applyRenderScale();
    this.updateViewportAspects();
    this.emitHud();
  }

  public startGame(
    playerCount: PlayerCount,
    playMode: 'flight-test' | 'mission',
  ) {
    soundManager.unlockAudio();
    this.playerCount = playerCount;
    this.activePlayMode = playMode;
    this.mode = playMode;
    this.applyRenderScale();
    this.paused = false;
    this.elapsed = 0;
    this.lastTime = performance.now();
    this.timeRemaining = MATCH_DURATION_SECONDS;
    this.launchRemaining = playMode === 'mission' ? 2.8 : 0;
    this.matchId = playMode === 'mission' ? newMatchId() : '';
    this.winner = null;

    this.ship2Model.root.visible = playerCount === 2;
    this.particles1.reset();
    this.particles2.reset();
    this.particles2.setVisible(playerCount === 2);

    if (playMode === 'mission') {
      this.missions.setActive(true, playerCount);
      this.eventP1 = this.eventP2 = null;
      this.eventTimerP1 = this.eventTimerP2 = 0;
      const target1 = this.missions.getNextRingPosition(1);
      const target2 = this.missions.getNextRingPosition(2);
      resetShipPhysics(
        this.ship1,
        this.missions.getStartingPosition(playerCount === 1 ? 0 : -1),
        target1,
      );
      resetShipPhysics(this.ship2, this.missions.getStartingPosition(1), target2);
    } else {
      this.missions.setActive(false, playerCount);
      this.eventP1 = null;
      this.eventP2 = null;
      this.eventTimerP1 = 0;
      this.eventTimerP2 = 0;
      resetShipPhysics(
        this.ship1,
        playerCount === 1 ? P1_SOLO_SPAWN : P1_SPAWN,
        ISS_POSITION,
      );
      resetShipPhysics(this.ship2, P2_SPAWN, ISS_POSITION);
    }

    this.ship1.cameraMode = 'third-person';
    this.ship2.cameraMode = 'third-person';
    this.updateViewportAspects();
    this.syncShipMeshes(0, 0, 0, 0, 0);
    soundManager.playMatchStart();
    this.emitHud();
  }

  public startFlightTest(playerCount: PlayerCount = this.playerCount) {
    this.startGame(playerCount, 'flight-test');
  }

  public startMissionMatch(playerCount: PlayerCount = this.playerCount) {
    this.startGame(playerCount, 'mission');
  }

  public restartMatch() {
    this.startGame(this.playerCount, this.activePlayMode);
  }

  public returnToMenu() {
    this.setPilotNames('', '');
    this.mode = 'menu';
    this.applyRenderScale();
    this.paused = false;
    this.winner = null;
    this.missions.setActive(false, this.playerCount);
    this.ship2Model.root.visible = this.playerCount === 2;
    this.particles1.reset();
    this.particles2.reset();
    this.particles2.setVisible(this.playerCount === 2);
    soundManager.updateEngineAndMusic(0, false);
    this.updateViewportAspects();
    this.emitHud();
  }

  public togglePause() {
    if (this.mode === 'menu' || this.mode === 'results') return;
    this.setPaused(!this.paused);
  }

  public setPaused(paused: boolean) {
    if (this.mode === 'menu' || this.mode === 'results') return;
    this.paused = paused;
    this.lastTime = performance.now();
    if (this.paused) {
      soundManager.updateEngineAndMusic(0, false);
    }
    this.emitHud();
  }

  public setVolume(percent: number) {
    soundManager.unlockAudio();
    soundManager.setVolume(percent);
    this.emitHud();
  }

  public toggleCamera(playerId: 1 | 2) {
    this.input.requestCameraToggle(playerId);
  }

  private updateViewportAspects() {
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 240);
    if (this.playerCount === 1) {
      this.camP1.aspect = w / h;
      this.camP1.updateProjectionMatrix();
    } else {
      const halfW = Math.floor(w / 2);
      this.camP1.aspect = halfW / h;
      this.camP1.updateProjectionMatrix();
      this.camP2.aspect = (w - halfW) / h;
      this.camP2.updateProjectionMatrix();
    }
  }

  private handleVisibilityChange = () => {
    soundManager.setHidden(document.hidden);
    // Do not let a match run while its tab is hidden. Keep the pause in place
    // when the player returns so they can resume deliberately.
    if (shouldAutoPauseForVisibility(document.hidden, this.mode, this.paused)) {
      this.setPaused(true);
    }
    // Avoid a large simulation delta when the tab becomes visible again.
    this.lastTime = performance.now();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 240);
    this.renderer.setSize(w, h);
    this.applyRenderScale();
    this.updateViewportAspects();
  };

  public setGraphicsPreset(preset: GraphicsPreset) {
    this.graphicsPreset = preset;
    this.slowSeconds = 0;
    this.applyGraphicsTier(preset === 'auto' ? (this.isSoftwareGl || integratedUHD ? 'low' : 'medium') : preset);
  }

  private applyGraphicsTier(tier: GraphicsTier) {
    this.graphicsTier = tier;
    const quality = GRAPHICS_QUALITY[tier];
    const reflections = (tier === 'high' || tier === 'ultra') && !this.isSoftwareGl;
    if (this.orbitalReflections !== reflections) {
      this.orbitalReflections = reflections;
      const previous = this.environment;
      this.environment = this.createEnvironment();
      this.scene.environment = this.environment.texture;
      previous.dispose();
    }
    this.scene.environmentIntensity = reflections ? 0.64 : 0.46;
    this.orbitalMaterials.setTier(tier);
    this.renderer.shadowMap.enabled = quality.shadows && !this.isSoftwareGl;
    this.world.setGraphics(tier);
    this.particles1.setBudget(quality.particles);
    this.particles2.setBudget(quality.particles);
    this.applyRenderScale();
  }

  private applyRenderScale() {
    const quality = GRAPHICS_QUALITY[this.graphicsTier];
    const split = this.playerCount === 2 && (this.mode === 'mission' || this.mode === 'flight-test');
    const scale = split ? quality.splitScale : quality.soloScale;
    const pixels = Math.max(1, this.renderer.domElement.clientWidth * this.renderer.domElement.clientHeight);
    const budget = { low: 1200000, medium: 2100000, high: 3200000, ultra: 4200000 }[this.graphicsTier];
    const ratio = Math.min(window.devicePixelRatio || 1, quality.pixelRatioCap) * scale;
    this.renderer.setPixelRatio(Math.min(ratio, Math.sqrt(budget / pixels)));
  }

  private handleContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.rafId);
    if (this.mode === 'mission' || this.mode === 'flight-test') this.setPaused(true);
    this.onContextLostCb?.(true);
  };

  private handleContextRestored = () => {
    if (this.disposed) return;
    this.environment.dispose();
    this.environment = this.createEnvironment();
    this.scene.environment = this.environment.texture;
    this.applyGraphicsTier(this.graphicsTier);
    this.contextLost = false;
    this.lastTime = performance.now();
    this.onContextLostCb?.(false);
    this.scheduleNextFrame();
  };

  private scheduleNextFrame() {
    if (!this.disposed && !this.contextLost) {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick() {
    if (this.disposed || this.contextLost) return;

    const now = performance.now();
    const rawDelta = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const delta = Math.min(Math.max(rawDelta, 0.001), 0.1);

    this.fpsSamples++;
    this.fpsAcc += rawDelta;
    if (this.fpsAcc >= 0.5) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAcc);
      if (this.graphicsPreset === 'auto' && this.graphicsTier === 'medium' && !this.paused
          && (this.mode === 'mission' || this.mode === 'flight-test')) {
        this.slowSeconds = this.currentFps < 29 ? this.slowSeconds + Math.min(this.fpsAcc, 1) : 0;
        if (this.slowSeconds >= 2.5) this.applyGraphicsTier('low');
      } else {
        this.slowSeconds = 0;
      }
      this.fpsSamples = 0;
      this.fpsAcc = 0;
    }

    const sampled = this.input.poll(undefined, now);
    this.sampled = sampled;

    // Handle Options button / P pause toggle cleanly
    if (sampled.pausePressed && (this.mode === 'flight-test' || this.mode === 'mission')) {
      this.togglePause();
    }

    const menuMode = this.paused || this.mode === 'menu' || this.mode === 'results';
    this.input.setMenuMode(menuMode);
    if (menuMode && !sampled.pausePressed) {
      this.onMenuNav?.(sampled.menuNav, sampled.p1Controller.connected, sampled.p2Controller.connected);
    }

    if (!menuMode) {
      if (sampled.p1.switchCameraPressed) {
        this.ship1.cameraMode =
          this.ship1.cameraMode === 'third-person' ? 'cockpit' : 'third-person';
        this.ship1.camInitialized = false;
        soundManager.playCameraSwitch();
        this.setEvent(1, `Camera: ${this.ship1.cameraMode === 'cockpit' ? 'Cockpit' : '3rd Person'}`);
      }
      if (this.playerCount === 2 && sampled.p2.switchCameraPressed) {
        this.ship2.cameraMode =
          this.ship2.cameraMode === 'third-person' ? 'cockpit' : 'third-person';
        this.ship2.camInitialized = false;
        soundManager.playCameraSwitch();
        this.setEvent(2, `Camera: ${this.ship2.cameraMode === 'cockpit' ? 'Cockpit' : '3rd Person'}`);
      }
    }

    if (this.mode === 'menu' || this.mode === 'results') {
      this.elapsed += delta;
      this.world.update(delta, this.elapsed);
      const angle = 0.73 + Math.sin(this.elapsed * 0.085) * 0.48;
      this.camP1.position.set(
        Math.sin(angle) * 39,
        302,
        -70 + Math.cos(angle) * 39,
      );
      this.camP1.lookAt(ISS_POSITION);
      if (this.mode === 'menu' && this.container.clientWidth >= 960) {
        this.camP1.translateX(Math.min(27, this.camP1.aspect * 14));
        this.camP1.translateY(-3);
      }
      soundManager.updateEngineAndMusic(0, false);
    } else if (!this.paused && this.launchRemaining > 0) {
      this.launchRemaining = Math.max(0, this.launchRemaining - rawDelta);
      this.world.update(delta, this.elapsed);
      updatePlayerCamera(this.ship1, this.camP1, this.ship1Model.cockpitAnchor, delta);
      if (this.playerCount === 2) updatePlayerCamera(this.ship2, this.camP2, this.ship2Model.cockpitAnchor, delta);
      soundManager.updateEngineAndMusic(0, false);
    } else if (!this.paused) {
      this.elapsed += delta;
      this.world.update(delta, this.elapsed);

      // Use the same controls in practice and every lap. Substep slow
      // frames so the timer and the ships don't run at different speeds.
      const steps = Math.ceil(delta / (1 / 30));
      for (let i = 0; i < steps; i++) {
        updateShipPhysics(this.ship1, sampled.p1, delta / steps);
        if (this.playerCount === 2) updateShipPhysics(this.ship2, sampled.p2, delta / steps);
      }

      if (this.mode === 'mission') {
        const res = this.missions.update(
          delta,
          this.elapsed,
          this.ship1,
          this.ship2,
          this.world.debris,
          this.playerCount,
        );
        if (res.eventP1) this.setEvent(1, res.eventP1);
        if (this.playerCount === 2 && res.eventP2) this.setEvent(2, res.eventP2);

        this.timeRemaining = Math.max(0, this.timeRemaining - rawDelta);
        if (this.timeRemaining <= 0) {
          this.finishMatch();
        }
      }

      this.syncShipMeshes(
        delta,
        sampled.p1.throttle,
        sampled.p1.brake,
        this.playerCount === 2 ? sampled.p2.throttle : 0,
        this.playerCount === 2 ? sampled.p2.brake : 0,
      );

      updatePlayerCamera(this.ship1, this.camP1, this.ship1Model.cockpitAnchor, delta);
      if (this.playerCount === 2) {
        updatePlayerCamera(this.ship2, this.camP2, this.ship2Model.cockpitAnchor, delta);
      }

      const maxThrust = Math.max(
        sampled.p1.throttle,
        sampled.p1.brake * 0.7,
        this.playerCount === 2 ? sampled.p2.throttle : 0,
        this.playerCount === 2 ? sampled.p2.brake * 0.7 : 0,
      );
      soundManager.updateEngineAndMusic(maxThrust, true);
    } else {
      soundManager.updateEngineAndMusic(0, false);
    }

    if (!this.paused && this.eventTimerP1 > 0) {
      this.eventTimerP1 -= delta;
      if (this.eventTimerP1 <= 0) this.eventP1 = null;
    }
    if (!this.paused && this.eventTimerP2 > 0) {
      this.eventTimerP2 -= delta;
      if (this.eventTimerP2 <= 0) this.eventP2 = null;
    }

    this.renderViewports();

    this.hudAcc += delta;
    if (this.hudAcc >= 0.065 || sampled.p1.switchCameraPressed || sampled.p2.switchCameraPressed) {
      this.hudAcc = 0;
      this.emitHud(sampled);
    }

    this.scheduleNextFrame();
  }

  private finishMatch() {
    this.mode = 'results';
    this.applyRenderScale();
    soundManager.updateEngineAndMusic(0, false);
    if (this.playerCount === 1) {
      this.winner = 1;
    } else {
      const s1 = this.missions.state.scoreP1;
      const s2 = this.missions.state.scoreP2;
      this.winner = s1 > s2 ? 1 : s2 > s1 ? 2 : 'tie';
    }
    soundManager.playMatchFinish();
    this.emitHud();
  }

  private setEvent(playerId: 1 | 2, text: string) {
    if (playerId === 1) {
      this.eventP1 = text;
      this.eventTimerP1 = 2.1;
    } else {
      this.eventP2 = text;
      this.eventTimerP2 = 2.1;
    }
  }

  private syncShipMeshes(
    delta: number,
    throttleP1: number,
    brakeP1: number,
    throttleP2: number,
    brakeP2: number,
  ) {
    this.ship1Model.root.position.copy(this.ship1.position);
    this.ship1Model.root.quaternion.copy(this.ship1.quaternion);

    this.ship1Model.shieldBubble.visible = this.ship1.shieldCooldown > 0;
    if (this.ship1Model.shieldBubble.visible) {
      this.ship1Model.shieldBubble.rotation.y += delta * 2.5;
    }

    this.updatePlume(this.ship1Model, throttleP1, brakeP1, this.ship1.boostRemaining, delta);

    this.ship1Model.root.updateMatrixWorld(true);
    this.particles1.update(
      delta,
      this.ship1.position,
      this.ship1.quaternion,
      throttleP1,
      brakeP1,
      3.3,
      -1.85,
      this.mode === 'flight-test' || this.mode === 'mission',
    );

    if (this.playerCount === 2) {
      this.ship2Model.root.position.copy(this.ship2.position);
      this.ship2Model.root.quaternion.copy(this.ship2.quaternion);

      this.ship2Model.shieldBubble.visible = this.ship2.shieldCooldown > 0;
      if (this.ship2Model.shieldBubble.visible) {
        this.ship2Model.shieldBubble.rotation.y += delta * 2.5;
      }

      this.updatePlume(this.ship2Model, throttleP2, brakeP2, this.ship2.boostRemaining, delta);

      this.ship2Model.root.updateMatrixWorld(true);
      this.particles2.update(
        delta,
        this.ship2.position,
        this.ship2.quaternion,
        throttleP2,
        brakeP2,
        3.1,
        -1.75,
        this.mode === 'flight-test' || this.mode === 'mission',
      );
    }
  }

  private updatePlume(model: SpacecraftModel, throttle: number, brake: number, ringBoost: number, delta: number) {
    // Inertia keeps the ship moving without a continuous engine burn.
    const power = brake > 0.02 ? 0 : Math.max(throttle, ringBoost > 0 ? 0.28 : 0);
    for (const cone of model.thrusterCones) {
      const scale = THREE.MathUtils.damp(cone.scale.z, 0.025 + power * 1.25, 15, delta);
      cone.scale.z = scale;
      cone.scale.setX(0.35 + 0.65 * Math.min(1, scale));
      cone.scale.setY(cone.scale.x);
    }
  }

  private renderViewports() {
    const size = this.renderer.getSize(_viewportSize);
    const w = size.x;
    const h = size.y;
    const inFlight = this.mode === 'mission' || this.mode === 'flight-test';
    const singleScreen = !inFlight || this.playerCount === 1;

    const p1RootWasVisible = this.ship1Model.root.visible;
    const p2RootWasVisible = this.ship2Model.root.visible;
    const setOccluders = (model: SpacecraftModel, visible: boolean) => {
      // The switch bank alone consists of dozens of meshes. Show it
      // only to the pilot actually sitting inside this capsule.
      for (const child of model.root.children) {
        if (child.userData.isCockpitInterior) child.visible = !visible;
      }
      model.canopyGlass.visible = visible;
      model.cockpitOccluders.forEach((object) => {
        object.visible = visible && (!object.userData.orbitalDetail || this.graphicsTier === 'high' || this.graphicsTier === 'ultra') && (object !== model.shieldBubble ||
          (model === this.ship1Model ? this.ship1 : this.ship2).shieldCooldown > 0);
      });
    };

    if (singleScreen) {
      if (this.camP1.aspect !== w / h) {
        this.camP1.aspect = w / h;
        this.camP1.updateProjectionMatrix();
      }

      if (!inFlight) {
        this.ship1Model.root.visible = false;
        this.ship2Model.root.visible = false;
      }
      const p1Cockpit = inFlight && this.ship1.cameraMode === 'cockpit';
      setOccluders(this.ship1Model, !p1Cockpit);
      // Do not render the other ship as a floating cockpit from the solo pilot's seat.
      if (p1Cockpit) this.ship2Model.root.visible = false;

      this.renderer.setViewport(0, 0, w, h);
      this.renderer.setScissor(0, 0, w, h);
      this.renderer.render(this.scene, this.camP1);

      setOccluders(this.ship1Model, true);
      this.ship1Model.root.visible = p1RootWasVisible;
      this.ship2Model.root.visible = p2RootWasVisible;
      return;
    }

    const halfW = Math.floor(w / 2);
    if (this.camP1.aspect !== halfW / h || this.camP2.aspect !== (w - halfW) / h) {
      this.camP1.aspect = halfW / h;
      this.camP1.updateProjectionMatrix();
      this.camP2.aspect = (w - halfW) / h;
      this.camP2.updateProjectionMatrix();
    }

    // Player 1 viewport.
    const p1Cockpit = this.ship1.cameraMode === 'cockpit';
    setOccluders(this.ship1Model, !p1Cockpit);
    this.renderer.setViewport(0, 0, halfW, h);
    this.renderer.setScissor(0, 0, halfW, h);
    this.renderer.render(this.scene, this.camP1);

    // Restore both ships before preparing Player 2's independent view.
    setOccluders(this.ship1Model, true);
    this.ship2Model.root.visible = p2RootWasVisible;

    // Player 2 viewport.
    const p2Cockpit = this.ship2.cameraMode === 'cockpit';
    setOccluders(this.ship2Model, !p2Cockpit);
    this.renderer.setViewport(halfW, 0, w - halfW, h);
    this.renderer.setScissor(halfW, 0, w - halfW, h);
    this.renderer.render(this.scene, this.camP2);

    // Restore scene visibility for the next frame.
    setOccluders(this.ship1Model, true);
    setOccluders(this.ship2Model, true);
    this.ship1Model.root.visible = p1RootWasVisible;
    this.ship2Model.root.visible = p2RootWasVisible;
  }

  private computeWaypointHint(
    ship: ShipPhysics,
    camera: THREE.PerspectiveCamera,
    targetWorld: THREE.Vector3,
  ): { distance: number; dir: [number, number]; behind: boolean; outside: boolean } {
    _relTarget.copy(targetWorld).sub(ship.position);
    const distance = Math.round(_relTarget.length());
    _invQuat.copy(camera.quaternion).invert();
    _relTarget.copy(targetWorld).sub(camera.position).applyQuaternion(_invQuat);
    const behind = _relTarget.z >= 0;
    const vertical = Math.max(0.001, Math.abs(_relTarget.z)) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const x = _relTarget.x / (vertical * camera.aspect);
    const y = _relTarget.y / vertical;
    const scale = Math.max(1, Math.abs(x), Math.abs(y));
    return {
      distance,
      behind,
      outside: behind || Math.abs(x) > 0.9 || y > 0.54 || y < -0.4,
      dir: behind && Math.abs(x) + Math.abs(y) < 0.08 ? [1, 0] : [x / scale, y / scale],
    };
  }

  private emitHud(sampled = this.sampled) {
    const m = this.missions.state;
    const target1 =
      this.mode === 'mission'
        ? this.missions.getNextRingPosition(1)
        : ISS_POSITION;
    const target2 =
      this.mode === 'mission'
        ? this.missions.getNextRingPosition(2)
        : ISS_POSITION;

    const hint1 = this.computeWaypointHint(this.ship1, this.camP1, target1);
    const hint2 = this.computeWaypointHint(this.ship2, this.camP2, target2);

    const p1: PlayerState = {
      id: 1,
      name: this.pilotNames[0],
      callsign: 'DRAGON-1',
      accentColor: '#38bdf8',
      position: [
        Math.round(this.ship1.position.x),
        Math.round(this.ship1.position.y),
        Math.round(this.ship1.position.z),
      ],
      speed: Math.round(this.ship1.speed),
      maxSpeed: Math.round(this.ship1.maxSpeed * 12),
      altitude: getShipAltitudeKm(this.ship1),
      score: m.scoreP1,
      capsulesCollected: m.capsulesP1,
      satellitesRescued: m.satellitesP1,
      ringsPassed: m.ringsP1,
      debrisHits: m.debrisHitsP1,
      cameraMode: this.ship1.cameraMode,
      controller: sampled.p1Controller,
      boostRemaining: this.ship1.boostRemaining,
      shieldCooldown: this.ship1.shieldCooldown,
      rescuingProgress: m.rescuingProgressP1,
      nextRingDistance: hint1.distance,
      nextRingName: this.missions.getNextRing(1).name,
      nextRingDir: hint1.dir,
      nextRingBehind: hint1.behind,
      nextRingOutside: hint1.outside,
    };

    const p2: PlayerState = {
      id: 2,
      name: this.pilotNames[1],
      callsign: 'ORION-2',
      accentColor: '#f59e0b',
      position: [
        Math.round(this.ship2.position.x),
        Math.round(this.ship2.position.y),
        Math.round(this.ship2.position.z),
      ],
      speed: Math.round(this.ship2.speed),
      maxSpeed: Math.round(this.ship2.maxSpeed * 12),
      altitude: getShipAltitudeKm(this.ship2),
      score: m.scoreP2,
      capsulesCollected: m.capsulesP2,
      satellitesRescued: m.satellitesP2,
      ringsPassed: m.ringsP2,
      debrisHits: m.debrisHitsP2,
      cameraMode: this.ship2.cameraMode,
      controller: sampled.p2Controller,
      boostRemaining: this.ship2.boostRemaining,
      shieldCooldown: this.ship2.shieldCooldown,
      rescuingProgress: m.rescuingProgressP2,
      nextRingDistance: hint2.distance,
      nextRingName: this.missions.getNextRing(2).name,
      nextRingDir: hint2.dir,
      nextRingBehind: hint2.behind,
      nextRingOutside: hint2.outside,
    };

    const showMissingSecond =
      this.playerCount === 2 && sampled.missingSecondController;

    if (p1.cameraMode === 'cockpit') {
      this.ship1Model.updateInstruments(p1.speed, p1.altitude, hint1.dir, hint1.behind);
    }
    if (this.playerCount === 2 && p2.cameraMode === 'cockpit') {
      this.ship2Model.updateInstruments(p2.speed, p2.altitude, hint2.dir, hint2.behind);
    }

    this.onHudUpdate({
      mode: this.mode,
      playerCount: this.playerCount,
      timeRemaining: this.timeRemaining,
      launchRemaining: this.launchRemaining,
      matchId: this.matchId,
      elapsed: this.elapsed,
      p1,
      p2,
      missingSecondController: showMissingSecond,
      controllerWarning: showMissingSecond ? sampled.controllerWarning : null,
      paused: this.paused,
      volume: soundManager.getVolume(),
      winner: this.winner,
      eventP1: this.eventP1,
      eventP2: this.eventP2,
      fps: this.currentFps,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.input.detach();
    soundManager.dispose();
    this.orbitalMaterials.dispose();
    this.world.dispose();
    this.missions.dispose();
    this.ship1Model.dispose();
    this.ship2Model.dispose();
    this.particles1.dispose();
    this.particles2.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

