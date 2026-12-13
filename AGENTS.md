# AGENTS.md — 项目工程守则（面向 Gemini / Codex）

在修改本仓库任何代码前，请先阅读 [ARCHITECTURE.md](./ARCHITECTURE.md) 与 [docs/GAME_DESIGN.md](./docs/GAME_DESIGN.md)。

## 1. 铁律（违反即验收不通过）

1. **禁止在 `useFrame` 中调用 React `setState` 或高频触发 Zustand `set()`**。
   - 60fps 实时数据（玩家位置、速度、准星半径、聚焦进度、冷却计时、手电方向）一律写入 `src/engine/runtimeState.ts` 的可变对象。
   - 仅离散事件（模式切换、弹药变化、血量变化、拾取/合成、门锁/电闸状态变化）允许更新 Zustand。
2. **禁止破坏 6 大暗坑修正规格**：
   - DA 必须使用**分离式双轨保底**（弹药轨与生命轨独立判定），不得退回单维混合公式。
   - 必须保留**应急枪托推击**配置与冷却逻辑，防止 0 弹药软锁。
   - 短管霰弹枪获取点为 **R01 通电解锁应急枪柜**，而非 R06 内场。
   - 走廊净宽 ≥ `2.2m`，丧尸 `KNEEL` 状态必须缩小/降级对玩家的物理阻挡。
   - 除主角手电筒外，场景中所有灯光必须 `castShadow={false}`；灯光切换只能改 `intensity` / `emissiveIntensity`，严禁动态增删光源节点。
   - Pointer Lock 请求必须包裹 `try/catch` 处理浏览器 1.3s 冷却报错；开火射线必须从相机屏幕中心发射，禁止从枪口发射判定射线。
   - 第二套 UV 检测必须使用 `uv1`（严禁写 `uv2`）；蒙皮模型克隆必须用 `SkeletonUtils.clone` 且关闭 `frustumCulled`。
3. **禁止使用 `Esc` 作为背包/文档快捷键**：
   - 背包统一绑定 `Tab` / `I`，暂停绑定 `P`（并监听 `pointerlockchange` 兜底意外 `Esc` 解锁）。
4. **保持逻辑纯度**：
   - `src/engine/gridLogic.ts` 和 `src/engine/dynamicDifficulty.ts` 不得依赖 React、Three.js 或浏览器 DOM，以便 Vitest 毫秒级离线运行。

## 2. 技术栈与编码规范

- TypeScript 启用 `strict: true`，禁止新增隐式 `any` 或无理由 `@ts-ignore`。
- React 19 + `@react-three/fiber` v9 + `@react-three/drei` v10 + `@react-three/rapier` v2 + `zustand` v5 + Tailwind CSS v4。
- 命名与注释：代码标识符使用清晰英文，领域配置文本（文档正文、道具名称、UI 提示）使用自然准确的简体中文。
- 不得修改未纳入任务范围的文档或锁文件，除非任务明确要求。

## 3. 提交前必跑自检命令

```bash
npx tsc --noEmit
npm test
npm run build
```

## 4. Codex Bridge 派发与自动探针约定

- 在本仓库通过 `codex_dispatch` 派发后台编码任务时，默认显式传入 `model: "gpt-6.3-astra"`。
- 推理强度保持 `high`（自动继承自 `~/.codex/config.toml` 中的 `model_reasoning_effort = "high"`；若后续全局配置不再为 `high`，派发前需确认或显式指定 `high` 推理强度）。
- 不修改全局 `~/.codex/config.toml` 的默认配置，上述约定仅作用于本项目仓库。
- **自动完成探针（强制闭环）**：每次调用 `codex_dispatch` 成功拿到 `taskId` 后，立即使用内置 `schedule` 工具挂载轻量周期探针（默认 `CronExpression: "*/2 * * * *"`、`MaxIterations: 20`、`IsDaemon: false`），严禁使用 `sleep` 轮询；每次探针唤醒时调用 `codex_status` 获取最新任务情况，若仍为 `running` 则静默结束本回合等待下次触发，一旦变为 `completed` / `failed` / `timed_out`，立刻用 `manage_task(kill)` 注销探针并接管执行独立代码审计、全量实跑验收、登记结论与版本提交。

