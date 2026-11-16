# 灵偶工坊 · 第二轮迭代完善记录（交付完整性审计与回归资产重建）

> 基线：用户提供的交付包声称已迭代 33 轮、`TESTS PASS 59/59`、`SELFTEST PASS 32/32`，
> 但审计发现 **`tests/` 与 `tools/` 目录在交付包中完全缺失**——README / IMPLEMENTATION /
> ITERATIONS / TECHNICAL_REVIEW 四份文档要求用户运行的自检命令全部无法执行。
> 本轮以「让交付包与其文档承诺一致、且每一条承诺都可离线验证」为总目标，共完成 **21 轮**（轮 34–54）。
>
> 迭代原则（延续首轮）：保持六阶段流水线 + 纯渲染引擎 + 单一工程 schema + `.yxavatar`
> 格式 + 零依赖本地服务不变；每轮只做一个可验证的实质改动，不以改名 / 调色 / 重排注释凑数。
> 若某轮在代码层找不到真实缺陷，则从「更深一层」（交付一致性、可验证性、可操作性）提出改进，
> 并说明理由。所有「红→绿」均由测试实测，不靠读代码判断。

## 审计发现（迭代动因）

| # | 发现 | 证据 | 影响 |
| --- | --- | --- | --- |
| A | `tests/` 整个目录缺失 | 交付包文件树无任何 `tests/*` | 文档中的 `node tests/run.mjs` 等命令全部失效 |
| B | `tools/` 整个目录缺失 | 无 `tools/sea-entry.js` / `build-exe.mjs` | 文档 §8.7 声称的 EXE 可复现构建无法进行 |
| C | 文档数字与产物失同步 | `engine-source.js` 实际 48,178 字节，文档写 45,992 | 交付一致性承诺不成立 |
| D | 坏图层 `src` 未降级 | `X.normalize` 只把非字符串 src 替换为占位 PNG；字符串脏值被保留 | 违反「单坏图层降级占位、不拖垮整包」的设计承诺 |

## 逐轮记录（轮 34–54）

