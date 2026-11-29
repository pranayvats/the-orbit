export type GameMode = 'menu' | 'flight-test' | 'mission' | 'results';

export type PlayerCount = 1 | 2;

export type CameraMode = 'third-person' | 'cockpit';

export interface ControllerStatus {
  connected: boolean;
  index: number;
  id: string;
  isDualShock: boolean;
  label: string;
}

export interface PlayerInput {
  pitch: number; // -1 to 1
  yaw: number; // -1 to 1
  roll: number; // -1 to 1
  throttle: number; // 0 to 1
  brake: number; // 0 to 1
  lookX: number; // -1 to 1
  lookY: number; // -1 to 1
  switchCameraPressed: boolean;
}

export interface MenuNavigationInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  confirm: boolean;
  back: boolean;
  previousTab: boolean;
  nextTab: boolean;
}

export interface PlayerState {
  id: 1 | 2;
  name: string;
  callsign: string;
  accentColor: string;
  position: [number, number, number];
  speed: number;
  maxSpeed: number;
  altitude: number;
  score: number;
  capsulesCollected: number;
  satellitesRescued: number;
  ringsPassed: number;
  debrisHits: number;
  cameraMode: CameraMode;
  controller: ControllerStatus;
  boostRemaining: number;
  shieldCooldown: number;
  rescuingProgress: number; // 0 to 1
  nextRingDistance: number;
  nextRingName: string;
  nextRingBehind?: boolean;
  nextRingOutside?: boolean;
  nextRingDir: [number, number]; // camera-relative screen direction (-1..1)
}

export interface HudSnapshot {
  mode: GameMode;
  playerCount: PlayerCount;
  timeRemaining: number;
  launchRemaining: number;
  matchId: string;
  elapsed: number; // seconds elapsed
  p1: PlayerState;
  p2: PlayerState;
  missingSecondController: boolean;
  controllerWarning: string | null;
  paused: boolean;
  volume: number; // 0 to 100
  winner: 1 | 2 | 'tie' | null;
  eventP1: string | null;
  eventP2: string | null;
  fps: number;
}
