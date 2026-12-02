import * as THREE from 'three';
import { World, SPAWN, ALTAR, TEMPLE, groundHeight, heightAt, POND } from './world.js';
import { Player, CameraRig } from './player.js';
import { EnemyManager } from './enemies.js';
import { FX } from './fx.js';
import { HUD } from './hud.js';
import { AudioKit } from './audio.js';
import { Input } from './input.js';
import { GlbSlot } from './glb.js';
import { Post } from './post.js';
import { loadAssets } from './pbr.js';
import { CharacterKit } from './charmodels.js';

/* ═══════════════════════════════════════════════════════════════
   검연 · 잊혀진 제단 — 오픈월드 3D 액션 (v5.0)
   Three.js r187 / WebGL2 / 절차적 생성 + CC0 PBR · 블룸 후처리
   ═══════════════════════════════════════════════════════════════ */

const canvasHost = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false,
  stencil: false,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.shadowMap.enabled = true;
renderer.info.autoReset = false;
renderer.shadowMap.type = THREE.PCFShadowMap;
canvasHost.appendChild(renderer.domElement);
renderer.domElement.tabIndex = 0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.12, 2200);
camera.position.set(0, 14, 40);

const audio = new AudioKit();
const hud = new HUD(audio);
hud.setReady(false);

let world, fx, cameraRig, player, enemies, glb, input, post, chars;
const ctx = {
  enemies: null, fx: null, hud, audio, world: null, camera: null,
  onHit: null, onParry: null, onDeath: null,
  screenPulse: (a) => hud.flash('#fff6e6', a),
};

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

function wireGame() {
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
    if (e.isBoss) victory();
    if (player.kills % 5 === 0) {
      game.level++;
      player.level = game.level;
      hud.setLevel(game.level);
      hud.toast('검의 경지 상승', `LV.${game.level}`, 1800);
      audio.levelUp();
      player.hpMax += 12;
      player.heal(40);
    }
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
}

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
  hud.toast('시작 사원', input && input.isTouch ? '왼쪽 스틱으로 이동 · 오른쪽 화면으로 시점' : '화면을 클릭하면 시점이 고정됩니다', 3000);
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

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyG') {
    const panel = document.getElementById('glbPanel');
    const on = !panel.classList.contains('on');
    panel.classList.toggle('on', on);
    if (on && input) input.releaseLock();
    audio.uiClick();
  }
  if (e.code === 'KeyH') document.getElementById('keys').classList.toggle('hide');
  if (e.code === 'F3') {
    e.preventDefault();
    document.getElementById('perf').classList.toggle('on');
  }
  if (e.code === 'KeyM') {
    audio.setMuted(!audio.muted);
    hud.toast(audio.muted ? '소리 끔' : '소리 켬', '', 900);
  }
  if (e.code === 'Escape' && game.mode === 'playing' && input) input.releaseLock();
});

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  if (post) post.setSize(w, h);
}
window.addEventListener('resize', onResize);

/* ── 루프 ─────────────────────────────────────────────── */
const timer = new THREE.Timer();
timer.connect(document);
let lastRegionCheck = 0;

function tick() {
  renderer.info.reset();
  timer.update();
  const realDelta = timer.getDelta();
  const raw = Math.min(realDelta, 0.05);
  game.elapsed += raw;

  if (game.mode === 'title') {
    cameraRig.updateTitle(raw, new THREE.Vector3(0, 7.0, -2));
    player.update(raw, idleInput);
    world.update(raw, game.elapsed, player.pos, camera);
    fx.update(raw);
    hud.update(raw, camera);
    post.render();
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

  game.frames++;
  game.fpsT += Math.max(realDelta, 0.0001);
  if (game.fpsT > 0.5) {
    game.fps = game.frames / game.fpsT;
    game.frames = 0;
    game.fpsT = 0;
    hud.perf(game.fps, game.drawCalls || 0, game.triangles || 0);
    if (!game.lowQ && game.playTime > 4) {
      game.slowCount = game.fps < 30 ? (game.slowCount || 0) + 1 : 0;
      if (game.slowCount >= 3) {
        game.lowQ = true;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * 0.85);
        renderer.setSize(window.innerWidth, window.innerHeight);
        post.setSize(window.innerWidth, window.innerHeight);
        post.setLow(false);
        for (const l of world.lights.points) l.visible = false;
        scene.fog.density = 0.0034;
        console.info('[quality] lowered for', game.fps.toFixed(1), 'fps');
      }
    }
  }

  post.render();
  game.drawCalls = renderer.info.render.calls;
  game.triangles = renderer.info.render.triangles;
}

