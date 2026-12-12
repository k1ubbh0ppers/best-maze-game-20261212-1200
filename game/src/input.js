// input.js — keyboard + mouse state for the gardener. Keys are tracked as
// held/pressed sets; mouse clicks become intents (walk-to, mark, inspect)
// that main.js interprets against the world.

export class InputState {
  constructor(canvas) {
    this.canvas = canvas;
    this.held = new Set();
    this.pressed = new Set();
    this.mouse = { x: 0, y: 0, down: false, rightDown: false, inside: false };
    this.clicks = []; // {x, y, button, shift}
    this.wheelDelta = 0;
    this.anyGesture = false;
    this.onGesture = null;
    this.bind();
  }

  bind() {
    window.addEventListener('keydown', (event) => {
      const key = normalizeKey(event);
      if (GAME_KEYS.has(key)) event.preventDefault();
      if (!event.repeat) this.pressed.add(key);
      this.held.add(key);
      this.gesture();
    });
    window.addEventListener('keyup', (event) => {
      this.held.delete(normalizeKey(event));
    });
    window.addEventListener('blur', () => {
      this.held.clear();
      this.mouse.down = false;
    });
    this.canvas.addEventListener('mousemove', (event) => {
      const pos = this.toCanvas(event);
      this.mouse.x = pos.x;
      this.mouse.y = pos.y;
      this.mouse.inside = true;
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.mouse.inside = false;
      this.mouse.down = false;
    });
    this.canvas.addEventListener('mousedown', (event) => {
      const pos = this.toCanvas(event);
      this.mouse.x = pos.x;
      this.mouse.y = pos.y;
      if (event.button === 0) this.mouse.down = true;
      if (event.button === 2) this.mouse.rightDown = true;
      this.clicks.push({ x: pos.x, y: pos.y, button: event.button, shift: event.shiftKey });
      this.gesture();
      event.preventDefault();
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.mouse.down = false;
      if (event.button === 2) this.mouse.rightDown = false;
    });
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    this.canvas.addEventListener('wheel', (event) => {
      this.wheelDelta += Math.sign(event.deltaY);
      event.preventDefault();
    }, { passive: false });
  }

  gesture() {
    if (!this.anyGesture) {
      this.anyGesture = true;
      this.onGesture?.();
    }
  }

  toCanvas(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (this.canvas.width / rect.width),
      y: (event.clientY - rect.top) * (this.canvas.height / rect.height),
    };
  }

  /** Movement intent from WASD/arrows, normalized; {x, y, active}. */
  moveVector() {
    let x = 0;
    let y = 0;
    if (this.held.has('a') || this.held.has('arrowleft')) x -= 1;
    if (this.held.has('d') || this.held.has('arrowright')) x += 1;
    if (this.held.has('w') || this.held.has('arrowup')) y -= 1;
    if (this.held.has('s') || this.held.has('arrowdown')) y += 1;
    const length = Math.hypot(x, y);
    if (length === 0) return { x: 0, y: 0, active: false };
    return { x: x / length, y: y / length, active: true };
  }

  sprintHeld() {
    return this.held.has('shift');
  }

  /** True once per physical press (consumed at end of frame). */
  wasPressed(...keys) {
    return keys.some((key) => this.pressed.has(key));
  }

  /** Drain queued clicks for this frame. */
  takeClicks() {
    const clicks = this.clicks;
    this.clicks = [];
    return clicks;
  }

  takeWheel() {
    const delta = this.wheelDelta;
    this.wheelDelta = 0;
    return delta;
  }

  /** Call at the very end of each frame. */
  endFrame() {
    this.pressed.clear();
  }
}

const GAME_KEYS = new Set([
  'w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
  ' ', 'shift', 'm', 'p', 'h', 'r', 'e', 'q', 'escape', 'enter', 'tab',
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
]);

export function normalizeKey(event) {
  if (event.key === 'Shift') return 'shift';
  if (event.key === 'Escape') return 'escape';
  if (event.key === ' ') return ' ';
  return event.key.toLowerCase();
}

/** Human-readable control list for the help screen and README parity. */
export const CONTROL_LINES = [
  ['W A S D / Arrows', 'Walk the hedge paths'],
  ['Shift (hold)', 'Sprint — drains stamina, sentinels hear it'],
  ['Space / E', 'Dash · interact · shatter a cracked wall'],
  ['Mouse click', 'Walk to that corridor (pathfinding)'],
  ['Right-click', 'Drop / clear a brass marker pin'],
  ['Mouse hover', 'Inspect keys, shards, sentinels, gates'],
  ['Wheel', 'Zoom the garden view'],
  ['M', 'Full map of everything you have mapped'],
  ['P / Esc', 'Pause'],
  ['H', 'Help'],
  ['R', 'Restart this depth (same seed)'],
  ['Enter', 'Confirm · next depth'],
];
