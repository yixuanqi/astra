# 13　ASTRA v0.4.0 验收与证据

本轮用用户给出的验收范围与 v0.3.0 的 [B01～B15](03-acceptance.md) 重建矩阵。未取得原 13 号文档，无法核对其中未公开的阈值和场景。版本范围见[实施记录](10-v040-execution.md)、[世界尺度](11-v040-world.md)与[接触和救援](12-v040-recovery.md)。

## 从起点到海面

同一台机器、浏览器、画质和起始姿态，第 12 个模拟步抓取。两版使用各自真实的游戏入口，所有图均保留原画面。复现命令为 `node tools/compare.mjs`，旧版源码由 Git 提取。

| 视口 | v0.3.0 · 7d0c891 | v0.4.0 开发版 |
|---|---|---|
| 桌面 | ![原桌面](flight-040/desktop-before.png) | ![新桌面](flight-040/desktop-after.png) |
| 竖屏模拟 | ![原竖屏](flight-040/portrait-before.png) | ![新竖屏](flight-040/portrait-after.png) |

起点仍可望见沧蓝星。原来紧靠起点的吸积盘现在距起点约 874 u。打开星图标记织环星，按 B 对准，再按 Shift 出发。途中可先松开推进，观察速度方向与船首的差别。高速进入行星组前留足制动距离。另一条路线从起点选择沧蓝星下降，按住引导点火，着水后再短暂升空并保留横速。实飞擦水时法向速度为 0.432 u/s、横速为 1.807 u/s，随后再次升空进入云层。

| 真实游戏输入回放 | |
|---|---|
| ![织环星远航](flight-040/rings.png) | ![穿过云层](flight-040/cloud-transit.png) |
| ![水花和滑行](flight-040/skimming.png) | ![静夜流浪星冰面](flight-040/ice-landing.png) |

## 验收矩阵

执行 `npm ci` 和 `npm run verify`。各组使用原有断言和新的回归用例。浏览器通过 Playwright 驱动真实 Chromium WebGL 2，输入回放以受控时钟前进。光学与材质实验单独定位相机。性能采样使用真实墙钟。下列证据路径相对于 `reports/browser/`。

| 范围 | 检查与通过条件 | 用例和原始证据 |
|---|---|---|
| 固定步进与轨道 | 30、60、120 Hz 重放一致，改变相机不会改变船位。三行星 × 三高度 × 正逆行的 18 条无动力轨道均走完整圈，检验高度、倾角与推力 | [数值](../tests/dynamics.test.mjs)、[环绕](../tests/orbit.test.mjs)、[驾驶](../tests/piloting.test.mjs) |
| 接触与安全 | 反向排序、穿透、切线、低速着陆、斜擦、硬接触、撞击、热、压力、捕获。旧探针在 0.1 秒内恢复 12 次，新版仅一次。按住旧输入不会点火，附近候选需通过 8 秒预测 | [接触](../tests/recovery.test.mjs)、[探针](v040/result.json)、[长测](../tests/endurance.test.mjs) |
| 连续探索 | 同一会话 166,932 步，含 4 次着陆再起飞、6 次事故和 480 条安全样本滚动更新。实际飞行 8 秒逐点比对预报。另在浏览器分别按碎星带→黑洞→沧蓝星、沧蓝星→黑洞→碎星带以及织环星优先飞行 | [连续飞行](../tests/expedition.mjs)、expedition/report.json |
| 星图与急停 | 检查 6 组和 9 目标、切换标记、遮挡、手动对准中途接管。对 7 个独立实体分别以 76 u/s 接近，预警后仍推进 0.9 秒再按 X，全部停稳且无救援。最小剩余净空约 9.46 u | [星图](../tests/atlas.mjs)、atlas/report.json |
| 八类天体 | 海洋阻力、云层、极光纬度、冰水滑行、潮汐、冰环间隙、深层阻力、脉冲周期和辐射推力、双源引力和流向、伴星遮蔽、尘埃信号及碎屑密度。12 个起始高度、10/30/60/120 Hz 检查瞬时压力与过环反馈 | [介质](../tests/environment.test.mjs)、[星域](../tests/world.test.mjs)、[景观](../tests/scenery.mjs) |
| B01、B10、B15 | 根路径、/astra/ 和本地嵌套子路径均可载入。静态包限定运行时文件与许可，单文件断网使用，移动视口可点火、取消、再入轨 | [构建](../tools/build.mjs)、[浏览器](../tests/browser.mjs)、report.json、piloting/report.json |
| B02、B03、B07、B08、B11 | 键盘推力、松手惯性、轻减速与急停、转向、滚转、平移、独立环视、回正、暂停和页面冻结。检查鼠标、多触点、取消、竖横屏、摄影和视口变化。失去 WebGL 上下文时停止飞行，恢复时保留记录 | [输入](../tests/controls.mjs)、controls/report.json、expedition/report.json |
| B04 | 同机位对比透镜开关、正反方向、高低画质。验证亮弧、暗核、动态流动、遮挡、走样和微小位移稳定性。另对 6000 u 的暗冰光点、极近地平线和两种滑行粒子做像素检查 | [透镜](../tests/optics.mjs)、[表面](../tests/surface.mjs)、optics、scenery、surface |
| B05、B06 | 打断扫描、重复扫描、R 返回初始、事故就近恢复、重载旧日志、损坏数据备份及禁用存储。断网飞向黑洞核验信号中断与重连，保留记录 | [日志](../tests/journal.test.mjs)、report.json、expedition/report.json |
| B12～B14 | 智能接管、引导分段点火、手动逆推、断火入轨、低轨预测、着水、冰面停留和再起飞。织环星仅能绕行。触屏长按撞击后必须重新触摸才能推进 | [驾驶回放](../tests/piloting.mjs)、piloting/report.json、atlas/report.json |
| B09 | 起点、远航、黑洞近场各采样至少 60 秒。检查每帧时长、位置持续变化、回收后堆增长不超过 8 MiB、程序/几何体/纹理数量不增加、无上下文丢失 | [性能](../tests/performance.mjs)、performance-*.json |

