import * as THREE from 'three';
import { World, SPAWN, ALTAR, TEMPLE, groundHeight, heightAt, POND } from './world.js';
import { Player, CameraRig } from './player.js';
import { EnemyManager } from './enemies.js';
import { FX } from './fx.js';
import { HUD } from './hud.js';
import { AudioKit } from './audio.js';
import { Input } from './input.js';
import { GlbSlot } from './glb.js';

/* ═══════════════════════════════════════════════════════════════
   검연 · 잊혀진 제단 — 오픈월드 3D 액션 프로토타입
   Three.js r187 (0.187.0) / WebGL2 / 절차적 생성
   ═══════════════════════════════════════════════════════════════ */

const canvasHost = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false,
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.85));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
canvasHost.appendChild(renderer.domElement);
renderer.domElement.tabIndex = 0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.12, 1500);
camera.position.set(0, 14, 40);

const audio = new AudioKit();
const hud = new HUD(audio);

hud.setReady(false);

/* ── 세계 ─────────────────────────────────────────────── */
const __tBuild = performance.now();
const world = new World(scene, renderer);
window.__TIMING__ = { build: Math.round(performance.now() - __tBuild) };
const fx = new FX(scene);
const cameraRig = new CameraRig(camera, renderer.domElement);

const ctx = {
  enemies: null,
  fx, hud, audio, world, camera: cameraRig,
  onHit: null, onParry: null, onDeath: null,
  screenPulse: (a) => hud.flash('#fff6e6', a),
};

const player = new Player({ scene, world, fx, hud, camera: cameraRig, audio, ctx });
const enemies = new EnemyManager({ scene, world, fx, hud, audio, player });
ctx.enemies = enemies;
enemies.spawnAll();

const glb = new GlbSlot({ scene, player, hud, audio, world });
const input = new Input(renderer.domElement, hud);

/* ── 게임 상태 ────────────────────────────────────────── */
const game = {
  mode: 'title',
  hitstop: 0,
  elapsed: 0,
  playTime: 0,
  guardianKills: 0,
  level: 1,
  objective: null,
  regionT: 0,
  lastRegion: '',
  fps: 60,
  frames: 0,
  fpsT: 0,
};

const idleInput = {
  move: { x: 0, z: 0, mag: 0 }, sprint: false, parryHeld: false,
  pressed: () => false, takeLook: () => ({ x: 0, y: 0 }), takeZoom: () => 0,
};

