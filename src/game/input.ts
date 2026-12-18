import type {
  ControllerStatus,
  MenuNavigationInput,
  PlayerInput,
} from './types';

const STICK_DEADZONE = 0.15;
const LOOK_DEADZONE = 0.16;

function applyDeadzone(value: number, deadzone: number): number {
  if (!Number.isFinite(value) || Math.abs(value) < deadzone) return 0;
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
  menuNav: [MenuNavigationInput, MenuNavigationInput];
}

export class InputManager {
  private keys = new Set<string>();
  private prevTriangleP1 = false;
  private prevTriangleP2 = false;
  private prevOptionsP1 = false;
  private prevOptionsP2 = false;
  private lastPauseTriggerTime = -Infinity;
  private slots: [number | null, number | null] = [null, null];

  private previousMenu: [number, number] = [0, 0];
  private menuMode = true;

  private pendingCamToggleP1 = false;
  private pendingCamToggleP2 = false;
  private pendingPauseToggle = false;
  private listenersAttached = false;

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape') return;
    if (e.target instanceof HTMLElement
        && e.target.closest('input, select, textarea, [contenteditable]')) return;
    this.keys.add(e.code);
    if (!e.repeat) {
      if (e.code === 'KeyR' || e.code === 'Tab') {
        this.pendingCamToggleP1 = true;
      }
      if (e.code === 'KeyM' || e.code === 'Backslash') {
        this.pendingCamToggleP2 = true;
      }
      if (e.code === 'KeyP') {
        this.pendingPauseToggle = true;
      }
    }
    if (!this.menuMode && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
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

  public setMenuMode(menu: boolean) {
    this.menuMode = menu;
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
    let rawPads: ReadonlyArray<GamepadLike | null | undefined> = gamepadsOverride ?? [];
    if (!gamepadsOverride && typeof navigator !== 'undefined') {
      try {
        rawPads = Array.from(navigator.getGamepads?.() ?? []);
      } catch {
        // Some embedded browsers block gamepad reads while the page is unfocused.
      }
    }

    // Keep each connected pilot in the same seat if the other pad disappears.
    const available = rawPads.filter((pad): pad is GamepadLike => Boolean(pad?.connected));
    for (const slot of [0, 1] as const) {
      if (!available.some(pad => pad.index === this.slots[slot])) this.slots[slot] = null;
    }
    for (const pad of available) {
      if (this.slots.includes(pad.index)) continue;
      const preferred = pad.index === 1 ? 1 : 0;
      const slot = this.slots[preferred] === null ? preferred : 1 - preferred;
      if (this.slots[slot] === null) this.slots[slot] = pad.index;
    }
    const [pad0, pad1] = this.slots.map(index => available.find(pad => pad.index === index) ?? null);

    const p1Controller = this.describeController(pad0, 0, 'W/A/D/F · S Brake');
    const p2Controller = this.describeController(pad1, 1, 'Arrows + R-Shift');

    // Keyboard P1: WASD + Left Shift
    const kP1Yaw = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const kP1Pitch = (this.keys.has('KeyF') ? 1 : 0) - (this.keys.has('KeyW') ? 1 : 0);
    const kP1Roll = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    const kP1Throttle = this.keys.has('ShiftLeft') ? 1 : 0;
    const kP1Brake = this.keys.has('KeyS') || this.keys.has('KeyC') || this.keys.has('ControlLeft') ? 1 : 0;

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

    // Options on either controller OR P on keyboard triggers pause once per press
    const rawPause = g1.optionsEdge || g2.optionsEdge || this.pendingPauseToggle;
    let pausePressed = false;
    if (rawPause && nowMs - this.lastPauseTriggerTime > 160) {
      pausePressed = true;
      this.lastPauseTriggerTime = nowMs;
    }

    const menuNav: [MenuNavigationInput, MenuNavigationInput] = [
      this.readMenu(pad0, g1, 0),
      this.readMenu(pad1, g2, 1),
    ];

    const brake1 = Math.max(g1.brake, kP1Brake);
    const brake2 = Math.max(g2.brake, kP2Brake);
    const p1: PlayerInput = {
      yaw: clampUnit(g1.yaw + kP1Yaw),
      pitch: clampUnit(g1.pitch + kP1Pitch),
      roll: clampUnit(g1.roll + kP1Roll),
      throttle: brake1 > 0.02 ? 0 : Math.max(g1.throttle, kP1Throttle),
      brake: brake1,
      lookX: g1.lookX,
      lookY: g1.lookY,
      switchCameraPressed: g1.triangleEdge || this.pendingCamToggleP1,
    };

    const p2: PlayerInput = {
      yaw: clampUnit(g2.yaw + kP2Yaw),
      pitch: clampUnit(g2.pitch + kP2Pitch),
      roll: clampUnit(g2.roll + kP2Roll),
      throttle: brake2 > 0.02 ? 0 : Math.max(g2.throttle, kP2Throttle),
      brake: brake2,
      lookX: g2.lookX,
      lookY: g2.lookY,
      switchCameraPressed: g2.triangleEdge || this.pendingCamToggleP2,
    };

    this.pendingCamToggleP1 = false;
    this.pendingCamToggleP2 = false;
    this.pendingPauseToggle = false;

    const missingSecondController = !p2Controller.connected;
    let controllerWarning: string | null = null;
    if (!p1Controller.connected && !p2Controller.connected) {
      controllerWarning =
        'No controllers detected — Keyboard active (P1: W/A/D/F · S Brake · P2: Arrows + R-Shift). Connect 2 DualShock 4 controllers to play on gamepads.';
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

  private readMenu(
    pad: GamepadLike | null,
    flight: ReturnType<InputManager['readGamepad']>,
    slot: 0 | 1,
  ): MenuNavigationInput {
    const held = [
      flight.dpadUp || flight.pitch < -0.55,
      flight.dpadDown || flight.pitch > 0.55,
      flight.dpadLeft || flight.yaw < -0.55,
      flight.dpadRight || flight.yaw > 0.55,
      flight.crossHeld,
      pad?.buttons[1]?.pressed,
      pad?.buttons[4]?.pressed,
      pad?.buttons[5]?.pressed,
    ].reduce((mask, pressed, index) => pressed ? mask | (1 << index) : mask, 0);
    // Button edges on the first visible sample also wake a browser gamepad.
    const edges = held & ~this.previousMenu[slot];
    this.previousMenu[slot] = held;
    return {
      up: Boolean(edges & 1),
      down: Boolean(edges & 2),
      left: Boolean(edges & 4),
      right: Boolean(edges & 8),
      confirm: Boolean(edges & 16),
      back: Boolean(edges & 32),
      previousTab: Boolean(edges & 64),
      nextTab: Boolean(edges & 128),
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

  private triggerValue(button?: GamepadLike['buttons'][number]) {
    const value = button?.value ?? 0;
    if (Number.isFinite(value) && value > 0) return clamp01((value - 0.04) / 0.96);
    return button?.pressed ? 1 : 0;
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

    const l2Val = this.triggerValue(btns[6]);
    const r2Val = this.triggerValue(btns[7]);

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
