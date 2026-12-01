import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { heightAt } from './world.js';

/* ═══════════════════════════════════════════════════════════════
   Tripo GLB 슬롯 — 드래그앤드롭 / 파일 선택 / 샘플(meshopt)
   GLTFLoader + MeshoptDecoder 내장. 애니메이션이 있으면 자동 재생.
   ═══════════════════════════════════════════════════════════════ */
export class GlbSlot {
  constructor({ scene, player, hud, audio, world }) {
    this.scene = scene;
    this.player = player;
    this.hud = hud;
    this.audio = audio;
    this.world = world;
    this.loading = false;
    this.prop = null;

    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);

    const $ = (id) => document.getElementById(id);
    this.el = {
      panel: $('glbPanel'), btn: $('glbBtn'), zone: $('dropZone'),
      file: $('glbFile'), status: $('glbStatus'), sample: $('glbSample'), reset: $('glbReset'),
    };

    this.el.btn.addEventListener('click', () => {
      const on = !this.el.panel.classList.contains('on');
      this.el.panel.classList.toggle('on', on);
      if (on && document.pointerLockElement) document.exitPointerLock();
      this.audio.uiClick();
    });
    this.el.zone.addEventListener('click', () => this.el.file.click());
    this.el.file.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) this.loadFile(f);
      e.target.value = '';
    });
    this.el.sample.addEventListener('click', () => this.loadSample());
    this.el.reset.addEventListener('click', () => {
      this.player.setModel(null);
      this.clearProp();
      this.status('기본 검객으로 돌아왔습니다.', false);
      this.audio.uiClick();
    });

    // 창 전체 드래그앤드롭
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.el.zone.classList.add('hot');
      this.el.panel.classList.add('on');
    });
    window.addEventListener('dragleave', (e) => {
      if (e.relatedTarget === null) this.el.zone.classList.remove('hot');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.el.zone.classList.remove('hot');
      const f = e.dataTransfer?.files?.[0];
      if (f) this.loadFile(f);
    });
  }

  status(msg, err = false) {
    this.el.status.textContent = msg;
    this.el.status.classList.toggle('err', err);
  }

  async loadSample() {
    if (this.loading) return;
    this.status('샘플(meshopt) 불러오는 중…');
    try {
      const gltf = await this.loader.loadAsync('./models/sample_prop.meshopt.glb');
      this.describe(gltf, 'sample_prop.meshopt.glb', true);
      this.placeProp(gltf.scene);
      this.status('샘플(meshopt) 로드 완료 — 5개 메시 · 96 삼각형 · EXT_meshopt_compression 디코딩 성공', false);
      this.audio.glbLoaded();
      console.log('[GLB] sample placed');
    } catch (err) {
      console.error(err);
      this.status('샘플을 불러오지 못했습니다: ' + (err?.message || err), true);
    }
  }

  async loadFile(file) {
    if (this.loading) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      this.status('GLB 또는 GLTF 파일만 불러올 수 있습니다.', true);
      return;
    }
    this.loading = true;
    this.status(`${file.name} 파싱 중… (${(file.size / 1024 / 1024).toFixed(2)}MB)`);
    const url = URL.createObjectURL(file);
    try {
      const gltf = await this.loader.loadAsync(url);
      const used = gltf.parser?.json?.extensionsUsed || [];
      const meshopt = used.includes('EXT_meshopt_compression');
      this.describe(gltf, file.name, meshopt);
      const hasSkin = gltf.scene.getObjectByProperty('isSkinnedMesh', true) || (gltf.animations && gltf.animations.length);
      if (hasSkin) {
        this.player.setModel(gltf.scene, gltf.animations || []);
        this.status(`${file.name} — 캐릭터로 장착했습니다.${meshopt ? ' (meshopt 디코딩 완료)' : ''}`, false);
      } else {
        this.placeProp(gltf.scene);
        this.status(`${file.name} — 프롭으로 배치했습니다.${meshopt ? ' (meshopt 디코딩 완료)' : ''}`, false);
      }
      this.audio.glbLoaded();
    } catch (err) {
      console.error(err);
      this.status('불러오기 실패: ' + (err?.message || err), true);
    } finally {
      URL.revokeObjectURL(url);
      this.loading = false;
    }
  }

  describe(gltf, name, meshopt) {
    let meshes = 0, tris = 0, skinned = 0;
    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        if (o.isSkinnedMesh) skinned++;
        const g = o.geometry;
        if (g?.index) tris += g.index.count / 3;
        else if (g?.attributes?.position) tris += g.attributes.position.count / 3;
      }
    });
    console.log(`[GLB] ${name}: mesh ${meshes}, skinned ${skinned}, tri ${Math.round(tris)}, anim ${gltf.animations.length}, meshopt ${meshopt}`);
    window.__GLB_LAST__ = { name, meshes, skinned, tris: Math.round(tris), animations: gltf.animations.length, meshopt };
  }

  placeProp(obj) {
    this.clearProp();
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3(); box.getSize(size);
    const s = 2.2 / Math.max(size.y, 0.001);
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const holder = new THREE.Group();
    holder.add(obj);
    const p = this.player.pos;
    const yaw = this.player.yaw;
    const x = p.x + Math.sin(yaw) * 3.4;
    const z = p.z + Math.cos(yaw) * 3.4;
    holder.position.set(x, heightAt(x, z), z);
    holder.rotation.y = yaw + Math.PI;
    this.scene.add(holder);
    this.prop = holder;
  }

  clearProp() {
    if (this.prop) {
      this.scene.remove(this.prop);
      this.prop.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
      this.prop = null;
    }
  }
}
