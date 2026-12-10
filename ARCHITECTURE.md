# 《冷库 04 号：停电 37 分钟》工程架构与防踩坑规格文档（ARCHITECTURE.md）

> **设计总纲**：视觉做减法、光影做乘法、UI 用前端降维打击。
> **文档性质**：本项目最高优先级工程契约，所有开发与 AI 编程任务（Gemini / Codex）必须严格遵守本文档中的接口分层与 **6 大暗坑修正硬性规格**。

---

## 1. 技术栈锁定（2026 稳定矩阵）

本项目锁定 **WebGL2 (`WebGLRenderer`)** 生产路线，**暂不采用 `WebGPURenderer` / TSL**：
- 本作是 6 间封闭室内场景 + 5 只丧尸 + 1 盏动态投射阴影手电筒，瓶颈在 3C 手感与资产加载而非百万粒子算力；
- `@react-three/postprocessing` v3 与 `@react-three/drei` v10 全套生态在 WebGL2 上零兼容风险且稳定性最高。

| 分层 | 锁定依赖 | 说明 |
| :--- | :--- | :--- |
| 构建与语言 | Vite 6+ / TypeScript 5（`strict: true`） / npm | 强类型配置与纯逻辑解耦 |
| 3D 核心 | `react@^19` + `@react-three/fiber@^9` + `@react-three/drei@^10` + `three@^0.172` | 严格对齐 React 19 / R3F v9 / drei v10，严禁混装旧版 |
| 物理引擎 | `@react-three/rapier@^2` | 动态胶囊体 + 静态环境碰撞 + 越肩防穿墙射线 |
| 寻路 AI | `recast-navigation` + `@recast-navigation/three`（Sprint 3 接入） | 必须在 `vite.config.ts` 的 `optimizeDeps.exclude` 排除 WASM 包 |
| 后处理 | `@react-three/postprocessing@^3` | `multisampling={0}`，仅开 ACES + Bloom + Vignette + Noise |
| 状态与存档 | `zustand@^5`（`persist` 中间件） | 低频 UI 状态驱动 + `localStorage` 持久化 |
| UI 与样式 | `tailwindcss@^4` + `lucide-react` + 原生 Pointer Events 拖拽 | 4×6 网格背包支持拖拽中按 `R` 旋转与叠加合成 |
| 音频 | `howler`（Sprint 2 接入） | 安全屋 BGM 淡入淡出 + 3D 空间对讲机/环境音 |
| 调试与测试 | `leva` + `Vitest` + `Playwright` | 开发期实时调参 + 纯算法单测 + E2E 回归 |

---

## 2. 核心分层原则：高频 3D 与低频 React 彻底解耦

严禁将任何以 60fps 变化的数值放入 React `useState` 或触发高频 Zustand `set()`：

```text
┌────────────────────────────────────────────────────────────────────┐
│  低频状态与前端 UI 层（Zustand + React DOM / Tailwind）             │
│  仅响应离散事件：模式切换、HP档位跨越、弹匣变更、拾取/合成、门锁/存档  │
├────────────────────────────────────────────────────────────────────┤
│  非响应式可变桥接层（src/engine/runtimeState.ts）                   │
│  纯 TS 可变对象：玩家位置/朝向/速度、准星当前半径、聚焦进度(0~1)、     │
│  推击冷却剩余时间、手电开关、PointerLock 冷却时间戳、当前房间 ID      │
├────────────────────────────────────────────────────────────────────┤
│  高频 3D 渲染与物理层（R3F useFrame + Rapier + Three.js Ref）       │
│  每帧直接读写 runtimeState 与 useGameStore.getState()，零 React 重渲染│
└────────────────────────────────────────────────────────────────────┘
```

- **动态准星零重渲染约定**：`HudOverlay` 中的准星元素通过 `ref` + `requestAnimationFrame` 直接读取 `runtimeState.crosshairRadiusPx` 与 `runtimeState.isFocused` 更新 DOM `style`/SVG 尺寸，绝不通过 React state 逐帧更新。
- **游戏时间冻结约定**：当 `gameMode !== 'PLAYING'` 时，物理步进（`<Physics paused={...}>`）、丧尸 AI、玩家移动与准星聚焦计时器全部暂停。

---

## 3. 六大暗坑修正版硬性规格（Engineering Invariants）

以下 6 条是针对原始方案中隐藏风险的强制修正条款，代码实现不得违背：

