# ASTRA · 星海漫游　v0.2.0

**[在线游玩 ASTRA · 星海漫游](https://yixuanqi.github.io/astra/)**　使用支持 WebGL 2 的浏览器打开，无需安装或登录。

驾驶博客首页的小火箭，在星海中自由飞行。短按 **W** 穿过碎星带，松手后拖动镜头回望。星光沿黑洞边缘弯成两道弧。远处那颗带环的行星也能飞到，途中随时可以转向、停留、折返。九个观测对象共享同一片连续空间，扫描全部可跳过。

![从沧蓝星与暮光黑洞之间出发](docs/flight-020/desktop-after.png)

## 下载即玩

打开 [Actions](https://github.com/yixuanqi/astra/actions/workflows/astra.yml)，选择已通过的运行，在 **Artifacts** 下载 **astra-offline**，解压后用支持 WebGL 2 的浏览器打开 **ASTRA.html**。下载流水线附件需要登录 GitHub。游戏无需联网或安装。日志沿用旧存档键，浏览器对本地文件的策略会影响跨次保存。

## 操作速览

| 操作 | 控制 |
|---|---|
| 推进、逆推、巡航、全向制动 | W、S、按住 Shift、按住空格 |
| 左右转向、俯仰、滚转 | A/D、↑/↓、Q/E |
| 追尾与舱内切换、环视、变焦、回正 | V、拖动、滚轮、C |
| 星图、星标、8 秒滑行预测 | M、N、T |
| 扫描、日志、隐藏仪表、摄影 | 按住 F 约 0.8 秒、L、H、P |
| 返回初始航迹、暂停与设置 | R、Esc |

松开推力会保留惯性。转向只改变船头，逆推沿船尾施力，全向制动能消除侧滑。手机可用左侧摇杆和右侧推力按钮同时驾驶，双指捏合变焦。隐藏仪表后双击星空恢复。暂停面板可关闭驾驶辅助、镜头动态和自适应分辨率，切换精细或流畅画质，开启默认静音的座舱音效。

[驾驶与探索](docs/01-game.md) · [架构](docs/02-plan.md) · [光学原理](docs/06-optics.md) · [前后截图与性能报告](docs/07-release.md)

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

`npm test` 运行源码、快照、物理与单元测试。`npm run check` 运行构建与原始浏览器回归。完整的 `npm run verify` 还会测试视角、多点触控、无序探索、异常恢复、光学、天体与长时间飞行，证据保存在 `reports/browser/`。详见[验收清单](docs/03-acceptance.md)与[开发指南](AGENTS.md)。

[GitHub Actions](https://github.com/yixuanqi/astra/actions/workflows/astra.yml) 并行运行四组验证，全部通过后归档静态站和离线版。推送到 `main` 时自动将 `dist/` 发布到 [GitHub Pages](https://yixuanqi.github.io/astra/)。也可以在 Actions 里选择 `main` 手动运行。其他分支和拉取请求只验证并归档。

## 范围与来源

飞行采用游戏单位和 120 Hz 牛顿引力积分。光学层独立计算单黑洞附近的光路，实体按普通透视绘制。双星使用两个固定引力中心，碎石和冰环不逐块碰撞。尺度、亮度与捕获边界经过游戏调校，无法用于科学测量。

原型来自 [引力透镜实验室](https://github.com/yixuanqi/PhotoGallery/tree/main/docs/gravity-lens)、[博客首页小火箭](https://github.com/yixuanqi/yixuanqi.github.io/blob/main/assets/rocket-warp.html) 和星际小快递。原始快照及对应提交见 [sources.lock.json](sources.lock.json)，不随游戏构建分发。Three.js 采用 MIT 许可证，构建包内保留其许可文件。
