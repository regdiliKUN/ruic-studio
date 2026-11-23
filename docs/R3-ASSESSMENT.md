# RuiC Studio · 第三轮独立技术评估（R3）

> 评估日期：2026-11-18　范围：`RuiC-Studio-Package/`（零依赖，约 7,100 行源码）
> 视角：资深软件架构师 + 代码审查专家
> 方法：6 名独立审查者分维度逐行复核 + Node vm 沙箱实测 + 全量验收基线复跑
> 基线：`node tools/verify.mjs` 全部 5 项通过；`TESTS PASS 55/55`；`SERVER TESTS PASS 18/18`；`engine-source.js` 50,393 字节
> **执行结果**：完成 112 轮可验证优化（R01–R112），断言 55→86，浏览器自检 32/32 + PLAYER OK；全部 5 项验收 + 真机自检通过。逐轮记录见 `docs/ITERATIONS-R3.md`。

---

## 0. 总体判断

项目骨架（六阶段流水线 + 单一工程 schema + 纯渲染引擎 + `.yxavatar` 无损归档 + 零依赖本地服务）**是健康的，不需要重写**。但前两轮报告"已充分优化、建议停止"的结论**过于乐观**：本轮独立审查发现了至少 28 个可复现的真实缺陷，集中在**安全（存储型 XSS / 输入校验）**、**状态一致性（撤销脏标记 / 载入失败吞错）**、**时间基准（三套时钟）**和**测试可信度（自证式断言 / 文档数字失真）**四类。这些不是风格偏好，而是会影响用户数据与应用行为的实际问题。

因此本轮按用户要求执行 **≥100 轮可验证优化**，每轮都留下"发现 → 优化 → 影响 → 效果 → 验收"记录。禁止凑数式改动；每一轮都必须能通过回归断言或可复现实验证明其价值。

---

## 1. 架构设计

| 编号 | 发现 | 严重度 | 位置 |
| --- | --- | --- | --- |
| A-1 | 脚本加载顺序隐式耦合：`core.js` 顶部 `var E = LF.engine` 在加载期捕获；`engine-source.js` 是 `engine.js` 的双份维护，靠 `build.mjs` 同步 | 中 | `core.js:5` |
| A-2 | `LF.normalizeProject` 由 `exporter.js` 反向注入 `core.js`，缺少守卫，脚本重排会静默跳过归一化 | 中 | `core.js:533`/`exporter.js:575` |
| A-3 | `LF.state`（瞬时）与 `LF.project`（工程）混在一个命名空间，`setProject/undo/redo` 的状态重置靠多处手工同步 | 中 | `core.js:370-490` |
| A-4 | 新增事件类型/通道/阶段需改 3-5 处散落的常量表（`EVENT_KINDS`/`EVENT_TYPES`/`CHANNELS`/硬编码 `6`） | 低 | 多文件 |

## 2. 代码质量

| 编号 | 发现 | 严重度 | 位置 |
| --- | --- | --- | --- |
| Q-1 | `undo`/`redo` 恢复工程后未置 `dirty`，"编辑→保存→撤销→关页"必丢撤销结果 | **高** | `core.js:470-489` |
| Q-2 | `loadLocal` 的 catch 一律 `return null`，损坏存档被静默丢弃后由示例工程覆盖 | **高** | `core.js:549` |
| Q-3 | `bus.emit` 把监听器异常仅 `console.error` 吞掉，change→refresh 抛错时 UI 静默停更 | 中 | `core.js:368` |
| Q-4 | 舞台拖拽在 pointerdown 用空 `mutate` 压快照，一次拖拽产生 2 条历史且中间态不一致；空拖也压栈 | 中 | `studio.js:378/384/393` |
| Q-5 | 滑杆 `setParam` 不进撤销栈，语义等价的"应用表情"却进栈，Ctrl+Z 撤不到参数 | 中 | `studio.js:165` |
| Q-6 | 死代码：`E.round`、`state.live/micLevel/paramsCollapsed/recording`、`canvas.background` 双真源 | 低 | 多文件 |
| Q-7 | `U.uid` 仅用 `Math.random().toString(36).slice(2,9)`（约 32 bit），理论上可碰撞 | 低 | `core.js:16` |

## 3. 性能

| 编号 | 发现 | 严重度 | 位置 |
| --- | --- | --- | --- |
| P-1 | 时间基准三套并存：工作台/播放器用 `dt=min(.05,now-last)` 累加，WebM 用绝对时钟；后台节流时 10 秒真实时间工作台只走 0.5s | **高** | `app.js:65`/`player.html:49`/`exporter.js:263` |
| P-2 | 静止帧仍每帧 `E.resolve`（约 14µs/次）+ 逐帧拼渲染签名字符串 | 中低 | `app.js:89/16-23` |
| P-3 | 无 `visibilitychange` 节流，离屏仍全速 rAF | 中低 | `app.js:155` |
| P-4 | 曲线控制点上限 512，512 点约 672ns/call（3 点的 27×）；满配 30 绑定约 20µs/帧 | 低 | `engine.js:121`/`exporter.js:460` |
| P-5 | `MediaRecorder`/`AudioContext`/AnalyserNode 资源未释放；播放器每次开麦 new AudioContext 不 close | 中 | `motion.js:16`/`exporter.js:93`/`player.html:43` |

