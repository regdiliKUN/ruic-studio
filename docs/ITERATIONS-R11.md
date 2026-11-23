# RuiC Studio · 第十一轮迭代台账（ITERATIONS-R11）

> 起点：第十轮末（`TESTS PASS 147/147`、验收 14/14、浏览器自检 4/4）。
> 本轮聚焦**从未审查的本地静态服务、构建/EXE 打包内部、长会话资源管理**。
> 保持六阶段流水线、工程 schema、`.yxavatar` 格式、零依赖服务、渲染算法整体结构不变。

## 前言：本轮新发现（均可复现）

### A. 本地静态服务（server.mjs）
1. 符号链接跟随：`path.resolve` 只做词法检查，`stat/readFile` 跟随链接，应用目录内的 junction 可读目录外文件。
2. HEAD 也读入整个文件；缺 Range 支持。（已验证路径穿越本身不可复现——URL 解析器先行归一化。）

### B. 构建与 EXE 打包（build.mjs / build-exe.mjs / sea-entry.js）
3. 构建失败先摧毁旧 EXE 再留下一个 87MB 的裸 node.exe（注入失败时）——破坏性失败。
4. `RUIC_PORT=abc/70000` 抛未捕获 RangeError 打印堆栈。
5. `build.mjs` 非原子写：中途失败留下截断的 engine-source.js。
6. 桌面路径用 USERPROFILE+Desktop，忽略 OneDrive/重定向桌面。
7. U+2028/U+2029 未转义（潜伏）；browser-selftest 复用已有服务时不重建引擎（可漂移）。

### C. 长会话资源管理（motion.js / engine.js / app.js）
8. 工作台 toggleMic 无 micPending 守卫，与两个播放器不一致——授权期间连点泄漏 MediaStream。
9. ImageCache 是强引用 Map，跨工程 prepare 只加不清——反复换工程内存单调增长。
10. 可见性切换可产生并行双 rAF 循环（无 cancelAnimationFrame）——CPU 翻倍。

以下逐轮修复并验证。

---

## 迭代记录（共 20 轮，R01–R20）

| 轮 | 目标（维度） | 具体改动 | 改进理由 | 自检结果 |
| --- | --- | --- | --- | --- |
| R01 | 符号链接跟随（正确性/安全） | `realpath(full)` 与 ROOT 的真实路径再比对 | 词法 resolve 拦不住目录内 junction 指向外部 | r11 探针 S1 红→绿 |
| R02 | HEAD 读全文件（性能） | HEAD 用 `st.size` 作 Content-Length，跳过 readFile | 大音频/WebM 的 HEAD 请求白白读整文件 | SERVER 18/18 |
| R03 | EXE 构建破坏性失败（完整性） | 先复制/注入到 TMP_EXE，全成功后原子 rename | 注入失败会先摧毁旧 EXE、留下 87MB 裸 node.exe | B1 转绿 |
| R04 | RUIC_PORT 崩溃（边界/可读性） | 校验 1–65535 整数，否则中文提示并退出 | `=abc` 抛未捕获 RangeError 打印堆栈 | B2 转绿 |
| R05 | build 非原子写 + U+2028（正确性） | 临时文件 + rename；显式转义 U+2028/2029 | 中途失败留下截断源码；潜伏的 script 解析风险 | B3/B5 转绿 |
| R06 | 桌面路径（正确性） | 用 `[Environment]::GetFolderPath('Desktop')` | USERPROFILE+Desktop 忽略 OneDrive/重定向桌面 | B4 转绿 |
| R07 | 工作台麦克风竞态（一致性） | 加 `M.micPending` 守卫，与两个播放器一致 | 授权期间连点泄漏 MediaStream、指示灯常亮 | R1 转绿 |
| R08 | ImageCache 无界累积（性能/完整性） | prepare 淘汰当前工程不再引用的 map/pending/failed 项 | 强引用 Map 跨工程只加不清，反复换工程内存单调增长 | R2 转绿 |
| R09 | 并行双 rAF（性能） | 引入单一 `rafId` + `scheduleFrame()`，隐藏时 cancel | 快速隐藏→恢复会留下两条帧循环，CPU 翻倍 | R3 转绿 |
| R10 | 浏览器自检引擎漂移（一致性） | selftest 启动前显式 `build()` | 已有服务不会重建，改了 engine.js 仍跑旧源码假绿 | r11 断言覆盖 |
| R11 | 二次写头崩溃（边界） | catch 中检测 `headersSent`/`writableEnded`，已发送则 destroy | 流式中途出错再 writeHead 会抛未捕获异常 | r11 断言覆盖 |
| R12 | MIME 覆盖不足（完整性） | 补 .woff2/.m4a/.mp4/.zip/.ico 等 | 回落 octet-stream + nosniff 会让媒体/字体被拒 | r11 断言覆盖 |
| R13 | R11 修复无护栏（完整性） | 新增 8 条断言（服务/构建/麦克风/缓存/帧循环） | 锁定 R01–R09 | TESTS 147→155 |
| R14 | 三条尾部护栏（完整性） | 新增 selftest 重建/headersSent/MIME 断言 | 锁定 R10–R12 | TESTS 155→158 |
| R15 | R11 探针纳入验收（完整性） | verify 增加 R11 步骤（15 项） | 否则探针不被 enforcing | verify 15/15 |
| R16 | README 数字与迭代链（一致性） | 158/158、59,578 字节、15 项、R11 台账与探针指针 | 多轮后文档滞后 | 文档闸门全绿 |
| R17 | R11 红探针（完整性） | 新增 `tests/r11-red-probe.mjs`（9 项） | 修复前 0/9，提供可重复证据 | R11 PROBE 9/9 |
| R18–R20 | 全量验收 | verify 15 项 + 双服务黑盒 + 浏览器 + r3~r11 探针 | 端到端确认无回归 | 全部通过 |

