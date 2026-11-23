# 灵偶工坊 RuiC Studio · 实现方案

> 基于 GitHub 项目 [HRuiCcc/RuiC-2D](https://github.com/HRuiCcc/RuiC-2D)（MIT，2026-11 时 163 stars）的结构与能力，重构出一条**面向零建模经验用户**的虚拟 Live2D 形象制作流水线。
> 本文档记录**首轮（轮 1–33）的设计与实现基线**；后续五轮（R2–R6）的加固与当前实测数字见 `README.md` 与 `docs/ITERATIONS-R2.md` ~ `R6.md`。
> 代码位于 `ruic-studio/`。文中 59/59、500 点波形等数字均为首轮终态的历史值。

---

## 一、对 RuiC-2D 的调研结论

### 1.1 项目定位

> "从一张图，到一个会眨眼、会说话、能上直播的 2D 角色。"

RuiC-2D 是一个 **local-first 的 2D 虚拟形象编辑器**：不要求 PSD 分层源文件，导入一张正面立绘，本地完成人像分割、五官分层与可动绑定；接配音对口型、开摄像头做表情驱动，最后导出可编辑角色包、透明 PNG 或接入 OBS。

### 1.2 真实代码结构（本地浅克隆 `reference-ruic-2d/` 核实）

| 路径 | 作用 |
| --- | --- |
| `server.mjs` (10 KB) | Node 原生 `http` 服务，仅绑定 `127.0.0.1:8796`；`/api/create`、`/api/import`、`/api/projects/:id/(save\|build\|export\|record\|audio)`；`spawn python tools/pipeline.py`；保存前用 `validation.mjs` 校验 rig，失败会回滚 `rig.json` / `workspace.json` / `built/` |
| `validation.mjs` | 动作参数合法性校验 |
| `art-service.mjs` | AI 生图任务调度；无 Codex 时降级为本地补绘 |
| `tools/pipeline.py` 等 | OpenCV / Pillow / NumPy 的自动分层、轮廓切分、绑定重建、差分补绘、`.yxavatar` / `.mavatar` 导出与导入 |
| `public/app.js` (69 KB) | 单文件编辑器主逻辑：工具条、图层树、姿态面板、时间轴、直播驱动、导出对话框 |
| `public/parameters.js` | `RIG_GROUPS` 十四组精细绑定参数：head / body / eyes.0-1 / mouth / face / cheeks / strands / appendages / buns / accessories / hand / mesh / view |
| `public/part-motion.js` | 按部位生成姿态测试滑杆（angleX/Y/Z、bodyAngleZ、breath、eyeLOpen/ROpen、mouthOpen、发丝摆幅/周期）与「试一试 / 停止回正」 |
| `public/player.js` | 独立播放器：`MeshAvatar.createMeshAvatar`，`BroadcastChannel('youxing-live')` 接收工作台帧，没有信号时回落到 idle 呼吸 + 周期眨眼 |
| `public/vendor/mesh-avatar.js` | WebGL2 网格形变运行时（参考 Mesh Avatar Studio，MIT） |
| `projects/*/rig.json` | 绑定描述：`head{cx,cy,rx,ry,shiftX,shiftY,pivot…}`、`body{chest,shoulders…}`、`eyes[].opening/roi`、`mouth{area,opening}`、`strands[].nodes/sigma/k/max`、`appendages[].outline/pivot/tip/amplitude/period`、`mesh{baseCell,fine}`、`view{padTop,padSide,gazeCenter}` |
| `projects/*/workspace.json` | 工程元数据：`regions`（多边形细分部件）、`settings{sway,talkGain,mouthGain,idle,blink,background,loop}`、`keyframes`、`layerVisibility` |
| `projects/*/avatar.json` | `format: mesh-avatar` + `lipSync` 配置 |
| `projects/*/built/` | 切分后的 PNG 图层与 `layers.json`，含 `eye0_ball/lash/low`、`base.png`、`detail_*.png`、`sprites/` 口型差分 |

### 1.3 能力清单

- **单图成角色**：本地人像定位 + 分割；识别失败时可手动补点左眼 / 右眼 / 嘴。
- **可动部位**：头、身体、双眼、嘴、尾巴、发束，以及沿轮廓点击新增的手 / 袖子等自定义部件。
- **网格绑定**：眼白轮廓与切分范围可拖动；5/10/25/50/100px 坐标网格；滚轮缩放、Alt+拖动平移。
- **口型与时间轴**：导入配音（FFmpeg 转 24 kHz 单声道 WAV），真实音量驱动口型；双击时间轴添加眨眼 / 倾斜 / 摆尾一次性事件。
- **实时驱动**：MediaPipe Tasks Vision 本地 CPU 面部追踪；麦克风 / 摄像头数据不出本机；`BroadcastChannel + Worker 时钟` 推帧；OBS 浏览器源 `&bg=transparent`。
- **导出**：可重新编辑的 `.yxavatar`（含 player）、兼容 `.mavatar`、透明 PNG、1080 方形 30 fps 透明 WebM。
- **工程**：多工程切换、三个「大肥鱼1号」示例、LivLiv 21 位角色库。

### 1.4 值得继承 / 需要补强

| 继承 | 补强（本项目的着力点） |
| --- | --- |
| 本地优先、无账号、数据不出本机 | 做成**纯浏览器静态应用**，连 Python/FFmpeg 依赖都去掉，双击即可用 |
| 单图起步 + 手动补点降级 | 把「自动分层」做成可见、可回退的一步，而不是黑盒；三点定位引导 |
| rig.json / workspace.json 数据思想 | 统一为**单一可编辑工程对象**，避免 rig/workspace/avatar 三份文件互相漂移 |
| 参数分组 + 试一试 | 参数与**绑定曲线**可视化编辑，新手先「一键自动绑定」再逐项微调 |
| 差分精灵（闭眼 / A·I·O 口型） | 保留差分机制，但由程序本地绘制生成，无需 AI 生图 |
| `.yxavatar` 可重新编辑 + 独立播放器 | 保留 ZIP 包与独立播放器，并加入**单文件 HTML 播放器**与工程回导 |
| 单页工具箱式 UI（图层树、姿态、时间轴、直播挤在一屏） | 重构成**六阶段制作流**：每阶段只暴露当前需要的控件，中央画布与右侧姿态控制台常驻 |

> ⚠️ 边界诚实说明：本项目**不重写** WebGL2 网格形变运行时与 MediaPipe 模型推理（那需要 RuiC-2D 的 `mesh-avatar.js` / `public/mediapipe/` 资源与 Python 流水线）。本软件用 Canvas 2D 的**条带形变 + 分层仿射 + 差分精灵**实现同类可动效果，用**鼠标视线跟随 + 麦克风/音频音量**实现实时驱动。摄像头面部追踪作为可选扩展位保留。目标是让零基础用户完整跑通「素材 → 可用形象」的闭环，而不是复刻专业 Live2D Cubism 的全部精度。

---

## 二、产品定义

**名称**：灵偶工坊 `RuiC Studio`（制作流版）
**一句话**：六步，把一张图变成会眨眼、会说话、能导出的 Live2D 形象。
**目标用户**：没有建模 / PSD 分层经验的虚拟主播、插画二创作者、教师与学生。
**形态**：零依赖静态 Web 应用（`index.html` + 原生 JS + Canvas 2D），附带一个 Node 零依赖本地服务（`server.mjs`，仅绑定 127.0.0.1）。可用 `file://` 直接打开，也可 `node server.mjs` 启动。

### 2.1 六阶段制作流

| # | 阶段 | 用户要做的 | 系统负责 |
| --- | --- | --- | --- |
| 1 | **素材导入** | 拖入 PNG/JPG/WebP，或点「试用示例角色」；必要时补点双眼与嘴 | 归一到 ≤1024 工作画布、本地人脸定位、生成透明分层与差分精灵、写入工程 |
| 2 | **模型编辑** | 看见 / 隐藏 / 排序 / 重命名图层，拖动锚点，圈选新增可动部位 | 图层树、网格与缩放、多边形裁切、网格形变控制点、重建分层 |
| 3 | **参数绑定** | 「一键自动绑定」→ 拖滑杆试动 → 需要时改绑定曲线 | Live2D 风格参数表、绑定曲线编辑器、通道/增益、参数试动、自定义参数 |
| 4 | **动作表情** | 点表情卡、选动作预设、双击时间轴加事件、导入配音 | 表情快照、动作轨道插值、时间轴事件、音频波形与音量口型 |
| 5 | **实时预览** | 打开呼吸/眨眼/发丝/视线/麦克风开关，选背景，看效果 | 统一帧循环、idle 动画、鼠标跟随、Web Audio 音量分析、纯净播放器/OBS 地址 |
| 6 | **导出打包** | 选一种交付物，点导出 | `.yxavatar`、`.mavatar` 兼容描述、透明 PNG、WebM 录制、工程 JSON、独立 HTML 播放器、回导 |

### 2.2 界面骨架

```
┌──────────────────────────────────────────────────────────────┐
│ 顶栏：Logo · 工程名 · 撤销/重做 · 保存 · 导出                  │
├──────────────────────────────────────────────────────────────┤
│ 步骤条：① 素材 → ② 编辑 → ③ 绑定 → ④ 动作 → ⑤ 预览 → ⑥ 导出 │
├────────────┬──────────────────────────────┬──────────────────┤
│ 左：阶段   │ 中：Canvas 舞台（常驻）      │ 右：姿态控制台    │
│ 引导卡 +   │ 网格/锚点/轮廓/形变控制点    │ 参数滑杆（常驻）  │
│ 上下文面板 │ 缩放 / 平移 / 背景           │ 回正 · 试一试     │
├────────────┴──────────────────────────────┴──────────────────┤
│ 底部：时间轴 / 传输控制（阶段 4、5 展开）                     │
└──────────────────────────────────────────────────────────────┘
```

「直观易用」的具体手段：
- **每一步只做一件事**：左栏按阶段切换，永远有一张「当前任务」引导卡 + 一个主行动按钮 + 「下一步」。
- **零素材也能跑通**：内置程序化绘制的示例角色（含头发/眼睛/嘴/呆毛/尾巴分层与差分）。
- **参数控制台常驻**：任何阶段拖滑杆都能立刻在中央画布看到效果，把「参数」这个抽象概念变成看得见的动作。
- **一键自动绑定**：默认给所有图层生成 Live2D 风格绑定，新手无需理解曲线也能继续。
- **所有危险操作可撤销**：`mutate()` 统一快照，Ctrl+Z / Ctrl+Shift+Z。
- **降级不打断**：五官自动定位失败 → 三点补点；无音频 → 程序化口播包络；无麦克风 → 滑杆手动；无摄像头 → 鼠标视线跟随。
- **本地优先**：素材、音频、工程全部只在浏览器内存 / localStorage，不发往任何服务器。

---

## 三、技术架构

### 3.1 模块划分

| 文件 | 职责 |
| --- | --- |
| `index.html` | 应用外壳、脚本加载顺序、隐藏的文件输入与对话框 |
| `css/studio.css` | 深色工作室主题、六阶段布局、组件样式 |
| `js/engine.js` | **纯渲染引擎**（无 DOM 依赖）：参数求值、绑定曲线、分层仿射、条带网格形变、差分精灵、示例角色生成、单图自动分层 |
| `js/core.js` | 工程 schema / 默认参数与绑定 / 全局状态 / 事件总线 / 撤销重做 / localStorage / ZIP 读写 / 工具函数 |
| `js/exporter.js` | 六种导出 + `.yxavatar` / JSON 回导 + 独立播放器模板 |
| `js/studio.js` | 外壳、步骤条、舞台交互、右侧姿态控制台、阶段 1–3 面板 |
| `js/motion.js` | 阶段 4–6 面板、表情、动作轨道、时间轴、音频与口型、实时驱动开关 |
| `js/app.js` | 启动、统一 `requestAnimationFrame` 帧循环、全局快捷键 |
| `js/engine-source.js` | 由 `build.mjs` 从 `engine.js` 生成的字符串常量，供独立播放器内嵌 |
| `player.html` | 应用内「纯净播放器」，读取 localStorage 中的实时工程 |
| `server.mjs` / `build.mjs` | 零依赖本地静态服务；启动时自动重建 `engine-source.js` |
| `docs/IMPLEMENTATION.md` | 本文档 |

模块通过 `window.LF` 命名空间与一个极简事件总线通信，使用**经典脚本**（非 ES Module），因此 `file://` 直接打开也能工作。

### 3.2 工程数据模型（`format: "ruic-studio-project"`）

```js
{
  format, version:1,
  meta:{id,name,created,updated,note},
  canvas:{w:1024,h:1024,background:'checker'},
  source:{name,width,height,dataUrl},        // 原始立绘（可为空：示例角色）
  anchors:{head,eyeL,eyeR,mouth,chin,headPivot,bodyPivot},  // 画布像素坐标
  parts:[{
    id,name,kind,group:'head'|'body',src,        // src = 透明 PNG dataURL，尺寸与画布一致
    sprites:{closed?,a?,i?,o?},                 // 眼/嘴差分（闭眼、A/I/O 口型）
    x,y,w,h,pivot:{x,y},visible,opacity,locked,
    warp:{enabled,points:[5 个横向偏移]},       // 网格形变：沿纵向 5 个控制点
    outline:[[x,y]…]                            // 可选：圈选新增的部件轮廓
  }],
  params:[{id,name,group,min,max,def,value,unit}],
  bindings:[{id,param,part,channel,gain,easing,keys:[{p,v}]}],
  expressions:[{id,name,emoji,values:{paramId:value}}],
  motions:[{id,name,duration,fps,loop,tracks:[{param,keys:[{t,v}]}]}],
  events:[{id,t,type,duration,value,expressionId?}],
  settings:{idle,blink,breath,sway,gaze,mouse,lipSyncGain,background,loop,...},
  audio:{name,dataUrl,packedName,peaks:[0..1 × 500]},  // 配音波形包络
  timeline:{duration,motionId}                    // motionId=null 表示成品不播放动作轨道
}
```

`audio.packedName` 只在 `.yxavatar` 的 `project.json` 里出现：音频二进制被写成包内 `audio/*` 独立文件，
工程文件只留引用；回导时 `X.restorePackedAudio` 按引用还原 `dataUrl` 并清空该字段。
编辑器内存中的工程始终持有完整 `dataUrl`，播放器工程（`X.playerProject`）则只保留 `peaks`。

**参数集**（对齐 RuiC-2D `part-motion.js` 的姿态测试，并补齐 Live2D 常用参数）：
`ParamAngleX/Y/Z`、`ParamBodyAngleZ`、`ParamBreath`、`ParamEyeLOpen/ROpen`、`ParamMouthOpen`、`ParamMouthForm`、`ParamBrow`、`ParamBlush`、`ParamSway`、`ParamTail`、`ParamGazeX/Y`；支持自定义参数。

**绑定曲线**：`p∈[0,1]` 是参数在 `[min,max]` 中的归一化位置，`v∈[-1,1]` 是输出；分段线性或 smoothstep 插值。通道 `x / y / rotate / scaleX / scaleY / alpha / eyeOpen / mouth / warp`。增益 `gain` 把输出换算成像素 / 度 / 倍率。

**求值顺序**（每帧）：
`参数默认值 → 表情快照 → 动作轨道插值 → 时间轴一次性事件 → 实时驱动（呼吸/眨眼/物理/鼠标/音频） → clamp → 计算每个部件的最终变换 → 绘制`

### 3.3 渲染管线

```
for each part (按图层顺序):
  ├─ 继承父组变换：head 组绕 headPivot 旋转 / 平移，body 组绕 bodyPivot 旋转
  ├─ 叠加该部件的 binding 输出（位移 / 旋转 / 缩放 / 透明度 / 形变）
  ├─ 眼：eyeOpen < 0.15 时切换到闭眼差分；否则沿眼中心缩放 Y
  ├─ 嘴：按 mouthOpen + mouthForm 选择 closed/A/I/O 差分，或缩放 Y
  ├─ warp：把图像切成 24 条水平条带，按 5 点插值曲线逐条横向偏移绘制
  └─ drawImage（globalAlpha、可见性）
```

编辑器叠加层（不进入导出画面）：坐标网格、锚点标记、选中框、轮廓多边形、形变控制点、图层隔离高亮。

### 3.4 自动分层（单图 → 可动部件）

1. 读入图片，等比缩放到 ≤1024 的工作画布。
2. **五官定位**：在上半幅按亮度积分寻找左右两个暗区峰值作为双眼，嘴部取眼下中轴附近的暗区；失败则回落到比例默认值。
3. **三点补点引导**：用户依次点击「左眼 / 右眼 / 嘴」，覆盖自动结果。
4. **切层**：以锚点为中心做羽化椭圆蒙版，切出 `eyeL / eyeR / mouth` 三个独立 PNG；底图把这三处用模糊副本「补底」（模拟 inpaint），避免睁眼重影。
5. **本地绘制差分**：闭眼弧线、A / I / O 口型各生成一张同尺寸透明 PNG，颜色采样自原图。
6. **自动绑定**：按部件 kind 生成默认绑定表。

### 3.5 导出包

`.yxavatar`（store 模式 ZIP，纯 JS 实现 CRC32 + 本地文件头 + 中央目录）：

```
manifest.json          格式标识、版本、名称、时间、部件数、参数数、是否有配音
project.json           完整可编辑工程（图层 dataURL 在内；配音只留 audio.packedName 引用）
preview.png            当前姿态透明快照
parts/*.png            每个图层与差分精灵
audio/<name>.<ext>     原始配音字节（有配音时才有；文件名经 ZIP 路径规范化）
player.html            自包含独立播放器（内嵌 engine.js 源码 + 工程数据，不含音频二进制）
README.txt             使用说明（解压后可直接双击 player.html）
```

回导链路：`X.unpackBuffer` → ZIP 读取与 `project.json` 解析 → `X.restorePackedAudio`（只接受 `audio/` 前缀且路径等于规范化结果的条目，用 `hasOwnProperty` 取键）→ `X.normalize`（残缺工程修复）→ `LF.setProject`。缺失或越界的音频引用会被清理并给出中文提示，不会留下悬空路径。

其它交付物：`.mavatar`（Mesh Avatar 兼容描述 + 合并底图快照）、透明 PNG、WebM（`canvas.captureStream()` + `MediaRecorder`，逐帧绘制）、工程 `.json`、独立单文件 HTML 播放器、`.yxavatar` / JSON 回导（支持 store 模式 ZIP 读取）。

**口型一致性**：工作台播放真实音频时用 Web Audio RMS；两个播放器与 WebM 不能播放音频，改用 `E.voiceLevel(project, time, gain)` 从 `audio.peaks` 求同一段配音的离线包络；麦克风有输入时实时音量优先。四个上下文共用 `engine.js` 里的同一份实现（独立播放器靠 `engine-source.js` 内嵌），并统一遵守 `settings.idle / breath / sway` 开关。

**本机快照**：`LF.localSnapshot()` 把超过 400 KB 的配音 base64 从 `localStorage` 载荷里剥离（保留 500 点波形、时间轴、图层与参数），避免配额溢出导致整份工程写入失败；无损归档由 `.yxavatar` 承担。`LF.loadLocal()` 通过 `LF.normalizeProject` 钩子复用 `X.normalize`，刷新恢复与「打开工程」共用同一套修复逻辑。

**音频运行时**：`M.syncAudioElement()` 让模块级的 `Audio` 元素始终对应 `LF.project.audio.dataUrl`，监听 `project:replace` 覆盖 `setProject` / 撤销 / 重做 / 回导 / 载入；`wireAudio()` / `dropAudio()` 收敛分析器的连接与释放，避免旧音频继续出声或泄漏节点。

**撤销栈**：`historySnapshot()` 在序列化前临时摘出 `audio.dataUrl`（`try/finally` 保证还原），以字符串引用单独挂在快照上，`historyRestore()` 回填。40 层栈不再复制同一段配音，`LF.historyStats()` 暴露栈体积供回归量化；撤销 / 重做仍字节无损，并会经 `project:replace` 让音频元素同步重建。

**数值防线与单一刻度**：`E.resolve` 在入口把非有限 `runtime.time` 归为 `null`，事件的 `t / duration / value` 任一非有限则整条跳过（不回退成默认动作，否则脏数据会凭空造出一次摆动），合法幅度为 0 时真正生效；参数表末端再由 `E.clampNum` 统一钳制。口型灵敏度在归一化 / UI / 运行时统一为 `[0,10]`，`0` 表示真静音。`E.voiceLevel` 按 `(peaks.length-1)` 映射并线性插值，避免 off-by-one 与静音间隙被相邻峰值膨胀。

**动作轨道与时间轴**：阶段 4 的「成品默认动作」写入可选的 `timeline.motionId`（`null` 表示只保留待机与事件），随 `project.json` / 角色包 / 独立播放器一起导出，`manifest.json` 以 `defaultMotion` 标注，`X.normalize` 会清掉指向已删除动作的悬空引用。`E.motionFor()` 按 id 取动作，`E.trackTime()` 把时间轴时间映射到动作自身周期；`E.resolve` 用可选的 `motionTime` 求轨道、仍用 `time` 求事件（不传 `motionTime` 时完全沿用旧行为）。工作台、纯净播放器、独立播放器、WebM 共用这套约定，帧循环统一按 `timeline.duration` 循环——原来按动作时长循环会让时间轴后半段事件永远触发不到。

**事件边界**：`runtime.time = t % duration` 永远取不到 `duration` 本身，放在正末尾的事件会静默失效。`E.clampEventTime()` 把事件位置收敛到 `duration - 0.02`，归一化、双击添加、缩短时长三处共用；越界时给中文修复提示，`timeline` 在归一化里先于 `events` 完成，避免拿到脏时长。

**OBS**：`player.html?clean=1&bg=transparent` 只留角色；工作台把实时工程写入 `localStorage`，纯净播放器读取后独立渲染，等价于 RuiC-2D 的 `BroadcastChannel + OBS 浏览器源`，但不依赖工作台页面常驻。

### 3.6 与 RuiC-2D 的概念映射

| RuiC-2D | 灵偶工坊 |
| --- | --- |
| `source.png` + `built/*.png` | `source.dataUrl` + `parts[].src` |
| `rig.json` 的 head/body/eyes/mouth/strands/appendages | `anchors` + `parts[].group` + `bindings` |
| `workspace.json` 的 regions / settings / keyframes / layerVisibility | `parts[].outline` / `settings` / `events` + `motions` / `parts[].visible` |
| `avatar.json` 的 lipSync | `settings.lipSyncGain` + `audio` |
| `posePanel` 姿态测试滑杆 | 常驻右侧「姿态控制台」 + `params` |
| `parametersPanel` 精细绑定参数 | 「参数绑定」阶段的曲线编辑器 |
| `眼白轮廓 / 切分范围 / 网格` | 锚点拖动 + 网格形变控制点 + 5~100px 网格 |
| `眼/嘴差分本地补绘` | `parts[].sprites` 程序化差分 |
| `BroadcastChannel('youxing-live')` | 统一帧循环 + localStorage 纯净播放器 |
| `.yxavatar` / `.mavatar` / PNG / WebM | 同名交付物 + 单文件 HTML + 工程 JSON |

---

## 四、实现与验证路线

1. 调研（已完成：GitHub API、README、源码浅克隆、rig/workspace/server/player 全量核对）。
2. 数据模型与纯渲染引擎（`engine.js` / `core.js`）。
3. 六阶段界面与交互（`studio.js` / `motion.js` / `studio.css`）。
4. 导出打包与独立播放器（`exporter.js` / `build.mjs` / `player.html`）。
5. 启动 `node server.mjs`，用浏览器逐阶段点击验证：导入 → 编辑 → 绑定 → 动作 → 预览 → 导出 → 回导，确认控制台无错误、导出文件可解压、播放器可独立运行。
6. 建立可累积回归资产（`tests/harness.mjs` 的 Node `vm` 沙箱 + `tests/run.mjs` 断言 + `tests/bench.mjs` 基准 + `tests/server.test.mjs` 服务黑盒），随后做 33 轮迭代完善（第 33 轮为技术评估后的「一致性收尾」）。
7. 交付 `README.md` + `docs/IMPLEMENTATION.md` + `docs/ITERATIONS.md` + 应用入口 + 测试套件。

## 五、验证结果

### 5.1 首版（2026-11-15）

启动 `node server.mjs` 后在 Chromium 内核浏览器逐项验证：

- **界面**：六阶段步骤条、引导卡、图层树、参数控制台、绑定曲线、表情卡、动作列表、时间轴波形与事件菱形、导出卡片均正常渲染；窄窗口下姿态控制台自动变为底部横向滑杆条。
- **渲染**：示例角色在 1024×1024 画布上采样 242/576 个非透明点；纯净播放器采样 169/400 个非透明点，独立渲染成功。
- **自动化自检**：`http://127.0.0.1:8797/?selftest=1` 返回 **`SELFTEST PASS 30/30`**，覆盖示例工程结构、参数求值与 clamp、透明快照像素、ZIP 写读往返、自包含播放器在 `srcdoc` 中真实执行、六个面板渲染、单图自动分层（含闭眼 / A·I·O 差分）、工程规范化往返、`.yxavatar` / `.mavatar` / JSON 三种导出产物的文件体积与文件名。
- **缺陷修复记录**：① 快照 / 导出在图片解码完成前会产出空画面 → 新增 `ImageCache.ready()` 闸门，所有导出前等待素材；② 腮红参数越大越淡 → 修正 alpha 绑定曲线方向；③ 眉毛参数默认绑到整张脸造成误位移 → 保留给独立眉毛图层手动绑定；④ 窄窗口隐藏姿态控制台 → 改为底部横向滑杆条；⑤ 独立播放器 JSON 中的 `<` 转义，避免脚本提前闭合。

### 5.2 最终版本（33 轮迭代后）

- **离线回归**：`node tests/run.mjs` → **`TESTS PASS 59/59`**。断言覆盖参数钳制、绑定曲线 / 轨道、解算与条带形变、ZIP 读写与损坏包、残缺工程归一化、播放器模板语义与**纯净播放器帧循环真实执行**、配音外置与回导、本机快照配额策略与载入归一化、音频元素随工程同步、**撤销栈音频引用共享**、**波形包络线性插值与静音段**、**灵敏度 0 与非法事件字段**、**默认动作在归一化 / UI / 角色包 / 独立播放器 / 纯净播放器帧循环中的贯通与无动作对照**、**时间轴末尾事件与时长收敛**、六面板渲染、静态服务 HTTP 规范、交付清单一致性（轮次与断言数由闸门动态反查文档，不再写死），以及轮 33 新增的 10 条行为断言：CRC 篡改必拒 / CRC=0 兼容、三处成品在沙箱中真实跑帧后 `lastLive` 逐键相等、眨眼幅度与眯眼不跳变、回导瞬时状态清空、大配音快照与 `dirty` 三态、公共驱动的开关与确定性眨眼、背景三色、视图偏好分层、脏 `dataUrl`。
- **浏览器自检**：`?selftest=1` → **`SELFTEST PASS 32/32`**（新增「播放器尊重工程设置」与「配音波形口型」两项，后者会在 `srcdoc` 中真实运行独立播放器并读取 `__RuiCPlayer.lastLive`）。
- **纯净播放器**：`player.html?debug=1` → `PLAYER OK pixels=169`；独立播放器与包内播放器均能在 `file://` / 本地服务下独立渲染。
- **性能**：静止画面按需重绘（450 frames / 1 draw），实时预览绘制与帧数 1:1；有序关键点零分配、参数表 `WeakMap` 缓存、透明图层短路、刷新事件去重。
- **交付一致性**：`index.html` / `player.html` 引用的静态资源全部存在，`js/engine-source.js` 与 `js/engine.js` 字节级同步，文档中的命令与自检数字与实测一致。
- **一致性收尾（轮 33）**：新增 `E.liveFor` / `E.blinkActive` / `E.backgroundColor`（WebM 与两个播放器唯一的实时驱动与背景映射）、`LF.persistLocal`（自动 / 关页 / 手动保存唯一入口）、`LF.setViewPref`（视图偏好标记脏但不进撤销栈）、`ZIP.read` 的 CRC32 校验；工程 schema 与导出格式均未改变。评估依据、实施清单、红→绿证据与仍存边界见 `docs/TECHNICAL_REVIEW.md` §8。

逐轮目标、改动、理由与自检结果见 [`docs/ITERATIONS.md`](ITERATIONS.md)。

## 六、已知限制

- 条带形变是二维近似，不等价于 Cubism 的三角网格 / 变形器；大幅转头仍会露出单图未提供的遮挡区域，需要在「绘制」或外部素材中补绘。
- 摄像头面部追踪需要 MediaPipe WASM 与模型文件（约 8 MB），本版本保留扩展位，默认用鼠标视线跟随替代；麦克风与音频分析走 Web Audio，完全本地。
- WebM 的 Alpha 通道支持取决于浏览器编码器；导出时如实提示，不宣称所有剪辑软件都兼容。
- ZIP 采用 store（不压缩）以便纯 JS 实现；素材较大时包体积会大于 RuiC-2D 的 deflate 包。
- 导出的播放器不播放配音（浏览器自动播放策略，且避免把音频二进制塞回单文件 HTML），只按 500 点离线波形包络复现口型；需要声音请使用角色包内 `audio/` 的原始文件另配媒体源。
- `localStorage` 约 5 MB 配额：超过 400 KB 的配音不随本机自动保存保存，重新载入需从 `.yxavatar` 恢复；工程 JSON 仍含完整配音 base64，单文件体积随之增大。
