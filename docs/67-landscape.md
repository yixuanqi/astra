# 67　横屏启航 · v0.30.2

[当前接力点](40-roadmap.md) · [驾驶手册](01-game.md) · [自检矩阵](42-agent-checks.md) · [单份备份](44-backup.md) · [手机续航实测](65-mobile-power.md)

## 第一次在手机上玩

**只想查资料**　竖握手机，在标题页点「观测日志」。可以直接打开已有记录，查看「生命之源」的两孔对齐结果。查阅不启动飞行，也不自动请求全屏。

**准备起飞**　横握手机。若标题页有「启航时尝试全屏」，可点文字或开关选择是否启用。默认开启时，点「开始探索」「从起点出发」或「继续航行」会尝试全屏和横屏。左手控制摇杆，右手推进。关掉开关仍可正常游玩。

**飞行中换方向**　点齿轮 →「全屏」尝试全屏驾驶，或到「屏幕与安装」检查方向、手动锁定或选择「自由旋转」。全屏与方向可分开控制。打开日志、科研舱或星图时会解除游戏申请的方向锁。查完仍可竖屏，想重新锁定可回到「屏幕与安装」。主动转屏会松开旧触点并暂停驾驶，等握稳后点继续。

下图为桌面 Chrome 触控模拟。用 v0.30.1 的旧档在 320×568 查阅日志，从安全点继续后在 844×390 回到静夜流浪星。系统给出的方向锁结果为模拟值。

| 竖屏主菜单 | 竖屏观测日志 |
| --- | --- |
| ![旧档可继续、从起点出发或看日志](flight-0302/legacy-title.png) | ![两孔对比和历次调查仍可打开](flight-0302/legacy-log.png) |

![从安全点回到冰面，转成横屏时保留驾驶视野](flight-0302/auto-wide.png)

![在设置中单独解除方向锁或安装应用](flight-0302/locked.png)

![驾驶中手动转屏后等待玩家继续](flight-0302/rotation.png)

[WebKit 的竖屏帮助](flight-0302/webkit-help.png) · [WebKit 的横屏实飞](flight-0302/webkit-flight.png)（Windows 下的手机视口模拟）

## 放到主屏幕

先用「飞行设置 → 存档备份」导出文件。浏览器和主屏幕入口可能各自保存进度。**第一次从图标打开后先看日志**，缺档时再预览并恢复备份。网页启动仍需联网。无网时使用单独构建的 `offline/ASTRA.html`。

