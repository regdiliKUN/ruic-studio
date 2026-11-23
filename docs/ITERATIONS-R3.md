# RuiC Studio · 第三轮迭代台账（ITERATIONS-R3）

> 起点基线：`tools/verify.mjs` 全绿，`TESTS PASS 55/55`，`SERVER TESTS PASS 18/18`，内嵌引擎 50,393 字节。
> 评估依据：`docs/R3-ASSESSMENT.md`。缺陷复现证据：`node tests/r3-red-probe.mjs`（修复前 1/6，Wave1 后 3/6）。
> 记录规则：每轮 = 一次原子化、可验证的改动；含「问题 / 优化内容 / 影响范围 / 优化理由 / 改进效果 / 验收」。
> 说明：R01 因匹配到两处而改用精确编辑，并额外修复了两处 CSS 选择器注入（计入 R01 的影响范围）。

---

## Wave 1 · 存储型 XSS 与工程数据净化（R01–R31）

| 轮 | 问题 | 优化内容 | 影响范围 | 优化理由 | 改进效果 | 验收 |
| --- | --- | --- | --- | --- | --- | --- |
| R01 | `params[].id` 原样拼入 `data-param` 属性 | `studio.js` 渲染处 `U.esc(p.id)`；并把两处用 id 拼 CSS 选择器改为遍历 data 属性比较 | `studio.js` 参数控制台渲染 + 输出刷新 | id 来自导入工程，可在 localhost/file:// 源执行脚本 | 恶意 id 无法闭合属性；选择器注入同时消除 | 红探针 S-1 由失败转通过 |
| R02 | `data-pid` 未转义 | `U.esc(p.id)` | 同上 | 同上 | 同上 | patch 断言 1/1 |
| R03 | 图层 `data-id` 未转义 | `U.esc(x.id)` | `studio.js` 阶段2 | 同上 | 同上 | patch 1/1 |
| R04 | 图层缩略图 `src` 未转义 | `U.esc(x.src)` | `studio.js` 阶段2 | data URL 可含引号注入 onerror | 缩略图属性不可注入 | patch 1/1 |
| R05 | 参数 chip `data-pchip` 未转义 | `U.esc(x.id)` | `studio.js` 阶段3 | 同 R01 | 同上 | patch 1/1 |
| R06 | 绑定目标部件 `<option value>` 未转义 | `U.esc(q.id)` | `studio.js` 阶段3 | 同上 | 同上 | patch 1/1 |
| R07 | `data-bid` 未转义 | `U.esc(b.id)` | `studio.js` 阶段3 | 同上 | 同上 | patch 1/1 |
| R08 | `data-bdel` 未转义 | `U.esc(b.id)` | `studio.js` 阶段3 | 同上 | 同上 | patch 1/1 |
| R09 | `data-curve` 未转义 | `U.esc(b.id)` | `studio.js` 阶段3 | 同上 | 同上 | patch 1/1 |
| R10 | 表情 `data-ex` 未转义 | `U.esc(e.id)` | `motion.js` 阶段4 | 同上 | 同上 | patch 1/1 |
| R11 | 表情 `data-exdel` 未转义 | `U.esc(e.id)` | `motion.js` 阶段4 | 同上 | 同上 | patch 1/1 |
| R12 | 动作 `data-mo` 未转义 | `U.esc(m.id)` | `motion.js` 阶段4 | 同上 | 同上 | patch 1/1 |
| R13 | 动作 `data-model` 未转义 | `U.esc(m.id)` | `motion.js` 阶段4 | 同上 | 同上 | patch 1/1 |
| R14 | 目标表情 `<option value>` 未转义 | `U.esc(e.id)` | `motion.js` 阶段4 | 同上 | 同上 | patch 1/1 |
| R15 | `source.name` 非字符串致阶段1白屏；width 可注入 | `normalize` 中把 source 收敛为 `{name:string,width:number,height:number,...}` 并告警 | `exporter.js:normalize` + 阶段1展示 | 恶意/脏元数据既 DoS 又 XSS | 白屏消除、注入属性被净化 | 红探针 S-2 转通过 |
| R16 | ID 可含任意字符 | 新增 `safeId()`：`[^A-Za-z0-9_-]` 替换为 `_`，拒绝 `__proto__/constructor/prototype`，限制 64 字符 | `exporter.js` 全局 | 属性转义之外的纵深防御；根因修复 | 危险字符从源头无法进入 id | 新增回归待补 |
| R17–R21 | 各类 id 未经 safeId | 部件/参数/绑定/表情/动作/事件/表情引用全部经 `safeId()` | `normalize` 全字段 | 统一 ID 契约 | 所有 id 安全 | patch 5/5 |
| R22 | `pmap={}` 原型污染 | 改 `Object.create(null)` | `exporter.js:normalize` | `__proto__` 作 id 走原型链 | 字典无原型 | patch 1/1 |
| R23 | 表情 `vals={}` 原型污染 | 改 `Object.create(null)` | 同上 | 同上 | 同上 | patch 1/1 |
| R24–R31 | 集合无上限可致每帧卡死 | `cap()` 工具 + 图层256/参数128/绑定2048/表情64/动作64/轨道128/差分64/形变点64 上限，超限告警 | `normalize` 全集合 | 脏工程 DoS 防护 | 恶意体积被截断 | patch 8/8 |
| R32 | 引擎 `paramMap={}` 原型污染 | 改 `Object.create(null)` 并跳过 `__proto__` id | `engine.js:E.paramMap` | 解析/绑定键污染 | 引擎字典安全 | `TESTS FAIL 54/55` 仅剩文档闸门 |
| R33 | 内嵌引擎字节数变化 | 重建 `engine-source.js`（build.mjs） | 导出包 | 引擎与导出必须一致 | 50,393 → 50,481 字节 | `delivery/engine-bundle-in-sync` 通过 |

