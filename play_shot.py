#!/usr/bin/env python3
"""Gameplay frame: default third-person camera, real HUD."""
import os, sys, subprocess, time, json
os.environ['LD_LIBRARY_PATH'] = '/workspace/.toolchain/libs'
from playwright.sync_api import sync_playwright

ROOT = '/workspace/work/openworld-3d-proto'
OUT = '/workspace/downloads'
PORT = 8796
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'],
                       cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.0)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/workspace/.toolchain/chs/chrome-headless-shell-linux64/chrome-headless-shell',
            args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox'])
        pg = b.new_page(viewport={'width': 1280, 'height': 720})
        pg.set_default_timeout(200000)
        pg.goto(f'http://127.0.0.1:{PORT}/{os.environ.get("Q","")}', wait_until='domcontentloaded', timeout=120000)
        pg.wait_for_function('window.__READY__ === true', timeout=200000)
        pg.evaluate('window.__GAME__.pause(); window.__GAME__.start()')
        pg.wait_for_timeout(1200)
        pg.evaluate('window.__GAME__.step(0.033, 40)')
        pg.screenshot(path=f'{OUT}/play_{os.environ.get("NAME","default")}.png')
        st = pg.evaluate('window.__GAME__.stats()')
        print('stats', json.dumps(st, ensure_ascii=False))
        b.close()
finally:
    srv.terminate()