### 暗坑 1：分离式动态难度保底（Split DA）+ 防软锁应急枪托推击
- **原问题**：原单维资源分公式中满血（`100 HP × 0.2 = 20`）会掩盖低弹药危机；且无近战手段时 0 弹药面对走廊丧尸会彻底软锁。
- **强制修正规格**：
  1. **分离双轨 DA 判定**（每次打开尚未开启的弹性补给箱/抽屉时执行 `src/engine/dynamicDifficulty.ts`）：
     - **弹药保底轨**：计算玩家当前所有弹药的**基准躯干等效伤害** `ammoPotentialDamage = totalPistolAmmo * 20 + totalShotgunShells * 110`。若 `ammoPotentialDamage < remainingZombiesTotalHp * 0.5`（或手枪弹与霰弹均 ≤ 3 发且仍有存活丧尸），触发**弹药保底**，覆写弹性箱掉落为 `ammo_9mm × 5`。
     - **生命保底轨**：计算**等效生命池** `effectiveHealth = currentHp + totalHerbHealEquivalent`（绿草药 `40`、双绿 `80`、红绿 `100`）。若 `effectiveHealth < 80`，触发**医疗保底**，覆写掉落为 `herb_green × 1`。
     - **双缺优先级**：同时触发时，若 `currentHp <= 35`（Danger 濒死）优先补 `herb_green × 1`，否则优先补 `ammo_9mm × 5`。
     - **膝盖硬直动态降阈**：任一保底轨触发期间，丧尸腿部跪地硬直阈值自动下调 **15%**（`40 → 34`）。
  2. **应急枪托推击（Emergency Shove，快捷键 `V` 或 `Space`）**：
     - 触发条件：`PLAYING` 状态且不在冷却中（冷却 `3.5s`，判定距离 `1.45m`，前方 `75°` 扇形）。
     - 效果：伤害极低（`5 HP`，无法替代枪械击杀），但强制击退目标 `1.2m` 并施加 `1.1s` 踉跄硬直，确保 0 弹药时永远有操作逃脱空间。

### 暗坑 2：霰弹枪前置获取 + 跪地丧尸碰撞体动态让路 + 满包整理流
- **原问题**：原方案将 `3×1` 霰弹枪放在 R06 枪柜，玩家同时被丧尸 D + 主管 E 围殴时根本来不及腾格取枪；且 `2.4m` 走廊减去 props 后，跪地丧尸的胶囊体会把玩家卡死。
- **强制修正规格**：
  1. **短管防暴霰弹枪前置**：将应急防暴枪柜移至 **R01 检疫接待厅（通往 R02 的东侧值班墙柜）**，由主配电系统供电锁定。玩家在 **R05 推闸恢复电力**后，折返途中即可直接开启 R01 应急枪柜取得 `wpn_shotgun` + `ammo_shell × 3`，从容整理背包后再进入 R06 迎战双怪。
  2. **走廊净宽与跪地碰撞降级**：
     - 所有走廊与可绕行通道在扣除家具/铁柜后的**实际可通行净宽必须 ≥ `2.2m`**；玩家胶囊体半径 `0.32m`（直径 `0.64m`）。
     - 丧尸处于 `KNEEL`（跪地 `2.6s`）状态时，**必须动态缩小其物理碰撞体半径至 `0.15m` 或切换至不阻挡玩家的碰撞掩码层**（仅保留 Three.js 受击射线盒），确保玩家可零卡顿贴墙挤过。
  3. **满格拾取整理体验**：拾取物品发现背包无可用空位（尝试 `0°` 与 `90°` 均失败）时，不得只弹 toast 拒绝，应将物品暂存为 `pendingPickup` 并直接打开 `INVENTORY` 供玩家旋转整理、合成或丢弃腾格。

### 暗坑 3：Three.js `uv1` 规范 + AO/安全屋静态烘焙 + 预热无阴影双态应急灯
- **原问题**：Three.js r151+ 已将第二套 UV 从 `uv2` 改为 `uv1`；单张静态 Lightmap 无法表达 R05 拉闸前后“暗态/冷白通电态”切换；ETC1S 压缩光影图会产生严重色带。
- **强制修正规格**：
  1. **唯一动态阴影源**：全场仅允许主角手电筒 `SpotLight` 开启 `castShadow={true}`（`shadow-mapSize={[1024, 1024]}`）。
  2. **双态应急灯零卡顿方案**：R01/R02/R03/R05/R06 的应急灯使用**预挂载的无阴影 `PointLight`（`castShadow={false}`）+ 自发光灯管材质**。场景初始化黑屏期调用一次 `gl.compile(scene, camera)` 完成着色器预热；R05 推闸时仅修改各灯 `intensity` 与灯管 `emissiveIntensity`（R02 顶部灯管触发闪爆音效后降为 `0`），严禁运行时挂载/卸载光源组件。
  3. **UV 与 KTX2 压缩硬规**：若使用第二套 UV 烘焙 `aoMap` / `lightMap`（仅用于常驻环境 AO 与 R04 恒定暖红安全屋），代码中必须检测 `geometry.attributes.uv1` 并设置 `texture.channel = 1`；光照图与法线贴图强制采用 **KTX2 UASTC** 编码，仅漫反射 BaseColor 允许 ETC1S。

