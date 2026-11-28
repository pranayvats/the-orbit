import type {
  ControllerStatus,
  MenuNavigationInput,
  PlayerInput,
} from './types';

const STICK_DEADZONE = 0.11;
const LOOK_DEADZONE = 0.16;

function applyDeadzone(value: number, deadzone: number): number {
  if (Math.abs(value) < deadzone) return 0;
  const sign = Math.sign(value);
  const scaled = Math.min(1, (Math.abs(value) - deadzone) / (1 - deadzone));
  return sign * (0.65 * scaled + 0.35 * scaled * scaled);
}

export function isDualShockController(id: string): boolean {
  const lower = id.toLowerCase();
  return (
    lower.includes('dualshock') ||
    lower.includes('dualsense') ||
    lower.includes('wireless controller') ||
    lower.includes('054c') ||
    lower.includes('09cc') ||
    lower.includes('05c4') ||
    lower.includes('0ce6') ||
    lower.includes('sony') ||
    lower.includes('playstation')
  );
}

export interface GamepadLike {
  index: number;
  id: string;
  connected: boolean;
  axes: readonly number[];
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
}

export interface InputSampleResult {
  p1: PlayerInput;
  p2: PlayerInput;
  p1Controller: ControllerStatus;
  p2Controller: ControllerStatus;
  missingSecondController: boolean;
  controllerWarning: string | null;
  pausePressed: boolean;
  menuNav: MenuNavigationInput;
}

export class InputManager {
  private keys = new Set<string>();
  private prevTriangleP1 = false;
  private prevTriangleP2 = false;
  private prevOptionsP1 = false;
  private prevOptionsP2 = false;
  private lastPauseTriggerTime = 0;

  private prevMenuUp = false;
  private prevMenuDown = false;
  private prevMenuLeft = false;
  private prevMenuRight = false;
  private prevMenuConfirm = false;