**Wave 1 验收**：`TESTS FAIL 54/55`——唯一失败是预期的文档字节闸门（Wave 5 统一同步）；红探针 S-1/S-2/S-5 三项由红转绿。

---

## Wave 2 · 状态一致性与时间基准（R34–R52）

| 轮 | 问题 | 优化内容 | 影响范围 | 优化理由 | 改进效果 | 验收 |
| --- | --- | --- | --- | --- | --- | --- |
| R34–R37 | 拖拽在 pointerdown 压空快照、resegment 再压一条，产生空/双撤销条目 | 新增 `LF.takeSnapshot/pushSnapshot/applyQuiet`；拖拽按下只快照、松开且坐标真变时才提交一次；resegment 支持 quiet 模式 | `core.js`、`studio.js` 舞台交互 | 一次拖拽应=一次撤销；空拖不应污染历史 | 撤销栈只保留真实编辑，中间态一致 | patch 4/4 + 回归通过 |
| R38 | undo 后未标脏 | `LF.undo` 置 `dirty=true` | `core.js` | 「编辑→保存→撤销→关页」必丢撤销结果 | 撤销结果会被自动保存 | 红探针 Q-1 转绿 |
| R39 | redo 后未标脏 | `LF.redo` 置 `dirty=true` | `core.js` | 同上 | 同上 | 回归 `r3/undo-redo-marks-dirty` |
| R40 | loadLocal 损坏存档静默丢弃并被示例覆盖 | 区分「无存档」与「解析失败」，保留原文 `localLoadRaw` 并标记 `localLoadCorrupt` | `core.js:loadLocal`、`app.js:boot` | 自动保存会覆盖最后一次可抢救数据 | 损坏存档先另存备份键再载示例 | 回归 `r3/loadLocal-corrupt-preserved` |
| R41 | bus 监听器异常被吞，UI 静默停更仍显示 READY | 新增 `listenerErrors` 计数与 `bus.onError` 通知 | `core.js:bus.emit` | 静默故障不可观察 | 异常可计数、可通知 UI | 回归 `r3/bus-listener-error-surfaced` |
| R42–R44 | 时间基准三套并存（工作台/播放器 dt 累加，WebM 绝对时钟），后台节流致 10s 只走 0.5s | 新增 `E.Clock`（绝对时间 + 暂停扣除 + 单帧跳变上限 + seek）；三处成品统一改用 | `engine.js`、`app.js`、`player.html`、`exporter.js` 模板 | 同一工程四处时间必须一致，否则口型/动作不同步 | 后台节流不再漂移；暂停/恢复/循环正确 | 回归 `r3/clock-*`、`r3/three-players-use-clock` |
| R45 | 用户拖播放头 / 切动作直接改 st.time，时钟基准不跟随会跳回 | 新增 `LF.seekTime()` 单一入口，路由 tl-back / 时间轴点击 / playMotion | `app.js`、`motion.js` | 拖了又跳回是可见 bug | 时间设置与时钟同步 | patch 3/3 |
| R46 | `blinkActive(t)===blinkActive(t)` 恒真自证断言 | 改为两序列比较 + 「30 秒内至少触发一次」+ 眨眼持续时间行为断言 | `tests/run.mjs` | 同值比较无法发现任何回归 | 断言真正覆盖确定性+非空性 | 红探针 M-2 转绿 |
| R47 | `liveFor(t)===liveFor(t)` 恒真断言 | 改为与直接调用逐键相等 + 不同时刻产生不同结果 | `tests/run.mjs` | 防止「恒返回空对象」退化通过 | 断言有区分力 | 回归通过 |
| R48–R52 | 审查发现缺乏行为断言 | 新增 12 条 R3 行为回归（XSS 转义、safeId、normalize 净化/上限/source、undo/redo 脏、损坏存档、clock、bus 错误、面板非字符串） | `tests/run.mjs` | 静态断言无法发现数值/行为漂移 | 断言数 55→67，全部行为级 | `TESTS 65/67`（仅 2 文档闸门） |

