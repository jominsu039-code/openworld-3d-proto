#!/usr/bin/env python3
"""Combat frames on the open plaza: enemy windup, player slash, boss."""
import os, sys, subprocess, time, json, base64
os.environ['LD_LIBRARY_PATH'] = '/workspace/.toolchain/libs'
from playwright.sync_api import sync_playwright

ROOT = '/workspace/work/openworld-3d-proto'
OUT = '/workspace/downloads'
PORT = 8797
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'],
                       cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.0)
logs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/workspace/.toolchain/chs/chrome-headless-shell-linux64/chrome-headless-shell',
            args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox'])
        pg = b.new_page(viewport={'width': 1280, 'height': 720})
        pg.set_default_timeout(200000)
        pg.on('pageerror', lambda e: logs.append('[pageerror] '+str(e)))
        pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type in ('error',) else None)
        pg.goto(f'http://127.0.0.1:{PORT}/', wait_until='domcontentloaded', timeout=120000)
        pg.wait_for_function('window.__READY__ === true', timeout=200000)
        pg.evaluate('window.__GAME__.pause(); window.__GAME__.start()')
        pg.wait_for_timeout(400)

        def grab(name):
            d = pg.evaluate("window.__GAME__.renderer.domElement.toDataURL('image/png')")
            open(f'{OUT}/{name}.png', 'wb').write(base64.b64decode(d.split(',')[1]))

        # 광장으로 적을 불러 정면 대치
        pg.evaluate("""() => {
          const G = window.__GAME__;
          const e = G.enemies.list.find(x=>x.type==='guardian');
          const px = 0, pz = 14, ez = 9.2;
          e.pos.set(0, G.groundHeight(0, ez), ez);
          e.home.set(0, 0, ez);
          e.root.position.copy(e.pos);
          e.state = 'chase'; e.engaged = true;
          G.teleport(px, pz);
          G.player.yaw = Math.PI;
          G.cameraRig.yaw = 0.06; G.cameraRig.pitch = 0.10;
          G.cameraRig.targetDist = 5.6; G.cameraRig.dist = 5.6;
          G.cameraRig.fovBase = 52;
          G.step(0.033, 26);
          e.state = 'chase'; e.stateT = 0;
          G.step(0.033, 12);
        }""")
        grab('combat_foe')
        print('foe', pg.evaluate("window.__GAME__.enemies.list.find(x=>x.type==='guardian').state"))

        # 3연 검격 중 2타 순간
        pg.evaluate("""() => {
          const G = window.__GAME__;
          const e = G.enemies.list.find(x=>x.type==='guardian');
          e.pos.set(0, G.groundHeight(0, 9.2), 9.2); e.root.position.copy(e.pos);
          G.player.startAttack(0);
          G.step(0.016, 9);
        }""")
        grab('combat_slash')
        print('slash', pg.evaluate("[window.__GAME__.player.state, window.__GAME__.player.attack && window.__GAME__.player.attack.t]"))

        # 보스
        pg.evaluate("""() => {
          const G = window.__GAME__;
          G.enemies.unsealBoss();
          const b = G.enemies.boss;
          b.pos.set(0, G.groundHeight(0, 2), 2); b.root.position.copy(b.pos);
          b.root.visible = true; b.shadow.visible = true;
          b.state='chase'; b.engaged=true; b.yaw = 0;
          G.teleport(0, 12);
          G.player.yaw = Math.PI;
          G.cameraRig.yaw = 0.05; G.cameraRig.pitch = 0.12;
          G.cameraRig.targetDist = 7.5; G.cameraRig.dist = 7.5;
          G.step(0.033, 20);
          b.state='chase';
          G.step(0.033, 8);
        }""")
        grab('combat_boss')
        print('boss', pg.evaluate("window.__GAME__.enemies.boss.state"))
        print('calls', pg.evaluate("window.__GAME__.stats().calls"))
        errs = [l for l in logs if 'error' in l.lower()]
        print('errors', len(errs))
        for e in errs[:8]: print('  ', e[:200])
        b.close()
finally:
    srv.terminate()