## 性能与证据口径

开发分支 [360036e](https://github.com/yixuanqi/astra/commit/360036e53601033b58c0e86eabfb90f79a27de0c) 的本机实测，Windows、Core Ultra 7 266V、Chrome 158.0.8127.107、Intel Arc 140V、ANGLE D3D11。后续补充了极近云层遮挡、仪表峰值与画质切换修复。每行三个数字依次为起点、远航、黑洞近场。每个场景单独启动，预热后采样。触屏模拟与桌面共用同一 GPU。

| 视口及画质 | 平均 FPS | 帧时间中位数 / P95 | 回收后 JS 堆增量，字节 | 程序 / 几何体 / 纹理 |
|---|---|---|---|---|
| 1366×768，精细 | 59.98 / 60.00 / 59.48 | 各 16.7 / 16.8 ms | 440476 / 252604 / 166808 | 16·27·2 / 17·29·2 / 17·30·2 |
| 390×844，流畅，触屏模拟 | 60.00 / 60.00 / 60.00 | 各 16.7 / 16.8 ms | 471452 / 267416 / 153800 | 14·25·2 / 15·28·2 / 17·30·2 |

复现硬件采样时先构建，再单独执行以下命令。以报告中 WebGL 返回的 renderer 判别后端。默认 verify 与 Linux Actions 使用 SwiftShader，软件光栅反映兼容性和资源趋势，帧率随 CPU 负载变化。上述 1,391.1 秒为模拟时长。计数无法代替显存字节或手机持续发热测试。仍需 Android 和 iOS 真机验证 30 FPS 目标。

```sh
node tests/performance.mjs --hardware --high
node tests/performance.mjs --hardware --mobile
```

## 回归问题与交付

- 隐藏标记在切换目标后仍保留选中状态。现在先更新选中状态再做可见性裁剪，预警与目标名称不会重叠。
- 故障注入原先每次刷新都覆盖刚恢复的存档。改为只向空存储写入一次损坏样本，再核验备份、首次新记录及重载结果。
- 织环星的近裁面可能切掉压力边界。两档画质在 0.001 u 净高的洋红与黑底对比均无背景差异。提前预热云层程序，切换画质时把尺寸修改推迟至重绘。
- [首轮流水线](https://github.com/yixuanqi/astra/actions/runs/48954058548)验证了六套浏览器作业。最终以[分支提交对应的运行](https://github.com/yixuanqi/astra/actions/workflows/astra.yml?query=branch%3Afeature%2Fv0.4.0)及其附件为准。六组证据分别归档，全部通过后生成 astra-dist、astra-offline 与 astra-source，其中包含源码及 SHA256SUMS。分支不触发 Pages 部署。
- 后续优先用原稿复核 B1 数值和补充矩阵，在真实触屏设备上连续驾驶和切后台，观察热降频与浏览器对本地文件存储的限制。极远距离可继续优化远裁面附近的大倍率变焦。