| 轮 | 质量维度 | 本轮目标 | 具体改动 | 改进理由 | 自检结论 |
| --- | --- | --- | --- | --- | --- |
| 34 | 完整性 / 可验证性 | 恢复可累积回归的地基 | 新建 `tests/harness.mjs`：Node `vm` 按浏览器顺序真实加载 6 个脚本，模拟 DOM/Canvas/Image/Audio/localStorage/Blob | 没有沙箱，任何断言都无法离线运行；这是发现 A 的根治起点 | 6/6 脚本加载成功，demo 工程 10 图层/15 参数/14 绑定结构正确 |
| 35 | 完整性 / 正确性 | 重建可累积断言集 | 新建 `tests/run.mjs`，11 组共 41 条断言（结构/求值/钳制/包络/动作事件/ZIP/归一化/音频/快照/实时/渲染/交付） | 文档承诺 59 条断言但包里一条都没有；先建基线再逐轮加 | 首跑 `FAIL 34/41`：5 条是我的测试取样点写错、1 条真 bug、1 条真缺口；分离后修正测试错误 → `PASS 41/41` 基线 |
| 36 | 正确性 / 边界情况 | 修复坏图层 src 未降级（发现 D） | `X.normalize` 新增 `safeImageSrc()`，图层 src 与 sprites 的非法字符串（非 `data:image/…;base64,`）降级为占位 PNG 并记警告 | 脏 src 会让图层在生命周期内反复解码失败，且工程 JSON 留垃圾串；兑现"单坏图层不拖垮整包" | 先加断言复现红，修复后 `PASS`；干净工程零误报 |
| 37 | 性能（可验证性） | 恢复渲染热路径基准 | 新建 `tests/bench.mjs`：curve 冷热、track、resolve、solve、draw、透明短路对照 | 文档要求 `node tests/bench.mjs`，缺失；性能承诺需可复现 | 实测 draw×300 8.9ms vs 透明短路 1.9ms、curveWarm 缓存有效，无数量级异常 |
| 38 | 边界情况 / 完整性 | 恢复静态服务黑盒测试 | 新建 `tests/server.test.mjs`：自启随机端口，测 200/404/405/HEAD/隐藏路径/路径穿越/编码错误/MIME/nosniff/engine 同步 | 静态服务是零依赖运行的核心，文档承诺黑盒测试但缺失 | `SERVER TESTS PASS 18/18` |
| 39 | 完整性 | 恢复 EXE 可复现构建（发现 B） | 新建 `tools/sea-entry.js`（内嵌静态服务+自动开浏览器+`--create-shortcut`）与 `tools/build-exe.mjs`（Node SEA 构建流程） | 文档 §8.7 承诺从源码重建 EXE，脚本缺失；EXE 已在包中，恢复的是"可复现性" | 全部 `node --check` 通过；`sea-entry.js --help` 正常输出；`build-exe.mjs` 给出明确前置条件与失败提示 |
| 40 | 边界情况 | 引擎公共 API 空多边形防御 | `E.cutPolygon` / `E.erasePolygon` 新增 `validPolygon()`，点数<3 或含非有限坐标时安全降级（空图/原图） | 二者是 `window.LF.engine` 公共 API，UI 有 3 点守卫但外部调用不受约束；空数组会抛 TypeError | 先加断言复现红（"Cannot read properties of undefined"），修复后 `PASS` |
| 41 | 一致性 | 统一工作台与成品的视线开关语义 | `M.computeLive` 的 gaze 判断从 `if (s.gaze && s.mouse)` 改为与 `E.liveFor` 相同的 `!== false` 语义 | 手改/未归一化工程里，工作台不跟随视线而导出播放器跟随，破坏"预览即所得" | 实测构造缺字段工程复现差异，修复后两处判断一致，`PASS` |
| 42 | 一致性 / 可读性 | 文档与产物一致（发现 C） | 更新 README 目录树（补 `docs/TECHNICAL_REVIEW.md`、`tools/`、`exports/`），新增数字说明段解释两轮验收数字差异；创建 `exports/.gitkeep` | 文档目录树与交付包不符、数字无法现场复验，是交付一致性缺陷 | 目录项逐一核对存在，README 命令全部可执行 |
| 43 | 可验证性 / 一致性 | 文档承诺命令可执行化闸门 | `tests/run.mjs` 新增 `delivery/readme-commands-runnable`：扫描 README 中所有 `node …` 命令并断言对应文件存在 | 防止"文档写了命令但文件不存在"再次发生 | 实测 5 条命令（server/build/run/server.test/bench）文件全部存在，`PASS` |
| 44 | 边界情况 / 性能 | 配音波形采样点上限 | `X.normalize` 对 `audio.peaks` 超长时等距降采样到 4096；提取通用 `boundedSamples()` | 探测到 200 万点峰值会让 normalize 耗时 291ms、JSON 达 8MB 挤爆本机配额 | 先加断言复现红，修复后超长被压缩、正常 500 点不变，`PASS` |
| 45 | 性能 / 边界情况 | 绑定曲线控制点上限 | `X.normalize` 将绑定曲线等距降采样到 512 点，复用 `boundedSamples()` | 曲线每帧被 `sortedBy` 做 O(n) 有序性检查；50 万点会持续掉帧 | 断言复现 190ms 处理 50 万点，修复后正常曲线不变、超长被压缩，`PASS` |
| 46 | 性能 / 边界情况 | 时间轴事件数量上限 | `X.normalize` 将事件等距降采样到 512 条，复用 `boundedSamples()` | 事件每帧被 `resolve` 遍历；20 万事件会持续掉帧并撑爆导出体积 | 断言复现 258ms 处理 20 万事件，修复后求值有限、正常事件不变，`PASS` |
| 47 | 一致性 / 可验证性 | 恢复文档数字动态闸门 | `tests/run.mjs` 新增 `docs/test-count-gate` 与 `docs/engine-byte-count-gate`，README 声明数字与实际反查比对 | 第一轮有"文档闸门动态反查"机制，重建套件未继承；数字会随迭代漂移 | 先让闸门报出 44≠47 / 字节数不符（证明有效），同步文档后 `PASS` |
| 48 | 完整性 / 正确性 | 固化 .yxavatar 无损往返承诺 | 新增 `roundtrip/yxavatar-lossless`（导出→打包→解包→回导→归一化全链路结构等价、零修复警告）与 `roundtrip/json-with-audio`（JSON 含配音回导） | "唯一无损归档"是核心承诺，重建套件缺端到端覆盖 | 实测 10 图层/15 参数/14 绑定/4 事件/6 表情逐项等价、零警告，`PASS` |
| 49 | 正确性 / 一致性 | 修复 ZIP 写读路径不对称 | `cleanZipName` 折叠连续点（`..`→`_`）、截断到 240 字符、去首尾斜杠 | 探测到写侧产出 `'...'` 被读侧拒绝（自产包读不回）、7 万字符名让 `setUint16(nameLen)` 截断成损坏包 | 两条断言复现红，修复后 `///...`、`..`、`....`、超长名全部可写读往返，audio 路径不受影响，`PASS` |
| 50 | 一致性 | 固化三处成品实时驱动共用实现 | 新增 `consistency/three-outputs-share-liveFor`：断言 WebM/独立播放器/纯净播放器均调用 `E.liveFor` 且同 t 结果确定 | 第一轮轮 30/33 曾因手写公式产生数值漂移，此承诺需回归护栏 | 三处源码均匹配 `liveFor` 调用，确定性成立，`PASS` |
| 51 | 可读性 / 边界情况 | 坏图错误可诊断化 | `E.loadImage` 错误信息带素材摘要：文件路径含文件名，data URL 含类型+base64 长度但不泄漏全文 | 多图导入 / 重建分层时笼统的"图片解码失败"无法定位坏图 | 断言复现红，修复后两类错误信息均可定位且不泄漏 base64，`PASS` |
| 52 | 完整性 / 可操作性 | 一键全量验收入口 | 新建 `tools/verify.mjs`：串行执行语法/构建/回归/服务黑盒/基准，任一失败非零退出；加入 README 与交付断言 | 4 条独立命令容易被漏跑，缺"一键判定全绿"的入口 | `node tools/verify.mjs` → 5/5 全部通过 |
| 53 | 完整性 / 一致性 | 迭代记录与最终验收 | 补全本文件全部 20 轮记录；全量复跑验收、核对文档数字、字节级校验产物 | 迭代需可追溯、最终版本需整体复验 | 见下方"最终验收" |
| 54 | 完整性 / 可验证性 / 一致性 | 补齐真机浏览器自检缺口 | 新建 `tools/browser-selftest.mjs`：零依赖 CDP 客户端自动发现 Chrome/Edge、按需拉起本地静态服务、真实打开 `?selftest=1` 与 `player.html?debug=1` 并读取页面标题；加入 README 自检命令、交付文件存在性断言与 `verify.mjs` 之外的可选真机环节 | 上一轮受环境限制只在 Node 沙箱验证逻辑，未亲自运行文档承诺的浏览器自检；此缺口属于"承诺了但未实测"，必须从更深一层补齐 | 实测 `SELFTEST PASS 32/32`、`PLAYER OK pixels=169`、`BROWSER SELFTEST PASS 4/4`；WS 握手判断由 `101 Switching Protocols` 放宽为 `^HTTP/1.1 101` 后通过 |

