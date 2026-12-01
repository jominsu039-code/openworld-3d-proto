import * as THREE from 'three';

/* ═══════════════════════════════════════════════════════════════
   HUD — 상태 · 나침반 · 적 체력바 · 데미지 숫자 · 목표 · 계측
   ═══════════════════════════════════════════════════════════════ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap180 = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class HUD {
  constructor(audio) {
    this.audio = audio;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      hpFill: $('hpFill'), hpGhost: $('hpGhost'), hpTxt: $('hpTxt'),
      stFill: $('stFill'), stTxt: $('stTxt'), lvNum: $('lvNum'),
      region: $('regionName'), obj: $('objText'), objCnt: $('objCnt'), pip: $('pipWrap'),
      fps: $('fps'), calls: $('calls'), tris: $('tris'),
      compass: $('compass'), track: $('compassTrack'),
      bossWrap: $('bossWrap'), bossName: $('bossName'), bossFill: $('bossFill'),
      toast: $('toast'), dmgLayer: $('dmgLayer'), barLayer: $('barLayer'),
      flash: $('flash'), hurtFx: $('hurtFx'),
      keys: $('keys'),
      end: $('endScreen'), endTitle: $('endTitle'), endSub: $('endSub'),
      stKills: $('stKills'), stTime: $('stTime'), stCombo: $('stCombo'),
      title: $('title'), startBtn: $('startBtn'), loadFill: $('loadFill'),
      glbPanel: $('glbPanel'), glbBtn: $('glbBtn'),
    };
    this.dmgs = [];
    this.bars = new Map();
    this.bossRef = null;
    this.bossShown = false;
    this.toastTimer = null;
    this.flashTimer = null;
    this._v = new THREE.Vector3();
    this.compassMarks = [];
    this.buildCompass();
    this._lastHP = 120;
  }

  buildCompass() {
    const dirs = [
      { a: Math.PI, t: 'N', major: true }, { a: Math.PI / 2, t: 'E', major: true },
      { a: 0, t: 'S', major: true }, { a: -Math.PI / 2, t: 'W', major: true },
    ];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (dirs.some((d) => Math.abs(wrap180(d.a - a)) < 0.01)) continue;
      dirs.push({ a, t: '', tick: true });
    }
    this.dirEls = dirs.map((d) => {
      const el = document.createElement('div');
      el.className = 'cm' + (d.major ? ' major' : d.tick ? ' tick' : '');
      el.textContent = d.t;
      this.el.track.appendChild(el);
      return { el, a: d.a };
    });
    // 목표 마커
    this.mkObj = document.createElement('div'); this.mkObj.className = 'mk'; this.mkObj.textContent = '목표';
    this.mkObj.style.display = 'none';
    this.el.track.appendChild(this.mkObj);
    this.mkBoss = document.createElement('div'); this.mkBoss.className = 'mk boss'; this.mkBoss.textContent = '제단';
    this.mkBoss.style.display = 'none';
    this.el.track.appendChild(this.mkBoss);
    this.mkSince = document.createElement('div'); this.mkSince.className = 'mk here'; this.mkSince.textContent = '';
    this.mkSince.style.display = 'none';
    this.el.track.appendChild(this.mkSince);
  }

  setHP(cur, max) {
    const r = clamp(cur / max, 0, 1);
    this.el.hpFill.style.transform = `scaleX(${r})`;
    this.el.hpTxt.textContent = `${Math.ceil(cur)} / ${max}`;
    // 잔상
    this.el.hpGhost.style.transform = `scaleX(${clamp(this._lastHP / max, 0, 1)})`;
    this._lastHP = cur;
    setTimeout(() => { this.el.hpGhost.style.transform = `scaleX(${r})`; }, 420);
  }
  setStamina(cur, max) {
    const r = clamp(cur / max, 0, 1);
    this.el.stFill.style.transform = `scaleX(${r})`;
    this.el.stTxt.textContent = String(Math.floor(cur));
    this.el.stFill.style.filter = r < 0.25 ? 'saturate(.5) brightness(.8)' : 'none';
  }
  setLevel(l) { this.el.lvNum.textContent = l; }
  setRegion(name) {
    if (this.el.region.textContent !== name) this.el.region.textContent = name;
  }
  setObjective(text, done, total) {
    this.el.obj.textContent = text;
    this.el.objCnt.textContent = `${done} / ${total}`;
    const pips = this.el.pip.querySelectorAll('i');
    pips.forEach((p, i) => p.classList.toggle('done', i < done));
  }

  toast(t1, t2 = '', dur = 2600) {
    this.el.toast.querySelector('.t1').textContent = t1;
    this.el.toast.querySelector('.t2').textContent = t2;
    this.el.toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('on'), dur);
  }

  flash(color = '#fff', a = 0.2) {
    const f = this.el.flash;
    f.style.background = color;
    f.style.transition = 'none';
    f.style.opacity = String(a);
    requestAnimationFrame(() => {
      f.style.transition = 'opacity .28s ease-out';
      f.style.opacity = '0';
    });
  }

  hurt() {
    const h = this.el.hurtFx;
    h.style.transition = 'none';
    h.style.opacity = '0.85';
    requestAnimationFrame(() => {
      h.style.transition = 'opacity .55s ease-out';
      h.style.opacity = '0';
    });
  }

  damageNumber(pos, text, kind = '') {
    const el = document.createElement('div');
    el.className = 'dmg ' + kind;
    el.textContent = typeof text === 'number' ? String(Math.round(text)) : text;
    this.el.dmgLayer.appendChild(el);
    this.dmgs.push({ el, pos: pos.clone(), t: 0, life: 1.0, vy: 1.6, kind, dx: (Math.random() - 0.5) * 0.6 });
  }

  updateBars(camera, enemies, playerPos) {
    const seen = new Set();
    for (const e of enemies) {
      if (!e.alive) continue;
      if (e.isBoss) continue;
      const d = camera.position.distanceTo(e.pos);
      if (d > 55) continue;
      seen.add(e);
      let rec = this.bars.get(e);
      if (!rec) {
        const el = document.createElement('div');
        el.className = 'ebar';
        el.innerHTML = `<div class="nb"></div><div class="bg"><div class="fl"></div></div>`;
        this.el.barLayer.appendChild(el);
        rec = { el, name: el.querySelector('.nb'), fill: el.querySelector('.fl') };
        this.bars.set(e, rec);
      }
      rec.name.textContent = e.name;
      rec.fill.style.transform = `scaleX(${clamp(e.hp / e.hpMax, 0, 1)})`;
      rec.el.classList.toggle('windup', e.state === 'windup');
      const sp = this.project(camera, e.barPos);
      if (!sp.visible) { rec.el.style.opacity = '0'; continue; }
      const fade = clamp((55 - d) / 18, 0, 1);
      rec.el.style.opacity = String(fade * (e.engaged ? 1 : 0.55));
      rec.el.style.left = sp.x + 'px';
      rec.el.style.top = sp.y + 'px';
    }
    for (const [e, rec] of this.bars) {
      if (!seen.has(e)) {
        if (!e.alive) { rec.el.remove(); this.bars.delete(e); }
        else rec.el.style.opacity = '0';
      }
    }
  }

  updateCompass(camYaw, playerPos, objective, altar) {
    const W = this.el.compass.clientWidth || 560;
    const viewBearing = wrap180(camYaw + Math.PI);
    const span = Math.PI * 0.62;
    const place = (el, bearing) => {
      const diff = wrap180(bearing - viewBearing);
      const k = diff / span;
      if (Math.abs(k) > 1.02) { el.style.display = 'none'; return; }
      el.style.left = `${50 + k * 50}%`;
      el.style.display = '';
    };
    for (const d of this.dirEls) place(d.el, d.a);

    if (objective) {
      const b = Math.atan2(objective.x - playerPos.x, objective.z - playerPos.z);
      this.mkObj.textContent = objective.label || '목표';
      place(this.mkObj, b);
    }
    if (altar) {
      const b = Math.atan2(altar.x - playerPos.x, altar.z - playerPos.z);
      place(this.mkBoss, b);
    }
  }

  project(camera, pos) {
    this._v.copy(pos).project(camera);
    const visible = this._v.z < 1 && Math.abs(this._v.x) < 1.06 && Math.abs(this._v.y) < 1.06;
    return {
      x: (this._v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-this._v.y * 0.5 + 0.5) * window.innerHeight,
      visible,
    };
  }

  update(dt, camera) {
    // 데미지 숫자
    for (let i = this.dmgs.length - 1; i >= 0; i--) {
      const d = this.dmgs[i];
      d.t += dt;
      const p = d.t / d.life;
      if (p >= 1) { d.el.remove(); this.dmgs.splice(i, 1); continue; }
      const pos = d.pos.clone();
      pos.y += d.vy * d.t * (1 - p * 0.5);
      pos.x += d.dx * d.t;
      const s = this.project(camera, pos);
      if (!s.visible) { d.el.style.opacity = '0'; continue; }
      const pop = p < 0.15 ? 0.6 + (p / 0.15) * 0.55 : 1.15 - (p - 0.15) * 0.25;
      d.el.style.opacity = String(1 - Math.max(0, p - 0.55) / 0.45);
      d.el.style.left = s.x + 'px';
      d.el.style.top = s.y + 'px';
      d.el.style.transform = `translate(-50%,-50%) scale(${pop})`;
    }
    // 보스 바
    if (this.bossRef && this.bossRef.alive) {
      this.el.bossFill.style.transform = `scaleX(${clamp(this.bossRef.hp / this.bossRef.hpMax, 0, 1)})`;
    }
  }

  showBoss(e) {
    this.bossRef = e;
    this.el.bossName.textContent = e.name;
    if (!this.bossShown) {
      this.el.bossWrap.classList.add('on');
      this.bossShown = true;
    }
  }
  hideBoss() {
    this.el.bossWrap.classList.remove('on');
    this.bossShown = false;
    this.bossRef = null;
  }

  perf(fps, calls, tris) {
    if (this._perfT && performance.now() - this._perfT < 400) return;
    this._perfT = performance.now();
    this.el.fps.textContent = String(Math.round(fps));
    this.el.calls.textContent = String(calls);
    this.el.tris.textContent = tris > 10000 ? `${(tris / 1000).toFixed(0)}k` : String(tris);
  }

  showEnd(win, stats) {
    const e = this.el;
    e.end.classList.add('on');
    e.end.classList.toggle('win', win);
    e.endTitle.textContent = win ? '제압' : '제 압';
    e.endTitle.textContent = win ? '승 리' : '제 압';
    e.endSub.textContent = win ? '제단의 수호신이 쓰러졌다' : '검객이 쓰러졌다';
    e.stKills.textContent = String(stats.kills);
    e.stTime.textContent = stats.time;
    e.stCombo.textContent = String(stats.combo);
  }
  hideEnd() { this.el.end.classList.remove('on'); }

  setReady(v) {
    this.el.startBtn.disabled = !v;
    this.el.startBtn.textContent = v ? '들 어 가 기' : '세 계 를  만 드 는  중';
    this.el.loadFill.style.width = v ? '100%' : '62%';
  }
  hideTitle() {
    const t = this.el.title;
    t.classList.add('hide');
    t.style.pointerEvents = 'none';
    t.style.opacity = '0';
    setTimeout(() => { t.style.display = 'none'; }, 700);
  }
  showTitle() {
    const t = this.el.title;
    t.style.display = '';
    t.classList.remove('hide');
    t.style.pointerEvents = '';
    t.style.opacity = '';
  }
  showHUD(on) {
    this.el.hud.classList.toggle('on', on);
    this.el.hud.style.opacity = on ? '1' : '0';
    this.el.hud.style.pointerEvents = 'none';
  }
}