## 4. 安全性

| 编号 | 发现 | 严重度 | 位置 |
| --- | --- | --- | --- |
| **S-1** | **存储型 XSS**：`normalize()` 只校验 id 非空字符串，渲染时把 id 原样拼进 `data-*`/`value` 属性。恶意角色包可注入 `x" onmouseover="alert(1)` 并在 localhost/file:// 源执行脚本 | **高** | `studio.js:158,160,547,548,670,675,677`/`motion.js:305,307,310,312,316,322` |
| S-2 | `source.width` 拼入 `<span>` 可注入事件属性；`source.name` 非字符串时 `.slice()` 抛错致面板白屏 | 中 | `studio.js:495-496`/`exporter.js:564` |
| S-3 | `safeImageSrc` 正则 `^data:image/[^;,]+;base64,` 头之后未校验 base64 字符集，可夹带 `" onerror=` | 中 | `exporter.js:354` |
| S-4 | ZIP 读侧中央目录与本地头不交叉核对；CRC=0 跳过校验；重名条目后者静默覆盖 | 中 | `core.js:229-249` |
| S-5 | 以用户输入为 key 的字典（`pmap`/`vals`/`paramMap`）用 `{}`，`__proto__` 作 id 会走原型链造成选中态/绑定判断错乱 | 中 | `exporter.js:443,472`/`engine.js:160` |
| S-6 | `parts/params/bindings/sprites/warp.points/expressions/motions` 无长度上限，万级图层导入后每帧全量遍历卡死 | 中 | `exporter.js:389-495` |
| S-7 | `player.html?bg=` 直接写入 `body.style.background`，可注入 `url(http://attacker/)` 造成外链追踪 | 低 | `player.html:20`/`exporter.js:81` |
| S-8 | 下载文件名未过滤 CRLF/控制字符 | 低 | `exporter.js:13` |
| S-9 | 导出 HTML 的 `__PROJECT__` 未转义 U+2028/U+2029（现代浏览器不可利用，纵深防御） | 低 | `exporter.js:131` |
| S-10 | `server.mjs` 无 Host 白名单，DNS rebinding 可读静态文件（无状态变更接口，影响低） | 低 | `server.mjs:62` |

## 5. 可维护性

| 编号 | 发现 | 严重度 | 位置 |
| --- | --- | --- | --- |
| M-1 | `tests/run.mjs` 大量 `readFileSync+indexOf` 自证式断言：验证"源码写了某行"而非"行为正确" | **高** | `run.mjs:449-465` 等 |
| M-2 | `blinkActive(t)===blinkActive(t)`、`liveFor(...)===liveFor(...)` 是自证式同值比较，恒真 | **高** | `run.mjs:446/463` |
| M-3 | `harness.mjs` 的 `addEventListener(){}` 空实现使全部指针/滚轮/拖放交互零覆盖；`imageData` 声明后未接入 | 中 | `harness.mjs:101/192` |
| M-4 | 文档数字失真：`docs/TECHNICAL_REVIEW.md` §8.5 声称 59/59 与"真实跑帧逐键比对"，实际为 55/55 且断言是正则字符串 | 中 | 文档 |

## 6. 可扩展性

| 编号 | 发现 | 严重度 | 位置 |
| --- | --- | --- | --- |
| X-1 | 参数解算 `switch(b.channel)` 硬编码 10 通道，新增通道需改 `CHANNELS`+`solve`+空白变换三处 | 低 | `engine.js:333`/`studio.js:631` |
| X-2 | 阶段数 `6` 硬编码 4 处，新增阶段需逐一改 | 低 | `core.js:554`/`app.js:46` 等 |
| X-3 | 导出物类型写死在 `EXPORT_ITEMS`，新增导出格式需改 UI + exporter + selftest 三处 | 低 | `motion.js:489` |

---

## 7. 优化优先级与分批计划

- **第 1 批（P0 安全/数据）**：S-1 ~ S-6、Q-1、Q-2 —— 存储型 XSS、工程数据完整性、撤销/载入丢数据。
- **第 2 批（P0 一致性）**：P-1 时间基准统一、M-1/M-2 自证断言改行为断言。
- **第 3 批（P1 质量）**：Q-3/Q-4/Q-5、S-7~S-10、P-5 资源释放。
- **第 4 批（P2 性能/可维护性）**：P-2/P-3、M-3 harness 能力、Q-6 死代码。
- **第 5 批（P3 可扩展性）**：X-1/X-2/X-3 常量表收敛。

逐轮执行记录见 `docs/ITERATIONS-R3.md`。每轮必须通过 `node tests/run.mjs` 或可复现实验验证，文档闸门数字由代码反查同步。