/* ── 퀘스트 ───────────────────────────────────────────── */
function nearestGuardian() {
  let best = null, bd = 1e9;
  for (const e of enemies.list) {
    if (!e.alive || e.type !== 'guardian') continue;
    const d = e.pos.distanceTo(player.pos);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function updateObjective() {
  if (game.mode === 'win') return;
  if (!enemies.bossUnsealed) {
    const g = nearestGuardian();
    hud.setObjective('타락한 수호자를 처치하라', game.guardianKills, 3);
    game.objective = g ? { x: g.pos.x, z: g.pos.z, label: '수호자' } : { x: ALTAR.x, z: ALTAR.z, label: '제단' };
  } else if (enemies.boss && enemies.boss.alive) {
    hud.setObjective('봉인된 제단의 수호신을 제압하라', 3, 3);
    game.objective = { x: ALTAR.x, z: ALTAR.z, label: '제단' };
  }
}

enemies.onEnemyKilled = (e) => {
  player.kills++;
  player.heal(9);
  player.xp += e.cfg.xp;
  fx.soulBurst(e.pos.clone().setY(e.pos.y + e.cfg.height * 0.5), e.isBoss ? 0xffb066 : 0x9fd8c8);
  audio.enemyDeath();
  game.hitstop = Math.max(game.hitstop, 0.05);
  if (e.type === 'guardian') {
    game.guardianKills++;
    hud.setObjective('타락한 수호자를 처치하라', game.guardianKills, 3);
    if (game.guardianKills >= 3 && !enemies.bossUnsealed) {
      enemies.unsealBoss();
      hud.toast('봉인이 풀렸다', '제단으로 향하라', 3400);
      cameraRig.shake(0.5);
      game.objective = { x: ALTAR.x, z: ALTAR.z, label: '제단' };
      setTimeout(() => hud.setObjective('봉인된 제단의 수호신을 제압하라', 3, 3), 1200);
    }
  }
  if (e.isBoss) {
    victory();
  }
  // 레벨업
  if (player.kills % 5 === 0) {
    game.level++;
    player.level = game.level;
    hud.setLevel(game.level);
    hud.toast('검의 경지 상승', `LV.${game.level}`, 1800);
    audio.levelUp();
    player.hpMax += 12;
    player.heal(40);
  }
  // 남은 목표 갱신
  setTimeout(updateObjective, 300);
};

enemies.onAggro = (e) => {
  if (e.type === 'guardian' && !e.aggroOnce) {
    e.aggroOnce = true;
    hud.toast('타락한 수호자', '고대 유적의 봉인이 깨어났다', 2000);
  }
};

enemies.onBossPhase2 = (boss) => {
  hud.toast('수호신의 분노', '제단이 진동한다', 2400);
  cameraRig.shake(0.8);
  hud.flash('#ff6a44', 0.24);
  audio.roar();
  fx.shockwave(boss.pos.clone().setY(boss.pos.y + 0.2), 14, 0xff5533);
};

ctx.onHit = (hits, data) => {
  game.hitstop = Math.max(game.hitstop, data.heavy ? 0.075 : 0.045);
  cameraRig.shake(data.heavy ? 0.3 : 0.12);
  hud.flash('#ffe4c0', data.heavy ? 0.075 : 0.03);
};

ctx.onParry = () => {
  game.hitstop = Math.max(game.hitstop, 0.08);
  // 주변 적 경직
  for (const e of enemies.list) {
    if (!e.alive) continue;
    if (e.pos.distanceTo(player.pos) < 5.5) {
      e.stagger = 1.25;
      e.state = 'stagger';
      e.stateT = 0;
      e.tele.visible = false;
      fx.hitSpark(e.pos.clone().setY(e.pos.y + e.cfg.height * 0.6), 0xbfe9ff, 16, 1.2);
    }
  }
};

ctx.onDeath = () => {
  game.mode = 'dead';
  input.enabled = false;
  input.releaseLock();
  setTimeout(() => {
    hud.showEnd(false, { kills: player.kills, time: fmtTime(game.playTime), combo: player.maxCombo });
    hud.showHUD(false);
  }, 2100);
};

function victory() {
  if (game.mode === 'win') return;
  game.mode = 'win';
  input.enabled = false;
  input.releaseLock();
  audio.victory();
  hud.toast('제압 완료', '잊혀진 제단이 고요해졌다', 4200);
  hud.flash('#ffe9c4', 0.4);
  setTimeout(() => {
    hud.showEnd(true, { kills: player.kills, time: fmtTime(game.playTime), combo: player.maxCombo });
    hud.showHUD(false);
  }, 2600);
}

function fmtTime(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return `${m}:${String(ss).padStart(2, '0')}`;
}

/* ── 시작 ─────────────────────────────────────────────── */
function startGame() {
  if (game.mode !== 'title') return;
  audio.unlock();
  audio.uiClick();
  hud.hideTitle();
  hud.showHUD(true);
  hud.setHP(player.hp, player.hpMax);
  hud.setStamina(player.stamina, player.staminaMax);
  hud.setLevel(1);
  game.mode = 'playing';
  input.enabled = true;
  hud.toast('시작 사원', '화면을 클릭하면 시점이 고정됩니다', 3000);
  updateObjective();
  setTimeout(() => {
    if (game.mode === 'playing') hud.toast('타락한 수호자', '대나무 숲 너머에서 기척이 느껴진다', 2600);
  }, 2800);
}

document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('retryBtn').addEventListener('click', () => {
  audio.uiClick();
  hud.hideEnd();
  hud.showHUD(true);
  hud.hideBoss();
  game.mode = 'playing';
  game.guardianKills = 0;
  game.playTime = 0;
  game.level = 1;
  enemies.reset();
  world.setAltarUnlocked(false);
  player.reset();
  hud.setHP(player.hp, player.hpMax);
  hud.setStamina(player.stamina, player.staminaMax);
  hud.setLevel(1);
  hud.setObjective('타락한 수호자를 처치하라', 0, 3);
  input.enabled = true;
  updateObjective();
});

/* ── 키 토글 ──────────────────────────────────────────── */
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyG') {
    const panel = document.getElementById('glbPanel');
    const on = !panel.classList.contains('on');
    panel.classList.toggle('on', on);
    if (on) input.releaseLock();
    audio.uiClick();
  }
  if (e.code === 'KeyH') document.getElementById('keys').classList.toggle('hide');
  if (e.code === 'KeyM') {
    audio.setMuted(!audio.muted);
    hud.toast(audio.muted ? '소리 끔' : '소리 켬', '', 900);
  }
  if (e.code === 'Escape' && game.mode === 'playing') input.releaseLock();
});

/* ── 리사이즈 ─────────────────────────────────────────── */
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.85));
}
window.addEventListener('resize', onResize);

/* ── 루프 ─────────────────────────────────────────────── */
const timer = new THREE.Timer();
timer.connect(document);
let lastRegionCheck = 0;