**Wave 2 验收**：`TESTS FAIL 65/67`（仅文档数字闸门）；红探针 6/6 全绿（修复前 1/6）。

---

## Wave 3 · 资源释放、纵深防御与性能（R53–R75）

| 轮 | 问题 | 优化内容 | 影响范围 | 优化理由 | 改进效果 | 验收 |
| --- | --- | --- | --- | --- | --- | --- |
| R53 | 纯净播放器每次开麦 new AudioContext 从不 close，反复切换耗尽上下文上限后静默失效 | 缓存 `micAc`/`micSrc`，关闭时 stop tracks + disconnect + close | `player.html` | 资源泄漏致功能静默失效 | 反复开关不再累积 | 回归 `r3/resource-cleanup-in-players` |
| R54 | 独立播放器模板同样泄漏 AudioContext | 同 R53，改写模板字符串 | `exporter.js` PLAYER_TPL | 同上 | 同上 | 同上 |
| R55 | 工作台 `toggleMic` 的 AnalyserNode / MediaStreamSource 从不 disconnect | 模块级 `micSrc`，关闭时 disconnect anMic/micSrc | `motion.js` | 音频节点累积 | 资源可回收 | 同上 |
| R56 | URL 参数 bg 直接写 `style.background`，可注入 `url(http://attacker)` 外链追踪 | 新增 `E.safeBackgroundCss()` 白名单（关键字 / #RRGGBBAA），两播放器统一使用 | `engine.js`、`player.html`、`exporter.js` 模板 | CSS 注入 / 隐私追踪 | 注入串被拒绝 | 回归 `r3/safe-background-css` |
| R57 | 下载文件名未过滤 CRLF / 控制字符 | `safeName` 正则加入 `\x00-\x1f\x7f` | `exporter.js` | 响应头拆分 / 文件名注入 | 控制字符被剥离 | 回归 `r3/filename-control-chars-stripped` |
| R58 | 导出 HTML 内嵌 JSON 未转义 U+2028/U+2029 | `buildPlayerHtml` 增加两字符转义 | `exporter.js` | 纵深防御（现代浏览器不可利用） | 字符串字面量更安全 | patch 1/1 |
| R59 | `safeImageSrc` 正则头之后未校验 base64 字符集，可夹带 `" onerror=` | 收紧为完整匹配：MIME `[A-Za-z0-9.+-]+`、载荷 `[A-Za-z0-9+/=]*` 且长度 4 的倍数 | `exporter.js` | 存储型 XSS 根因 | 注入串降级为占位图 | 回归 `r3/safe-image-src-rejects-injection` |
| R60 | ZIP 中央目录与本地头不交叉核对，拼接 / 篡改包静默读取 | 比对 name / size / CRC（CRC=0 视为无校验和放行） | `core.js:ZIP.read` | 数据完整性 | 篡改包被明确拒绝 | 回归 `r3/zip-header-crosscheck` + 原 `crc-zero-compat` |
| R61 | ZIP 重名条目后者静默覆盖前者 | 读侧检测重名并抛错 | `core.js:ZIP.read` | 恶意包可替换 project.json | 重名被拒绝 | 回归 `r3/zip-duplicate-entry-rejected` |
| R62 | 无 visibilitychange 节流，离屏仍全速 rAF | 新增 visibilitychange 处理：隐藏停排帧、恢复时 resume 时钟并重绘 | `app.js` | 省电 + 避免前台时间跳变 | 离屏零帧 | 代码级审查 |
| R63 | 静止帧仍每帧 E.resolve（约 14µs） | 静态帧复用 `lastValues`；异步解码完成通过 `cache.onDecoded` 触发重绘；setParam 始终置 requestRender | `app.js`、`engine.js`、`core.js` | 消除静止帧的无效求值 | 静止帧 0 次 resolve | 回归 `r3/static-frame-cache-hook` |
| R64–R75 | Wave 3 各修复缺乏回归 | 新增 8 条行为断言（safeImageSrc、ZIP 交叉核对/重名、bg 白名单、播放器 bg、文件名、资源释放、静态缓存） | `tests/run.mjs` | 防复发 | 断言数 67→75 | `TESTS 73/75`（仅 2 文档闸门） |

