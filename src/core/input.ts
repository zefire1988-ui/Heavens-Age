// Unified keyboard, mouse, touch and virtual-stick input. No per-frame allocations.
// Desktop: left click = move / attack toward the cursor, left click-and-drag = 360° orbit camera, right mouse (hold) = main attack,
// Space = dodge, 1-4 = skills, wheel = zoom. Mobile: virtual stick or tap on the ground = move, drag = orbit, pinch = zoom, buttons = attack / dodge / skills.
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  attackPressed = false;
  /** Screen position of the last short click/tap (move order target). -1 when none. */
  clickX = -1; clickY = -1;
  pointerLocked = false;
  touchMoveX = 0;
  touchMoveY = 0;
  enabled = true;
  isTouch = false;
  private canvas: HTMLCanvasElement;
  // Mouse drag state.
  private leftDown = false;
  private rightDown = false;
  private dragMoved = 0;
  private lastX = 0;
  private lastY = 0;
  // Touch state.
  private touchAttackHeld = false;
  private touchCount = 0;
  private pinchDist = 0;
  private tapMoved = 0;
  private tapStart = 0;
  private tapX = 0; private tapY = 0;
  private lpTimer = 0;
  longPressX = 0; longPressY = 0; longPressFlag = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => { this.keys.clear(); this.leftDown = false; this.rightDown = false; this.touchAttackHeld = false; });
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Touch: one finger orbits, pinch zooms, a short tap sends a move order. (Pointer events on HUD controls use their own zones.)
    canvas.addEventListener('touchstart', this.onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
  }

  /** True on a touch / mobile browser: the same check that shows the touch controls instead of click controls. */
  get mobile(): boolean {
    return this.isTouch || (typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  }

  /** True while the main attack should keep firing: right mouse held, or the touch attack button held. */
  get attackHeld(): boolean {
    if (!this.enabled) return false;
    return this.touchAttackHeld || (this.rightDown && this.dragMoved < 8);
  }
  set attackHeld(v: boolean) { this.touchAttackHeld = v; }

  private onKeyDown = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (!this.enabled) return;
    if (!this.keys.has(e.code)) this.pressed.add(e.code);
    this.keys.add(e.code);
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    this.lastX = e.clientX; this.lastY = e.clientY;
    if (e.button === 0) { this.leftDown = true; this.dragMoved = 0; }
    else if (e.button === 2) { this.rightDown = true; this.dragMoved = 0; }
  };
  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      if (this.leftDown && this.dragMoved < 6 && this.enabled) { this.attackPressed = true; this.clickX = e.clientX; this.clickY = e.clientY; }
      this.leftDown = false;
    } else if (e.button === 2) this.rightDown = false;
  };
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    // Right mouse is reserved for held attacks; only the left button drags the orbit camera.
    if (!this.leftDown) return;
    const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
    this.lastX = e.clientX; this.lastY = e.clientY;
    this.mouseDX += dx; this.mouseDY += dy;
    this.dragMoved += Math.abs(dx) + Math.abs(dy);
  };
  private onWheel = (e: WheelEvent): void => { if (!this.enabled) return; e.preventDefault(); this.wheel += Math.sign(e.deltaY); };

  private onTouchStart = (e: TouchEvent): void => {
    if (!this.enabled) return;
    this.isTouch = true;
    this.touchCount = e.touches.length;
    if (e.touches.length === 1) {
      const t = e.touches[0];
      this.lastX = t.clientX; this.lastY = t.clientY;
      this.tapX = t.clientX; this.tapY = t.clientY;
      this.tapMoved = 0; this.tapStart = performance.now();
      window.clearTimeout(this.lpTimer);
      this.lpTimer = window.setTimeout(() => { if (this.enabled && this.touchCount === 1 && this.tapMoved < 12) { this.longPressX = this.lastX; this.longPressY = this.lastY; this.longPressFlag = true; this.tapMoved = 999; } }, 520);
    } else if (e.touches.length >= 2) {
      window.clearTimeout(this.lpTimer);
      const a = e.touches[0], b = e.touches[1];
      this.pinchDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }
  };
  private onTouchMove = (e: TouchEvent): void => {
    if (!this.enabled) return;
    if (e.touches.length === 1 && this.touchCount <= 1) {
      const t = e.touches[0];
      const dx = t.clientX - this.lastX, dy = t.clientY - this.lastY;
      this.lastX = t.clientX; this.lastY = t.clientY;
      this.tapMoved += Math.abs(dx) + Math.abs(dy);
      if (this.tapMoved > 12) window.clearTimeout(this.lpTimer);
      this.mouseDX += dx * 1.7; this.mouseDY += dy * 1.7;
      if (e.cancelable) e.preventDefault();
    } else if (e.touches.length >= 2) {
      const a = e.touches[0], b = e.touches[1];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (this.pinchDist > 0) this.wheel += -(d - this.pinchDist) / 28; // spread fingers = zoom in
      this.pinchDist = d;
      this.touchCount = 2;
      if (e.cancelable) e.preventDefault();
    }
  };
  private onTouchEnd = (e: TouchEvent): void => {
    window.clearTimeout(this.lpTimer);
    if (e.touches.length === 0) {
      if (this.touchCount === 1 && this.tapMoved < 12 && performance.now() - this.tapStart < 380 && this.enabled) {
        this.attackPressed = true; this.clickX = this.tapX; this.clickY = this.tapY;
      }
      this.touchCount = 0; this.pinchDist = 0;
    } else {
      this.touchCount = e.touches.length; this.pinchDist = 0;
      if (e.touches.length === 1) { this.lastX = e.touches[0].clientX; this.lastY = e.touches[0].clientY; }
    }
  };

  /** Returns and clears a long-press (touch hold) request: screen coordinates for a context menu. */
  consumeLongPress(): { x: number; y: number } | null { if (!this.longPressFlag) return null; this.longPressFlag = false; return { x: this.longPressX, y: this.longPressY }; }
  key(code: string): boolean { return this.keys.has(code); }
  keyPressed(code: string): boolean { return this.pressed.has(code); }
  addTouchLook(dx: number, dy: number): void { if (!this.enabled) return; this.mouseDX += dx; this.mouseDY += dy; }
  setTouchMove(x: number, y: number): void { this.touchMoveX = x; this.touchMoveY = y; }
  triggerAttack(): void { if (this.enabled) { this.touchAttackHeld = true; this.attackPressed = true; } }
  releaseAttack(): void { this.touchAttackHeld = false; }
  press(code: string): void { if (this.enabled) this.pressed.add(code); }
  releasePointer(): void { if (document.pointerLockElement === this.canvas) document.exitPointerLock?.(); }

  // Movement axes: x = strafe right, y = forward. Filled into a shared object to avoid allocations.
  readMove(out: { x: number; y: number }): void {
    let x = 0, y = 0;
    if (this.enabled) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
      x += this.touchMoveX; y += this.touchMoveY;
    }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    out.x = x; out.y = y;
  }

  endFrame(): void {
    this.pressed.clear();
    this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0; this.attackPressed = false; this.clickX = -1; this.clickY = -1;
  }
  clearKeys(): void { this.keys.clear(); this.leftDown = false; this.rightDown = false; this.touchAttackHeld = false; this.touchMoveX = 0; this.touchMoveY = 0; }
}