function tick() {
  timer.update();
  const realDelta = timer.getDelta();
  const raw = Math.min(realDelta, 0.05);
  game.elapsed += raw;

  if (game.mode === 'title') {
    cameraRig.updateTitle(raw, new THREE.Vector3(0, 6.5, -2));
    player.update(raw, idleInput);
    world.update(raw, game.elapsed, player.pos, camera);
    fx.update(raw);
    hud.update(raw, camera);
    renderer.render(scene, camera);
    return;
  }

  let dt = raw;
  if (game.hitstop > 0) {
    game.hitstop -= raw;
    dt = 0;
  }
  if (game.mode === 'playing') game.playTime += dt;

  input.beginFrame();
  player.update(dt, input);
  cameraRig.update(raw, input, player.pos, player.yaw, {
    moving: player.speed > 1.0,
    dashing: player.state === 'dash',
  });
  input.consume();

  enemies.update(dt);
  world.update(dt, game.elapsed, player.pos, camera);
  fx.update(raw);

  // 적 체력바 · 나침반 · HUD
  hud.update(raw, camera);
  hud.updateBars(camera, enemies.list, player.pos);
  hud.setHP(player.hp, player.hpMax);
  hud.setStamina(player.stamina, player.staminaMax);

  if (game.elapsed - lastRegionCheck > 0.45) {
    lastRegionCheck = game.elapsed;
    const r = world.regionAt(player.pos.x, player.pos.z);
    const name = r ? r.name : (player.pos.y > 24 ? '산마루' : '안개 고갯길');
    if (name !== game.lastRegion) {
      game.lastRegion = name;
      hud.setRegion(name);
    }
    updateObjective();
  }
  hud.updateCompass(cameraRig.yaw, player.pos, game.objective, enemies.bossUnsealed ? { x: ALTAR.x, z: ALTAR.z } : null);

  // 계측 (raw 시간 기준 실제 FPS)
  game.frames++;
  game.fpsT += Math.max(realDelta, 0.0001);
  if (game.fpsT > 0.5) {
    game.fps = game.frames / game.fpsT;
    game.frames = 0;
    game.fpsT = 0;
    const info = renderer.info.render;
    hud.perf(game.fps, info.calls, info.triangles);
    // 자동 화질 조정 — 느린 기기에서 해상도·조명을 낮춘다
    if (!game.lowQ && game.playTime > 4) {
      game.slowCount = game.fps < 32 ? (game.slowCount || 0) + 1 : 0;
      if (game.slowCount >= 3) {
        game.lowQ = true;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * 0.85);
        renderer.setSize(window.innerWidth, window.innerHeight);
        for (const l of world.lights.points) l.visible = false;
        scene.fog.density = 0.0030;
        console.info('[quality] lowered for', game.fps.toFixed(1), 'fps');
      }
    }
  }

  renderer.render(scene, camera);
}

/* 첫 프레임 준비 후 타이틀 활성화 */
function boot() {
  // 타이틀을 먼저 한 프레임 띄워 체감 로딩을 줄인다 (셰이더 컴파일 대기)
  requestAnimationFrame(() => {
    setTimeout(() => {
      const t0 = performance.now();
      renderer.render(scene, camera);
      window.__TIMING__.firstRender = Math.round(performance.now() - t0);
      timer.reset();
      renderer.setAnimationLoop(tick);
      hud.setReady(true);
      window.__READY__ = true;
    }, 30);
  });
}
boot();

/* ── 검증용 디버그 훅 ─────────────────────────────────── */
window.__GAME__ = {
  get mode() { return game.mode; },
  renderer, scene, camera, cameraRig, player, enemies, world, hud, fx, game, heightAt, groundHeight,
  start: startGame,
  teleport(x, z) {
    player.pos.set(x, groundHeight(x, z), z);
    player.vel.set(0, 0, 0);
    player.vy = 0;
    player.root.position.copy(player.pos);
    cameraRig.pos.set(x + 4, player.pos.y + 6, z + 8);
  },
  look(yaw, pitch = 0.18) { cameraRig.yaw = yaw; cameraRig.pitch = pitch; },
  stats() {
    const r = renderer.info.render;
    return {
      mode: game.mode,
      hp: Math.round(player.hp),
      stamina: Math.round(player.stamina),
      state: player.state,
      pos: { x: +player.pos.x.toFixed(1), y: +player.pos.y.toFixed(1), z: +player.pos.z.toFixed(1) },
      kills: player.kills,
      guardians: game.guardianKills,
      bossAlive: enemies.boss ? enemies.boss.alive : false,
      bossUnsealed: enemies.bossUnsealed,
      enemies: enemies.list.filter((e) => e.alive).length,
      calls: r.calls,
      triangles: r.triangles,
      fps: +game.fps.toFixed(1),
      playTime: +game.playTime.toFixed(1),
      combo: player.maxCombo,
      glb: window.__GLB_LAST__ || null,
    };
  },
  killGuardians(n = 3) {
    for (const e of enemies.list) {
      if (n <= 0) break;
      if (e.alive && e.type === 'guardian') { e.takeHit(9999, 0, 0, true); n--; }
    }
  },
};