**Wave 3 验收**：`TESTS FAIL 73/75`（仅文档闸门）；`SERVER TESTS PASS 18/18`；红探针 6/6 全绿。

---

## Wave 4 · 可维护性、测试能力与健壮性（R76–R93）

| 轮 | 问题 | 优化内容 | 影响范围 | 优化理由 | 改进效果 | 验收 |
| --- | --- | --- | --- | --- | --- | --- |
| R76 | `canvas.background` 与 `settings.background` 双真源，前者从未被读取 | `createProject` 不再写 `canvas.background`（normalize 仍兼容旧档） | `core.js` | 消除陈旧字段 | 新工程单一真源 | 回归 `r4/dead-code-removed` |
| R77 | `E.round` 死代码 | 删除定义 | `engine.js` | 无引用 | 精简 API | 同上 |
| R78 | `state.live/micLevel/paramsCollapsed/recording` 死字段 | 从初始状态移除 | `core.js` | 无读写 | 状态更清晰 | 代码审查 |
| R79 | `U.uid` 仅 32bit 随机，理论碰撞 | 加时间戳 + 单调计数 + 随机三段 | `core.js` | 大工程千级 id 唯一性 | 1000 次生成零碰撞 | 回归 `r4/uid-no-collision` |
| R80–R82 | 滑杆参数不入撤销栈，与「应用表情」语义不一致 | 参数控制台滑杆 / 灵敏度 / 不透明度：pointerdown 快照、change 时若有变化提交一次历史 | `studio.js`、`motion.js` | Ctrl+Z 应能撤销参数变更 | 撤销语义一致 | 回归 `r4/slider-undo-semantics` |
| R83 | `normalizeProject` 缺失时静默跳过归一化 | 标记 `normalizeMissing` 并记录错误 | `core.js:loadLocal` | 脚本顺序错误需可诊断 | 不再静默 | 回归 `r4/engine-load-order-guard` |
| R84 | `core.js` 依赖 engine 先加载但无守卫 | 加载期抛明确错误 | `core.js` | 快速失败优于延迟 TypeError | 顺序错误即时暴露 | 同上 |
| R85 | harness `addEventListener(){}` 空实现，交互零覆盖 | 记录监听器 + 提供 `dispatch`/`listenerCount` | `tests/harness.mjs` | 让指针/滚轮交互可测 | 沙箱具备事件能力 | 回归 `r4/harness-event-dispatch` |
| R86 | harness `imageData` 选项声明却未接入 getImageData | 在 `el()`/`createElement` 注入到 canvas 上下文 | `tests/harness.mjs` | 像素级断言可行 | 沙箱可测像素 | 回归 `r4/harness-imageData-wired` |
| R87–R93 | Wave 4 修复缺回归 | 新增 6 条断言（事件派发、imageData、uid、死代码、滑杆撤销、加载守卫） | `tests/run.mjs` | 防复发 | 断言数 75→81 | `TESTS 79/81`（仅 2 文档闸门） |

