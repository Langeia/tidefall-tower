# Tidefall Tower · 终落高塔

灵感源自《终落之城 All Will Fall》的移动端竖屏 3D 生存建造网页游戏原型，使用 **Vite + TypeScript + Three.js** 构建，零外部 CDN 或未打包资源依赖，支持直接部署至 GitHub Pages。

## 核心特性

- **Low-Poly 风暴海上都市氛围**：细分 `PlaneGeometry` 动态波浪海面、中心混凝土废墟底座脉冲白沫环、实时潮汐升降、深蓝灰 `FogExp2` 雾效、暖琥珀色闪烁灯光与串灯、斜向 3D 雨丝，以及随波轻晃的小木船。
- **程序化多部件 3D 建筑**：
  - **木质平台（Platform）**：木板条与护栏，上方叠建时自动升起承重脚手架。
  - **斜撑（Support Strut）**：45° 三角木/钢斜撑，自动贴合侧墙并将上方悬挑承重传导至锚点。
  - **铁皮棚屋（Scrap Shack）**：波纹铁皮斜顶、烟囱与暖黄发光窗。
  - **集装箱屋（Container）**：锈红/海绿双色集装箱、侧面肋条、锁定杆与暖光小窗。
  - **集雨器（Water Collector）**：木架、漏斗帆布、铁箍储水桶与水位视镜。
- **离散 3D 网格力学与连锁坍塌**：多源 BFS/Dijkstra 实时计算承重与悬挑深度（绿稳 / 黄警 75%+ / 红过载 >100%）。过载超过 5 秒或拆除关键支撑将触发脱离网格倾覆坠海、白色水花粒子与微震效果。
- **移动端竖屏触控体验**：`OrbitControls` 极角/缩放限位、严格区分 `>8px` 拖动/双指缩放与点击、右侧 F1–F6 楼层滑块锁定建造平面、两步全息预览确认（再次点击或点 ✓/✕）、顶部 `safe-area` 资源与潮汐告警栏、底部建造与受力热力图/视角复位工具条。

## 本地开发与构建

```bash
npm install
npm run dev           # 启动开发服务器
npm run typecheck     # TypeScript 类型检查
npm run test          # 运行 Vitest 结构力学单元测试
npm run deploy:pages  # 打包输出 dist/（base: './' 并生成 .nojekyll）
```

## GitHub Pages 部署

已配置 `vite.config.ts` 的 `base: './'` 相对路径，以及 [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml) 自动构建部署工作流。直接推送至 `gh-pages` 分支或启用 GitHub Actions Pages 即可通过公网访问。
