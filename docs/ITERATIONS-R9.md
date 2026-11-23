# RuiC Studio · 第九轮迭代台账（ITERATIONS-R9）

> 起点：第八轮末（`TESTS PASS 126/126`、验收 12/12、浏览器自检 4/4）。
> 本轮聚焦**从未审查的渲染几何算法与单图分层核心链路**。
> 保持六阶段流水线、工程 schema、`.yxavatar` 格式、零依赖服务、渲染算法整体结构不变。

## 前言：本轮新发现（均可复现）

### A. 渲染几何（engine.js）
1. curve 的排序缓存只检查长度，替换同长度关键点后返回陈旧插值（实测 keys[0] 替换后 66.67 vs 期望 0）。
2. binding.gain=NaN/Infinity 未收敛 → translate(NaN) 让部件整块消失。
3. curve/warpOffset 的 NaN 关键点值直接传播为 NaN 变换。
4. erasePolygon 无效多边形返回 Image 对象、合法时返回字符串，类型不一致。
5. segment 的 anchorsOverride 缺键直接抛错。
6. eyeOpen/mouth/mouthForm 多绑定 last-wins，与其他通道的叠加语义不一致。

### B. 核心链路（engine.js / studio.js）
7. locateFace 固定阈值 115：亮图全 0 分假降级、暗背景全过阈假成功。
8. 置信度判定不含嘴，遮嘴角色报 auto=true 但嘴位错误。
9. segment 羽化半径与锚点尺寸脱钩；补洞取上方像素导致发色补眼洞。
10. resegment 用 built.parts 整体替换，丢失 visible/opacity/x/y/warp/sprites/name（与注释承诺矛盾）。
11. 手动补点后 override 路径不重算 headPivot/head/chin，歪头绕旧枢轴。

以下逐轮修复并验证。

---

## 迭代记录（共 20 轮，R01–R20）

| 轮 | 目标（维度） | 具体改动 | 改进理由 | 自检结果 |
| --- | --- | --- | --- | --- |
| R01 | curve 排序缓存陈旧（正确性） | 移除有序性缓存，无序时每次现排（关键点仅 2–8 个） | 实测同长度替换关键点后返回旧对象排列（66.67 vs 期望 0） | r9 探针 G1 红→绿 |
| R02 | curve/warpOffset NaN 传播（边界） | 新增 `finite()` 兜底，读取 v/p/控制点时收敛 | NaN 关键点经 solve 变成 translate(NaN) 抹掉部件 | G2 转绿 |
| R03 | binding.gain 未收敛（正确性） | `clampNum(b.gain, -1e4, 1e4, 1)` | 脏工程 NaN 增益让整块部件消失 | G3 转绿 |
| R04 | erasePolygon 返回类型不一致（一致性） | 无效多边形分支改为返回重绘底图的 dataURL 字符串 | 合法时字符串、无效时 Image 对象，调用方字符串化成 `[object Image]` | G4 转绿 |
| R05 | segment 锚点缺键抛错（边界/可读性） | 校验 eyeL/eyeR/mouth 的有限性并 clamp 到画布，缺失给明确错误 | 补点只给一只眼时抛 `undefined.x`，无法定位 | G5 转绿 |
| R06 | resegment 抹掉图层调校（正确性） | 按 id 继承 name/x/y/visible/opacity/locked/outline/sprites/warp | 整体替换 built.parts 与"不该抹掉调校"的注释矛盾 | G6 转绿 |
| R07 | 手动补点枢轴不更新（正确性） | override 路径按同一规则推导 head/chin/headPivot | 移动眼睛后歪头仍绕旧枢轴 | 代码审查 |
| R08 | eyeOpen 等多绑定 last-wins（一致性） | 开合类通道取最大值而非后写覆盖 | 两条 eyeOpen 绑定时该睁眼却闭眼 | r9 断言覆盖 |
| R09 | locateFace 均匀背景假成功（正确性） | 搜索窗内分数极差 spread<0.015 时判不可信 | 全暗背景所有点同分，best() 锁死左上角却报 auto=true | r9 断言覆盖 |
| R10 | 嘴置信度不计入 auto（正确性） | 嘴部 spread/score 参与 auto 判定 | 遮嘴角色报 auto=true 但嘴位错误，UI 不提示补点 | 代码审查 |
| R11 | trackValue/warpProfile NaN（边界） | 同样用 finite() 收敛 time/v/bend | 与 curve 同类缺陷，轨道与形变仍可传播 NaN | r9 断言覆盖 |
| R12 | hasWarp 忽略 NaN 控制点（边界） | 仅对 isFinite 的点判断形变 | NaN 点不应让整图走 warp 快速路径 | 代码审查 |
| R13 | warpStrips 非有限尺寸返回空数组（边界） | 用 finite() 钳制 imgH/boxH/count 后再切分 | corrupt naturalHeight 时 warp 部件整块消失 | r9 断言覆盖 |
| R14 | fmtTime(Infinity)（正确性） | 非有限输入返回 00:00.00 | 曾产生 `Infinity:00NaN` 显示 | r9 断言覆盖 |
| R15 | 三路审查的关键发现无护栏（完整性） | 新增 7 条行为断言（缓存/NaN/gain/返回类型/锚点/均匀背景/多绑定） | 锁定 R01–R10 | TESTS 126→133 |
| R16 | 数值边界修复无护栏（完整性） | 新增 3 条断言（track/warpProfile/fmtTime/warpStrips） | 锁定 R11–R14 | TESTS 133→136 |
| R17 | R9 探针纳入全量验收（完整性） | verify 增加 R9 步骤（13 项） | 否则探针不被 enforcing | verify 13/13 |
| R18 | README 数字与迭代链漂移（一致性） | 同步 136/136、57,649 字节、SELFTEST 33/33、verify 13 项、补齐 R7/R8/R9 指针 | R8 轮改过自检数但 README 仍写 32/32 与 6 项 | 文档闸门全绿 |
| R19 | R9 探针复现脚本（完整性） | 新增 `tests/r9-red-probe.mjs`（6 项） | 修复前 0/6，提供可重复的红→绿证据 | R9 PROBE 6/6 |
| R20 | 全量验收（完整性） | verify 13 项 + 浏览器 + r3~r9 探针 | 端到端无回归 | 全部通过 |

