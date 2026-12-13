# 冷库 04 号：停电 37 分钟（RE_Z）

一款受《生化危机 2 重制版》启发的 Web 3D 生存恐怖箱庭 Demo，基于 **React 19 + React Three Fiber v9 + Rapier v2 + Zustand v5 + Tailwind CSS v4** 构建。

> **核心理念**：视觉做减法、光影做乘法、UI 用前端降维打击。

## 项目文档导航

- 架构设计与 6 大暗坑修正硬性规格：[ARCHITECTURE.md](./ARCHITECTURE.md)
- AI 编程协作工程守则：[AGENTS.md](./AGENTS.md)
- 完整数据化策划案（世界观 / R01–R06 / 战斗与分离式 DA / 4×6 背包 / 4 份文档）：[docs/GAME_DESIGN.md](./docs/GAME_DESIGN.md)
- 四阶段渐进式交付路线与 Blender 资产规范：[docs/SPRINT_ROADMAP.md](./docs/SPRINT_ROADMAP.md)
- Blender 精确坐标建房与导出对照表（Y-up ↔ Z-up 换算）：[docs/BLENDER_BLUEPRINT.md](./docs/BLENDER_BLUEPRINT.md)
- 线上发布与部署指南（Cloudflare Pages / itch.io / Mixamo 替换）：[docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)

## 开发与校验命令

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 类型检查
npx tsc --noEmit

# 运行单元测试（Vitest）
npm test

# 运行真实 Chromium 端到端回归（Playwright）
npm run test:e2e

# 生产构建
npm run build

# 使用本机 Blender 5.3.1 一键构建并压缩冷库 GLB + Cycles uv1 光照图（< 25MB）
bash scripts/build-blender-assets.sh

# 仅压缩 Blender 导出的 GLB 资产（assets-raw/*.glb -> public/assets/*.glb）
npm run assets:optimize

# 打包 itch.io 相对路径发布包（校验 < 25MB，输出 dist-itch.zip）
bash scripts/package-itch.sh
```

## 里程碑进度

- [x] Phase 0：Git 版本管理初始化、架构文档与完整项目文档沉淀、脚手架搭建
- [x] Sprint 1：纯逻辑配置/算法/单测 + 白盒 R01–R06 越肩 3C 与动态手电/准星
- [x] Sprint 2：4×6 拖拽旋转合成背包、密码箱、文档阅读器、储物箱、音频与 E2E 回归
- [x] Sprint 3：Mixamo 丧尸 AI、三部位骨骼受击、跪地绕行与动态门控寻路
- [x] Sprint 4：模块化冷库 PBR 质感、手电 Cookie、Blender GLB 解析器（`uv1`）、后处理调色与分包部署基线
- [x] v1.1 打击感升级：持枪双武器 3D 模型、枪口 Bloom 火光与曳光、32 发墙面法线弹孔池、血雾粒子、后坐力/受击红屏与键位引导
- [x] v1.2 操作适配与视觉完善：Mac 触控板（`Q` 切换举枪 / `J` 开火 / 方向键与拖动转向）与多指触屏虚拟控制层、低开销暗室 IBL 反射与小件去阴影、Mixamo `.glb` `AnimationMixer` 加载器、B2 手绘红蓝平面地图（`M` 键）
- [x] v1.3 资产管线与沉浸升级：主角/双武器/道具 `.glb` 热替换加载器与防寒工装升级、程序化丧尸合批降 Draw Call、真实门开启动画（铰链推开/电动滑移/卷帘门）、准星三部位命中反馈与 `F3` WebGL 性能预算监控
- [x] v1.4 Codex × Blender 5.3.1 自动化冷库实装：`scripts/blender/` 模块化建房与 24 件硬表面道具、7 套烘焙 PBR 湿水泥/瓷砖/锈钢/冰霜贴图、Cycles `uv1` 常驻 AO + R04 暖红光照图烘焙、Meshopt + WebP 压缩（`2.92 MB / 25 MB`）与默认加载全量 17 条 Chromium E2E 实测通过
- [x] v1.5 RE2R 恐怖沉浸深化：步频镜头晃动（举枪抑制至 `0.06×`）与分房间脚步声、手电呼吸微晃、`0.85s` 扑咬挣脱窗口与无视冷却反推、空仓提示与 8 槽 `InstancedMesh` 抛壳、R02 爆灯 16 颗火花、濒死 `DANGER` 暗红双拍心跳脉动与开门清理门板弹孔
- [x] v1.6 蒙皮骨骼角色与发布完善：Blender 5.3.1 自动化导出单蒙皮多动作主角（陈屿 7 态）与双丧尸（巡检员 / 主管各 8 态）默认加载、首屏非阻塞预热进度条、三档持久化画质预设（高 / 中 / 低联动 DPR、阴影分辨率、IBL 与后处理）、移动竖屏横屏提示、Cloudflare Pages `_headers`、itch.io 相对路径一键打包脚本与部署文档（总 3D 资产 `3.33 MiB / 25 MiB`，全量 27 条 Chromium E2E 实测通过）