### 暗坑 4：Mixamo 骨骼动画安全协议（Sprint 3 强约束）
- **原问题**：直接 `scene.clone()` 克隆蒙皮网格会导致所有丧尸共享骨架抽搐；Mixamo 默认 `0.01` 骨骼缩放会让挂在骨骼下的受击胶囊缩小 100 倍；动画移出初始包围盒后会被视锥剔除闪现。
- **强制修正规格**：
  1. 多实例克隆蒙皮角色**强制使用 `SkeletonUtils.clone(gltf.scene)`**（来自 `three/examples/jsm/utils/SkeletonUtils.js`）。
  2. 遍历所有 `SkinnedMesh` 强制设置 `mesh.frustumCulled = false`。
  3. 在 `mixamorigHead`、`mixamorigSpine1`、`mixamorigLeftLeg / RightLeg` 下挂载受击检测 Mesh 时，必须先读取该骨骼的累计世界缩放（`bone.getWorldScale(tmpVec)`），按 `1 / scale` 反向补偿受击盒尺寸，并将受击盒设为 `material.visible = false`（非 `mesh.visible = false` 或统一显式参与 raycast）。
  4. 每次开火射线检测前，对所有存活丧尸根节点调用 `zombieRoot.updateMatrixWorld(true)`，确保受击盒世界矩阵与当帧骨骼姿态完全同步。

### 暗坑 5：动态门阻挡 + Pointer Lock 1.3s 冷却兜底 + 屏幕中心视差修正射线
- **原问题**：静态 NavMesh 会让丧尸隔着锁门穿模；浏览器按 `Esc` 退出 Pointer Lock 后约 `1.0~1.3s` 内重新锁定会被安全策略拒绝抛错；越肩视角从枪口发射线在近距离会产生严重右偏视差。
- **强制修正规格**：
  1. **门控寻路隔离**：
     - `NAV_WALKABLE` 永远排除 R04 安全屋。
     - 跨房间通道门（R02 单向插销门、R06 电源锁门）在关闭状态下，采用 `recast-navigation-js` `TileCache` 动态添加 `BoxObstacle`（或在房间连通图导航层拦截未解锁门边），开锁推门时立即移除障碍。
  2. **Pointer Lock 状态机与冷却兜底**：
     - 监听 `document` 的 `pointerlockchange` 与 `pointerlockerror`。
     - 在 `PLAYING` 状态下若指针意外解锁（如玩家误按 `Esc`），记录 `lastUnlockTimestamp = performance.now()` 并立即平滑切入 `PAUSED`。
     - 所有 `requestPointerLock()` 调用必须包裹异步 `try/catch`（兼容返回 Promise 的现代浏览器），若因冷却期失败，不崩溃、不死锁，切至可点击提示浮层（“点击画面恢复视角锁定”）。
  3. **越肩相机防穿墙与零视差射击**：
     - 越肩弹簧臂每帧从“玩家右肩锚点”向“理想机位”发射 Rapier 射线（排除玩家自身碰撞体），命中墙体时将相机拉至命中点前 `0.15m` 并进行阻尼插值。
     - 开火判定射线**必须从相机原点沿屏幕中心方向（叠加当前准星半径对应的锥形随机角偏移）发射**，同时检测静态墙体与丧尸受击盒并取最近交点；枪口火光与弹道曳光仅作为视觉连线指向该命中点。
     - 玩家胶囊体锁死三轴旋转（`enabledRotations={[false, false, false]}`），水平材质设 `friction={0}` 防贴墙黏滞，松开移动键立即清零水平速度防滑冰。