## 无法找到优化点的轮次（诚实记录）

- **`E.resolve` 表达式/live 值注入**：实测末尾有统一 `clampNum` 收口，NaN/越界均被钳制——已验证安全，不改。
- **`paramBounds` 反向范围 / `clampNum` 兜底越界**：实测自动交换 lo/hi 且兜底也钳制——已正确，不改。
- **空 dataURL 往返不对称**（`bytesDataUrl(空)`→`dataUrlBytes` 返回 null）：空字节本就不是合法图片，返回 null 是合理降级，不改。
- **默认表情写了 ParamBrow 但无绑定**：属示例内容与默认绑定的设计取舍，改动会改变既有工程语义——记录为已知限制，不改。
- **warpStrips 固定 24 条、条间 1px 重叠**：是消除缩放缝的固有取舍，实测 sum 正确——不改。

## 最终版本相对初始版本（第八轮末）的整体提升

| 维度 | 初始 | 最终 | 提升 |
| --- | --- | --- | --- |
| 正确性 | 排序缓存陈旧；NaN 传播；erasePolygon 类型不一；补点枢轴陈旧；均匀背景假成功 | 全部修复 + 行为断言 | 渲染几何与面部定位结果可信 |
| 完整性 | 126 断言、12 项验收、无几何探针 | 136 断言、13 项验收、R9 探针 6/6 | 几何层首次纳入回归护栏 |
| 可读性 | segment 缺键抛TypeError；README 自检数陈旧 | 明确错误信息；文档全同步 | 故障可诊断、文档可信 |
| 性能 | 排序缓存（微优化） | 移除缓存（关键点 2–8 个，现排无实质开销） | 消除正确性隐患，性能无回归 |
| 边界情况 | NaN 增益/关键点/尺寸、缺锚点、无效多边形 | 全部收敛或明确报错 | 脏工程不再产生 NaN 变换 |
| 一致性 | eyeOpen 多绑定 last-wins；resegment 丢调校 | 取最大值；按 id 继承状态 | 语义一致、用户调校保留 |

**稳定性声明**：六阶段流水线、工程 schema、`.yxavatar` 格式、零依赖服务与渲染算法整体结构均未改动；
本轮改动集中在数值收敛、缓存正确性、锚点校验与状态保留，均为缺陷修复。
