# 在 ASTRA 里开发

这里是一款可以随时掉头、停留、绕行的三维太空漫游游戏。每次改动先检查玩家能否不读说明就接管小火箭，能否跳过任何观测点继续飞行。不能用分数、倒计时、清单、解锁条件或指定顺序推动玩家前进。

## 阅读和修改顺序

接续 v0.20.0 及之后的开发时，先看[路线与当前接力点](docs/40-roadmap.md)，再按任务阅读[第一章与宇宙设定（含剧透）](docs/41-first-drop.md)和[自检矩阵](docs/42-agent-checks.md)。规划或开发星球扩展、科研点平衡与 Steam 候选版时，另读[迭代方案](docs/52-expansion-plan.md)、[工坊接入步骤](docs/53-workshop.md#复用一套地貌)及[扩展迭代验收](docs/42-agent-checks.md#扩展迭代验收)。核对实际代码、版本和已有改动。规划中的剧情与用例不能当作已上线功能或已通过的测试。完成后记录证据、未测项和下一步，回填路线文档的当前接力点。

1. 从 [设计基线](docs/01-game.md)、[模块与迭代](docs/02-plan.md)、[v0.4.0 实施](docs/10-v040-execution.md)、[当前验收](docs/13-v040-acceptance.md)、[验收](docs/03-acceptance.md) 了解边界。参考页是用户已有项目的固定版本，来源见 [快照清单](sources.lock.json)。保留原始字节，不运行参考页里的脚本，不把参考页打进游戏。
2. 飞行动力学和发现判定在 `src/flight.mjs`，机动计算与引力场在 `src/orbit.mjs`，以 120 Hz 的固定步长运行，不依赖浏览器或渲染。接触与预报安全性在 `recovery.mjs`，当地介质在 `environment.mjs`，近场粒子与远光在 `encounters.mjs`。机头朝局部 −Z，抬头朝 +Y。转向不直接改变速度。镜头、光线积分、火箭动画都从同一个模拟状态读取数据。
3. 星域、火箭、光学分别在 `world.mjs`、`rocket.mjs`、`sky.mjs`。输入、存档、机位和帧调度分别在 `input.mjs`、`journal.mjs`、`camera.mjs` 和 `main.mjs`。`navigation.mjs` 负责机动面板与驾驶权限，`surface.mjs` 负责近地渲染。`catalog.mjs` 与 `tuning.mjs` 维护天体和飞行配置。如新增运行文件，同步检查构建白名单、子路径和测试。视觉优化不得改变轨迹或扫描结果。
4. 用 `npm ci` 安装锁定依赖，`npm test` 跑飞行回归，`npx playwright install chromium` 后执行 `npm run check`。发布前再运行 `npm run test:journey`、`npm run test:atlas`、`npm run test:visual`、`npm run test:piloting`、`npm run test:roaming`、`npm run test:recovery`、`npm run test:persistence`、`npm run test:rover`、`npm run test:performance`，或直接执行 `npm run verify`。另在闲置设备执行 `npm run test:physics-cost` 和 `npm run test:soak`。保留失败输出和浏览器截图。不要删减断言来掩盖失败。
5. 参照 [报告模板](docs/04-report-template.md) 注明测试环境和未测项。触控模拟无法证明真机帧率。提交仅涉及当前独立工程，不修改原博客和相册仓库。