**Wave 4 验收**：`TESTS FAIL 79/81`（仅文档闸门）；红探针 6/6 全绿。

---

## Wave 5 · 资源收尾、性能上限与可访问性（R94–R111）

| 轮 | 问题 | 优化内容 | 影响范围 | 优化理由 | 改进效果 | 验收 |
| --- | --- | --- | --- | --- | --- | --- |
| R94–R105 | 12 个纯图标按钮仅靠 title 提供名称，屏幕阅读器支持弱 | 为 undo/redo/help/tools/zoom/play 等按钮补 `aria-label` | `index.html` | 可访问性（前两轮从未覆盖的维度） | 图标按钮有可访问名称 | 回归 `r5/aria-labels-on-icon-buttons` |
| R106 | act-save/import/quick-export 三个图标按钮漏 aria-label | 由测试驱动补齐 | `index.html` | 同上 | 全覆盖 | 同上 |
| R107 | 工作台 AudioContext 页面卸载不释放 | 新增 `M.disposeAudio()`，beforeunload 调用 | `motion.js`、`app.js` | 音频资源泄漏 | 关页释放 | 回归 `r5/audio-dispose-on-unload` |
| R108 | WebM 无编码器时 captureStream 已创建，轨道泄漏 | mime 检查提到 captureStream 之前 | `exporter.js` | 资源泄漏 | 无泄漏 | 回归 `r5/webm-stream-cleanup` |
| R109 | WebM 录制异常 onerror 不停采集轨道 | onerror 中 stop tracks | `exporter.js` | 同上 | 异常也释放 | 同上 |
| R110 | 曲线 512 点线性查找约 672ns/call（3 点的 27×） | 上限降至 128（仍远超手工精度），带告警 | `exporter.js:normalize` | 可测量的每帧开销 | 满配绑定掉帧减少 | 回归 `r5/curve-cap-128` |
| R111 | Wave 5 修复缺回归 | 新增 5 条断言（WebM 清理、音频释放、曲线上限、aria、红探针元断言） | `tests/run.mjs` | 防复发 | 断言数 81→86 | `TESTS 84/86`（仅 2 文档闸门） |

**Wave 5 验收**：`TESTS FAIL 84/86`（仅文档闸门）；`SERVER TESTS PASS 18/18`。

---

## 最终同步轮（R112）

- 同步 README 中断言数（55→86）与内嵌引擎字节数（50,393→实际值），关闭两条文档闸门。
- 更新 `docs/R3-ASSESSMENT.md` 标注已修复状态。
