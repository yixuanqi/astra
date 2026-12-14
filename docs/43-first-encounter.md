# 43　初次相遇 · v0.20.1 本地开发与自检

[当前接力点](40-roadmap.md) · [检查矩阵](42-agent-checks.md) · [单份进度](44-backup.md) · [试玩包及素材](45-trial.md)

## 交付范围

2026-12-14，Windows 10.0.26300，Intel Core Ultra 7 266V，Intel Arc 140V 8GB / ANGLE D3D11，Node.js 24.14.0，npm 11.9.0，Three.js 0.164.1，Playwright 1.56.1。主要回放使用 Chrome 158.0.8127.107。原始浏览器套件保留 SwiftShader，其他本机回放设置 `ASTRA_RENDERER=hardware`。独立浏览器配置文件和合成档案，未读取玩家真实进度。

- 指定目录原为空且 Windows 仅授予读取权限。使用本轮可写工作区的 `astra-v0201`，从 `main` 的 [415b386](https://github.com/yixuanqi/astra/commit/415b386504284e9d4ea26d1a2807e772b8135baa) 克隆，起始状态干净。Git 树 `da1dec3afd9bb450b01476b5cb93fdbaf52b2fab` 和上轮发行记录一致。旧副本的本地 HEAD 为 `54e7eac`，仅用于追溯历史。
- 恢复上一轮规划补丁，涉及 AGENTS、工程架构、路线、第一章和自检矩阵。用独立 Git 索引重建得到 `d9aed790917eac9f8af65375bae0dcf5800e29cd`，与上轮 `roadmap-verified.json` 一致。本次继续保留这些内容，未改变历史副本或博客、相册。未提交、推送或运行线上工作流。
- v0.20.0 初始回放见 `reports/baseline-open-local.log` 与 `reports/base-local/`。v0.20.1 未改星系、轨迹、扫描、着陆与实验判定。仍为 16 个恒星系、54 个天体、120 Hz。未实现 N1～N6 的后续叙事。

## 玩家动作与回放

| 编号 | 操作与预期 | 验证结果及证据 |
| --- | --- | --- |
| A1 | 新档从菜单接管，选一个附近目标。打开星图和科研舱再返回，扫描时仍由玩家决定方向。 | 1120×680，流畅，受控显示帧。首个主动动作是点「对准 ASTR-002」，只改朝向。W 0.5 秒、X 0.5 秒，tick 264 打开星图，进出科研舱，按住 F。tick 396 扫描碎星带，4 TP。见 `welcome/first.png`、`map.png`、`first-scan.png`。 |
| A1 对照 | 离线触屏跳过，立即转向推进，暂停重看，再跳过。老玩家继续时不出现引导。 | 390×844 → 640×320。无强制目的地、无残留推力。重载仍零扫描。复合旧档继续保留 73 TP。见 `welcome/first-portrait.png`、`replay-compact.png` 及 `opening/report.json`。 |
| A2、A3 模拟 | 摇杆加推进，旋转和模拟浏览器栏变化，双指变焦及回正。进入后台再回前台。关闭镜头动态并静音，完成扫描。 | 390×844、844×390、844×336、640×320，DPR 1，流畅。CDP 注入安全区，横屏上右下左分别为 9、35、23、44 px。旧触点失效，恢复时暂停，回到驾驶后推力为零。含全屏进入、退出、拒绝、触摸滚动科研与银河、存档按钮及返回检查。见 `mobile/report.json` 和 `controls/report.json`。 |
| S1 | 从 v0.20.0 复合旧档导出，换端口预览、取消、确认、重载，再导入相同文件。 | 逐键核对 40 个进度槽。已解但未近测保持独立，另站私有键保留。直接驾驶链接导入后回主菜单，安全点仍在。见 `welcome/report.json`、`v020-ledger.json`、`transferred.json` 及[旧档比对](44-backup.md)。 |
| S2 | 损坏、版本、种子、键名、无前置科研、伪造金额、拒绝存储、配额以及中断。 | 预览与取消不落盘。浏览器对中途写入制造配额错误，比对原始存储完全一致。重启恢复、并发排队取消和派生键失败由单测另验。见 `welcome/rejected.png`、`rollback.png`、`reports/backup/tests-final.log`。 |
| S3 | 两个标签页按住 F。另一组从剩余 21 秒开始，暂停、重载、继续、收货后再重载。 | 扫描仅一个键、4 TP。单位测试在第 2519 步尚余一步，第 2520 步入库两份。浏览器停留菜单 15 个 100 ms 显示帧，库存时钟不动，飞行累计第 2520 步到货，重载在途为零，余额仍为 73 TP。见 `welcome/report.json`。 |
| 反馈 | 键入含驾驶热键的复现说明，分别选择设备信息与探索摘要，复制、取消。 | 不误开页面或点火，默认无附带信息。桌面用隔离剪贴板替身逐字检查文本，离线触控强制不可用时验证全选供手动复制。未写系统剪贴板，未配置或调用接收服务。见 `welcome/feedback.png` 与 `feedback-offline.png`。 |
| R1、R2 | 网页 ZIP 解压后挂在 /astra/，独立离线 HTML 断网打开。从零测光、拟合、启航、扫描并重载。 | 两端均抵达 G01，标记 gx01a，扫描得 4 TP，刷新后保留 5700 K 拟合值及科研档案。另以不同端口模拟嵌入的焦点、声音、触控、滚动、存储和全屏权限。见 `trial/report.json` 和[素材清单](45-trial.md)。 |
| R3 | 仅本地交付。 | 无远端写入、无 Pages 部署、无 itch.io 平台预览或上架。 |

## 自动检查和证据

本轮原始日志和截图保存在本地 `reports/`。下表按命令列出结果。浏览器证据相对 `reports/browser/`，航线的控制序列、初态、tick、设备、发现和恢复记录见对应的 `report.json`。无远端 Actions 运行链接。

| 命令或用例 | 结果与退出码 | 主要证据和范围 |
| --- | --- | --- |
| `npm ci --no-audit --no-fund`、`npx playwright install chromium` | 成功 0 | `reports/final/reports/install.log`、`reports/chromium-install.log`。原沙箱失败留于 `reports/install.log`。三份参考页按锁定 Git blob 检查，未执行。 |
| `npm test` | 通过 0 | 飞行契约，449 项单测通过，失败、跳过、取消均为 0。含 11 组单份进度测试。 |
| `npm run check` | 通过 0 | B01～B08、B10。根路径、挂载路径、网页、单页、驾驶、暂停、开场和复航。见 `report.json`、`opening/report.json`。 |
| `npm run verify` | 通过 0 | `reports/verify-release.log`。单测、网页检查及下列全部专项。两次早期构建均在 `test:systems` 的 amber 断言处中止，退出 1，见 `reports/verify.log`、`reports/final/reports/verify.log`。 |
| `test:music`、`test:mechanical`、`test:journey`、`test:atlas` | 各通过 0 | 音乐、声音入口、离线与损坏回退、探测车、自由路线、图形上下文恢复、按键与触点释放、星图缩放。见 `music/`、`mechanical/`、`expedition/`、`controls/`、`atlas/`。 |
| `test:research`、`test:visual`、`test:piloting`、`test:roaming`、`test:recovery`、`test:persistence`、`test:rover` | 各通过 0 | 科研舱、飞行实测、潜航、测时、光学与地表、自由飞行、恢复与轨迹、着陆和探测车。科研中沿用的 N1 设备名与路线图的叙事编号无关。 |
| `test:systems`、`test:voyage`、`test:survey`、`test:gloam`、`test:outposts`、`test:galactic`、`test:deep`、`test:field`、`test:landmarks` | 各通过 0 | 航行和补给、跨星系往返、冰海、深空、测光、地质、地标和旧档。见 `deep-space/`、`field-research/`、`galactic/spiral-offline/` 等。 |
| `test:welcome`、`test:mobile`、`test:trial` | 各通过 0 | 详见上表 A、S、R。临时浏览器配置文件，无真实玩家数据。 |
| `test:performance` | 三次均通过 0 | B09，三轮分别保存原始逐帧样本和资源计数。 |
| `test:physics-cost`、`test:soak` | 各通过 0 | 单独运行，数值和证据见下。 |
| `node tools/check.mjs prep`、`git diff --check` | 通过 0 | 文档、模块语法和相对链接。使用独立索引另查新增文件与双基线补丁，未暂存到工作索引。 |

最后一次组合回放在音乐阶段切入了座舱高度修正。修正只改变 `instruments.mjs` 和相应单页，另补充了测试。为覆盖前面已运行的部分，在独立副本用修正后的全部源文件重新执行 `npm test`、`npm run check`、`npm run test:music`，三项均退出 0。见 `reports/candidate/reports/post-unit.log`、`post-check.log`、`post-test_music.log`。核对两个目录的网页文件和独立单页逐字节一致。正式发行包取自修正后的构建。

### 实时检查

- 在 Intel Arc 140V 硬件图形后端上分开运行，未同时启动其他游戏测试。Chrome 158，无头模式，DPR 1。桌面性能采样为 1366×768、流畅画质、每轮每场景 60 秒，保留完整帧时间、资源和回收后堆差，见 `reports/browser/performance-hardware-{1,2,3}.json`。第 1 轮来自 verify，另两轮见 `reports/idle-performance2.log`、`reports/idle-performance3.log`。
- 物理成本单独运行，每项预热 32 次后采集 120 次。双星预警帧 P95 为 1.4559 ms，阈值 4 ms。六次深度复查在普通和双星场景中的最大值分别为 6.4478 和 6.6382 ms，阈值 16 ms。两个布尔判定均为 true。见 `reports/browser/physics-cost.json` 和 `reports/idle-test_physics-cost.log`。
- 真实时钟长测 900.723 秒，960×540，38 轮。交替追逐沧蓝星、暮光黑洞、静夜流浪星和织环星，触发接触与救援，切换视角、仪表和画质。每轮只恢复一次，推力归零，未发生浏览器错误。前 8 轮预热，之后着色器程序、材质、几何体、纹理、音频节点、事件槽、候选槽计数分别固定为 34、53、103、2、13、1、240。回收后首尾堆差 +76,676 B，低于 8 MiB。见 `reports/idle-test_soak.log` 和 `reports/v040/415b386/hardware/soak-1797234941849/report.json`。路径中的短 SHA 是基线，测试对象包含本版未提交改动。

每个场景共三轮，后三列为三轮中位数。这里是桌面显卡数据，不用于推断手机帧率。

| 场景 | 每轮样本数 | FPS | 单帧中位耗时 | 单帧 P95 |
| --- | ---: | ---: | ---: | ---: |
| 附近星体 | 3,601 | 60.00 | 16.7 ms | 16.8 ms |
| 远空 | 3,601 | 60.00 | 16.7 ms | 16.9 ms |
| 吸积盘 | 3,601 | 60.00 | 16.7 ms | 16.8 ms |

九段采样中最大的回收后堆增长为 712,812 B。模拟触控专项用时 18.36 秒，包括 27 个画面、117 次控件位置检查和后台切换。使用真实时钟，未把这项操作测试作为性能采样。

### 本地交付校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `reports/trial/ASTRA-v0.20.1-itch.zip` | 13,743,186 | `f1a882947b376bc5e3bc9276c9c1a34608cc0a6e8754b0727aa6cfa61e952896` |
| `offline/ASTRA.html` | 16,565,786 | `c626e0ebe24b06cb9a5efeec8010f8248fe0ad7a76b7fa33287acce0070e9fe4` |
| `reports/trial/ASTRA-v0.20.1-media.zip` | 6,100,856 | `3b161eb4ebcb57868a1d6417b2ed051d49da28f7585752c45bd80f2596677d7f` |

网页 ZIP 含 134 个文件，解压后 17,244,876 字节。附独立验收图录 `reports/trial/ASTRA-v0.20.1-review.html`、源码 ZIP 和两份备选补丁。源码保留所有 355 个仓库文件的工作区字节，包括开发用固定参考文件。试玩包不含这些参考文件。基于 main 的副本使用 `ASTRA-415b386-to-v0.20.1.patch`，已有上轮五份规划的副本使用 `ASTRA-roadmap-to-v0.20.1.patch`。两者择一，先在相应干净副本中 `git apply --check`。`ASTRA-v0.20.1-validation.zip` 保存机器记录与部分前后对照，`handoff.json` 记录基线和完成树，`SHA256SUMS.txt` 用于校验交付物。图录最初采用延迟加载，断网批量解码等待屏外图片。改为直接内嵌加载，已在 1440 和 390 px 宽下分别解码 18 张，页面无水平溢出，见 `reports/gallery-fixed.log`。

## 发现、修复与复测

- 旧页面在横屏底部 23 px 安全区内越界 11 px，短屏科研分支相互覆盖。增加动态视口与安全区、滚动和选择定位。短屏缩放后扫描卡曾压住回正按钮上缘，压缩扫描卡，按 54 个天体量测后复测双指回正。查看 `reports/mobile-before/`、`reports/scan-clearance.json`。
- 首次引入屏幕方向监听时，纯输入测试没有提供 screen，两个用例失败。对可选接口做能力检查，原 13 个驾驶测试复测通过。后台回放改用原生 CDP 标签页接收可信可见性事件，保留原有恢复断言。见 `reports/initial-unit.log`、`reports/piloting-mobile.log`、`reports/mobile-first/`、`reports/mobile-second/`。
- 首版每次启动都等存档锁，在受控时钟里偶尔两帧后仍是加载页。改为仅未完成事务需等锁恢复。两个页面共用测试时钟，第二页初次扫描前也要推进显示帧。错误现场在 `reports/welcome-1/`、`reports/welcome-2/`。重测同时检查首次操作、旧档、直接驾驶导入和双页结算。
- 网页试听返回时曾在页面仍加载时触发下一步，改为等待完整导航。早期失败图保留于 `reports/browser/trial/failure-*.png`。网页 ZIP 只调整模块扩展名和目录入口，保留原 Pages 构建路径。
- 导航标签在 640×360 焰红星扫描时盖住左摇杆。保留原有驾驶模式避让断言，补上六个操纵区检查。短横屏将两行标签放到操纵区内侧，方向箭头仍指向目标。修复前见 `reports/systems-first/amber/failure.png`，修复后见 `reports/browser/systems/amber/primary.png`。
- 在带安全区的 640×320 窗口中锁定碎星带，按 V 切座舱，按住上键。第 3 个 100 ms 显示帧（tick 564）标签下缘为 220.09 px，扫描键上沿 206.81 px。按座舱 20% 下边距另算高度上限，复测标签下缘约 194 px。新增 `test:systems` 六帧逐次检查。见 `reports/browser/clearance/cockpit/overlap.png`、`reports/clearance.log` 和 `reports/browser/systems/cockpit/lower-edge.png`。
- 初次安装依赖、Playwright 缓存和回环服务受本机沙箱限制。按锁文件重新执行 `npm ci --no-audit --no-fund`、`npx playwright install chromium` 以及回环回放，均在允许的本地环境完成。未放宽原有数值或画面标准。

## 遗留与下一步

未接入可用的 Android Chrome 或 iPhone Safari 真机。安全区和地址栏由 Chromium 模拟，不能推断真机帧率、发热或系统下载行为。未招募真实首次玩家，无法给出理解耗时、迷路地点或实际评价。浏览器回放证明操作可以走通。不同浏览器对本地 HTML、嵌入存储、剪贴板和全屏权限的行为仍需在目标平台验证。无 Web Locks 时不保证多窗口同时导入互斥，导入前请关闭旧版页面。

初次试玩准备保留在本地。外部预览前核对署名和发行权，邀请新玩家自由选择目的地，记录第一次主动观察、回访和卡点。下一开发目标为 v0.21.0「未知之谜」，先以缺证、逆序和旧档补 N1、N2，再复用现有证据显示冰海回声的可复查来源。不提前增加星系或揭露远期答案。
