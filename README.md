# 검연 · 잊혀진 제단 (Gumyeon — The Forgotten Altar)

브라우저에서 바로 즐기는 **3D 오픈월드 무협 액션 프로토타입**.
빌드 도구·외부 에셋 없이 순수 ES 모듈 + 절차적 생성으로 동작합니다.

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
src/player.js         절차적 검객 모델 · 3C 컨트롤러 · 프레임 데이터 전투 · 카메라
src/enemies.js        3종 적 모델 · AI 상태 머신
src/fx.js             검기 아크 · 궤적 · 스파크 · 충격파 · 낙뢰 (파티클 풀)
src/hud.js            HUD · 나침반 · 데미지 숫자 · 체력바
src/audio.js          WebAudio 합성 사운드
src/glb.js            Tripo GLB 슬롯 (meshopt)
vendor/three/         three r187 + addons (MIT)
models/               샘플 meshopt GLB
```

## 성능

- 인스턴싱: 나무·대나무·바위·풀 11,500+ 인스턴스를 구역별 `InstancedMesh`로 배치
- 정적 구조물은 재질별로 지오메트리 병합 → 드로우콜 절감
- 텍스처는 전부 캔버스 절차 생성(≤256px) → 네트워크 에셋 0
- 실측(소프트웨어 렌더러 SwiftShader, 1280×720): 60 FPS 상한, 236 드로우콜 / 269k 삼각형

## 라이선스

코드: MIT. three.js r187 © three.js authors (MIT, `vendor/three/LICENSE`).