/* ── 부팅 ─────────────────────────────────────────────── */
async function boot() {
  const loadFill = document.getElementById('loadFill');
  const startBtn = document.getElementById('startBtn');
  startBtn.textContent = '불 러 오 는 중';
  await loadAssets((p) => {
    if (loadFill) loadFill.style.width = `${Math.round(8 + p * 58)}%`;
  });

  /* 실물 GLB 캐릭터 — 검객 · 수호자 · 창병 · 보스 */
  chars = new CharacterKit();
  const loadTip = document.querySelector('#loadBox .loadTip') || document.querySelector('.loadTip');
  try {
    await chars.load((p) => {
      if (loadFill) loadFill.style.width = `${Math.round(66 + p * 26)}%`;
      if (loadTip) loadTip.textContent = `실물 모델 불러오는 중 ${Math.round(p * 100)}%`;
    });
  } catch (err) {
    console.error('[chars] GLB 로드 실패 — 절차적 모델로 대체', err);
    chars = null;
  }
  ctx.chars = chars;

  world = new World(scene, renderer);
  ctx.world = world;
  fx = new FX(scene, camera);
  ctx.fx = fx;
  cameraRig = new CameraRig(camera, renderer.domElement);
  ctx.camera = cameraRig;

  player = new Player({ scene, world, fx, hud, camera: cameraRig, audio, ctx });
  enemies = new EnemyManager({ scene, world, fx, hud, audio, player, chars });
  ctx.enemies = enemies;
  enemies.spawnAll();
  wireGame();

  glb = new GlbSlot({ scene, player, hud, audio, world });
  input = new Input(renderer.domElement, hud);
  post = new Post(renderer, scene, camera);

  if (loadFill) loadFill.style.width = '100%';
  window.__TIMING__ = window.__TIMING__ || {};

  requestAnimationFrame(() => {
    setTimeout(() => {
      const t0 = performance.now();
      post.render();
      window.__TIMING__.firstRender = Math.round(performance.now() - t0);
      timer.reset();
      renderer.setAnimationLoop(tick);
      hud.setReady(true);
      startBtn.textContent = '들 어 가 기';
      window.__READY__ = true;
    }, 40);
  });
}

window.__BUILD_TAG__ = 'v5.0-live';
boot();

/* ── 검증용 디버그 훅 ─────────────────────────────────── */
window.__GAME__ = {
  get mode() { return game.mode; },
  get renderer() { return renderer; },
  get scene() { return scene; },
  get camera() { return camera; },
  get cameraRig() { return cameraRig; },
  get player() { return player; },
  get enemies() { return enemies; },
  get world() { return world; },
  get hud() { return hud; },
  get fx() { return fx; },
  get post() { return post; },
  game, heightAt, groundHeight,
  start: startGame,
  pause() { renderer.setAnimationLoop(null); },
  resume() { timer.reset(); renderer.setAnimationLoop(tick); },
  /* 검증용 — 렌더 루프 없이 고정 스텝으로 게임 상태를 진행시킨 뒤 한 프레임 렌더 */
  step(dt = 0.033, n = 1) {
    for (let i = 0; i < n; i++) {
      game.elapsed += dt;
      player.update(dt, idleInput);
      enemies.update(dt);
      world.update(dt, game.elapsed, player.pos, camera);
      fx.update(dt);
      cameraRig.update(dt, idleInput, player.pos, player.yaw, { moving: false });
      hud.update(dt, camera);
    }
    renderer.info.reset();
    post.render();
  },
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
      calls: game.drawCalls ?? r.calls,
      triangles: game.triangles ?? r.triangles,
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
