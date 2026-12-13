# 部署与线上发布指南（Cloudflare Pages / itch.io）

《冷库 04 号：停电 37 分钟》为纯静态 Web 3D 构建产物（React 19 + R3F v9 + Rapier v2 + Recast WASM + Meshopt 压缩 GLB），无需后端服务器即可直接部署到任意静态托管平台。

## 1. 发布前资源与性能预算

| 指标 | 上限要求 | 当前默认构建实测 |
| --- | --- | --- |
| `public/assets/` 3D 资产总包体 | `< 25 MiB` | `~3.75 MiB`（5 个 Meshopt+WebP GLB + 1024×1024 光照图） |
| `dist/` 完整站点体积 | `< 25 MiB` | 执行 `bash scripts/package-itch.sh` 自动校验 |
| R01 初始帧 Draw Calls | `< 100` | `< 100`（E2E 实测锁门禁） |
| 整帧渲染三角面数 | `< 150,000` | `< 50,000` |
| 动态投影光源 | 仅手电筒 `1` 盏 | `shadowLights === 1`，`pointLights === 6` |

> [!TIP]
> 玩家可在暂停菜单（按 `P`）随时切换 **画面画质（高 / 中 / 低）** 与 **画面后处理（开启 / 关闭）**，偏好会自动保存在浏览器的 `localStorage["re-z-graphics"]` 中；核显或移动设备切到「低」档将自动下调 DPR 至 `1×`、手电阴影贴图至 `512×512` 并关闭后处理合成器以保证满帧体验。

---

## 2. Cloudflare Pages 部署（推荐主站）

1. 在 Cloudflare Pages 绑定本仓库 `main` 分支：
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Node version**: `20+`
2. 仓库已内置 [`public/_headers`](../public/_headers)，Vite 构建会自动将其复制到 `dist/_headers`，为 `/assets/*.glb`、`*.png`、`*.webp`、`*.ktx2`、`*.wasm` 下发强缓存（`max-age=31536000, immutable`）与标准 MIME / 安全响应头。
3. 如需手动用 Wrangler CLI 直接推送：
   ```bash
   npm run build
   npx wrangler pages deploy dist --project-name cold-storage-04
   ```

---

## 3. itch.io HTML5 打包与上传

itch.io 的 HTML5 游戏运行在子路径 iframe 中，因此必须使用相对资源路径（`VITE_BASE=./`）打包，且 `index.html` 必须位于压缩包根目录。

1. 在项目根目录执行一键打包脚本：
   ```bash
   bash scripts/package-itch.sh
   ```
   脚本会依次执行：
   - `npx vite build --base=./`（生成相对路径 `index.html` 与 `./assets/...` 资源引用）；
   - 校验 5 个 GLB + 光照图完整存在，且 `dist/` 总大小严格小于 `25 MiB`；
   - 生成 [`dist-itch.zip`](../dist-itch.zip)（已被 `.gitignore` 忽略）。
2. 在 itch.io 创建项目并上传 `dist-itch.zip`：
   - **Kind of project**: `HTML`
   - 勾选上传文件的 **`This file will be played in the browser`**
   - **Viewport dimensions**: `1280 × 720`（推荐勾选 **Fullscreen button** 与 **Mobile friendly**）
   - 桌面鼠标模式下点击画布触发 Pointer Lock；若使用 Mac 触控板或手机触屏，可在暂停菜单切换「触控板 / 触屏」模式（移动竖屏会自动弹出可关闭的横屏建议提示）。

---

## 4. 资产离线重建与外部 Mixamo / Meshy 角色替换

### 重建内置 Blender 5.3.1 全部资产
```bash
bash scripts/build-blender-assets.sh
```
脚本将通过本机 Blender 5.3.1 自动重建 `cold-storage-b2.glb`、`cold-storage-b2-lightmap.png`、`props-pack.glb`、`zombie-staff.glb`、`zombie-supervisor.glb`、`player-chenyu.glb`，使用 Meshopt + WebP 压缩并校验节点与动画契约。

### 替换为外部 Mixamo / Meshy 角色
1. 使用 [`scripts/blender/merge_mixamo.py`](../scripts/blender/merge_mixamo.py) 将多份 Mixamo FBX 动作合并到同一份标准 `mixamorig*` 骨骼 GLB 中（丧尸需包含 8 个状态动作，主角需包含 7 个状态动作与 `mixamorigRightHand` 挂点）。
2. 将导出的 GLB 放入 `public/assets/` 并通过环境变量逐个覆盖，无需改动业务代码：
   ```bash
   VITE_PLAYER_GLB_URL=/assets/my-player.glb \
   VITE_ZOMBIE_GLB_URL=/assets/my-zombie.glb \
   VITE_BOSS_GLB_URL=/assets/my-boss.glb \
   npm run build
   ```
