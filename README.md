# ASTRA · 星海漫游

驾驶博客首页的小火箭，沿沧蓝星的晨昏线滑行，穿过倾斜的碎星带，回头看黑洞把身后的星光拉成弧线。

这是一款以真实物理现象为基础、以视觉奇观为特色、以自由驾驶和未知探索为核心的 3D 太空遨游游戏。当前版本提供一个连续星域。进入后就能驾驶，航向和停留时间由你决定。三处观测点从开始就可接近，所有扫描都可以跳过。

## 下载即玩

打开 [Actions](https://github.com/yixuanqi/astra/actions/workflows/astra.yml)，选择最近一次通过的运行记录，在 **Artifacts** 下载 `astra-offline`，解压后用支持 WebGL 2 的浏览器打开 **ASTRA.html**。下载流水线附件需要登录 GitHub。离线版无外部依赖，浏览器对本地文件的存储策略可能影响日志保留。

## 本地开发

需要 Node.js 20 或更新版本、npm 和支持 WebGL 2 的浏览器。

```sh
npm ci
npm run dev
```

打开 [本地星域](http://127.0.0.1:4173/)。试试短按 **W**，松手后拖动镜头回望。惯性还在，转动船头后再施加推力，航迹才会随之改变。按 **N** 可以查看天体所在方向。想留下第一次观测，初始位置按住 **F** 约 0.8 秒即可。

| 操作 | 控制 |
| --- | --- |
| 推进、逆推 | W、S |
| 左右转向、俯仰、滚转 | A/D、↑/↓、Q/E |
| 环视、回正 | 拖动、C |
| 扫描、日志 | 按住 F、L |
| 星标、隐藏或显示仪表 | N、H |
| 返回初始航迹、暂停与设置 | R、Esc |

手机可用左侧摇杆控制方向与俯仰，右侧控制推力，按住扫描区域记录发现。暂停面板可调画质、开关星标和提示音。日志按浏览器和站点保存在本机，关闭存储权限时仅在本次飞行中保留。

## 构建与自检

```sh
npm test
npx playwright install chromium
npm run check
```

- `npm test` 校验上游快照与文档，并在实际模拟器上跑数值和行为回归。
- `npm run check` 复核飞行契约、构建 `dist/`，在 Chromium 中加载真实 WebGL 场景。截图和 JSON 在 `reports/browser/`。
- `npm run build` 会同时生成单文件 `offline/ASTRA.html` 和静态站点。用 HTTP 静态服务托管 `dist/`，支持子目录，运行时无需 CDN。修改源码后请重新构建或重启开发服务。

[GitHub Actions](https://github.com/yixuanqi/astra/actions/workflows/astra.yml) 在推送、拉取请求和手动触发时执行自检，保存浏览器证据 `astra-browser`，通过后保存静态包 `astra-dist` 与离线版 `astra-offline`。工作流只读，不发布网站。

## 实现与边界

船体以 120 Hz 模拟三维姿态、惯性和牛顿引力，使用游戏单位。单黑洞的光学层用近场光线积分和远场近似绘制弯曲星空与吸积盘。行星、岩块使用普通透视，碎石提供视差，碰撞恢复只针对行星和黑洞。火箭在独立前景渲染。这里的视觉尺度、速度上限和安全边界均为游玩调校，无法用作科学测量。

[设计基线](docs/01-game.md) · [工程与迭代](docs/02-plan.md) · [验收清单](docs/03-acceptance.md) · [Agent 指南](AGENTS.md)

原型来自 [引力透镜实验室](https://github.com/yixuanqi/PhotoGallery/tree/main/docs/gravity-lens)、[博客首页小火箭](https://github.com/yixuanqi/yixuanqi.github.io/blob/main/assets/rocket-warp.html) 和星际小快递。原始快照及对应提交见 [sources.lock.json](sources.lock.json)，不随游戏构建分发。Three.js 采用 MIT 许可证，构建包内保留其许可文件。