- **Android 等支持安装的浏览器**　用系统浏览器单独打开 HTTPS 游戏页面，选「飞行设置 → 屏幕与安装 → 安装到主屏幕」。出现系统提示后再确认。未出现时查看浏览器菜单的安装或添加选项。内嵌页和本地文件可继续玩。
- **iPhone / iPad**　用 Safari 打开游戏，点分享 → 添加到主屏幕。有「作为网页 App 打开」时开启后再添加。转不过来时打开控制中心，关闭竖排方向锁定后横握手机。详见 Apple 的[主屏幕操作](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/ios)和[旋转检查](https://support.apple.com/zh-cn/118226)。
- **从应用图标启动**　用独立窗口运行。能请求方向锁时，标题开关改为「启航时锁定横屏」。无法锁向时按设备方向使用。系统拒绝授权、关闭提示或切到后台都不扣除进度。

## 实现与验收边界

1. [主菜单](../src/opening.mjs)在玩家选择航行时同步交给[屏幕控制器](../src/display.mjs)。全屏请求使用文档根节点，成功后才尝试方向锁。独立窗口可以直接请求方向锁。监听标准及 WebKit 事件，合并重复点击，每阶段等候上限 5 秒。退出、隐藏、选择自由旋转或进入资料页后，不让迟到的锁定结果把玩家转回横屏。系统是否授权由浏览器决定，见 [Fullscreen API](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen) 与 [ScreenOrientation.lock](https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/lock)。
2. [方向与交互](../src/landscape.mjs)使用粗指针和顶层窗口判断自动启航资格。选择写在本机 `astra-device-landscape-v1`，存储受限时只对本页有效。初次竖屏起飞，系统可能在第一帧后才横过来。只在启航后 5 秒内、未收到新的触摸或按键、方向请求尚在进行或已获准时允许这次转向继续飞行。后续转回竖屏要暂停。地址栏改变高度时释放旧输入，同方向不弹暂停。旧式旋转通知可能早于视口更新，布局单独读取可用宽高。
3. [安全区布局](../src/landscape.css)沿用 `viewport-fit=cover` 和四边安全区变量。标题、音量入口、底部操作及弹窗避开刘海和手势区。短横屏双列，窄竖屏单列，关闭按钮随内容滚动时保持可见。弱动态停用引导图标的转动。物理步长、续航模式、科技点和天体目录均沿用上版。
4. [安装逻辑](../src/install.mjs)只在明确点击后调用可用的[安装提示](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event)或 [navigator.install](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/install)。用户接受提示后仍等安装完成事件或独立启动信号。取消、拒绝、受限容器、文件页和缺少接口各有提示。[应用清单](../manifest.webmanifest)的 `scope` 和 `start_url` 取相对路径 `./`，显示模式为 `standalone`，方向为 `any`，保留竖屏阅读。提供 180、192、512 及 512 可遮罩图标。[安装条件](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)按浏览器核对。
5. 安装信息随网页构建。离线单页和试玩包移除安装元数据及外部图标引用。未注册 Service Worker，也未承诺网页离线冷启动。没有新增联网同步、玩家追踪或温度采集。存档格式仍为 schema 1，方向和安装状态不随档迁移。

## 真机验收步骤

在 Android Chrome、iPhone Safari 各用一部真机。用同一版本的 HTTPS 顶层地址，浏览器与主屏幕入口分别记录，先备份。体验前保存版本、设备型号、系统、浏览器、视口、DPR、画质与续航档。再按[续航方案](65-mobile-power.md)独立完成三轮耗电、温升和稳定性对照。

| 路线 | 操作与通过条件 |
| --- | --- |
| 首次启动 | 系统允许旋转与锁定竖排各试一次。从竖屏打开日志，关闭后横握。开关开、关各启动一次，拒绝后仍能直接驾驶，重开可记住选择。 |
| 可用区域 | 两侧横握各一次，检查刘海、圆角、状态栏、地址栏伸缩、底部手势。双指摇杆加推进中旋转，确认推进归零、摇杆回中，继续后重新按才有效。试降落、探测车、扫描与星图。 |
| 读档切换 | 继续有安全点的旧档，进入全屏、解锁、重锁、竖屏读日志与科研，再返回飞行。试系统返回、锁屏、接来电或切后台，检查声音和旧触点。不得强制退出档案或自动持续推进。 |
| 安装与更新 | 安装前取消一次，再通过浏览器或 Safari 分享添加。检查图标、应用名、启动路径和实际窗口模式。核对浏览器与独立入口里安全点、日志、设备和 TP，缺档时验证导入。下次更新单独检查启动版本。 |

记录实际触发了哪些系统弹窗，附关键帧、拒绝后的操作、能否恢复及复现频率。系统不提供接口时验收提示和自由驾驶，不能填成系统锁向成功。

## 本轮验收记录

基于 [main 244fe5f](https://github.com/yixuanqi/astra/commit/244fe5fa15b8e10a962e6e624c64169d184af70d) 的 v0.30.1，开始时工作区干净。以下为 v0.30.2 推送前的本地验收记录。

Windows 11，Core Ultra 7 266V、Intel Arc 140V、ANGLE D3D11。Chrome 158.0.8127.107，Node 24.14.0、npm 11.9.0。沿用已经安装且与锁文件一致的 Three.js 0.164.1、Playwright 1.56.1 和本机 Chrome。未重新执行 `npm ci`，另用项目锁定的 Playwright 将 WebKit 26.0 安装到忽略的 `reports/pw-engines/`。复测可使用 `npx playwright install webkit`，若设置 `PLAYWRIGHT_BROWSERS_PATH` 则安装和运行时保持一致。回放使用独立浏览器配置、回环地址和断网单页。

| 用例 | 执行和结果 | 证据 |
| --- | --- | --- |
| 通用回归 | `npm test` 运行 96 个文件，795 项通过，0 失败、0 跳过。`npm run check` 通过预检、飞行契约、双构建、WebGL 浏览器、开场与离线触控。退出码均为 0。 | `reports/v302-test.log`、`reports/v302-check.log` |
| A1～A2、S1～S3、M0 | `welcome`、`journey`、`piloting`、`mobile`、`power` 通过。新手跟随、跳过、重看、安全点、拒绝存储、补给、双指转屏、缩放、工具栏、后台恢复、驾驶与续航档。触控检查 29 帧，含 390×844、844×390、640×320，DPR 1。 | `reports/browser/mobile/report.json`、`reports/browser/welcome/`、`reports/browser/power/report.json` |
| A4～A5 | `npm run test:landscape` 退出码 0。实际点「开始探索」后确认 Chrome 进入文档全屏，退出后可接管。另用受控时钟和系统返回值覆盖 18 张关键帧，包括上下 47 / 34 px、左右 35 / 44 px 及换边安全区、320×568 旧档、关闭开关重载、延迟转屏、接管后旋转、拒绝、锁向失败、iOS 提示和独立模式。 | `reports/browser/landscape/report.json` |
| A4～A6 第二内核 | `npm run test:landscape-webkit` 退出码 0。Windows WebKit 26.0，iPhone 13 视口，DPR 3。竖屏查看日志与安装指引，横屏真实启动后再回竖屏查阅、继续驾驶。未注入显示、安装或音频接口。WebGL 实际帧缓冲 1282×592，64×32 采样中 1,889 个点超过亮度阈值，错误码 0，未丢失上下文。 | `reports/browser/landscape-webkit/report.json` |
| A6 | `npm run test:install` 退出码 0。真实读取 `/PhotoGallery/astra/manifest.webmanifest` 并解码图标，Chrome 解析无错误。模拟系统接口回放 11 帧，检查取消、拒绝、接受、完成、独立启动、Safari、嵌入及离线。安装操作前后模拟步和本地档案一致。 | `reports/browser/install/report.json` |
| A6 安装资格 | 普通 Playwright 隔离窗口返回 `in-incognito`。另跑 `npm run test:install-profile`，全新临时配置中 Chrome 安装资格没有错误，浏览器发出可信的 `beforeinstallprompt`，游戏成功延后弹窗。退出码 0，未调用真实安装。 | `reports/browser/install/profile.json` |
| S1～S3 | `test:workshop-backup` 26 份跨版本导出均通过。v0.30.1 结案档有两处安全点，收入 319、支出 200、余额 119 TP，反复导入后 96 个记录键一致。单测还分别伪造续航偏好、横屏开关，均拒绝写入。 | `reports/browser/workshop-backup/summary.json` |
| R1～R2 | `npm run test:trial` 退出码 0。网页 191 个文件。试玩 ZIP 根目录入口及 186 个文件，解包版和离线单页各完成一次 G01。跨域试验覆盖允许与禁止全屏、声音、焦点、安装说明、反馈与刷新。 | `reports/browser/trial/report.json`、`reports/trial/manifest.json` |

### 构建对照

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `offline/ASTRA.html` | 17,219,154 | `b460bc93127a99697de8830d45a203e6232fc757b325e4069d232000efd2e28c` |
| `reports/trial/ASTRA-v0.30.2-itch.zip` | 13,949,453 | `900e4ae29dcab78a64691d758344503b414068b196a28a952f23bb913f6f45d7` |

本地保留 v0.30.1 原始单页 `reports/v0301-before/ASTRA.html`，SHA-256 为 `c570ecec59be008bc383a80e5e04c3a9060cebbe5fe9999569b5626b88b03981`。该版本把 v0.30.0 结案档经正式入口恢复后再导出为[测试档](../tests/fixtures/v0301-solved.json)。对照 96 个记录键、11 件设备和 119 TP。

### 遇到的问题与复测

- 最初把全屏事件挂在输入模块，两个独立驾驶单测因模拟文档不具备完整接口而失败。事件改由屏幕模块管理，保留原驾驶断言，13 项驾驶单测与完整单测均通过。
- 新用例最初在文档根节点建立前替换接口，改为在初始化脚本处理元素原型。锁向被拒时没有取得锁，新用例改查页面仍然全屏、没有解锁按钮、可以重试，手动横握后旧提示消失。
- 系统稍晚自动横屏可能在刚启航时弹出暂停菜单。增加未接管时的首次转向判断。旧档恢复原先还会覆盖拒绝全屏提示，改到恢复成功后显示。重放旧档进入冰面、转屏及接管动作，确认已经操作摇杆后转屏仍会暂停。
- 跨域试玩的关闭按钮带自动聚焦属性，Chrome 记录阻止自动聚焦。移除该属性，保留原来对错误日志的完整断言，另在两类嵌入都实际打开和关闭安装提示，再打开反馈。
- 离线星图旧档从横屏转成竖屏后，原回放直接点齿轮，目标已被暂停面板覆盖。保留命中、安全区和航行状态断言，先确认推进归零、模拟步停住，再继续并按原步骤操作。完整 `test:atlas` 复测退出码 0。
- Windows WebKit 测试内核未提供 Web Audio，最初每次驾驶都会看到「重试开声」。现在缺少音频接口时显示「声音不可用」并安静进入驾驶，不写入玩家的静音选择。支持音频但暂时未获播放许可时保留重试操作。WebKit 实飞和 Chrome 缺接口回放均已复测。

### 整体回归与性能

2026-12-16 至 12-17 在本机按 `package.json` 的 `verify` 清单分批运行 46 个命令，最后各项退出码均为 0。保留最初失败的输出及修复后的日志。另跑 WebKit、临时 Chrome 安装资格、物理与导航开销、手机视口性能、原长测和三条持续运行路线，共核对 55 份最新日志。本地摘要在 `reports/v302-acceptance.json`，原始日志在 `reports/v302-*.log`，回放与旧档证据在 `reports/browser/`。仓库保存上方代表画面。云端验证单独查看 [GitHub Actions 的 main 分支记录](https://github.com/yixuanqi/astra/actions/workflows/astra.yml?query=branch%3Amain)。

- 星系与探索回归包括星图迷雾、自由航行、降落与救援、前哨、断网调查、探测车操作、旧版证据、两孔复查和跨页验证。没有变更模拟、天体、地标、科技价格或收益。星球工坊、科研舱、地表与章节专项按既有门槛运行。
- 章节回放与 26 份旧档使用本版第一次通过跨域验收的构建。后续为缺失 Web Audio 的浏览器增加静音处理，未改变存档或调查逻辑。再次构建后复跑完整单测、`check`、触控、横屏、安装、声音、机械、引导、驾驶、续航、试玩包与下列性能检查。最终摘要核对网页源码、离线单页和 ZIP 校验值。
- `test:physics-cost` 中预警 P95 为 1.7875 ms，两组救援最大值分别为 8.4662、8.0772 ms，两项达标标志均为真。`test:navigation-cost` 验证测量与不变量，无单独耗时门槛。见 `reports/browser/physics-cost.json` 与 `navigation-cost.json`。
- `test:performance` 和追加的 `--mobile` 在同一台电脑上串行运行。近景、远景和近盘各采 60 秒，流畅画质，DPR 1。桌面 1366×768 三处约 60 FPS，P95 均 16.8 ms。390×844 触控模拟分别为 30.00、29.99、29.99 FPS，P95 均 33.5 ms。各场景强制回收后的堆增量低于 8 MiB，见 `reports/browser/performance-hardware*.json`。此处每场景一轮，未做发行候选的同机重复三轮取中位数。
- 原 `test:soak` 真实运行 916.597 秒，共 39 轮。末轮堆相较第 9 轮增加 246,240 字节。证据在 `reports/v040/244fe5f/hardware/soak-1797436669608/report.json`。

下方使用 `npm run test:sustained --` 加表内参数，844×390、DPR 2、均衡档、实际缓冲 1282×592。浏览器真实时钟，自然垃圾回收，未使用位置注入。短路线仅验证输入和报告。数据来自桌面显卡，不能据此推断手机的温度或电池表现。

| 参数和路线 | 有效飞行 | 平均 FPS / 全程 P95 | 长帧与对照 | 原始目录（相对 `reports/browser/`） |
| --- | ---: | --- | --- | --- |
| `smoke` 输入与导出 | 54.5 秒 | 29.954 / 33.5 ms | 开场 116.7 ms 一次 | `sustained-1797437592577` |
| `30` M2 近盘往返，25 轮 | 30 分 45.5 秒 | 29.999 / 33.5 ms | 最长 100 ms，超过 100 ms 共 0 次。首尾稳定段 29.997 / 30.000 FPS | `sustained-1797437654091` |
| `60` M1 六段探索，67 轮 | 62 分 35.7 秒 | 29.998 / 33.5 ms | 开场 147 ms 一次。首尾稳定段 29.997 / 30.000 FPS，中途与最终报告均已导出 | `sustained-1797439506199` |

两条长路线均通过原有门槛。稳定段内超过 100 ms 的卡顿为零，P95 均在 40 ms 以内。稳定段首尾无帧率衰减。两次首帧绘制分别用了 4,469.5、4,429.9 ms。全程超过 40 ms 的间隔分别为 127 / 55,364 和 780 / 112,665，仍有约 5 秒的局部统计窗口 P95 达 50 ms。观察报告需同时看 `report.json` 的分段和 `final.json` 的长帧。

### 遗留与下一步

1. **真机未测。** A3、A6 的系统级安装和 M3 等待 Android Chrome 与 iPhone Safari。没有实测全屏与锁向授权、刘海握持、浏览器和独立入口的数据隔离、系统返回和中断恢复、桌面图标冷启动与更新、手机温升、续航或主观手感。下一版优先在同机同路线复查，再决定是否调整默认档位。
2. **首次加载和复访。** M1 首尾各 36 个采样窗中，JS 堆低位从约 37.93 MB 到 44.46 MB，程序从 19 到 37，几何体从 32 到 82，纹理保持 2。末段声音节点为 13～19，首段尚未开声。新增缓存和首次开声会影响对照。单轮无法确认泄漏。建议在同一页面、相同声音状态连续复跑，判断第二轮低位是否继续上升，同时排查开场 147 ms 长帧。
3. **第二内核。** Windows WebKit 26.0 在原地表着色器 `orbit` 的两个变体上各给出一次编译器警告 `X4000`，提示 `f_orbit` 可能未初始化。检查了各分支返回值，未发现缺失路径，未更动地貌渲染。该回放画面可见、无 WebGL 错误，仍应在真机复查地表画面与音频。Windows 端缺 Web Audio 不能代表 iPhone 的实现情况。
4. **上线与外测。** 本次推送到 GitHub `main` 后，自动验证通过才会更新 [Pages 手机测试入口](https://yixuanqi.github.io/astra/)。用系统浏览器打开，确认「飞行设置」显示 v0.30.2「横屏启航」，再按上面的真机路线测试。尚未进行独立首玩盲测或在 itch.io、Steam 预览和发布。