## 探测过但放弃的候选（体现"不凑数"）

以下候选经实验验证为**无害或设计使然**，未做修改，如实记录：

- **撤销栈跨 setProject 残留**：所有替换工程的调用点（`importAny`、`useDemo`、`merge`、示例载入）均已配对 `clearHistory()`，仅首次启动时未清（此时栈本就为空）——不是缺陷。
- **ZIP 写侧重名**：`ZIP.write` 已自动重命名为 `a.txt` / `a-2.txt`，读回正确——无害。
- **`safeName()` 空名称**：`meta.name || 'avatar'` 已兜底——无害。
- **浏览器自检数量**：`app.js` 中 27 个字面 `ok()` + `panel-N` 循环 6 条 = 32，与文档 `SELFTEST PASS 32/32` 一致——非缺陷。
- **`liveFor` 手写公式残留**：grep 到的 `Math.sin(t*1.1)` 来自内嵌的完整 engine.js 源码，播放器模板本身确为 `E.liveFor` 调用——无害。
- **`E.segment` 修改 override 入参**：正常路径用 `U.deep()` 传拷贝——非用户可见缺陷。

## 最终验收

| 项 | 结果 |
| --- | --- |
| `node tools/verify.mjs`（一键全量） | 语法 / 构建 / 回归 / 服务黑盒 / 基准 5/5 通过 |
| 离线回归 `node tests/run.mjs` | **`TESTS PASS 55/55`** |
| 服务黑盒 `node tests/server.test.mjs` | `SERVER TESTS PASS 18/18` |
| 真机浏览器自检 `node tools/browser-selftest.mjs` | `SELFTEST PASS 32/32`、`PLAYER OK pixels=169`、`BROWSER SELFTEST PASS 4/4` |
| 内嵌引擎同步 | `engine-source.js` 与 `engine.js` 字节级一致（50,393 字节） |
| 文档闸门 | README 声明的 55/55 与 50,393 字节经代码反查一致 |
| 结构稳定性 | 六阶段流水线、工程 schema、`.yxavatar` 格式、导出格式、零依赖本地服务均未改动 |