### 暗坑 6：模块化冷库资产管线与包体预算（Sprint 4 强约束）
- **原问题**：手工搭建整套 6 间写实房间工作量巨大，极易拖垮进度；AI 3D 生成工具直接生成建筑房间会导致拓扑破碎与碰撞漏缝。
- **强制修正规格**：
  1. **建筑严格模块化**：R01–R06 仅由 5 类基础模块拼装（`3m` 瓷砖墙、`2.4m×3m` 湿水泥地、含管道吊顶、标准化 `1.1m×2.2m` 门框、转角立柱），表面纹理全部采用免费 CC0 PBR（AmbientCG / Poly Haven）。
  2. **AI 3D 仅限小道具**：TRELLIS / Meshy / Tripo 仅用于密码箱、对讲机、档案箱、主保险丝、咖啡杯等非结构性道具，导入 Blender 减面至 `< 3,000 tris` 后合并贴图。
  3. **Blender 导出硬规**：所有静态节点导出 `.glb` 前必须执行 `Ctrl+A → Apply Scale & Rotation`；严格遵循节点命名前缀（`COL_*`、`NAV_WALKABLE`、`DOOR_*`、`SPAWN_*`、`LOOT_*`、`PROP_*`、`LIGHT_*`）。
  4. **包体与性能预算**：经 `gltf-transform`（Meshopt + KTX2）压缩后，整图总资源包 `< 25MB`，单帧 Draw Calls `< 120`，`dpr={[1, 1.5]}` 下在普通笔记本核显稳定 `60fps`。

---

## 4. 目录结构与模块边界

```text
src/
├── config/                    # 纯静态数值、物品、文档、白盒关卡坐标定义
│   ├── items.ts               # 物品占格/堆叠/合成公式/武器属性
│   ├── combat.ts              # 移速梯度、聚焦曲线、三部位倍率、分离式 DA 与推击参数
│   ├── documents.ts           # 4 份剧情文档正文、密码 0419 与线索映射
│   └── level.ts               # R01–R06 尺寸、净宽≥2.2m 走廊几何、门/道具/出生点坐标
├── engine/                    # 纯 TS 游戏逻辑（脱离 React，100% 可单测）
│   ├── gridLogic.ts           # 4×6 矩阵占格/旋转/碰撞/寻空/堆叠/合成/装填算法
│   ├── dynamicDifficulty.ts   # 分离式 DA 弹药与生命保底算法 + 膝盖阈值修正
│   ├── runtimeState.ts        # 60fps 非响应式可变状态桥（相机/准星/冷却/PointerLock）
│   └── navmesh.ts             # [Sprint 3] recast-navigation-js 寻路与门障封装
├── store/                     # Zustand v5 状态中心（含 localStorage persist）
│   ├── useGameStore.ts        # GameMode、HP/状态档位、门锁/电闸/密码箱状态、统计与结算
│   └── useInventoryStore.ts   # 4×6 背包 + 安全屋储物箱 + pendingPickup 状态动作
├── scene/                     # R3F 3D 场景组件层
│   ├── SceneRoot.tsx          # Canvas、WebGL2 配置、物理世界、雾效、Leva 调参
│   ├── WhiteboxLevel.tsx      # [Sprint 1-3] R01–R06 数据驱动白盒关卡与交互占位
│   ├── LevelLoader.tsx        # [Sprint 4] Blender GLB 命名约定自动挂载器
│   ├── PlayerController.tsx   # Rapier 胶囊体、防穿墙越肩弹簧臂、手电、零视差射线、推击
│   ├── LightingRig.tsx        # 唯一阴影手电筒 + 预热双态无阴影应急灯组
│   ├── ZombieAgent.tsx        # [Sprint 3] Mixamo 骨骼状态机 + 补偿缩放受击盒 + 跪地降碰撞
│   └── PostFX.tsx             # [Sprint 4] ACES + Bloom + Vignette + Noise
├── ui/                        # React DOM 覆盖层（Tailwind v4）
│   ├── HudOverlay.tsx         # 零重渲染动态缩圈准星、心电/状态角标、弹药与交互提示
│   ├── TitlePauseOverlay.tsx  # 标题页、暂停菜单、Pointer Lock 冷却恢复浮层
│   ├── InventoryModal.tsx     # [Sprint 2] 4×6 Pointer Events 拖拽旋转合成 + 储物箱双栏
│   ├── SafeKeypadModal.tsx    # [Sprint 2] 0419 密码面板
│   └── DocumentModal.tsx      # [Sprint 2] 做旧文档阅读器与通关评级结算页
└── audio/
    └── AudioManager.ts        # [Sprint 2] Howler.js 空间音效与安全屋 BGM 淡入淡出
```

---

## 5. 质量验证门禁

每次里程碑提交与 AI 编程验收必须全部通过：
1. `npx tsc --noEmit` — 零 TypeScript 类型错误。
2. `npm test` — Vitest 单元测试 100% 通过（覆盖 `gridLogic`、`dynamicDifficulty`、`useGameStore`、`useInventoryStore`）。
3. `npm run build` — Vite 生产构建成功，无打包警告阻断。
4. （Sprint 2 起）`npx playwright test` — 端到端回归核心交互闭环与存档恢复。
