# 에셋 라이선스 (ASSETS_LICENSE.md)

검연 v5.0은 **실물 리깅 3D 캐릭터 GLB**를 로컬에 내장한다. 외부 URL 핫링크는 쓰지 않는다.

## 캐릭터 · 적 모델

| 파일 | 원본 | 제작자 | 라이선스 | 원본 URL | 가공 |
|---|---|---|---|---|---|
| `assets/models/hero_swordsman.glb` | KayKit Character Pack: Adventurers — **Knight** (`Knight.glb`) | Kay Lousberg (KayKit) | **CC0 1.0** (퍼블릭 도메인) | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 (원본 배포: https://kaylousberg.itch.io/kaykit-adventurers) | 사용 클립 20개만 남기고 재패킹(`tools/trim_glb.py`), 스킨 파츠 병합 |
| `assets/models/foe_guardian.glb` | KayKit Character Pack: Skeletons — **Skeleton_Warrior** | Kay Lousberg (KayKit) | **CC0 1.0** | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 | 사용 클립 11개만 남기고 재패킹, 스킨 파츠 병합. 보스(제단의 수호신)는 이 GLB를 1.72배 확대 + 재질 틴트 + 왕관 소품으로 재사용 |
| `assets/models/foe_spearman.glb` | KayKit Character Pack: Skeletons — **Skeleton_Rogue** | Kay Lousberg (KayKit) | **CC0 1.0** | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 | 사용 클립 11개만 남기고 재패킹, 스킨 파츠 병합 |

- CC0 1.0 전문: https://creativecommons.org/publicdomain/zero/1.0/
- 원본 저장소의 `LICENSE.txt`(CC0)도 팩에 포함되어 배포된다.
- 가공 방식: `tools/trim_glb.py`가 GLB의 JSON/BIN 청크를 다시 패킹해 쓰지 않는 애니메이션 클립과 버퍼뷰를 제거한다. 원본 모델·텍스처·리깅·애니메이션 데이터는 그대로이며, 삭제만 한다.
- 패키지 크기: 원본 3.6~4.9MB → 0.8~1.2MB.

### 무기 · 왕관 소품 (코드 생성)

`src/charmodels.js`의 `buildWeapon()` / `buildCrown()`이 만드는 절차적 메쉬다. 캐릭터 모델이 아니라 장비 소품이며, 코드(MIT)에 포함된다.

## 폰트 · 엔진

- Three.js r187 © three.js authors — MIT (`vendor/three/LICENSE`)
- HUD 서체: 시스템 폰트(Batang/바탕, Pretendard 등) — 별도 임베드 없음

## 배경 · 이펙트

v4.0부터 이어지는 지형·수묵 산맥·사원·VFX·PBR 텍스처는 전부 코드 절차 생성이며 외부 에셋이 없다.