  private pendingCamToggleP1 = false;
  private pendingCamToggleP2 = false;
  private pendingPauseToggle = false;
  private pendingMenuUp = false;
  private pendingMenuDown = false;
  private pendingMenuConfirm = false;
  private listenersAttached = false;

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (!e.repeat) {
      if (e.code === 'KeyR' || e.code === 'Tab') {
        this.pendingCamToggleP1 = true;
      }
      if (e.code === 'KeyM' || e.code === 'Backslash') {
        this.pendingCamToggleP2 = true;
      }
      if (e.code === 'Escape') {
        this.pendingPauseToggle = true;
      }
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        this.pendingMenuUp = true;
      }
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        this.pendingMenuDown = true;
      }
      if (e.code === 'Enter') {
        this.pendingMenuConfirm = true;
      }
    }
    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space' ||
      e.code === 'Tab'
    ) {
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
  };

  private onGamepadConnected = (_e: GamepadEvent) => {};
  private onGamepadDisconnected = (_e: GamepadEvent) => {};

  public attach() {
    if (this.listenersAttached || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('gamepadconnected', this.onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);
    this.listenersAttached = true;
  }

  public detach() {
    if (!this.listenersAttached || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('gamepadconnected', this.onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.onGamepadDisconnected);
    this.listenersAttached = false;
  }

  public requestCameraToggle(playerId: 1 | 2) {
    if (playerId === 1) this.pendingCamToggleP1 = true;
    else this.pendingCamToggleP2 = true;
  }

  public requestPauseToggle() {
    this.pendingPauseToggle = true;
  }

  public setSyntheticKey(code: string, down: boolean) {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public clearAllKeys() {
    this.keys.clear();
  }

  public poll(
    gamepadsOverride?: ReadonlyArray<GamepadLike | null | undefined>,
    nowMs: number = typeof performance !== 'undefined' ? performance.now() : Date.now(),
  ): InputSampleResult {
    const rawPads: ReadonlyArray<GamepadLike | null | undefined> =
      gamepadsOverride ??
      (typeof navigator !== 'undefined' && navigator.getGamepads
        ? Array.from(navigator.getGamepads())
        : []);

    // Strict slot isolation: index 0 -> Player 1 ONLY, index 1 -> Player 2 ONLY
    const pad0 = rawPads[0] && rawPads[0].connected ? rawPads[0] : null;
    const pad1 = rawPads[1] && rawPads[1].connected ? rawPads[1] : null;

    const p1Controller = this.describeController(pad0, 0, 'WASD + L-Shift');
    const p2Controller = this.describeController(pad1, 1, 'Arrows + R-Shift');

    // Keyboard P1: WASD + Left Shift
    const kP1Yaw = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const kP1Pitch = (this.keys.has('KeyS') ? 1 : 0) - (this.keys.has('KeyW') ? 1 : 0);
    const kP1Roll = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    const kP1Throttle = this.keys.has('ShiftLeft') ? 1 : 0;
    const kP1Brake = this.keys.has('KeyC') || this.keys.has('ControlLeft') ? 1 : 0;

    // Keyboard P2: Arrow Keys + Right Shift
    const kP2Yaw =
      (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0);
    const kP2Pitch =
      (this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('ArrowUp') ? 1 : 0);
    const kP2Roll =
      (this.keys.has('Period') || this.keys.has('BracketRight') ? 1 : 0) -
      (this.keys.has('Comma') || this.keys.has('BracketLeft') ? 1 : 0);
    const kP2Throttle = this.keys.has('ShiftRight') ? 1 : 0;
    const kP2Brake = this.keys.has('Slash') || this.keys.has('Numpad0') ? 1 : 0;

    // Gamepad 0 -> Player 1 ONLY
    const g1 = this.readGamepad(pad0, this.prevTriangleP1, this.prevOptionsP1);
    this.prevTriangleP1 = g1.triangleHeld;
    this.prevOptionsP1 = g1.optionsHeld;

    // Gamepad 1 -> Player 2 ONLY
    const g2 = this.readGamepad(pad1, this.prevTriangleP2, this.prevOptionsP2);
    this.prevTriangleP2 = g2.triangleHeld;
    this.prevOptionsP2 = g2.optionsHeld;

    // Options on either controller OR Escape on keyboard triggers pause once per press
    const rawPause = g1.optionsEdge || g2.optionsEdge || this.pendingPauseToggle;
    let pausePressed = false;
    if (rawPause && nowMs - this.lastPauseTriggerTime > 160) {
      pausePressed = true;
      this.lastPauseTriggerTime = nowMs;
    }

    // Menu Navigation (D-Pad / Left Stick / Keyboard) for Pause Menu & Volume Slider
    const navUpHeld = g1.dpadUp || g2.dpadUp || g1.pitch < -0.55 || g2.pitch < -0.55;
    const navDownHeld = g1.dpadDown || g2.dpadDown || g1.pitch > 0.55 || g2.pitch > 0.55;
    const navLeftHeld =
      g1.dpadLeft ||
      g2.dpadLeft ||
      g1.yaw < -0.45 ||
      g2.yaw < -0.45 ||
      this.keys.has('ArrowLeft') ||
      this.keys.has('KeyA');
    const navRightHeld =
      g1.dpadRight ||
      g2.dpadRight ||
      g1.yaw > 0.45 ||
      g2.yaw > 0.45 ||
      this.keys.has('ArrowRight') ||
      this.keys.has('KeyD');
    const navConfirmHeld = g1.crossHeld || g2.crossHeld;

    const menuNav: MenuNavigationInput = {
      up: (navUpHeld && !this.prevMenuUp) || this.pendingMenuUp,
      down: (navDownHeld && !this.prevMenuDown) || this.pendingMenuDown,
      left: navLeftHeld ? 1 : 0,
      right: navRightHeld ? 1 : 0,
      leftEdge: navLeftHeld && !this.prevMenuLeft,
      rightEdge: navRightHeld && !this.prevMenuRight,
      confirm: (navConfirmHeld && !this.prevMenuConfirm) || this.pendingMenuConfirm,
    };

    this.prevMenuUp = navUpHeld;
    this.prevMenuDown = navDownHeld;
    this.prevMenuLeft = navLeftHeld;
    this.prevMenuRight = navRightHeld;
    this.prevMenuConfirm = navConfirmHeld;

    const p1: PlayerInput = {
      yaw: clampUnit(g1.yaw + kP1Yaw),
      pitch: clampUnit(g1.pitch + kP1Pitch),
      roll: clampUnit(g1.roll + kP1Roll),
      throttle: Math.max(g1.throttle, kP1Throttle),
      brake: Math.max(g1.brake, kP1Brake),
      lookX: g1.lookX,
      lookY: g1.lookY,
      switchCameraPressed: g1.triangleEdge || this.pendingCamToggleP1,
    };

    const p2: PlayerInput = {
      yaw: clampUnit(g2.yaw + kP2Yaw),
      pitch: clampUnit(g2.pitch + kP2Pitch),
      roll: clampUnit(g2.roll + kP2Roll),
      throttle: Math.max(g2.throttle, kP2Throttle),
      brake: Math.max(g2.brake, kP2Brake),
      lookX: g2.lookX,
      lookY: g2.lookY,
      switchCameraPressed: g2.triangleEdge || this.pendingCamToggleP2,
    };

    this.pendingCamToggleP1 = false;
    this.pendingCamToggleP2 = false;
    this.pendingPauseToggle = false;
    this.pendingMenuUp = false;
    this.pendingMenuDown = false;
    this.pendingMenuConfirm = false;

    const missingSecondController = !p2Controller.connected;
    let controllerWarning: string | null = null;
    if (!p1Controller.connected && !p2Controller.connected) {
      controllerWarning =
        'No controllers detected — Keyboard active (P1: WASD + L-Shift · P2: Arrows + R-Shift). Connect 2 DualShock 4 controllers to play on gamepads.';
    } else if (missingSecondController) {
      controllerWarning =
        'Controller 2 not connected! Player 2 is using Arrow Keys + Right Shift until a 2nd controller is plugged in.';
    }

    return {
      p1,
      p2,
      p1Controller,
      p2Controller,
      missingSecondController,
      controllerWarning,
      pausePressed,
      menuNav,
    };
  }

  private describeController(
    pad: GamepadLike | null,
    expectedIndex: number,
    keyboardFallback: string,
  ): ControllerStatus {
    if (!pad) {
      return {
        connected: false,
        index: expectedIndex,
        id: '',
        isDualShock: false,
        label: `Keyboard (${keyboardFallback})`,
      };
    }
    const ds4 = isDualShockController(pad.id);
    return {
      connected: true,
      index: expectedIndex,
      id: pad.id,
      isDualShock: ds4,
      label: ds4
        ? `DualShock 4 · Slot ${expectedIndex + 1}`
        : `Gamepad · Slot ${expectedIndex + 1}`,
    };
  }

  private readGamepad(
    pad: GamepadLike | null,
    prevTriangle: boolean,
    prevOptions: boolean,
  ) {
    if (!pad) {
      return {
        yaw: 0,
        pitch: 0,
        roll: 0,
        throttle: 0,
        brake: 0,
        lookX: 0,
        lookY: 0,
        triangleHeld: false,
        triangleEdge: false,
        optionsHeld: false,
        optionsEdge: false,
        crossHeld: false,
        dpadUp: false,
        dpadDown: false,
        dpadLeft: false,
        dpadRight: false,
      };
    }

    const axes = pad.axes || [];
    const btns = pad.buttons || [];

    const yaw = applyDeadzone(axes[0] ?? 0, STICK_DEADZONE);
    const pitch = applyDeadzone(axes[1] ?? 0, STICK_DEADZONE);
    const lookX = applyDeadzone(axes[2] ?? 0, LOOK_DEADZONE);
    const lookY = applyDeadzone(axes[3] ?? 0, LOOK_DEADZONE);

    const l1 = btns[4]?.pressed ? 1 : 0;
    const r1 = btns[5]?.pressed ? 1 : 0;
    const roll = r1 - l1;

    const l2Val = btns[6]?.value ?? (btns[6]?.pressed ? 1 : 0);
    const r2Val = btns[7]?.value ?? (btns[7]?.pressed ? 1 : 0);

    const triangleHeld = Boolean(btns[3]?.pressed);
    const triangleEdge = triangleHeld && !prevTriangle;

    // DualShock 4 Options button = index 9
    const optionsHeld = Boolean(btns[9]?.pressed);
    const optionsEdge = optionsHeld && !prevOptions;

    return {
      yaw,
      pitch,
      roll,
      throttle: clamp01(r2Val),
      brake: clamp01(l2Val),
      lookX,
      lookY,
      triangleHeld,
      triangleEdge,
      optionsHeld,
      optionsEdge,
      crossHeld: Boolean(btns[0]?.pressed),
      dpadUp: Boolean(btns[12]?.pressed),
      dpadDown: Boolean(btns[13]?.pressed),
      dpadLeft: Boolean(btns[14]?.pressed),
      dpadRight: Boolean(btns[15]?.pressed),
    };
  }
}

function clampUnit(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