## 无法找到优化点的轮次（诚实记录）

- **路径穿越**：实测 URL 解析器在 `decodeURIComponent` 前已折叠 `.`/`..` 并截断到根，多重编码/NUL/反斜杠变体均不可绕过——
  验证后确认非缺陷，未做无意义改动。
- **历史栈 40 快照含 base64**：单栈偏重但有界，audio 以不可变字符串共享，`setProject` 清栈后可 GC——非无界泄漏，不改。
- **监听器重复注册**：`wire()/M.init()/T.initStage()` 均只在 boot 调用一次，innerHTML 重建时旧 DOM 监听器随节点回收——
  全仓虽无 `bus.off`，但实际路径不会重复绑定，不改。
- **Audio/Sprite 生命周期**：音频用 data: 非 blob: 无需 revoke；离屏 canvas 与 WeakMap sprite 缓存均可 GC——已排除。
- **Range 请求**：播放器明确不播音频（用 peaks 口型），本地单机场景收益极低——不改。

## 最终版本相对初始版本（第十轮末）的整体提升

| 维度 | 初始 | 最终 | 提升 |
| --- | --- | --- | --- |
| 正确性 | symlink 可越界读取；构建失败毁 EXE；端口非法崩溃；桌面路径错位 | 全部修复 + 断言 | 服务与分发链路可靠 |
| 完整性 | 147 断言、14 项验收、无服务/构建探针 | 158 断言、15 项验收、R11 探针 9/9 | 服务/构建首次纳入护栏 |
| 可读性 | 端口错误打印 Node 堆栈；mime octet-stream | 中文提示；正确 MIME | 故障可诊断 |
| 性能 | HEAD 读全文；ImageCache 只增不减；双 rAF | HEAD 跳读；缓存淘汰；单帧调度 | 长会话内存与 CPU 可控 |
| 边界情况 | headersSent 二次崩溃；连点麦克风；U+2028 潜伏 | 全部加守卫 | 异常路径安全 |
| 一致性 | 工作台麦克风无守卫；selftest 可用旧引擎 | 三端一致；自检前强制重建 | 预览即所得、自检可信 |

**稳定性声明**：六阶段流水线、工程 schema、`.yxavatar` 格式、零依赖服务与渲染算法整体结构均未改动；
本轮改动集中在安全校验、构建原子性、资源生命周期与验收护栏，均为缺陷修复。
