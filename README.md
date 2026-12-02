# 검연 · 잊혀진 제단 (Gumyeon — The Forgotten Altar)

> **v5.0** — 캐릭터·적을 **실물 리깅 GLB 모델**로 전면 교체
> · 검객: KayKit Adventurers **Knight** (CC0) — 20개 클립, 2H 검격 3단 콤보·패링·도약·사망
> · 적: KayKit Skeletons **Warrior / Rogue** (CC0) — 검·창 소품, 예비동작→타격→경직→사망 모션 동기화
> · 보스 「제단의 수호신」: Skeleton Warrior 1.72배 + 철왕관 + 대검 + 붉은 눈광
> · 스킨 파츠 병합으로 캐릭터당 2~4 드로우콜, 미사용 클립 제거로 GLB 0.8~1.2MB
> · v4.0의 수묵 배경·3연 검격·패링·태극 검진·뇌명 참 VFX는 그대로 유지

브라우저에서 바로 즐기는 **3D 오픈월드 무협 액션 프로토타입**.
빌드 도구 없이 순수 ES 모듈로 동작하며, 캐릭터만 로컬 GLB(CC0)를 읽는다.

- 캐릭터 출처·라이선스: `ASSETS_LICENSE.md` (전부 CC0 1.0, 로컬 저장·핫링크 없음)

- **엔진**: Three.js **r187 (0.187.0)**, WebGL2 (`WebGLRenderer`), ACES 톤매핑 · PCF 그림자 · 안개
- **배포**: GitHub Pages (정적 호스팅, 서버 불필요)
- **번들**: three.module.js + GLTFLoader + MeshoptDecoder를 저장소에 내장 → CDN 장애와 무관

## 플레이

| 조작 | 동작 |
|---|---|
| `W A S D` | 이동 |
| `Shift` | 질주(지상) / 공중 대시(경공) |
| `Space` | 도약 |
| 마우스 좌클릭 | 3단 연계 검격 (선딜·판정·후딜 프레임 데이터) |
| 마우스 우클릭(홀드) | 패링 — 타이밍 성공 시 적 경직 + 반격 |
| `Q` | 태극 검진 (360° 범위 무공) |
| `E` | 뇌명 참 (전방 낙뢰) |
| 마우스 이동 | 시점 (클릭으로 포인터 고정, `Esc` 해제) |
| 마우스 휠 | 카메라 줌 |
| `H` `M` `G` | 도움말 / 소리 / Tripo GLB 슬롯 |

모바일: 좌측 가상 스틱 + 우측 버튼(검·질주·경공·패링·태극·뇌명), 화면 드래그로 시점.

## 콘텐츠

- **월드**: 640×640 지형(값 노이즈 하이트맵) — 시작 사원 · 대나무 숲 · 고대 유적 · 봉인된 제단 · 연못
- **3C**: 3인칭 추적 카메라, 지형 높이 추적, 원기둥 충돌체, 경계 처리
- **전투**: 상태 머신 + 프레임 데이터 + 히트스톱(45~75ms) + 카메라 셰이크 + 검 궤적/검기 아크
- **적 AI**: 순찰 → 감지 → 접근 → **빨간 텔레그래프 전조** → 타격 → 경직 (타락한 수호자 · 그림자 창병 · 제단의 수호신)
- **퀘스트**: 타락한 수호자 3체 처치 → 제단 봉인 해제 → 보스 제압 (보스 50%에서 2페이즈)
- **HUD**: 기력/체력 바, 나침반 마커, 적 체력바, 데미지 숫자, 퀘스트 트래커, FPS·드로우콜 계측
- **사운드**: WebAudio 실시간 합성 (검기·타격·패링·낙뢰·바람·종)

## Tripo GLB 슬롯

우측 하단 `TRIPO GLB` 버튼(또는 `G`)을 열고 `.glb` / `.gltf`를 **드래그앤드롭**하거나 선택하세요.

