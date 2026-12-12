# ASTRA · 星海漫游　v0.4.0

**[在线游玩 ASTRA](https://yixuanqi.github.io/astra/)**　[主分支验证与离线下载](https://github.com/yixuanqi/astra/actions/workflows/astra.yml?query=branch%3Amain) · [驾驶手册](docs/01-game.md) · [探测车与采样](docs/15-surface-survey.md)

驾驶博客首页的小火箭，在星海中自由飞行。越过倾斜的碎星带，找找星光扭曲的地方。靠近时，橙金色的微光逐渐展开成两道弯弧。想去海面看看，可以随时转向、停留、折返。九个观测对象共享同一片连续空间，扫描全部可跳过。

![从沧蓝星的碎星带出发](docs/flight-040/desktop-after.png)

## 下载即玩

打开 [Actions](https://github.com/yixuanqi/astra/actions/workflows/astra.yml)，选择已通过的运行，在 **Artifacts** 下载 **astra-offline**，解压后用支持 WebGL 2 的浏览器打开 **ASTRA.html**。下载流水线附件需要登录 GitHub。游戏无需联网或安装。日志沿用旧存档键，浏览器对本地文件的策略会影响跨次保存。

## 去找一颗远星

按 **M** 打开星图。点图上的星群可以看局部，点下方名称可标记单个天体。按 **B** 或点「对准」转动船首，按住 **Shift** 巡航。最高巡航速度为 32 u/s。在空旷处从极速按 **X** 到停稳需要约 39.4 u。预警会把引力、朝向和反应时间计入判断，接近目标时请留出余量。转向不会立刻改变航迹，滑行中可以重新对准。按 **N** 查看全部星标。

从静夜流浪星的极光下起飞，或者贴着织环星的环隙穿行。低速掠过沧蓝星海面会扬起水花，横向滑行时按空格即可升空。遇到撞击、黑洞捕获或深层超压，系统会先验证附近航迹再恢复。松手后重新操作即可继续。按 **Esc** 可查看并返回经验证的安全点，按 **R** 仍可返回起点。

## 着陆后开探测车

按 **O** 选择沧蓝或静夜，准备降落，按住 **G** 到停稳。按 **E** 下放探测车，冰原用六轮行驶，海上自动展开浮筒。**W/S** 前进和倒车，**A/D** 转向，**Shift** 加速，**X** 制动。拖动画面环视。按住 **F** 两秒采样，**L** 打开地貌图与样本日志。**Y** 自动返航并对正坡道倒车入舱，**E** 快速回舱。下放中按 **E** 可原路收回，回舱动画中按 **E** 可跳过，收车后按空格再次升空。触屏可用摇杆和对应按钮。

[环星行驶、采集与返航说明](docs/15-surface-survey.md)

## 第一次绕着行星飞

按 **O** 打开「机动」，保留沧蓝星和默认高度，点「准备入轨」。按住 **G** 或屏幕上的「点火」。当仪表显示「稳定环绕」，松手，看看引力如何让小火箭继续沿弧线飞行。点「调整」可选择「准备降落」，再按住点火直到接地。想提前离开，按 **J** 结束机动，随时自由飞行。

默认的**引导驾驶**帮你计算推力方向，点火时机由你决定。点速度表上方的模式按钮，可换成自动执行所选机动的**智能驾驶**，或只读轨道数据、自行掌舵的**手动驾驶**。沧蓝星和静夜流浪星能着陆和再起飞，织环星可以环绕。

## 操作速览

| 操作 | 控制 |
|---|---|
| 转向、临时环视、变焦、回正 | 左键点击或拖动、右键拖动、滚轮、C |
| 推进、轻减速、巡航、急停 | W、S、按住 Shift、X |
| 左右平移、上升与下降、手动逆推 | A/D、空格/Ctrl、Z |
| 偏航、俯仰、滚转、切换座舱 | ←/→、↑/↓、Q/E、V |
| 机动面板、引导点火、结束机动 | O、按住 G、J |
| 星图、对准标记、全部星标、8 秒滑行预测 | M、B、N、T |
| 扫描、日志、隐藏仪表、摄影 | 按住 F 约 0.8 秒、L、H、P |
| 返回初始航迹、暂停与设置 | R、Esc |

白色准星指向船头，青色圆圈标出实际速度方向。转向后再推进，航迹才会跟着弯。手机轻点转向，单指拖动环视，双指捏合变焦，也可以同时用左侧摇杆和右侧推力按钮。双击星空回正或恢复隐藏的仪表。暂停面板可切换驾驶方式、镜头动态、画质和座舱音效。

[星域与环境](docs/11-v040-world.md) · [接触和恢复](docs/12-v040-recovery.md) · [验收矩阵](docs/13-v040-acceptance.md) · [B1 实测与已知限制](docs/14-v040-results.md) · [驾驶与探索](docs/01-game.md) · [架构](docs/02-plan.md) · [光学原理](docs/06-optics.md) · [驾驶重构与实测画面](docs/09-flight-report.md) · [v0.2.0 回顾](docs/07-release.md)

## 开发与验证

需要 Node.js 20 或更新版本和 npm。安装锁定依赖后运行本机预览。

```sh
npm ci
npm run dev
```

打开 [本地星域](http://127.0.0.1:4173/)。修改源码后重新构建或重启服务。`npm run build` 同时生成支持子路径托管的 `dist/` 和单文件 `offline/ASTRA.html`。

```sh
npx playwright install chromium
npm run verify
```

`npm test` 运行源码、快照、物理与单元测试。`npm run check` 运行构建与原始浏览器回归。完整的 `npm run verify` 还会测试视角、多点触控、机动与着陆、无序探索、异常恢复、光学、天体与长时间飞行，证据保存在 `reports/browser/`。真实显卡长测单独执行 `npm run test:soak`，独占 CPU 时可运行 `npm run test:physics-cost`。详见[验收清单](docs/13-v040-acceptance.md)与[开发指南](AGENTS.md)。

[GitHub Actions](https://github.com/yixuanqi/astra/actions/workflows/astra.yml) 并行运行十组验证，全部通过后归档静态站和离线版。推送到 `main` 时自动将 `dist/` 发布到 [GitHub Pages](https://yixuanqi.github.io/astra/)。也可以在 Actions 里选择 `main` 手动运行。其他分支和拉取请求只验证并归档。

## 范围与来源

飞行采用游戏单位和 120 Hz 牛顿引力积分。近行星处逐渐过渡到当地单一引力源，地表碰撞按球面计算。光学层独立计算单黑洞附近的光路，实体按普通透视绘制。双星使用两个固定引力中心，碎石和冰环不逐块碰撞。尺度、亮度与捕获边界经过游戏调校，无法用于科学测量。

原型来自 [引力透镜实验室](https://github.com/yixuanqi/PhotoGallery/tree/main/docs/gravity-lens)、[博客首页小火箭](https://github.com/yixuanqi/yixuanqi.github.io/blob/main/assets/rocket-warp.html) 和星际小快递。原始快照及对应提交见 [sources.lock.json](sources.lock.json)，不随游戏构建分发。Three.js 采用 MIT 许可证，构建包内保留其许可文件。
