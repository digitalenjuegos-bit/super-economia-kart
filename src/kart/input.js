/* Entrada para karts: teclado, Gamepad API y controles táctiles (volante virtual + botones). */

const KEYS = {
  ArrowUp: 'accel', KeyW: 'accel', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'drift', ShiftLeft: 'drift', ShiftRight: 'drift',
  KeyX: 'item', KeyE: 'item', KeyZ: 'item', KeyC: 'back',
};

export class KartInput {
  constructor(container) {
    this.container = container;
    this.k = { accel: false, brake: false, left: false, right: false, drift: false, item: false, back: false };
    this.tSteer = 0; this.t = { accel: false, brake: false, drift: false, item: false };
    // estado combinado
    this.throttle = 0; this.brake = 0; this.steer = 0; this.drift = false; this.item = false; this.back = false;
    this.driftPressed = false; this.itemPressed = false; this.accelPressedAt = -1;
    this._pd = false; this._pi = false;
    this.enabled = true;
    this.onPause = null; this.onMute = null; this.onAny = null;
    this._kd = (e) => this._key(e, true); this._ku = (e) => this._key(e, false);
    this._blur = () => this.clear();
    window.addEventListener('keydown', this._kd, { passive: false });
    window.addEventListener('keyup', this._ku);
    window.addEventListener('blur', this._blur);
    this.padPause = false;
  }
  clear() { for (const a in this.k) this.k[a] = false; for (const a in this.t) this.t[a] = false; this.tSteer = 0; }
  _typing(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
  _key(e, down) {
    if (this._typing(e)) return;
    if (down && this.onAny) this.onAny();
    const a = KEYS[e.code];
    if (a) { this.k[a] = down; if (this.enabled) e.preventDefault(); return; }
    if (!down || e.repeat) return;
    if (this.keysHandledByApp) return; // app.js gestiona P/Esc/M por su cuenta
    if (e.code === 'KeyP' || e.code === 'Escape') { if (this.onPause) this.onPause(); }
    else if (e.code === 'KeyM') { if (this.onMute) this.onMute(); }
  }
  poll() {
    let pa = false, pb = false, ps = 0, pd = false, pi = false, pk = false; let padDpad = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    if (pads) for (const g of pads) {
      if (!g || !g.connected) continue;
      const b = (n) => !!(g.buttons[n] && g.buttons[n].pressed), bv = (n) => (g.buttons[n] ? g.buttons[n].value : 0);
      const ax = g.axes[0] || 0;
      if (Math.abs(ax) > 0.15) ps = ax;
      if (b(14)) { ps = -1; padDpad = true; } if (b(15)) { ps = 1; padDpad = true; }
      pa = pa || b(0) || bv(7) > 0.3; pb = pb || b(1) || bv(6) > 0.3;
      pd = pd || b(5) || b(2); pi = pi || b(4) || b(3); pk = pk || b(10) || b(11);
      const st = b(9); if (st && !this.padPause && this.onPause) this.onPause(); this.padPause = st;
      if ((pa || ps) && this.onAny) this.onAny();
    }
    const k = this.k, t = this.t;
    this.throttle = k.accel || pa || t.accel ? 1 : 0;
    this.brake = k.brake || pb || t.brake ? 1 : 0;
    let s = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    /* ¿El giro es todo o nada (teclado, cruceta) o analógico (palanca, volante táctil)?
       Se recuerda la última fuente usada, para que al soltar la tecla también se aplique. */
    let dig = this._dig !== false;
    if (s !== 0) dig = true;
    if (ps) { s = ps; dig = padDpad; }
    if (Math.abs(this.tSteer) > 0.02) { s = this.tSteer; dig = false; }
    this.steerDigital = this._dig = dig;
    this.steer = Math.max(-1, Math.min(1, s));
    const d = k.drift || pd || t.drift, it = k.item || pi || t.item;
    this.driftPressed = d && !this._pd; this.itemPressed = it && !this._pi;
    this._pd = d; this._pi = it;
    this.drift = d; this.item = it; this.back = k.back || pk;
  }

  setTouch(on) {
    if (on && !this.el) this._build();
    if (this.el) this.el.style.display = on ? 'block' : 'none';
  }
  _build() {
    const root = document.createElement('div');
    root.className = 'kart-touch';
    root.style.cssText = 'position:absolute;inset:0;z-index:6;pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:none;';
    const wheel = document.createElement('div');
    wheel.style.cssText = 'position:absolute;left:22px;bottom:22px;width:150px;height:150px;border-radius:50%;pointer-events:auto;touch-action:none;' +
      'background:radial-gradient(circle,rgba(255,255,255,.18) 0 34%,rgba(20,24,40,.35) 35% 100%);border:4px solid rgba(255,255,255,.6);box-shadow:0 6px 0 rgba(0,0,0,.3);';
    const knob = document.createElement('div');
    knob.style.cssText = 'position:absolute;left:50%;top:50%;width:62px;height:62px;margin:-31px;border-radius:50%;background:rgba(255,255,255,.75);box-shadow:0 3px 0 rgba(0,0,0,.35);transition:transform .05s;';
    wheel.appendChild(knob); root.appendChild(wheel);
    let wid = null, cx = 0;
    const wmove = (e) => { if (e.pointerId !== wid) return; const r = wheel.getBoundingClientRect(); const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2); this.tSteer = Math.max(-1, Math.min(1, dx * 1.25)); knob.style.transform = `translateX(${this.tSteer * 44}px)`; };
    wheel.addEventListener('pointerdown', (e) => { e.preventDefault(); wid = e.pointerId; cx = e.clientX; wheel.setPointerCapture(e.pointerId); wmove(e); if (this.onAny) this.onAny(); });
    wheel.addEventListener('pointermove', wmove);
    const wend = (e) => { if (e.pointerId !== wid) return; wid = null; this.tSteer = 0; knob.style.transform = ''; };
    wheel.addEventListener('pointerup', wend); wheel.addEventListener('pointercancel', wend);
    void cx;
    const btn = (label, css, action, col) => {
      const b = document.createElement('div');
      b.textContent = label;
      b.style.cssText = 'position:absolute;pointer-events:auto;touch-action:none;display:flex;align-items:center;justify-content:center;text-align:center;' +
        `font:10px "Press Start 2P",monospace;color:#fff;text-shadow:2px 2px 0 #000;border-radius:50%;border:4px solid rgba(255,255,255,.7);background:${col};box-shadow:0 5px 0 rgba(0,0,0,.35);` + css;
      const on = (v) => (e) => { e.preventDefault(); this.t[action] = v; b.style.transform = v ? 'scale(.92)' : ''; b.style.filter = v ? 'brightness(1.4)' : ''; if (v && this.onAny) this.onAny(); };
      b.addEventListener('pointerdown', on(true)); b.addEventListener('pointerup', on(false)); b.addEventListener('pointercancel', on(false)); b.addEventListener('pointerleave', on(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      root.appendChild(b);
    };
    btn('ACELERAR', 'right:22px;bottom:30px;width:104px;height:104px;', 'accel', 'rgba(40,170,70,.55)');
    btn('DERRAPE', 'right:138px;bottom:18px;width:84px;height:84px;', 'drift', 'rgba(40,110,220,.55)');
    btn('ÍTEM', 'right:44px;bottom:150px;width:72px;height:72px;', 'item', 'rgba(230,170,20,.6)');
    btn('FRENO', 'right:150px;bottom:116px;width:58px;height:58px;font-size:8px;', 'brake', 'rgba(200,50,40,.55)');
    if (getComputedStyle(this.container).position === 'static') this.container.style.position = 'relative';
    this.container.appendChild(root);
    this.el = root;
  }
  dispose() {
    window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku); window.removeEventListener('blur', this._blur);
    if (this.el) this.el.remove();
  }
}

export function isTouchDevice() {
  try { return ('ontouchstart' in window || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches; } catch (_) { return false; }
}
