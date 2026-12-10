# 渐进式交付路线与资产规范（SPRINT_ROADMAP.md）

本项目采用 **4 个可独立验收的垂直切片（Sprint 1–4）**推进，严禁一次性堆砌所有系统。每个 Sprint 必须以干净的 Git Commit 收口，且全部自动化校验通过后再进入下一阶段。

---

## Sprint 1：架构底座、纯逻辑算法与可玩白盒 3C（当前阶段）

**目标**：建立强类型工程底座，完成脱离 React 的核心玩法算法，并在浏览器跑通无怪版 R01–R06 白盒越肩探索与射击手感。

- **核心交付**：
  1. `src/config/{items,combat,documents,level}.ts`：全量数据配置表（合入 6 大暗坑修正规格）。
  2. `src/engine/{gridLogic,dynamicDifficulty,runtimeState}.ts`：4×6 旋转/碰撞/堆叠/合成/装填纯算法、分离式 DA 算法、60fps 非响应式状态桥。
  3. `src/store/{useGameStore,useInventoryStore}.ts`：Zustand v5 状态机 + `localStorage` 持久化。
  4. `src/scene/{SceneRoot,WhiteboxLevel,PlayerController,LightingRig}.tsx`：R01–R06 白盒空间（走廊净宽 ≥ `2.2m`）、Rapier 胶囊体与防穿墙越肩弹簧臂、4 档移速、1.2s 缩圈准星、零视差屏幕中心射线、应急推击冷却、唯一阴影手电 + 预热双态无阴影应急灯、Pointer Lock 1.3s 冷却兜底。
  5. `src/ui/{HudOverlay,TitlePauseOverlay}.tsx`：标题页、暂停页、冷却恢复点击浮层、零重渲染 DOM 缩圈准星、HP/弹药/房间调试状态角标。
- **验收标准**：
  - `npx tsc --noEmit` 零错误。
  - `npm test` 通过全部 Vitest 单元测试（含 4×6 旋转越界、双草药与红绿合成、装填扣弹、分离式 DA 在“满血低弹”与“濒死缺药”场景下的精准触发、GameMode 与状态流转）。
  - `npm run build` 生产构建成功。

---

## Sprint 2：前端 UI 降维打击、解谜闭环与音频系统

**目标**：无需丧尸即可从开局完整玩到通关，并用 Playwright 锁死全流程端到端回归测试。

- **核心交付**：
  1. `src/ui/InventoryModal.tsx`：基于原生 Pointer Events 的 4×6 拖拽交互（拖拽中按 `R` 旋转 90°、红绿实时占格预览、同类堆叠、草药拖拽合成、拖拽装填、满格 `pendingPickup` 整理流）+ R04 储物箱双栏存取。
  2. `src/ui/SafeKeypadModal.tsx`：R03 密码面板（输入 `0419` 解锁并交付 `key_fuse` + `ammo_9mm × 6`）。
  3. `src/ui/DocumentModal.tsx`：4 份做旧纸质文档阅读器 + 结算评级页（耗时、存档数、命中率、受击次数）。
  4. 场景交互触发器：`E` 键拾取物资/阅读文档/开单向插销门/插保险丝推闸通电/开 R01 通电枪柜拿霰弹枪/R04 手动存档/R01 逃生大门通关。
  5. `src/audio/AudioManager.ts`：`Howler.js` 驱动安全屋老钢琴曲淡入淡出、对讲机 3D 电流杂音、推闸爆灯与枪声/脚步声。
  6. Playwright E2E 脚本：自动跑通“开局 → 拾取合成 → `0419` 开箱 → R05 通电 → R01 拿霰弹 → 刷新读档验证 → 拿红卡逃生”。

---

## Sprint 3：丧尸 AI、三部位骨骼受击与动态寻路

**目标**：接入 5 只丧尸，完成生存恐怖核心战斗循环与 DA 实测。

- **核心交付**：
  1. Mixamo 丧尸多动作合并（`Idle / Walk / HitHead / Kneel / Grab / Death`），通过 `SkeletonUtils.clone` 多实例化并关闭 `frustumCulled`。
  2. 骨骼挂点三部位受击盒（补偿 `0.01` 骨骼缩放，射线前 `updateMatrixWorld(true)`），落实头/躯干/腿部独立倍率与 `2.6s` 跪地动画。
  3. 跪地状态动态缩小物理碰撞体半径（`→ 0.15m`）或关闭玩家阻挡层，确保 2.2m+ 走廊丝滑绕过。
  4. `recast-navigation-js` NavMesh（严格剔除 R04 安全屋），配合 `TileCache` 动态门障碍（或门控连通校验），落实 R03 装死起身、R05 通电刷丧尸 B 与 R06 双怪终局战。
  5. 应急枪托推击对丧尸的真实击退与 `1.1s` 踉跄硬直实装。

---

## Sprint 4：Blender 模块化美术替换、后处理调色与线上部署

**目标**：用低成本高质感工业冷库替换白盒，总包体控制在 `25MB` 以内，部署至静态托管平台。

- **Blender 模块化资产清单（5 核心建筑模块）**：
  1. `MOD_Wall_Tile_3m`（带踢脚线与污渍瓷砖墙）
  2. `MOD_Floor_WetConcrete_2.4x3m`（湿水泥地，高对比 Roughness 贴图）
  3. `MOD_Ceiling_Pipes_2.4x3m`（工业吊顶 + 金属冷媒管道）
  4. `MOD_DoorFrame_1.1x2.2m`（标准防潮门框 + 单向插销门/电控门/卷帘门）
  5. `MOD_Pillar_Corner`（墙角包边立柱，遮挡模块拼接缝）
- **Blender 约定式命名前缀（供 `LevelLoader.tsx` 自动挂载）**：
  - `COL_*`：生成 Rapier 静态 `fixed` 碰撞体并隐藏网格
  - `NAV_WALKABLE`：提取为 NavMesh 输入几何（严禁包含 R04 地板）
  - `DOOR_LATCH_R02` / `DOOR_POWER_R06` / `DOOR_EXIT_R01` / `DOOR_SHORTCUT_R06`：实例化交互门
  - `SPAWN_ZOMBIE_A` ~ `E`、`LOOT_*`、`DRAWER_DA_*`、`PROP_SAFE_R03`、`PROP_FUSEBOX_R05`、`PROP_GUN_CABINET_R01`、`PROP_STORAGE_R04`、`PROP_SAVEBOOK_R04`：自动挂载业务交互组件
- **导出与压缩 Checklist**：
  - 所有静态网格执行 `Ctrl+A → Apply Scale & Rotation`；
  - 若烘焙常驻 AO / R04 安全屋光照图，使用第二套 UV（Three.js 中读取 `uv1` + `channel = 1`），KTX2 采用 **UASTC**；
  - 执行 `gltf-transform`（Meshopt + KTX2）压至 `< 25MB`；
  - 接入 `PostFX.tsx`（ACES Filmic + Bloom + Vignette + Noise），发布至 Cloudflare Pages / itch.io。