- `GLTFLoader` + **MeshoptDecoder** 내장 → `EXT_meshopt_compression` / `KHR_mesh_quantization` GLB 지원
- **리깅·애니메이션이 있으면** 자동으로 캐릭터로 장착하고 `idle`/`run`/`attack` 클립을 이름으로 매칭해 재생
- 정적 메시는 플레이어 앞 프롭으로 배치
- `샘플(meshopt)` 버튼: 저장소에 포함된 `models/sample_prop.meshopt.glb`(석등, meshopt 압축)로 디코더 동작 확인

Tripo v3에서 뽑은 GLB를 그대로 넣으면 됩니다. 권장: 텍스처 ≤ 1024px, meshopt 압축, 높이 1.8m 기준 자동 스케일.

## 구조

```
index.html            화면 · HUD · 타이틀
src/main.js           부트스트랩 · 게임 루프 · 퀘스트
src/world.js          지형/하늘/구조물/인스턴스 배치/물/대기
src/player.js         3C 컨트롤러 · 프레임 데이터 전투 · 카메라 · GLB 검객 애니메이션 연결
src/charmodels.js     GLB 로드/복제 · 스킨 병합 · AnimationMixer 상태 매핑 · 무기 소품
tools/trim_glb.py     GLB 클립 트리밍·재패킹 도구
src/enemies.js        3종 적 모델 · AI 상태 머신
src/fx.js             검기 아크 · 궤적 · 스파크 · 충격파 · 낙뢰 (파티클 풀)
src/hud.js            HUD · 나침반 · 데미지 숫자 · 체력바
src/audio.js          WebAudio 합성 사운드
src/glb.js            Tripo GLB 슬롯 (meshopt)
vendor/three/         three r187 + addons (MIT)
models/               샘플 meshopt GLB
```

## 캐릭터 파이프라인 (v5.0)

1. KayKit CC0 GLB를 `assets/models/`에 로컬 저장 (핫링크 없음)
2. `tools/trim_glb.py`로 사용 클립만 남기고 BIN 재패킹 (3.6~4.9MB → 0.8~1.2MB)
3. `CharacterKit.load()` — GLTFLoader → 고아 IK 관절 편입 → 스킨 파츠 병합 → 틴트
4. `CharacterKit.create()` — `SkeletonUtils.clone`로 본·스키닝 복제, 인스턴스별 재질
5. `AnimationMixer` — 상태 머신(idle/walk/run/attack1~3/block/hit/death/dodge)에 클립을 매핑하고
   공격은 `클립길이 ÷ (선딜+판정+후딜)`로 재생 속도를 맞춰 판정 타이밍과 동기화
6. 검궤적·검기 파티클은 모델의 `2H_Sword` 노드를 기준점으로 삼아 따라간다

## 성능 (v5.0 실측)

- 인스턴싱: 나무·대나무·바위·풀 26,000+ 인스턴스를 구역별 `InstancedMesh`로 배치
- 정적 구조물은 재질별로 지오메트리 병합 → 드로우콜 절감
- 캐릭터·적: 스킨 파츠를 재질 단위로 병합 → 캐릭터당 2~4 드로우콜 (검객 4 · 수호자 8 · 창병 7)
- 배경 텍스처는 캔버스 절차 생성(≤512px), 캐릭터는 GLB 내장 아틀라스(1024px, 14~17KB)
- 단일 프레임(후처리 포함) 실측 — SwiftShader 1366×768: 사원 광장 165~172 · 전투 112 · 보스 211 드로우콜, 콘솔 에러 0
- 최초 로드: GLB 2.8MB (3D 모델) / 부팅 8~12초(SwiftShader 기준, GPU 브라우저는 더 빠름)

## 라이선스

- 코드: MIT
- three.js r187 © three.js authors — MIT (`vendor/three/LICENSE`)
- 캐릭터·적 GLB: KayKit (Kay Lousberg) **CC0 1.0** — `ASSETS_LICENSE.md` 참고
