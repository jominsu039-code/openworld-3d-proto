/* 실시간 합성 사운드 — 외부 오디오 파일 없이 WebAudio로 전부 생성 */
export class AudioKit {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ambientStarted = false;
    this.noise = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(this.ctx.destination);
    // 컴프레서로 클리핑 방지
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    this.comp = comp;
    this.master.disconnect();
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    this.noise = this._noiseBuffer(2.2);
    this.startAmbient();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08);
  }

  _noiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.2;
    }
    return buf;
  }

  _noiseDur(dur, type, f0, f1, gain, q = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.03, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.02);
  }

  _tone(freq, dur, type = 'sine', gain = 0.2, freqEnd = null, delay = 0, attack = 0.005) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  startAmbient() {
    if (!this.ctx || this.ambientStarted) return;
    this.ambientStarted = true;
    const t = this.ctx.currentTime;
    // 바람
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 480;
    flt.Q.value = 0.6;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoG = this.ctx.createGain();
    lfoG.gain.value = 0.028;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    const lfo2 = this.ctx.createOscillator();
    lfo2.frequency.value = 0.023;
    const lfo2G = this.ctx.createGain();
    lfo2G.gain.value = 210;
    lfo2.connect(lfo2G); lfo2G.connect(flt.frequency);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t); lfo.start(t); lfo2.start(t);

    // 낮은 드론 (신전의 울림)
    const dg = this.ctx.createGain();
    dg.gain.value = 0.018;
    dg.connect(this.master);
    for (const [f, det] of [[55, 0], [82.5, 3], [110, -4]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(dg);
      o.start(t);
    }
  }

  swing(i) {
    this._noiseDur(0.16 + i * 0.02, 'bandpass', 2400 - i * 260, 420, 0.16, 1.4);
  }
  slash(i) {
    this._noiseDur(0.2 + i * 0.04, 'highpass', 1500, 300, 0.2, 0.7);
    this._tone(420 - i * 60, 0.1, 'triangle', 0.05, 180);
  }
  hit(heavy = false) {
    this._noiseDur(heavy ? 0.22 : 0.12, 'lowpass', 1800, 180, heavy ? 0.5 : 0.34, 0.8);
    this._tone(heavy ? 110 : 150, heavy ? 0.24 : 0.14, 'sine', heavy ? 0.5 : 0.3, heavy ? 48 : 70);
    if (heavy) this._tone(70, 0.3, 'triangle', 0.3, 40);
  }
  parry() {
    this._tone(1760, 0.22, 'triangle', 0.14);
    this._tone(2640, 0.16, 'sine', 0.08, 2400);
    this._noiseDur(0.12, 'highpass', 4200, 2600, 0.16, 2);
  }
  parryReady() { this._tone(880, 0.09, 'sine', 0.05, 1200); }
  dash() { this._noiseDur(0.26, 'bandpass', 700, 2600, 0.2, 0.9); }
  jump() { this._noiseDur(0.16, 'bandpass', 500, 1400, 0.1, 1.1); }
  land() {
    this._noiseDur(0.13, 'lowpass', 700, 120, 0.2, 0.7);
    this._tone(90, 0.12, 'sine', 0.12, 50);
  }
  footstep() { this._noiseDur(0.07, 'bandpass', 900, 300, 0.06, 0.9); }
  hurt() {
    this._noiseDur(0.24, 'lowpass', 900, 140, 0.32, 0.9);
    this._tone(180, 0.2, 'sawtooth', 0.08, 90);
  }
  death() {
    this._tone(180, 1.6, 'sine', 0.22, 42);
    this._tone(90, 2.0, 'triangle', 0.14, 30);
    this._noiseDur(0.8, 'lowpass', 600, 90, 0.16, 0.6);
  }
  skillQ() {
    this._noiseDur(0.5, 'bandpass', 400, 3200, 0.2, 1.2);
    this._tone(220, 0.6, 'triangle', 0.12, 660);
  }
  skillE() { this._tone(1200, 0.25, 'square', 0.05, 300); }
  thunder() {
    this._noiseDur(0.9, 'lowpass', 2600, 60, 0.42, 0.5);
    this._tone(60, 1.2, 'sine', 0.35, 28);
  }
  boom() {
    this._tone(70, 0.5, 'sine', 0.4, 34);
    this._noiseDur(0.4, 'lowpass', 900, 90, 0.3, 0.6);
  }
  enemyDeath() {
    this._tone(320, 0.5, 'triangle', 0.1, 70);
    this._noiseDur(0.35, 'lowpass', 1400, 120, 0.16, 0.8);
  }
  roar() {
    this._tone(80, 1.1, 'sawtooth', 0.14, 52, 0, 0.2);
    this._tone(120, 0.9, 'square', 0.05, 70, 0, 0.25);
    this._noiseDur(1.0, 'lowpass', 500, 120, 0.16, 0.8);
  }
  unlock() {
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this._tone(f, 0.9, 'sine', 0.10, null, i * 0.11, 0.02));
    this._noiseDur(1.6, 'bandpass', 600, 4000, 0.06, 1.2);
  }
  victory() {
    const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    notes.forEach((f, i) => this._tone(f, 0.7, 'triangle', 0.12, null, i * 0.14, 0.01));
    this._tone(261.63, 2.0, 'sine', 0.14);
  }
  levelUp() {
    this._tone(660, 0.25, 'triangle', 0.10);
    this._tone(990, 0.35, 'triangle', 0.09, null, 0.1);
    this._tone(1320, 0.5, 'sine', 0.07, null, 0.2);
  }
  uiClick() { this._tone(1200, 0.05, 'sine', 0.05, 1600); }
  glbLoaded() { this._tone(520, 0.18, 'sine', 0.1); this._tone(780, 0.24, 'sine', 0.08, null, 0.1); }
}
