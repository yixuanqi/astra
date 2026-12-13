# ASTRA 原创配乐工程

在仓库根目录运行以下命令。普通游戏构建直接使用仓库内的压缩音乐，无需重新合成。

```sh
node tools/score/render.mjs
node tools/score/compare.mjs
node tools/score/encode.mjs
node tools/score/prologue.mjs
```

前三个命令都可以追加一个或多个天体 ID，例如 `node tools/score/render.mjs blue`。前两个命令仅依赖 Node.js。压缩步骤使用项目开发依赖，首次使用请先运行 `npm ci`。

| ID | 曲目 | 可独立调节的旋律声部 |
| --- | --- | --- |
| blue | 沧蓝初见 | 毛毡钢琴、应答弦乐与合唱 |
| hole | 时间尽头 | 毛毡钢琴、玻璃琴、延展的弦乐和合唱 |
| drift | 永夜微光 | 毛毡钢琴、玻璃琴、无词独唱 |
| rings | 众神之环 | 毛毡钢琴、圆号、竖琴和主旋律弦乐、合唱 |

## 片头《初航》

最后一个命令独立合成序曲。它复用同一套乐器和混响，按一条 11.6 秒的立体声音轨混音，用 160 kbps 编码写入 `music/prologue.mp3`。前半段由玻璃琴的上行五度和合唱引出，最后收在 E 和 B。每轮片头与随后停留的主菜单只播放一次序曲。主动重播时复用已解码的音轨，旧乐句用 0.36 秒淡出，新乐句从头淡入。调整乐谱后可单独运行 `node tools/score/prologue.mjs`。

## 轨道与母带

合成器将每首曲目的整段伴奏和旋律分别写入 `reports/score/{id}-bed.wav` 与 `reports/score/{id}-lead.wav`，均为 82 秒、32 kHz、立体声、16 位 PCM。合成过程中每个声部使用同一组声场反射参数。旋律轨使用与原混音相同的瞬时增益和动态处理，伴奏轨是原始母带量化后减去旋律轨所得的整数差。播放时两个声部应从同一采样点开始，等增益 1.0 相加即可还原原版。请勿分别进行归一化。

`compare.mjs` 对两轨相加后的 WAV 做 SHA-256 验证。若本地保留 `reports/sound-lab/` 的原始试听文件，还会逐样本计算最大误差与均方根误差，记录在 `reports/score/verification.json`。无损复核针对压缩前的 WAV。MP3 存在编码误差和延迟。原始指纹基于 Node.js 24.14.0 Windows x64，跨引擎数学函数舍入差异也可能改变最后一位，发生差异需核对原始文件。

## 调整

同名曲目脚本保存音符、和声、音量曲线及特殊配器。`voices.mjs` 负责通用合成音色，`hall.mjs` 负责混响，`suite.mjs` 负责声部分配和动态处理，`output.mjs` 负责 PCM 导出。每首曲目在独立进程渲染，以隔离随机序列和音轨缓冲。

分段位置由 `src/music-score.mjs` 指定，`encode.mjs` 将两轨的重叠片段写入 `music/`。只调整播放时机可以直接复用当前压缩片段。修改分段边界后应重新编码相应歌曲。
