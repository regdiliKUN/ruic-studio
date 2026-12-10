**简体中文** | [English](README.en.md) | [日本語](README.ja.md)

# 灵偶工坊 · RuiC Studio

> 基于 GitHub 开源项目 [HRuiCcc/RuiC-2D](https://github.com/HRuiCcc/RuiC-2D)（MIT）重构的 **虚拟 Live2D 形象制作流软件**。
> 六步，把一张图变成会眨眼、会说话、能导出的 2D 虚拟形象。零依赖、纯本地、无账号、无云端上传。

---

## 一分钟上手

**方式 A（推荐）**

```bash
cd ruic-studio
node server.mjs
# 打开 http://127.0.0.1:8797
```

只需要 Node.js 20+，**没有 `npm install`，没有 Python / FFmpeg 依赖**。服务只绑定 `127.0.0.1`。
启动时会自动执行 `build.mjs`，把 `js/engine.js` 内嵌进 `js/engine-source.js`，保证导出包与编辑器引擎一致。

**方式 B**：直接双击 `index.html`（`file://` 也能跑；麦克风与纯净播放器在 `file://` 下可能受浏览器权限限制，建议用方式 A）。

打开后默认加载内置示例角色「星野小偶」，按顶部 **① 素材导入 → ⑥ 导出打包** 走一遍即可。

---

## 六步能做些什么

| 步骤 | 你会看到 | 关键操作 |
| --- | --- | --- |
| **① 素材导入** | 拖放区、素材信息、五官修正 | 拖入 PNG/JPG/WebP，或导入多张分层 PNG，或点「试用内置示例角色」。自动做亮度峰值五官定位 + 羽化切层；不准就点「补点五官」，依次点左眼 → 右眼 → 嘴 |
| **② 模型编辑** | 图层树、部件属性、画布工具 | 显示/隐藏、上下移动、重命名、透明度、锁定、所属组；工具条四模式：**选择**（拖动部件）、**锚点**（修正五官）、**圈选**（沿轮廓点出新部件）、**网格**（拖动形变控制点）。5~100px 坐标网格，滚轮缩放，Alt+拖动平移 |
| **③ 参数绑定** | 15 个 Live2D 风格参数、绑定曲线编辑器 | 「一键自动绑定」生成整套默认绑定；选中参数后拖动曲线白点、双击加点、右键删点，切换通道（位移/旋转/缩放/透明度/眼开合/口型/形变）与增益；可新增自定义参数 |
| **④ 动作表情** | 6 张表情卡、6 个动作预设、时间轴、成品默认动作 | 点表情立刻换脸；播放点头/摇头/歪头/跳一下/说话；双击时间轴添加眨眼、点头、歪头、摆尾一次性事件；导入 WAV/MP3/M4A 后按真实音量对口型；用「成品默认动作」下拉指定导出后循环播放哪个动作 |
| **⑤ 实时预览** | 6 个实时开关、口型灵敏度、纯净播放器 | 呼吸、随机眨眼、发丝物理、鼠标视线跟随、麦克风音量驱动口型；一键打开纯净播放器 / 复制 OBS 浏览器源地址 |
| **⑥ 导出打包** | 6 种交付物 + 完成清单 | `.yxavatar`、独立 HTML 播放器、透明 PNG、WebM、`.mavatar` 兼容描述包、工程 JSON；角色包与 JSON 都能重新导入继续编辑 |

**右侧「姿态控制台」常驻**：任何阶段拖动参数滑杆都能立刻在中央画布看到效果——把抽象的「参数」变成看得见的动作。

---

## 交付物说明

| 格式 | 内容 | 用途 |
| --- | --- | --- |
| `.yxavatar` | `manifest.json`（含 `defaultMotion`）+ `project.json`（完整可编辑工程，配音只留 `packedName` 引用）+ `parts/*.png`（图层与差分）+ `audio/*`（原始配音，有配音时才有）+ `preview.png` + 自包含 `player.html` + `README.txt` | **主交付物 / 唯一无损归档**：可重新导入继续编辑，回导时自动恢复配音；解压后双击 `player.html` 即可播放 |
| 独立 `.html` 播放器 | 单文件，内嵌渲染引擎与全部素材 | 分享、嵌入网页、OBS 浏览器源，不需要服务器 / 联网 |
| 透明 `.png` | 当前姿态快照 | 封面、贴纸、缩略图 |
| `.webm` | 按时间轴录制的 30fps 动画 | 短视频素材；Alpha 是否保留取决于浏览器编码器与剪辑软件 |
| `.mavatar` | 合并底图 + `rig.json` + 参数/绑定描述 | 供其它工具**参考**（不是 Cubism .moc3，也不能作为 RuiC-2D 工程直接导入） |
| `.json` | 纯文本工程备份（含配音 base64） | 版本管理、回导继续编辑 |

**关于配音**：在 ④ 导入 WAV/MP3/M4A 后，工作台用 Web Audio 真实音量对口型；导出的播放器受浏览器自动播放策略限制**不会播放声音**，但工程里保存的波形包络 `audio.peaks`（导入时按 500 点采样，归一化上限 4096 点）会让口型按配音节奏开合，WebM 录制同样使用该包络。需要声音时请用 `.yxavatar` 包内 `audio/` 下的原始文件，在 OBS 里另外作为媒体源播放。

**关于动作与时间轴**：在 ④ 选好「成品默认动作」后，角色包、独立 HTML 播放器、纯净播放器与 WebM 都会按该动作自身的时长循环播放动作轨道；不选则只有待机驱动与时间轴事件。整个成品按时间轴时长循环，事件也只在时间轴内触发——因此事件位置会自动避开正末尾（那里永远取不到），缩短时间轴时越界事件会被前移并提示，不会出现「点了却永远不触发」的死事件。

**本机保存策略**：超过 400 KB 的配音 base64 不写入 `localStorage`（避免 5 MB 配额被音频吃满后连图层和调参一起丢），波形、时间轴与全部编辑数据照常保存；重新载入时页面会提示从 `.yxavatar` 恢复配音。单独导入从角色包里解出的 `project.json` 不会带上 `audio/` 文件，页面也会明确提示。

**接 OBS**：在「实时预览」复制地址，或角色包解压后 `python -m http.server 8080`，浏览器源填
`http://127.0.0.1:8080/player.html?clean=1&bg=transparent`（尺寸建议与画布一致）。

---

## 快捷键

| 键 | 作用 |
| --- | --- |
| `1` ~ `6` | 切换制作阶段 |
| `空格` | 播放 / 暂停时间轴 |
| `Ctrl+Z` / `Ctrl+Shift+Z` | 撤销 / 重做 |
| `Ctrl+S` | 保存到本机浏览器 |
| `M`（纯净播放器内） | 开 / 关麦克风 |
| 滚轮 / `Alt`+拖动 | 画布缩放 / 平移 |

---

## 与 RuiC-2D 的关系

继承它的产品灵魂：**单图起步、本地优先、可编辑、可降级、可导出**。
重构点是把「单页工具箱」变成「有路标的流水线」：每阶段只暴露当前需要的控件，中央画布与参数控制台常驻，默认自动绑定，任何失败都有降级路径（自动定位 → 三点补点；无音频 → 程序化包络；无摄像头 → 鼠标视线跟随）。

| RuiC-2D | 灵偶工坊 |
| --- | --- |
| `rig.json` / `workspace.json` / `avatar.json` 三份文件 | 单一 `ruic-studio-project` 工程对象 |
| Python + OpenCV 自动分层 | 浏览器 Canvas 本地切层 + 程序化差分绘制 |
| WebGL2 网格形变运行时 | Canvas 条带形变 + 分层仿射 + 差分精灵 |
| MediaPipe 摄像头追踪 | 鼠标视线跟随 + 麦克风/音频音量驱动（保留扩展位） |
| `BroadcastChannel` 推帧给播放器 | 统一帧循环 + localStorage 纯净播放器 |

完整调研、架构、数据模型、导出包结构与概念映射见 [`docs/IMPLEMENTATION.md`](docs/IMPLEMENTATION.md)。
原项目源码已浅克隆到工作区 `reference-ruic-2d/` 供对照。

---

## 目录

```
ruic-studio/
├── index.html              应用入口
├── player.html             纯净播放器（OBS 用）
├── server.mjs              零依赖本地服务（127.0.0.1:8797）
├── build.mjs               生成 js/engine-source.js
├── css/studio.css          深色工作室主题
├── js/
│   ├── engine.js           纯渲染引擎（参数求值 / 绑定 / 形变 / 分层 / 示例角色）
│   ├── core.js             工程 schema / 状态 / 撤销 / ZIP / 工具
│   ├── exporter.js         六种导出 + 回导 + 独立播放器模板
│   ├── studio.js           外壳 / 舞台交互 / 参数控制台 / 阶段 1-3
│   ├── motion.js           阶段 4-6 / 时间轴 / 音频口型 / 实时驱动
│   ├── app.js              启动 / 帧循环 / 快捷键 / 自检
│   └── engine-source.js    由 build.mjs 自动生成（勿手改）
├── docs/
│   ├── IMPLEMENTATION.md   实现方案、数据模型、调研结论（首轮终态，历史快照）
│   ├── ITERATIONS.md       第一轮（轮 1–33）迭代记录与整体提升对照
│   ├── ITERATIONS-R2.md    第二轮（交付完整性审计与回归资产重建）
│   ├── ITERATIONS-R3.md    第三轮（安全/状态/时钟，112 轮）
│   ├── ITERATIONS-R4.md    第四轮（引擎工具层边界，26 轮）
│   ├── ITERATIONS-R5.md    第五轮（构建/工具层，17 轮）
│   ├── ITERATIONS-R6.md    第六轮（文档准确性/可访问性，20 轮）
│   ├── ITERATIONS-R7.md    第七轮（ZIP/音频/测试基础设施，20 轮）
│   ├── ITERATIONS-R8.md    第八轮（UI 交互/状态/播放器，20 轮）
│   ├── ITERATIONS-R9.md    第九轮（渲染几何算法，20 轮）
│   ├── ITERATIONS-R10.md   第十轮（动作/持久化/导出格式，20 轮）
│   ├── ITERATIONS-R11.md   第十一轮（服务/构建/资源管理，20 轮）
│   ├── R3-ASSESSMENT.md    第三轮独立技术评估报告
│   └── TECHNICAL_REVIEW.md 技术评估与一致性收尾（轮 32 历史快照）
├── tests/
│   ├── harness.mjs         Node vm 离线沙箱（模拟 DOM / Canvas / Image / Audio / localStorage）
│   ├── run.mjs             累计回归断言（158/158）
│   ├── bench.mjs           渲染热路径基准
│   ├── server.test.mjs     静态服务黑盒测试
│   ├── sea-server.test.mjs EXE 版静态服务黑盒测试
│   ├── r3-red-probe.mjs    第三轮缺陷复现探针
│   ├── r4-red-probe.mjs    第四轮缺陷复现探针
│   ├── r5-red-probe.mjs    第五轮工具层缺陷复现探针
│   ├── r6-red-probe.mjs    第六轮文档/可访问性缺陷复现探针
│   ├── r7-red-probe.mjs    第七轮底层正确性缺陷复现探针
│   ├── r8-red-probe.mjs    第八轮 UI/状态缺陷复现探针
│   ├── r9-red-probe.mjs    第九轮渲染几何缺陷复现探针
│   ├── r10-red-probe.mjs   第十轮动作/持久化缺陷复现探针
│   └── r11-red-probe.mjs   第十一轮服务/构建缺陷复现探针
├── tools/
│   ├── sea-entry.js        EXE 启动器（无控制台 · 应用窗口 · 单实例 · 关窗自动退出 · 快捷方式）
│   ├── build-exe.mjs       从源码可复现构建 RuiCStudio.exe（Node SEA + 图标/版本信息 + GUI 子系统）
│   ├── win-resources.ps1   写入 EXE 图标与版本信息（仅用 Windows 自带 API，替代 rcedit）
│   ├── build-icon.mjs      由 tools/icon/*.svg 生成多尺寸 RuiCStudio.ico
│   ├── icon/               应用图标源文件（SVG）与预览
│   ├── verify.mjs          一键全量验收（语法/构建/回归/双服务/8 个探针/基准，共 15 项）
│   └── browser-selftest.mjs 真机浏览器自检（零依赖 CDP，验证 33/33 与 PLAYER OK）
└── exports/                预留导出目录
```

---

### 一致性收尾（轮 33）

按 `docs/TECHNICAL_REVIEW.md` 的评估结论集中处理了四类确证缺陷：WebM 与两个播放器的实时驱动统一为 `E.liveFor`（视线 / 眨眼 / 发丝摆动 / 背景三色不再漂移）、损坏角色包在导入时会被 CRC32 校验拦下、自动与关页保存统一走剥离大配音的快照并在成功后清除「未保存」状态、眨眼事件尊重幅度且眯眼不再跳变。同时把 10 条「只检查源码字符串」的接线断言升级为「真实跑帧后逐键比较数值」的行为断言。性能与架构方向按报告判定为已充分优化，不再投入。

## 自检与回归

```bash
node tools/verify.mjs       # 一键全量验收（推荐：串行跑完下列全部 15 项并汇总，任一失败即非零退出）
# 或逐项运行：
node build.mjs              # 同步 js/engine-source.js（改过 engine.js 后必跑）
node tests/run.mjs          # 离线回归断言（Node vm 沙箱）→ TESTS PASS 158/158
node tests/server.test.mjs  # 静态服务黑盒（自启随机端口）→ SERVER TESTS PASS 18/18
node tests/sea-server.test.mjs # EXE 版静态服务黑盒 → SEA SERVER TESTS PASS 11/11
node tests/bench.mjs        # 渲染热路径基准（可选，看相对差值）
node tools/browser-selftest.mjs # 真机浏览器自检（可选，需本机 Chrome/Edge；零依赖 CDP）
```

> 数字说明：`docs/ITERATIONS.md` 与 `docs/TECHNICAL_REVIEW.md` 中记录的 `TESTS PASS 59/59`
> 与 `engine-source.js` 45,992 字节，是**第一轮（轮 1–33）在完整开发工作区**的历史验收值。
> 本交付包为分发精简版，第二轮重建的离线套件是独立、可离线运行的一套（`tests/`），
> 当前实测为 `TESTS PASS 158/158` + `SERVER TESTS PASS 18/18` + `SEA SERVER TESTS PASS 11/11`；
> 第十一轮服务/资源管理加固后内嵌源码为 **59,578** 字节。三套断言覆盖同一批核心不变量，均可用上述命令现场复验；
> 两条文档闸门会在数字漂移时精确报错（`docs/test-count-gate` / `docs/engine-byte-count-gate`）。详见
> [`docs/ITERATIONS-R2.md`](docs/ITERATIONS-R2.md)、[`docs/ITERATIONS-R3.md`](docs/ITERATIONS-R3.md)、
> [`docs/ITERATIONS-R4.md`](docs/ITERATIONS-R4.md)、[`docs/ITERATIONS-R5.md`](docs/ITERATIONS-R5.md)、
> [`docs/ITERATIONS-R6.md`](docs/ITERATIONS-R6.md)、[`docs/ITERATIONS-R7.md`](docs/ITERATIONS-R7.md)、
> [`docs/ITERATIONS-R8.md`](docs/ITERATIONS-R8.md)、[`docs/ITERATIONS-R9.md`](docs/ITERATIONS-R9.md)
> [`docs/ITERATIONS-R10.md`](docs/ITERATIONS-R10.md) 与 [`docs/ITERATIONS-R11.md`](docs/ITERATIONS-R11.md)。

浏览器自检：打开 `http://127.0.0.1:8797/?selftest=1`，页面标题返回 **`SELFTEST PASS 33/33`**；
`player.html?debug=1` 返回 **`PLAYER OK pixels=169`**。这两项已用本机 Chrome 无头模式 + 零依赖 CDP
实测通过（`node tools/browser-selftest.mjs` → `BROWSER SELFTEST PASS 4/4`），脚本会自动拉起服务并读取真实标题。
覆盖：示例工程、参数求值与钳制、透明快照像素、ZIP 写读往返、独立播放器在 `srcdoc` 中真实执行并渲染、播放器尊重工程设置、配音波形口型、六个面板、单图自动分层（含闭眼 / A·I·O 差分）、工程规范化、`.yxavatar` / `.mavatar` / JSON 三种导出产物与角色包 ZIP 往返。

`?debug=1` 在标题显示采样像素数与 `frames / draws / refreshes`；`?static=1` 停止帧循环便于截图；
`player.html?debug=1` 返回 `PLAYER OK pixels=…`。

逐轮改动理由与自检结果见 [`docs/ITERATIONS.md`](docs/ITERATIONS.md)（第一轮）与
[`docs/ITERATIONS-R2.md`](docs/ITERATIONS-R2.md)（本轮交付完整性迭代）。

---

## 已知边界（诚实说明）

- 条带形变是二维近似，**不等价于 Live2D Cubism 的三角网格 / 变形器**；大幅转头仍会露出单图未提供的遮挡区域，需要补绘。
- 单张图无法凭空生成背面、侧面的像素；自动分层里的「补底」是本地模糊近似，复杂插画可能需要手动修正。
- 摄像头面部追踪需要 MediaPipe WASM 与模型文件（约 8 MB），本版本保留扩展位，默认用鼠标视线跟随替代。麦克风与音频分析走 Web Audio，**完全本地**。
- WebM 的 Alpha 支持取决于浏览器编码器；ZIP 采用 store（不压缩）以便纯 JS 实现，素材较大时包体积会大于 deflate 包。
- 导出的播放器不播放配音（浏览器自动播放策略 + 保持单文件轻量），只按离线波形复现口型；需要声音请用角色包里的 `audio/` 原始文件另配媒体源。
- 大配音不随 `localStorage` 自动保存，重新载入后需要从 `.yxavatar` 恢复；工程 JSON 仍含完整配音 base64，但单文件体积会随之增大。
- 示例角色「星野小偶」由本软件程序化绘制，可自由使用；若使用自己的素材，请自行确认授权。

---

## 许可

本软件代码为原创实现，基于 RuiC-2D 的设计思想重构；RuiC-2D 本身为 MIT 许可。
示例角色、界面图标均为程序化生成，不含第三方角色素材。
