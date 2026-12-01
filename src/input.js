/* 입력 — 키보드 · 마우스(포인터락/드래그 폴백) · 터치 */
export class Input {
  constructor(dom, hud) {
    this.dom = dom;
    this.hud = hud;
    this.keys = new Set();
    this.lookDX = 0;
    this.lookDY = 0;
    this.zoomDelta = 0;
    this.locked = false;
    this.enabled = false;

    this._pressed = new Set();      // 이번 프레임에 새로 눌린 키
    this._mouseDown = false;
    this._dragLook = false;
    this._dragStart = { x: 0, y: 0, t: 0 };
    this._moved = 0;

    // 터치
    this.stick = { x: 0, y: 0, active: false, id: null, cx: 0, cy: 0 };
    this.touchLook = { id: null, x: 0, y: 0 };
    this.touchFlags = { attack: false, jump: false, dash: false, parry: false, q: false, e: false };

    window.addEventListener('keydown', (e) => {
      if (e.repeat) { return; }
      const k = e.code;
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
      this.keys.add(k);
      this._pressed.add(k);
      if (k === 'Escape') this.releaseLock();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      document.body.classList.toggle('locked', this.locked);
    });

    dom.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (this.locked) {
        if (e.button === 0) this._pressed.add('Mouse0');
        if (e.button === 2) this._pressed.add('Mouse2');
        return;
      }
      if (e.button === 0) {
        // 첫 클릭은 시점 고정용 — 공격으로 소비하지 않는다
        this._pendingLock = true;
        this.requestLock();
        this._mouseDown = true;
        this._moved = 0;
        this._dragStart = { x: e.clientX, y: e.clientY, t: performance.now() };
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked) {
        this.lookDX += e.movementX || 0;
        this.lookDY += e.movementY || 0;
      } else if (this._mouseDown) {
        const dx = e.clientX - this._dragStart.x;
        const dy = e.clientY - this._dragStart.y;
        this._moved += Math.abs(dx) + Math.abs(dy);
        this.lookDX += dx * 0.55;
        this.lookDY += dy * 0.55;
        this._dragStart.x = e.clientX;
        this._dragStart.y = e.clientY;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (!this.enabled) return;
      if (e.button === 0 && this._mouseDown) {
        const dt = performance.now() - this._dragStart.t;
        const wasPending = this._pendingLock;
        this._pendingLock = false;
        if (!wasPending && this._moved < 8 && dt < 320) this._pressed.add('Mouse0');
        this._mouseDown = false;
      }
      if (e.button === 2 && this.locked) this._pressed.delete('Mouse2');
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('click', () => {
      if (this.enabled && !this.locked && !this.isTouch) this.requestLock();
    });
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      this.zoomDelta += Math.sign(e.deltaY) * 0.8;
      e.preventDefault();
    }, { passive: false });

    this._bindTouch();
  }

  get isTouch() {
    return window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  }

  requestLock() {
    if (this.isTouch) return;
    const p = this.dom.requestPointerLock?.();
    if (p && p.catch) p.catch(() => {});
  }
  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _bindTouch() {
    const stick = document.getElementById('stick');
    const knob = document.getElementById('stickKnob');
    if (!stick) return;
    if (this.isTouch) document.getElementById('touch')?.classList.add('on');
    const rect = () => stick.getBoundingClientRect();
    stick.addEventListener('touchstart', (e) => {
      const r = rect();
      this.stick.active = true;
      this.stick.cx = r.left + r.width / 2;
      this.stick.cy = r.top + r.height / 2;
      this.stick.id = e.changedTouches[0].identifier;
      e.preventDefault();
    }, { passive: false });
    const moveStick = (t) => {
      const dx = t.clientX - this.stick.cx;
      const dy = t.clientY - this.stick.cy;
      const max = 52;
      const len = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, len / max);
      this.stick.x = (dx / len) * k;
      this.stick.y = (dy / len) * k;
      if (knob) knob.style.transform = `translate(${this.stick.x * max}px, ${this.stick.y * max}px)`;
    };
    window.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      for (const t of e.changedTouches) {
        if (this.stick.id === null && t.clientX < window.innerWidth * 0.45 && t.clientY > window.innerHeight * 0.5) {
          const r = rect();
          this.stick.active = true;
          this.stick.cx = r.left + r.width / 2;
          this.stick.cy = r.top + r.height / 2;
          this.stick.id = t.identifier;
          moveStick(t);
        } else if (this.touchLook.id === null && t.clientX >= window.innerWidth * 0.3) {
          this.touchLook.id = t.identifier;
          this.touchLook.x = t.clientX;
          this.touchLook.y = t.clientY;
        }
      }
    }, { passive: true });
    window.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.stick.id) moveStick(t);
        else if (t.identifier === this.touchLook.id) {
          this.lookDX += (t.clientX - this.touchLook.x) * 1.15;
          this.lookDY += (t.clientY - this.touchLook.y) * 1.15;
          this.touchLook.x = t.clientX;
          this.touchLook.y = t.clientY;
        }
      }
    }, { passive: true });
    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.stick.id) {
          this.stick.id = null; this.stick.active = false; this.stick.x = this.stick.y = 0;
          if (knob) knob.style.transform = 'translate(0,0)';
        }
        if (t.identifier === this.touchLook.id) this.touchLook.id = null;
      }
    };
    window.addEventListener('touchend', endTouch);
    window.addEventListener('touchcancel', endTouch);

    const bindBtn = (id, flag) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('touchstart', (e) => {
        e.preventDefault(); e.stopPropagation();
        this.touchFlags[flagey(flag)] = true;
        if (flag === 'attack') this._pressed.add('Mouse0');
        if (flag === 'jump') this._pressed.add('Space');
        if (flag === 'dash') this._pressed.add('ShiftLeft');
        if (flag === 'parry') this._pressed.add('Mouse2');
        if (flag === 'q') this._pressed.add('KeyQ');
        if (flag === 'e') this._pressed.add('KeyE');
      }, { passive: false });
      el.addEventListener('touchend', (e) => {
        e.preventDefault();
        this.touchFlags[flagey(flag)] = false;
      }, { passive: false });
    };
    const flagey = (f) => f;
    bindBtn('tAtk', 'attack');
    bindBtn('tJump', 'jump');
    bindBtn('tDash', 'dash');
    bindBtn('tParry', 'parry');
    bindBtn('tQ', 'q');
    bindBtn('tE', 'e');
  }

  /* 프레임 시작 시 호출 */
  beginFrame() {
    const touchY = this.stick.active ? this.stick.y : 0;
    const touchX = this.stick.active ? this.stick.x : 0;
    let mx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    let mz = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    mx += touchX; mz += -touchY;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    this.move = { x: mx, z: mz, mag: Math.min(1, len) };
    this.sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchFlags.dash;
    this.parryHeld = this.keys.has('Mouse2') || this.keys.has('KeyF') || this.touchFlags.parry;
  }

  pressed(code) {
    return this._pressed.has(code);
  }
  consume() {
    this._pressed.clear();
    this.lookDX = 0; this.lookDY = 0; this.zoomDelta = 0;
  }
  takeLook() {
    const d = { x: this.lookDX, y: this.lookDY };
    this.lookDX = 0; this.lookDY = 0;
    return d;
  }
  takeZoom() {
    const z = this.zoomDelta;
    this.zoomDelta = 0;
    return z;
  }
}