## 相对初始版本的整体提升

| 维度 | 初始（用户提供的包） | 最终（本轮 21 轮后） |
| --- | --- | --- |
| 可验证性 | `tests/` 缺失，文档所有自检命令无法运行 | `tests/` 4 文件齐备，`TESTS PASS 55/55` + `SERVER TESTS PASS 18/18` + `bench` + 一键 `verify.mjs`；新增真机 `browser-selftest.mjs`，`SELFTEST PASS 32/32` 与 `PLAYER OK pixels=169` 已由本机 Chrome 实测 |
| 交付完整性 | `tools/` 缺失，EXE 构建不可复现；`exports/` 缺失 | `tools/` 4 脚本齐备（含一键验收与真机浏览器自检），`exports/` 就位，目录树与文档一致 |
| 正确性 | 坏图层 src 不降级、空多边形崩溃、视线开关语义分叉、ZIP 写读不对称、坏图错误不可诊断 | 5 类真实缺陷均修复并有回归断言，逐条"红→绿"证据 |
| 健壮性/边界 | 峰值/曲线/事件无上限，异常数据可致卡顿与配额爆炸 | 三类数据炸弹限流（4096/512/512）并等距降采样保留形状 |
| 一致性 | 文档数字漂移、README 命令文件缺失、成品共用承诺无护栏 | 2 条动态文档闸门 + 命令可执行断言 + 三处成品共用 liveFor 断言 + 真机自检结果入文档 |
| 可追溯性 | 无本轮迭代记录 | 本文档逐轮列出 21 轮目标/改动/理由/自检 + 放弃候选 + 整体提升 |

**结论**：初始版本是"功能成熟但交付残缺、无法自检"的包；经过 21 轮迭代，它成为"功能不变、文档与产物一致、55+18 条离线断言与一键验收兜底、真机浏览器 32/32 与播放器像素自检实测通过、5 类真实缺陷已修复、异常数据有防线"的可交付软件。核心需求与整体结构没有动摇，所有提升都落在可验证、可复现的维度上。

## 公开发布补记（推送到 GitHub 时）

- 对应仓库已存在且为公开：`regdiliKUN/ruic-studio`，默认分支 `main`。
- 推送前发现上游仓库保留了第一轮 59 条全量回归套件；为避免覆盖更完整的测试资产，最终公开发布版本**保留上游 `tests/run.mjs`（59 条）**，并在其上验证本轮 21 轮全部代码改动。本文中的 `TESTS PASS 55/55` 是隔离分发包内的重建套件历史值，不再作为仓库当前值。
- 合并后实测：`TESTS PASS 59/59`、`SERVER 黑盒 9/9`（上游套件口径）、`BROWSER SELFTEST PASS 4/4`、`node tools/verify.mjs` 5/5。
- `README.md` 数字已同步为 59/59；`docs/ITERATIONS.md` / `docs/TECHNICAL_REVIEW.md` 的历史数字保持不变。
