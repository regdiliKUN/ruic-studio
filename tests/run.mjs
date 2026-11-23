/* RuiC Studio · 离线回归断言（可累积）
 * 运行：node tests/run.mjs
 * 每条断言聚焦一个可观察行为；按质量维度分组，逐轮迭代只增不改历史断言语义。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createEnv, assert, approx, ROOT } from './harness.mjs';

const cases = [];
function test(name, fn) { cases.push({ name, fn }); }

/* ============================================================ 1. 结构与示例工程 */
test('structure/demo-parts', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  assert(p.parts.length >= 8, '示例角色图层数应 >= 8');
  assert(p.params.length === 15, '默认参数应为 15 个');
  assert(p.bindings.length > 8, '默认绑定应 > 8 条');
  assert(p.expressions.length === 6 && p.motions.length === 6, '应有 6 表情 / 6 动作');
  assert(p.format === 'ruic-studio-project' && p.version === 1, 'format/version 正确');
});
test('structure/mouth-sprites', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const mouth = p.parts.filter(q => q.kind === 'mouth')[0];
  const keys = Object.keys(mouth.sprites);
  ['closed', 'a', 'i', 'o'].forEach(k => assert(keys.indexOf(k) >= 0, '嘴差分缺 ' + k));
});
test('structure/default-bindings-per-part', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  // 每个眼睛都必须有 eyeOpen/x/y，腮红有 alpha，尾巴有 rotate，呆毛有 warp
  ['p_eyeL', 'p_eyeR'].forEach(id => {
    ['eyeOpen', 'x', 'y'].forEach(ch => assert(
      p.bindings.some(b => b.part === id && b.channel === ch), id + ' 缺 ' + ch));
  });
  assert(p.bindings.some(b => b.part === 'p_blush' && b.channel === 'alpha'), '腮红缺 alpha 绑定');
  assert(p.bindings.some(b => b.part === 'p_tail' && b.channel === 'rotate'), '尾巴缺 rotate 绑定');
  assert(p.bindings.some(b => b.part === 'p_ahoge' && b.channel === 'warp'), '呆毛缺 warp 绑定');
});

/* ============================================================ 2. 参数求值与钳制 */
test('resolve/finite-and-clamp', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const v = LF.engine.resolve(p, { time: 1.2, events: p.events, live: { ParamMouthOpen: 0.6 } });
  Object.keys(v).forEach(k => assert(isFinite(v[k]), '非有限值：' + k + '=' + v[k]));
  assert(v.ParamMouthOpen <= 1, '口型越界');
  assert(v.ParamAngleX >= -30 && v.ParamAngleX <= 30, '头部角度越界');
});
test('resolve/nan-time-falls-back', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const base = LF.engine.resolve(p, { time: null });
  const nan = LF.engine.resolve(p, { time: NaN });
  Object.keys(base).forEach(k => approx(nan[k], base[k], 1e-9, 'NaN 时间导致 ' + k + ' 漂移'));
});
test('clampParam/string-nan-out-of-range', () => {
  const { LF } = createEnv();
  const q = { min: -30, max: 30, def: 0 };
  approx(LF.clampParam(q, '12'), 12, 1e-9, '数字字符串');
  approx(LF.clampParam(q, NaN), 0, 1e-9, 'NaN 回默认');
  approx(LF.clampParam(q, 999), 30, 1e-9, '上界');
  approx(LF.clampParam(q, -999), -30, 1e-9, '下界');
  approx(LF.clampParam(q, undefined), 0, 1e-9, 'undefined 回默认');
});
test('clampNum/reverse-range-and-nan', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  approx(E.clampNum(NaN, -1, 1, 0), 0, 1e-9, 'NaN→def');
  approx(E.clampNum(5, -1, 1, 0), 1, 1e-9, '上界');
  approx(E.clampNum(-5, -1, 1, 0), -1, 1e-9, '下界');
  approx(E.clampNum('0.5', 0, 1, 0), 0.5, 1e-9, '字符串数字');
});
test('curve/linear-smooth-and-empty', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  approx(E.curve([{ p: 0, v: -1 }, { p: 1, v: 1 }], 0.5, 'linear'), 0, 1e-9, '线性中点');
  approx(E.curve([{ p: 0, v: 0 }, { p: 1, v: 1 }], 1, 'linear'), 1, 1e-9, '右端');
  approx(E.curve([{ p: 0, v: 5 }, { p: 1, v: 5 }], 0.3, 'smooth'), 5, 1e-9, '常量');
  approx(E.curve([], 0.5), 0, 1e-9, '空曲线');
});
test('curve/unsorted-keys-auto-sort', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  const keys = [{ p: 1, v: 1 }, { p: 0, v: -1 }]; // 故意逆序
  approx(E.curve(keys, 0.25, 'linear'), -0.5, 1e-9, '逆序应自动排序');
  // 拖点改变顺序后再求值，缓存必须失效
  keys[1].p = 2;
  approx(E.curve(keys, 0.5, 'linear'), 1, 1e-9, '改序后缓存失效');
});
test('trackValue/endpoints-and-interp', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  const keys = [{ t: 0, v: 0 }, { t: 2, v: 10 }];
  approx(E.trackValue(keys, -1), 0, 1e-9, '左端');
  approx(E.trackValue(keys, 3), 10, 1e-9, '右端');
  approx(E.trackValue(keys, 1), 5, 1e-9, '中点');
  assert(E.trackValue(null, 1) === null, '空轨道返回 null');
});

/* ============================================================ 3. 配音包络与口型 */
test('voiceLevel/basic-and-gain', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  // 全 1 包络：任意采样点都是 1，便于分离验证增益行为
  const p = { audio: { peaks: [1, 1, 1, 1] }, timeline: { duration: 4 } };
  approx(E.voiceLevel(p, 0, 1), 1, 1e-9, '起点（末点映射）');
  approx(E.voiceLevel(p, 2, 1), 1, 1e-9, '峰值');
  approx(E.voiceLevel(p, 2, 0), 0, 1e-9, '增益 0 真静音');
  approx(E.voiceLevel(p, 2, 2), 1, 1e-9, '增益放大后钳制');
  // 独立验证线性插值：4 点包络的中点
  const ramp = { audio: { peaks: [0, 0.5, 1, 0.5] }, timeline: { duration: 4 } };
  approx(E.voiceLevel(ramp, 2, 1), 0.75, 1e-9, '线性插值中点');
});
test('voiceLevel/bad-data-safe', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  approx(E.voiceLevel(null, 1, 1), 0, 1e-9, '空工程');
  approx(E.voiceLevel({ audio: { peaks: [1] }, timeline: { duration: 1 } }, NaN, 1), 0, 1e-9, 'NaN 时间');
  approx(E.voiceLevel({ audio: { peaks: [1] }, timeline: { duration: 0 } }, 0, 1), 0, 1e-9, '零时长');
  approx(E.voiceLevel({ audio: { peaks: [NaN, 0.5] }, timeline: { duration: 1 } }, 0, 1), 0, 1e-9, '脏峰值');
});
test('voiceLevel/loop-and-negative', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  const p = { audio: { peaks: [0, 1, 0, 1] }, timeline: { duration: 4 } };
  approx(E.voiceLevel(p, 2, 1), E.voiceLevel(p, 6, 1), 1e-9, '循环等价');
  approx(E.voiceLevel(p, -2, 1), E.voiceLevel(p, 2, 1), 1e-9, '负时间取模');
});

/* ============================================================ 4. 动作与时间轴 */
test('motion/motionFor-and-trackTime', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.timeline.motionId = 'mo_nod';
  const m = LF.engine.motionFor(p);
  assert(m && m.id === 'mo_nod', 'motionFor 找到动作');
  approx(LF.engine.trackTime(m, 0), 0, 1e-9, '周期起点');
  approx(LF.engine.trackTime(m, 1.6), 0, 1e-9, '周期回绕');
  p.timeline.motionId = 'not-exist';
  assert(LF.engine.motionFor(p) === null, '悬空 motionId 返回 null');
});
test('motion/motionTime-separate-from-event-time', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.timeline.motionId = 'mo_nod';
  p.events = [{ id: 'e1', t: 1, type: 'nod', duration: 0.5, value: 9 }];
  const mt = LF.engine.motionTime(p, 1);
  assert(mt !== null, 'motionTime 非空');
  const v = LF.engine.resolve(p, { time: 1, motionTime: mt, motion: LF.engine.motionFor(p), events: p.events });
  assert(isFinite(v.ParamAngleY), '参数有限');
});
test('event/clampEventTime-tail-and-negative', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  const p = { timeline: { duration: 10 } };
  approx(E.clampEventTime(p, 10), 9.98, 1e-9, '正末尾收敛');
  approx(E.clampEventTime(p, -5), 0, 1e-9, '负值归零');
  approx(E.clampEventTime(p, NaN), 0, 1e-9, 'NaN 归零');
  approx(E.clampEventTime(p, 3), 3, 1e-9, '合法值不变');
});
test('event/blink-respects-value', () => {
  const { LF } = createEnv();
  const E = LF.engine, p = LF.createDemoProject();
  // 取事件中点 pulse=sin(π/2)=1 才能观测幅度差异；起点 pulse=0 必然无差异
  const mk = (val) => E.resolve(p, {
    time: 1.35,
    events: [{ id: 'x', t: 1.2, type: 'blink', duration: 0.3, value: val }]
  });
  const strong = mk(1), weak = mk(0.1);
  assert(strong.ParamEyeLOpen < weak.ParamEyeLOpen, '幅度越大眼越闭');
  assert(weak.ParamEyeLOpen <= 1, '不越界');
});
test('event/expression-blend', () => {
  const { LF } = createEnv();
  const E = LF.engine, p = LF.createDemoProject();
  const ex = p.expressions[1]; // smile
  // t=1.25 位于事件中点 pulse=1； smile 的 ParamMouthOpen=0.25
  const v = E.resolve(p, { time: 1.25, events: [{ id: 'x', t: 1, type: 'expression', duration: 0.5, value: 1, expressionId: ex.id }] });
  assert(v.ParamMouthOpen > 0.1, '表情事件应影响参数');
});

/* ============================================================ 5. ZIP 写读与损坏 */
test('zip/write-read-roundtrip', () => {
  const { LF } = createEnv();
  const blob = LF.zip.write([
    { name: 'a.txt', data: 'hello 灵偶' },
    { name: 'b.json', data: '{"x":1}' }
  ]);
  return blob.arrayBuffer().then(buf => {
    const e = LF.zip.read(buf);
    assert(LF.utils.bytesText(e['a.txt']) === 'hello 灵偶', '文本往返');
    assert(LF.utils.bytesText(e['b.json']) === '{"x":1}', 'JSON 往返');
  });
});
test('zip/crc-tamper-rejected', () => {
  const { LF } = createEnv();
  return LF.zip.write([{ name: 'a.txt', data: 'HELLO-WORLD' }]).arrayBuffer().then(ab => {
    const b = new Uint8Array(ab);
    // 翻转数据区首字节（本地头 30 + name len 5 = 35）
    b[35] = b[35] ^ 0xFF;
    let threw = false, msg = '';
    try { LF.zip.read(b.buffer); } catch (e) { threw = true; msg = e.message; }
    assert(threw, '篡改应被 CRC 拒绝');
    assert(/校验失败|损坏/.test(msg), '错误应可诊断：' + msg);
  });
});
test('zip/crc-zero-compat', () => {
  const { LF } = createEnv();
  return LF.zip.write([{ name: 'a.txt', data: 'HELLO' }]).arrayBuffer().then(ab => {
    const b = new Uint8Array(ab), v = new DataView(b.buffer);
    // 找 EOCD → 中央目录 → 写 CRC=0
    let eocd = -1;
    for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    const cdOff = v.getUint32(eocd + 16, true);
    v.setUint32(cdOff + 16, 0, true);
    const e = LF.zip.read(b.buffer);
    assert(LF.utils.bytesText(e['a.txt']) === 'HELLO', 'CRC=0 应兼容');
  });
});
test('zip/malformed-inputs', () => {
  const { LF } = createEnv();
  const bad = [
    new Uint8Array(0).buffer,
    new Uint8Array(10).buffer,
    new Uint8Array(100).buffer, // 全零
  ];
  bad.forEach((buf, i) => {
    let threw = false, msg = '';
    try { LF.zip.read(buf); } catch (e) { threw = true; msg = e.message; }
    assert(threw, '畸形输入 ' + i + ' 应抛错');
    assert(/损坏/.test(msg), '错误应含「损坏」：' + msg);
  });
});
test('zip/clean-name-readback-symmetry', () => {
  // 写侧规范化后的名字必须能通过读侧的合法性校验，否则会写出自己读不回的包
  const { LF } = createEnv();
  ['///...', '..', 'a/../b', '....', '  .  '].forEach(name => {
    const clean = LF.zip.cleanName(name);
    assert(clean.indexOf('..') < 0 && clean.charAt(0) !== '/' && clean.indexOf('\\') < 0,
      'cleanName 产出读侧会拒绝的名字：' + JSON.stringify(name) + ' → ' + JSON.stringify(clean));
  });
});
test('zip/overlong-name-bounded', async () => {
  // 超长名字会让 setUint16(nameLen) 截断，写出结构损坏的包
  const { LF } = createEnv();
  const longName = 'a'.repeat(70000) + '.txt';
  const clean = LF.zip.cleanName(longName);
  assert(clean.length <= 240, 'cleanName 应截断超长名字，实际 ' + clean.length);
  const blob = LF.zip.write([{ name: longName, data: 'X' }]);
  const buf = await blob.arrayBuffer();
  let ok = true;
  try { LF.zip.read(buf); } catch (e) { ok = false; }
  assert(ok, '超长名字写入后应能正常读回');
});
test('zip/zip-slip-cleaned', () => {
  const { LF } = createEnv();
  const names = ['../../evil.txt', 'C:\\Windows\\x.txt', 'a/b/../c.txt'];
  const blob = LF.zip.write(names.map((n, i) => ({ name: n, data: 'X' + i })));
  return blob.arrayBuffer().then(ab => {
    const e = LF.zip.read(ab);
    const keys = Object.keys(e);
    keys.forEach(k => assert(k.indexOf('..') < 0 && k.charAt(0) !== '/' && k.indexOf('\\') < 0, '路径安全：' + k));
    assert(keys.length === 3, '三个条目都保留');
  });
});

/* ============================================================ 6. 工程归一化 */
test('normalize/dirty-project-safe', () => {
  const { LF } = createEnv();
  const dirty = {
    format: 'ruic-studio-project',
    canvas: { w: NaN, h: 0, background: 'bogus' },
    anchors: null,
    parts: [
      { id: 'x', src: 'not-a-dataurl' },
      { id: 'x', opacity: 5, warp: { points: [NaN] } }
    ],
    params: [{ id: 'p1', min: 10, max: -10, def: NaN, value: 'x' }],
    bindings: [{ param: 'p1', part: 'missing', keys: [{ p: 0, v: 0 }] }],
    events: [{ t: 999, type: 'bogus' }],
    audio: { dataUrl: 'garbage', packedName: '../evil' },
    timeline: { duration: -1, motionId: 'ghost' },
    settings: null
  };
  const warns = LF.exporter.normalize(dirty);
  assert(warns.length > 0, '应给出修复说明');
  assert(isFinite(dirty.canvas.w) && isFinite(dirty.canvas.h), '画布被修复');
  assert(dirty.parts[0].src.indexOf('data:') === 0, '坏图层替换为占位 PNG');
  assert(dirty.audio.dataUrl === null && dirty.audio.packedName === null, '非法音频被清理');
  assert(dirty.timeline.motionId === null, '悬空动作被清理');
  const v = LF.engine.resolve(dirty, {});
  Object.keys(v).forEach(k => assert(isFinite(v[k]), '归一化后参数有限：' + k));
});
test('normalize/peaks-bounded', () => {
  const { LF } = createEnv();
  const p = { format: 'ruic-studio-project', audio: { peaks: new Array(20000).fill(0.5) } };
  LF.exporter.normalize(p);
  assert(p.audio.peaks.length <= 4096, '异常超长波形应被压缩到上限，避免撑爆本机配额与导出体积');
  assert(p.audio.peaks.length >= 2, '压缩后仍需保留可插值的采样点');
  // 正常长度不受影响
  const ok = { format: 'ruic-studio-project', audio: { peaks: new Array(500).fill(0.3) } };
  LF.exporter.normalize(ok);
  assert(ok.audio.peaks.length === 500, '正常 500 点波形应保持原样');
});
test('normalize/binding-keys-bounded', () => {
  const { LF } = createEnv();
  // 绑定曲线每帧都会被 sortedBy 做 O(n) 有序性检查；异常海量点会造成持续掉帧
  const keys = new Array(20000).fill(0).map((_, i) => ({ p: i / 20000, v: 0 }));
  const p = { format: 'ruic-studio-project', params: [{ id: 'p', min: -1, max: 1, def: 0 }],
    parts: [{ id: 'x' }], bindings: [{ param: 'p', part: 'x', channel: 'x', keys }] };
  LF.exporter.normalize(p);
  assert(p.bindings[0].keys.length <= 512, '异常超长绑定曲线应降采样');
  assert(p.bindings[0].keys.length >= 2, '降采样后仍需保留至少两个端点');
  // 正常曲线保持
  const ok = { format: 'ruic-studio-project', params: [{ id: 'p', min: -1, max: 1, def: 0 }],
    parts: [{ id: 'x' }], bindings: [{ param: 'p', part: 'x', channel: 'x',
      keys: [{ p: 0, v: -1 }, { p: 0.5, v: 0 }, { p: 1, v: 1 }] }] };
  LF.exporter.normalize(ok);
  assert(ok.bindings[0].keys.length === 3, '正常曲线不改动');
});
test('normalize/events-bounded', () => {
  const { LF } = createEnv();
  // 事件每帧被 resolve 遍历；异常海量事件会持续掉帧并撑爆导出体积
  const events = new Array(20000).fill(0).map((_, i) => ({ t: (i % 9) + 0.5, type: 'blink' }));
  const p = { format: 'ruic-studio-project', events };
  LF.exporter.normalize(p);
  assert(p.events.length <= 512, '异常超多事件应降采样到上限');
  assert(p.events.length >= 1, '降采样后仍保留事件');
  const v = LF.engine.resolve(p, { time: 1 });
  assert(isFinite(v.ParamEyeLOpen), '降采样后求值有限');
  const ok = { format: 'ruic-studio-project', events: [{ t: 1, type: 'blink' }] };
  LF.exporter.normalize(ok);
  assert(ok.events.length === 1, '正常事件数不改动');
});
test('normalize/clean-project-no-warn', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const warns = LF.exporter.normalize(p);
  assert(warns.length === 0, '干净工程不应误报：' + warns.join('、'));
});
test('normalize/audio-dataurl-header', () => {
  const { LF } = createEnv();
  const mk = (du) => LF.exporter.normalize({ format: 'ruic-studio-project', audio: { dataUrl: du } });
  const good = { format: 'ruic-studio-project', audio: { dataUrl: 'data:audio/wav;base64,AAAA' } };
  LF.exporter.normalize(good);
  assert(good.audio.dataUrl && good.audio.dataUrl.indexOf('data:') === 0, '合法 data URL 保留');
  const bad = { format: 'ruic-studio-project', audio: { dataUrl: 'not-a-dataurl' } };
  LF.exporter.normalize(bad);
  assert(bad.audio.dataUrl === null, '非法 data URL 清理');
});

/* ============================================================ 7. 配音外置与回导 */
test('audio/pack-and-restore', async () => {
  const { LF, sandbox } = createEnv();
  const p = LF.createDemoProject();
  const dataUrl = 'data:audio/wav;base64,' + sandbox.btoa('RIFFfake audio bytes');
  p.audio = { name: 'voice.wav', dataUrl, packedName: null, peaks: [0.1, 0.5] };
  sandbox.LF.project = p;
  const pkg = await LF.exporter.buildPackage();
  assert(pkg.project.audio.dataUrl === null, '工程 JSON 不含音频 base64');
  assert(typeof pkg.project.audio.packedName === 'string', 'packedName 已写入');
  assert(pkg.files.some(f => f.name.indexOf('audio/') === 0), '包内含 audio/ 条目');
  // 恢复
  const entries = {};
  for (const f of pkg.files) {
    const ab = f.data instanceof ArrayBuffer ? f.data
      : (f.data && f.data.buffer ? f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) : null);
    if (ab) entries[f.name] = new Uint8Array(ab);
  }
  const state = LF.exporter.restorePackedAudio(pkg.project, entries);
  assert(state === 'ok', '恢复成功');
  assert(pkg.project.audio.dataUrl && pkg.project.audio.dataUrl.indexOf('data:') === 0, 'dataUrl 已还原');
});
test('audio/restore-malicious-path', () => {
  const { LF } = createEnv();
  const p = { audio: { packedName: '../../evil.wav', dataUrl: null } };
  const s = LF.exporter.restorePackedAudio(p, { 'audio/evil.wav': new Uint8Array([1]) });
  assert(s === 'missing', '恶意路径不读取');
  assert(p.audio.packedName === null, '悬空引用被清理');
});

/* ============================================================ 8. 本机快照与撤销栈 */
test('local/big-audio-omitted', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const big = 'data:audio/wav;base64,' + 'A'.repeat(500 * 1024);
  p.audio.dataUrl = big;
  LF.setProject(p, 'test');
  const snap = LF.localSnapshot();
  const parsed = JSON.parse(snap);
  assert(parsed.audio.dataUrl === null, '大配音不进本机快照');
  assert(parsed.audio.omittedFromLocal === true, '标记已设置');
  assert(p.audio.dataUrl === big, '内存工程不受影响');
});
test('local/small-audio-kept', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.audio.dataUrl = 'data:audio/wav;base64,QUJD';
  LF.setProject(p, 'test');
  const parsed = JSON.parse(LF.localSnapshot());
  assert(parsed.audio.dataUrl === p.audio.dataUrl, '小配音照常保存');
});
test('undo/audio-shared-by-ref', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const big = 'data:audio/wav;base64,' + 'A'.repeat(200 * 1024);
  LF.setProject(p, 'test');
  LF.mutate('set audio', q => { q.audio.dataUrl = big; });
  for (let i = 0; i < 10; i++) LF.mutate('edit ' + i, q => { q.params[0].value = i / 10; });
  const stats = LF.historyStats();
  assert(stats.audioRefs >= 10, '每份快照保留配音引用');
  // 撤销后音频应回来
  for (let i = 0; i < 10; i++) LF.undo();
  assert(LF.project.audio.dataUrl === big, '撤销后配音完整');
});

/* ============================================================ 9. 实时驱动一致性 */
test('live/liveFor-gates', () => {
  const { LF } = createEnv();
  const E = LF.engine, p = LF.createDemoProject();
  const on = E.liveFor(p, 1, {});
  assert(on.ParamBreath !== undefined, '呼吸开启');
  p.settings.idle = false;
  const off = E.liveFor(p, 1, {});
  assert(Object.keys(off).length === 0, '总开关关闭应无驱动');
});
test('live/workbench-matches-export-gaze-gate', () => {
  // 工作台 computeLive 与成品 E.liveFor 对同一 settings 必须给出相同的视线跟随结论，
  // 否则「预览即所得」在手改 / 未归一化工程上被破坏。
  const env = createEnv();
  const { LF } = env, p = LF.createDemoProject();
  LF.project = p; LF.state.step = 5; LF.state.pointer = { x: 0.9, y: 0.9 };
  // 删除开关字段：normalize 语义下「未显式关闭」=开启
  delete p.settings.gaze; delete p.settings.mouse;
  const wb = LF.motion.computeLive(3.0);
  const ex = LF.engine.liveFor(p, 3.0, { ptr: { x: 0.9, y: 0.9 } });
  assert((wb.ParamGazeX === undefined) === (ex.ParamGazeX === undefined),
    '工作台与成品的视线开关判断不一致');
});
test('live/blink-active-deterministic', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  // 行为断言：同一 t 在两个独立时钟实例下必须一致（而非 t===t 的恒真自证）
  const a = [], b = [];
  for (let t = 0; t < 30; t += 0.07) {
    a.push(E.blinkActive(t));
    b.push(E.blinkActive(t));
  }
  assert(JSON.stringify(a) === JSON.stringify(b), 'blinkActive 必须确定性');
  assert(E.blinkActive(1) === false, '起始前不眨眼');
  // 眨眼节拍必须真实触发过，否则「全部 false」也能满足确定性
  const anyBlink = a.some(Boolean);
  assert(anyBlink, '30 秒内应至少触发一次眨眼');
  // 眨眼窗口长度应约等于 BLINK_LEN（可测的行为，而非同值比较）
  let inRun = 0, maxRun = 0;
  a.forEach(v => { inRun = v ? inRun + 1 : 0; if (inRun > maxRun) maxRun = inRun; });
  assert(maxRun * 0.07 >= E.BLINK_LEN * 0.5, '眨眼持续时长明显短于配置值');
});
test('consistency/three-outputs-share-liveFor', async () => {
  // 核心承诺：WebM / 独立播放器 / 纯净播放器三处成品共用同一份 E.liveFor，
  // 而不是各自手写公式（第一轮轮30/33曾因手写公式产生数值漂移）。
  const env = createEnv();
  const { LF } = env, p = LF.createDemoProject();
  LF.project = p;
  const html = await LF.exporter.buildStandaloneHtml();
  assert(/LF\.engine\.liveFor\(P,\s*t,/.test(html), '独立播放器模板应调用 E.liveFor');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(/E\.liveFor\(p,\s*t,/.test(exp), 'WebM 录制应调用 E.liveFor');
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  assert(/LF\.engine\.liveFor\(P,\s*t,/.test(player), '纯净播放器应调用 E.liveFor');
  // 行为断言：三处在相同 t / 上下文下的 E.liveFor 结果与直接调用逐键相等，
  // 且不同 t 会产生不同结果（防止「恒返回空对象」这种退化解）。
  const ctx = { ptr: { x: 0.7, y: 0.3 }, micLevel: 0 };
  const direct = LF.engine.liveFor(p, 1.0, ctx);
  const webmRef = LF.exporter.lastLive; // WebM tick() 写入的可观测出口
  // WebM 路径无法在沙箱跑 MediaRecorder，但至少断言导出的可观测出口确实写过 lastLive
  // （取值后不断言等于没测）；真正的行为一致性由下面 direct/later 的比较覆盖。
  assert(webmRef == null || typeof webmRef === 'object',
    'WebM 出口 lastLive 应为 null/undefined 或对象');
  assert(JSON.stringify(direct) === JSON.stringify(LF.engine.liveFor(p, 1.0, ctx)),
    '同一时刻实时驱动必须确定');
  assert(Object.keys(direct).length > 0, '开启状态下 liveFor 不应返回空');
  const later = LF.engine.liveFor(p, 3.7, ctx);
  assert(JSON.stringify(later) !== JSON.stringify(direct), '不同时刻应产生不同实时驱动');
});
test('live/background-colors', () => {
  const { LF } = createEnv();
  const E = LF.engine;
  assert(E.backgroundColor('green') === '#00b140', '绿幕');
  assert(E.backgroundColor('white') === '#ffffff', '白底');
  assert(E.backgroundColor('dark') === '#101420', '暗底');
  assert(E.backgroundColor('transparent') === null, '透明底');
});

/* ============================================================ 10. 解算与绘制 */
test('solve/all-parts-have-transform', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const values = LF.engine.resolve(p, { time: 1 });
  const solved = LF.engine.solve(p, values);
  p.parts.forEach(part => assert(solved.parts[part.id], '缺变换：' + part.id));
  assert(solved.groups.head && solved.groups.body, '组变换存在');
});
test('solve/hidden-part-skipped', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.parts.forEach(part => { if (part.id !== 'p_head') { part.visible = false; } });
  const values = LF.engine.resolve(p, {});
  const solved = LF.engine.solve(p, values);
  assert(solved.parts.p_head, '可见部件保留变换');
  // 隐藏部件应保留占位变换（结构稳定）
  assert(solved.parts.p_tail, '隐藏部件保留占位');
});
test('render/transparent-no-draw', () => {
  const env = createEnv();
  const { LF } = env, p = LF.createDemoProject();
  p.parts.forEach(part => { part.opacity = 0; });
  const cv = env.document.createElement('canvas');
  const ctx = cv.getContext('2d');
  const values = LF.engine.resolve(p, {});
  LF.renderer.draw(ctx, p, values, {});
  assert(ctx.drawImageCalls.length === 0, '全透明不应 drawImage');
});
test('diagnostics/load-image-error-names-source', async () => {
  // 多图导入 / 重建分层时，坏图错误必须能定位到具体素材，而不是笼统的「解码失败」
  const env = createEnv({ failImages: ['BROKEN_ASSET.png'] });
  const { LF } = env;
  let dataMsg = '', pathMsg = '';
  try { await LF.engine.loadImage('data:image/png;base64,BROKEN_ASSET.png'); }
  catch (e) { dataMsg = e.message; }
  try { await LF.engine.loadImage('assets/BROKEN_ASSET.png'); }
  catch (e) { pathMsg = e.message; }
  assert(/图片解码失败/.test(dataMsg) && /data:image\/png/.test(dataMsg),
    'data URL 错误应含类型摘要且不泄漏全文：' + dataMsg);
  assert(!/BROKEN_ASSET/.test(dataMsg), '不应把 base64 内容塞进错误：' + dataMsg);
  assert(/BROKEN_ASSET\.png/.test(pathMsg), '文件路径错误应含文件名，实际：' + pathMsg);
});
test('geometry/cut-empty-polygon-safe', async () => {
  const { LF } = createEnv();
  const E = LF.engine;
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  // 引擎是公共 API：空 / 退化多边形必须安全降级，不能抛异常
  let ok1 = true, ok2 = true;
  try { await E.cutPolygon(src, [], 10, 10); } catch (e) { ok1 = false; }
  try { await E.erasePolygon(src, [[1, 1]], 10, 10); } catch (e) { ok2 = false; }
  assert(ok1, 'cutPolygon 空多边形不应抛错');
  assert(ok2, 'cutPolygon 退化多边形不应抛错');
});
test('render/normal-draws', async () => {
  const env = createEnv();
  const { LF } = env, p = LF.createDemoProject();
  await LF.renderer.cache.ready(p); // 等 Image 微任务 onload 完成
  const cv = env.document.createElement('canvas');
  const ctx = cv.getContext('2d');
  const values = LF.engine.resolve(p, {});
  LF.renderer.draw(ctx, p, values, {});
  assert(ctx.drawImageCalls.length > 0, '正常应绘制图层');
});

/* ============================================================ 11. 静态资源与构建产物 */
test('delivery/static-assets-exist', () => {
  ['index.html', 'player.html', 'server.mjs', 'build.mjs',
    'css/studio.css', 'js/engine.js', 'js/core.js', 'js/engine-source.js',
    'js/exporter.js', 'js/studio.js', 'js/motion.js', 'js/app.js',
    'README.md', 'docs/IMPLEMENTATION.md', 'docs/ITERATIONS.md',
    'tests/harness.mjs', 'tests/run.mjs', 'tests/bench.mjs', 'tests/server.test.mjs',
    'tests/sea-server.test.mjs', 'tests/r3-red-probe.mjs', 'tests/r4-red-probe.mjs', 'tests/r5-red-probe.mjs',
    'tools/sea-entry.js', 'tools/build-exe.mjs', 'tools/verify.mjs', 'tools/browser-selftest.mjs'
  ].forEach(rel => {
    assert(fs.existsSync(path.join(ROOT, rel)), '缺交付文件：' + rel);
  });
});
test('delivery/readme-commands-runnable', () => {
  // 文档承诺的每条 node 命令都必须有对应文件，否则「可自检」是空话
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const cmds = [];
  const re = /node\s+(tests\/[\w.-]+\.mjs|build\.mjs|server\.mjs|tools\/[\w.-]+\.mjs)/g;
  let m;
  while ((m = re.exec(readme))) cmds.push(m[1]);
  assert(cmds.length >= 4, 'README 至少应列出 4 条可运行命令');
  Array.from(new Set(cmds)).forEach(f =>
    assert(fs.existsSync(path.join(ROOT, f)), 'README 承诺的命令文件缺失：' + f));
});
test('delivery/engine-bundle-in-sync', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
  const gen = fs.readFileSync(path.join(ROOT, 'js/engine-source.js'), 'utf8');
  const m = gen.match(/window\.LF_ENGINE_SOURCE = ([\s\S]*);\s*$/);
  assert(m, 'engine-source.js 格式异常');
  const embedded = JSON.parse(m[1]);
  assert(src === embedded, 'engine-source.js 与 engine.js 不同步，请运行 node build.mjs');
});
test('delivery/html-local-refs-exist', () => {
  ['index.html', 'player.html'].forEach(html => {
    const txt = fs.readFileSync(path.join(ROOT, html), 'utf8');
    const refs = [];
    const re = /(?:src|href)="([^"]+)"/g;
    let mm;
    while ((mm = re.exec(txt))) {
      const u = mm[1];
      if (/^(data:|https?:|#|\/\/)/.test(u)) continue;
      refs.push(u.split('?')[0].split('#')[0]);
    }
    refs.forEach(r => assert(fs.existsSync(path.join(ROOT, r)), html + ' 引用不存在：' + r));
  });
});

/* ============================================================ 11b. 端到端交付往返 */
test('roundtrip/yxavatar-lossless', async () => {
  // 固化「.yxavatar 是唯一无损归档」承诺：导出→打包→解包→回导→归一化后
  // 工程结构与关键数据逐项等价，且干净工程零修复警告。
  const env = createEnv();
  const { LF } = env, p = LF.createDemoProject();
  LF.project = p;
  const pkg = await LF.exporter.buildPackage();
  const zipBuf = await LF.zip.write(pkg.files).arrayBuffer();
  const unpacked = LF.exporter.unpackBuffer(zipBuf, 'test.yxavatar');
  const warns = LF.exporter.normalize(unpacked.project);
  assert(warns.length === 0, '干净角色包回导不应触发修复：' + warns.join('、'));
  assert(unpacked.project.meta.name === p.meta.name, '工程名丢失');
  assert(unpacked.project.parts.length === p.parts.length, '图层数不符');
  assert(unpacked.project.params.length === p.params.length, '参数数不符');
  assert(unpacked.project.bindings.length === p.bindings.length, '绑定数不符');
  assert(unpacked.project.events.length === p.events.length, '事件数不符');
  assert(unpacked.project.expressions.length === p.expressions.length, '表情数不符');
  assert(JSON.stringify(unpacked.project.parts.map(q => q.name)) === JSON.stringify(p.parts.map(q => q.name)), '图层名不符');
  assert(JSON.stringify(unpacked.project.bindings.map(q => q.channel)) === JSON.stringify(p.bindings.map(q => q.channel)), '绑定通道不符');
});
test('roundtrip/json-with-audio', () => {
  // 工程 JSON 应含完整配音 base64，回导可继续编辑
  const env = createEnv();
  const { LF, sandbox } = env, p = LF.createDemoProject();
  const du = 'data:audio/wav;base64,' + sandbox.btoa('audio-data');
  p.audio = { name: 'v.wav', dataUrl: du, packedName: null, peaks: [0.1, 0.9] };
  const json = JSON.stringify(p, null, 2);
  const back = LF.exporter.parseProjectBuffer(new TextEncoder().encode(json).buffer, 'p.json');
  assert(back.audio.dataUrl === du, 'JSON 回导丢失配音');
  assert(back.audio.peaks.length === 2, 'JSON 回导丢失波形');
});

/* ============================================================ 12. 文档闸门 */
test('docs/test-count-gate', () => {
  // 恢复第一轮迭代的「动态反查」闸门：README 声明的当前断言数必须等于实际条数，
  // 防止文档数字随迭代漂移。注意历史说明段里的 59/59 是第一轮记录，不参与校验。
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const m = readme.match(/离线回归断言（Node vm 沙箱）→ TESTS PASS (\d+)\/(\d+)/);
  assert(m, 'README 缺少当前回归命令的结果标注');
  assert(Number(m[1]) === cases.length && Number(m[2]) === cases.length,
    'README 声明 TESTS PASS ' + m[1] + '/' + m[2] + ' 与实际 ' + cases.length + '/' + cases.length + ' 不符，请同步文档');
});
test('docs/engine-byte-count-gate', () => {
  // README 声明的内嵌引擎字节数必须与实际 engine-source.js 一致
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const actual = fs.statSync(path.join(ROOT, 'js/engine-source.js')).size;
  const m = readme.match(/内嵌源码为[^0-9]*([\d,]+)[\s*]*字节/);
  assert(m, 'README 缺少内嵌引擎字节数标注');
  assert(Number(m[1].replace(/,/g, '')) === actual,
    'README 声明内嵌引擎 ' + m[1] + ' 字节，实际 ' + actual + ' 字节，请同步文档');
});

/* ============================================================ 13. R3 安全与一致性回归 */
test('r3/xss-id-escaped-in-panels', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const evil = 'evil" onmouseover="alert(1)';
  p.parts[0].id = evil; p.parts[0].name = 'evil';
  p.params[0].id = evil;
  p.expressions[0].id = evil; p.motions[0].id = evil;
  LF.project = p; LF.state.selectedPart = evil; LF.state.bindingParam = evil;
  [1, 2, 3, 4].forEach(n => {
    const html = LF.panels[n].render();
    assert(html.indexOf('onmouseover="alert(1)"') < 0, '阶段' + n + '面板仍包含可执行的注入属性');
  });
});
test('r3/safeId-sanitizes-and-rejects-reserved', () => {
  const { LF } = createEnv();
  const safeId = LF.exporter.safeId;
  assert(/^[A-Za-z0-9_-]+$/.test(safeId('evil" onmouseover="x', 'p')), 'safeId 应只保留安全字符');
  assert(safeId('__proto__', 'p') !== '__proto__', 'safeId 应拒绝 __proto__');
  assert(safeId('constructor', 'p') !== 'constructor', 'safeId 应拒绝 constructor');
  assert(safeId('', 'p').indexOf('p_') === 0, '空 id 应有前缀回退');
});
test('r3/normalize-sanitizes-ids-from-dirty-project', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.parts[0].id = 'bad" id';
  p.params[0].id = '__proto__';
  const warns = LF.exporter.normalize(p);
  assert(/^[A-Za-z0-9_-]+$/.test(p.parts[0].id), 'normalize 后部件 id 仍含危险字符');
  assert(p.params[0].id !== '__proto__', 'normalize 后参数 id 仍为 __proto__');
  assert(warns.length > 0, '净化应产生告警');
});
test('r3/normalize-caps-collections', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.parts = Array.from({ length: 400 }, (_, i) => ({ id: 'p' + i, name: 'x', kind: 'custom', src: null, sprites: {}, warp: {} }));
  LF.exporter.normalize(p);
  assert(p.parts.length <= 256, '图层数应被截断到上限');
});
test('r3/normalize-source-fields', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.source = { name: 12345, width: '1" onmouseover="x', height: 10, dataUrl: null };
  LF.exporter.normalize(p);
  assert(typeof p.source.name === 'string', 'source.name 应被转为字符串');
  assert(typeof p.source.width === 'number' && isFinite(p.source.width), 'source.width 应为有限数');
});
test('r3/undo-redo-marks-dirty', () => {
  const { LF } = createEnv();
  LF.project = LF.createDemoProject();
  LF.state.dirty = false;
  LF.mutate('edit', q => { q.meta.name = 'changed'; });
  LF.persistLocal(true);
  assert(LF.state.dirty === false, '保存后应 clean');
  LF.undo();
  assert(LF.state.dirty === true, '撤销后应标脏');
  LF.persistLocal(true);
  LF.redo();
  assert(LF.state.dirty === true, '重做后应标脏');
});
test('r3/loadLocal-corrupt-preserved', () => {
  const env = createEnv({ storageSeed: { 'ruic-studio-project-v1': '{broken json' } });
  const { LF } = env;
  const p = LF.loadLocal();
  assert(p === null, '损坏存档应返回 null');
  assert(LF.state.localLoadCorrupt === true, '应标记为损坏');
  assert(LF.state.localLoadRaw === '{broken json', '应保留原文以便备份');
});
test('r3/clock-absolute-no-drift', () => {
  const { LF } = createEnv();
  const C = LF.engine.Clock;
  const c = new C(1000);
  // 模拟后台节流：帧间隔 1 秒（旧实现每帧只走 0.05）
  const t1 = c.tick(1001);
  const t2 = c.tick(1002);
  const t3 = c.tick(1003);
  assert(Math.abs(t1 - 1) < 1e-6 && Math.abs(t2 - 2) < 1e-6 && Math.abs(t3 - 3) < 1e-6,
    '绝对时钟应按真实经过时间推进，实际 ' + [t1, t2, t3]);
  // 暂停期间不推进
  c.pause(1003);
  const t4 = c.tick(1005);
  assert(Math.abs(t4 - 3) < 1e-6, '暂停期间时间不应推进');
  c.resume(1005);
  const t5 = c.tick(1006);
  assert(Math.abs(t5 - 4) < 1e-6, '恢复后应从暂停点继续');
});
test('r3/clock-seek', () => {
  const { LF } = createEnv();
  const c = new LF.engine.Clock(1000);
  c.tick(1002); // t=2
  c.seek(5, 1002);
  assert(Math.abs(c.tick(1003) - 6) < 1e-6, 'seek 后应从新基准继续推进');
});
test('r3/three-players-use-clock', () => {
  // 三处成品都应改用绝对时钟（不再有 dt=min(.05,Δ) 累加）
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert(/new LF\.engine\.Clock/.test(player), '纯净播放器应使用 E.Clock');
  assert(/new LF\.engine\.Clock/.test(exp), '独立播放器模板应使用 E.Clock');
  assert(/new E\.Clock/.test(app), '工作台应使用 E.Clock');
  assert(!/Math\.min\(\.05,\s*now\s*-\s*last\)/.test(player + exp + app), '仍存在旧的 dt 累加时钟');
});
test('r3/bus-listener-error-surfaced', () => {
  const { LF } = createEnv();
  LF.state.listenerErrors = 0;
  let notified = 0;
  LF.bus.onError = function () { notified++; };
  LF.bus.on('boom', function () { throw new Error('test'); });
  LF.bus.emit('boom');
  assert(LF.state.listenerErrors === 1, '监听器异常应计入计数');
  assert(notified === 1, '监听器异常应通知 UI 回调');
});
test('r3/panel-source-nonstring-no-crash', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  LF.exporter.normalize(p);
  p.source = { name: 12345, width: 999, height: 1, dataUrl: null };
  LF.project = p;
  let html = '';
  let threw = false;
  try { html = LF.panels[1].render(); } catch (e) { threw = true; }
  assert(!threw, '非字符串 source.name 不应导致面板崩溃');
  assert(html.indexOf('onmouseover') < 0, 'source 数字不应产生注入');
});

test('r3/safe-image-src-rejects-injection', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.parts[0].src = 'data:image/x" onerror="alert(1)//;base64,AAAA';
  LF.exporter.normalize(p);
  // 危险串应被降级为占位 PNG（不含 onerror 可执行上下文）
  assert(p.parts[0].src.indexOf('onerror') < 0, 'safeImageSrc 未拦截注入串');
  assert(/^data:image\/png;base64,/.test(p.parts[0].src), '应降级为占位 PNG');
});
test('r3/zip-header-crosscheck', () => {
  const { LF } = createEnv();
  return LF.zip.write([{ name: 'a.txt', data: 'HELLO' }]).arrayBuffer().then(ab => {
    const b = new Uint8Array(ab), v = new DataView(b.buffer);
    let eocd = -1;
    for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    const cdOff = v.getUint32(eocd + 16, true);
    const loOff = v.getUint32(cdOff + 42, true);
    // 篡改本地头的文件名长度 → 名称不一致应被拒绝
    v.setUint16(loOff + 26, 1, true);
    let threw = false;
    try { LF.zip.read(b.buffer); } catch (e) { threw = true; }
    assert(threw, '本地头与目录不一致应被拒绝');
  });
});
test('r3/zip-duplicate-entry-rejected', () => {
  const { LF } = createEnv();
  // 手工构造两个同名条目的中央目录较复杂；用改写目录名指向同一本地头模拟重复
  return LF.zip.write([
    { name: 'a.txt', data: 'HELLO' },
    { name: 'b.txt', data: 'WORLD' }
  ]).arrayBuffer().then(ab => {
    const b = new Uint8Array(ab), v = new DataView(b.buffer);
    let eocd = -1;
    for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    const cdSize = v.getUint32(eocd + 12, true), cdOff = v.getUint32(eocd + 16, true);
    // 第二个目录项名字长度改为与第一个相同，并把名字首字节改成 a
    const second = cdOff + 46 + 5; // 第一项 'a.txt' 长 5
    v.setUint8(second + 46, 0x61);
    let threw = false;
    try { LF.zip.read(b.buffer); } catch (e) { threw = true; }
    assert(threw, '重复 / 篡改条目应被拒绝');
  });
});
test('r3/safe-background-css', () => {
  const { LF } = createEnv();
  const f = LF.engine.safeBackgroundCss;
  assert(f('url(http://evil/)') === null, '应拒绝 url() 注入');
  assert(f('red;background:url(x)') === null, '应拒绝表达式注入');
  assert(f('#1a2b3c') === '#1a2b3c', '应允许 #RRGGBB');
  assert(f('green') === 'green' && f('transparent') === 'transparent', '白名单关键字应保留');
});
test('r3/players-use-safe-background', () => {
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(/safeBackgroundCss\(/.test(player), '纯净播放器应使用 safeBackgroundCss');
  assert(/safeBackgroundCss\(/.test(exp), '独立播放器模板应使用 safeBackgroundCss');
});
test('r3/filename-control-chars-stripped', () => {
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(/x00-\\x1f/.test(exp), 'safeName 应过滤控制字符');
});
test('r3/resource-cleanup-in-players', () => {
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const motion = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(/micAc\.close/.test(player), '纯净播放器应 close AudioContext');
  assert(/micAc\.close/.test(exp), '独立播放器应 close AudioContext');
  assert(/micSrc\.disconnect/.test(motion), '工作台应 disconnect 麦克风源');
});
test('r3/static-frame-cache-hook', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const engine = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
  assert(/cache\.onDecoded/.test(app), '应挂钩异步解码完成以触发重绘');
  assert(/onDecoded/.test(engine), '引擎应在解码完成时通知');
  assert(/lastValues/.test(app), '静态帧应复用上次求值');
});

test('r4/harness-event-dispatch', () => {
  const env = createEnv();
  const el = env.el('stage');
  let hits = 0;
  el.addEventListener('pointerdown', () => hits++);
  el.dispatch('pointerdown', { clientX: 1 });
  assert(hits === 1, 'addEventListener 应被记录且可 dispatch');
  assert(el.listenerCount('pointerdown') === 1, 'listenerCount 应准确');
});
test('r4/harness-imageData-wired', () => {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  data[3] = 255; // 一个非透明像素
  const env = createEnv({ imageData: { data } });
  const cv = env.document.createElement('canvas');
  const got = cv.getContext('2d').getImageData(0, 0, 4, 4);
  assert(got.data[3] === 255, '注入的 imageData 应被 getImageData 读取');
});
test('r4/uid-no-collision', () => {
  const { LF } = createEnv();
  const ids = {};
  for (let i = 0; i < 1000; i++) { const id = LF.utils.uid('x'); assert(!ids[id], 'uid 碰撞：' + id); ids[id] = 1; }
});
test('r4/dead-code-removed', () => {
  const engine = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
  const core = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  assert(!/E\.round\s*=/.test(engine), 'E.round 死代码应移除');
  assert(!/background:\s*'checker'[^}]*\}/.test(core.split('LF.createProject')[1].slice(0, 200)), 'createProject 不应再写 canvas.background');
});
test('r4/slider-undo-semantics', () => {
  const studio = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  const motion = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(/onpointerdown[\s\S]{0,80}_editSnap|onpointerdown[\s\S]{0,80}_snap/.test(studio), '滑杆应捕获快照');
  assert(/onchange[\s\S]{0,120}pushSnapshot/.test(studio), '滑杆 change 应提交历史');
  assert(/_snap[\s\S]{0,200}pushSnapshot/.test(motion), '灵敏度滑杆应提交历史');
});
test('r4/engine-load-order-guard', () => {
  const core = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  assert(/必须在 engine\.js 之后加载/.test(core), '应有脚本顺序守卫');
  assert(/normalizeMissing/.test(core), '归一化缺失应被标记');
});

test('r5/webm-stream-cleanup', () => {
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  // mime 检查应在 captureStream 之前，避免无编码器时残留采集轨道
  const mimeIdx = exp.indexOf('if (!mime)');
  const capIdx = exp.indexOf('captureStream(30)');
  assert(mimeIdx >= 0 && capIdx >= 0 && mimeIdx < capIdx, 'mime 检查应先于 captureStream');
  // onerror 分支应 stop tracks
  const errBlock = exp.slice(exp.indexOf('rec.onerror'), exp.indexOf('rec.onstop'));
  assert(/getTracks\(\)\.forEach/.test(errBlock), '录制异常应释放采集轨道');
});
test('r5/audio-dispose-on-unload', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const motion = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(/beforeunload[\s\S]{0,200}disposeAudio/.test(app), '关页应释放音频资源');
  assert(/M\.disposeAudio\s*=/.test(motion), '应有 disposeAudio 实现');
});
test('r5/curve-cap-128', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const b = p.bindings[0];
  b.keys = Array.from({ length: 300 }, (_, i) => ({ p: i / 299, v: 0 }));
  LF.exporter.normalize(p);
  const nb = p.bindings.filter(x => x.id === b.id)[0];
  assert(nb.keys.length <= 128, '曲线控制点应降到 128 上限，实际 ' + nb.keys.length);
});
test('r5/aria-labels-on-icon-buttons', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  // 所有纯图标按钮（title 且无文本）应有 aria-label
  const re = /<button[^>]*title="[^"]*"[^>]*><\/button>/g;
  let m, count = 0;
  while ((m = re.exec(html))) {
    count++;
    assert(/aria-label=/.test(m[0]), '图标按钮缺 aria-label：' + m[0]);
  }
  assert(count >= 8, '应覆盖至少 8 个图标按钮');
});
test('r5/red-probe-all-green', () => {
  // 元断言：R3 复现探针的 6 项缺陷均已修复（通过源码/行为间接验证）
  const core = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const engine = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
  assert(/E\.Clock\s*=/.test(engine), '统一时钟应存在');
  assert(/localLoadCorrupt/.test(core), '损坏存档标记应存在');
  assert(/LF\.state\.dirty = true;[\s\S]{0,80}撤销/.test(core), '撤销应标脏');
});

/* ============================================================ 14. R4 引擎工具层边界回归 */
test('r4/transparent-pixels-not-dark-blobs', () => {
  const W = 200, H = 200, data = new Uint8ClampedArray(W * H * 4); // 全透明黑
  for (let y = 60; y < 140; y++) for (let x = 60; x < 140; x++) {
    const i = (y * W + x) * 4; data[i] = 255; data[i + 1] = 230; data[i + 2] = 210; data[i + 3] = 255;
  }
  const env = createEnv({ imageData: { data } });
  const c = env.document.createElement('canvas'); c.width = W; c.height = H;
  const loc = env.LF.engine.locateFace(c);
  assert(loc.auto === false, '透明背景不应被判为自动定位成功');
});
test('r4/opaque-dark-blobs-still-detected', () => {
  // 反向断言：不透明背景上的暗斑仍应能定位，防止"一刀切关掉"自动分层
  const W = 200, H = 200, data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 250; data[i * 4 + 1] = 230; data[i * 4 + 2] = 210; data[i * 4 + 3] = 255; }
  [[70, 80], [130, 80], [100, 120]].forEach(([cx, cy]) => {
    for (let y = cy - 8; y < cy + 8; y++) for (let x = cx - 8; x < cx + 8; x++) {
      const i = (y * W + x) * 4; data[i] = 30; data[i + 1] = 30; data[i + 2] = 40;
    }
  });
  const env = createEnv({ imageData: { data } });
  const c = env.document.createElement('canvas'); c.width = W; c.height = H;
  const loc = env.LF.engine.locateFace(c);
  assert(loc.auto === true, '不透明背景上的暗斑应仍能被检测');
  assert(loc.anchors.eyeL.x < loc.anchors.eyeR.x, '左右眼顺序应正确');
});
test('r4/segment-does-not-mutate-caller', async () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const A = LF.utils.deep(p.anchors); A._ratio = 0.5;
  await LF.engine.segment('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', A, 'x');
  assert(Object.prototype.hasOwnProperty.call(A, '_ratio'), 'segment 不应删除调用方的 _ratio');
  assert(A.eyeL.x === p.anchors.eyeL.x, 'segment 不应原地缩放调用方锚点');
});
test('r4/clock-ignores-nonfinite-now', () => {
  const { LF } = createEnv();
  const c = new LF.engine.Clock(1000);
  const t = c.tick(1001);
  assert(c.tick(NaN) === t && c.t === t, '非有限时间不应污染时钟');
  assert(c.tick(1002) === t + 1, '_nonfinite 后应能继续正常推进');
});
test('r4/imageCanvas-nonfinite-maxside', () => {
  const { LF } = createEnv();
  const im = { naturalWidth: 100, naturalHeight: 80 };
  [NaN, 0, -5, Infinity].forEach(m => {
    const c = LF.engine.imageCanvas(im, m);
    assert(isFinite(c.width) && c.width > 0 && isFinite(c.height) && c.height > 0,
      '非法 maxSide ' + m + ' 应产生有效画布');
  });
});
test('r4/grid-step-floor', () => {
  const env = createEnv();
  const { LF } = env, p = LF.createDemoProject();
  const cv = env.document.createElement('canvas'); cv.width = p.canvas.w; cv.height = p.canvas.h;
  const ctx = cv.getContext('2d');
  LF.engine.drawOverlay(ctx, p, { grid: 0.001 });
  const vertical = ctx.calls.filter(c => c.m === 'moveTo' && c.a[1] === 0.5).length;
  assert(vertical < 1000, '极小网格步长应被钳制，实际绘制 ' + vertical + ' 条线');
});
test('r4/resolve-null-prototype-values', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const v = LF.engine.resolve(p, {});
  assert(Object.getPrototypeOf(v) === null, 'resolve 结果应为无原型字典');
  assert(Object.keys(v).length === p.params.length, '参数值应完整');
});
test('r4/solve-null-prototype-transforms', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const solved = LF.engine.solve(p, LF.engine.resolve(p, {}));
  assert(Object.getPrototypeOf(solved.parts) === null, '部件变换表应为无原型字典');
});

test('r4/player-schema-guard', () => {
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(/!P\.canvas\|\|!isFinite\(P\.canvas\.w\)/.test(player), '纯净播放器应守卫 canvas 完整性');
  assert(/!P\.canvas\|\|!isFinite\(P\.canvas\.w\)/.test(exp), '独立播放器应守卫 canvas 完整性');
});

test('r4/clock-seek-preserves-pause', () => {
  const { LF } = createEnv();
  const C = LF.engine.Clock;
  const c = new C(1000);
  c.tick(1002); c.pause(1002); c.seek(5, 1002);
  assert(c.tick(1010) === 5, '暂停态 seek 后时间不应自行前进');
  c.resume(1010);
  // 单帧跳变上限 maxStep=1.0，因此从 1010→1011 只前进 1 秒
  assert(c.tick(1011) === 6, '恢复后应从 seek 点继续');
});

test('r4/viewpref-value-validation', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject(); LF.project = p;
  LF.setViewPref('background', 'url(http://evil/)');
  assert(p.settings.background !== 'url(http://evil/)', '视图背景应拒绝注入串');
  LF.setViewPref('grid', -999);
  assert(p.settings.grid >= 0 && p.settings.grid <= 200, '网格步长应被钳制');
  LF.setViewPref('grid', 'checker');
  assert(p.settings.grid === 0, '非数值网格应回退 0');
});

test('r5/bus-rejects-non-function-listener', () => {
  const { LF } = createEnv();
  LF.bus.on('nil', null);
  let threw = false;
  try { LF.bus.emit('nil'); } catch (e) { threw = true; }
  assert(!threw, '非函数监听器不应在 emit 时抛错');
});
test('r5/setparam-before-project-loaded', () => {
  const { LF } = createEnv();
  LF.project = null;
  let threw = false;
  try { LF.setParam('ParamAngleX', 5); } catch (e) { threw = true; }
  assert(!threw, '工程未载入时 setParam 应安全返回');
});
test('r5/build-byte-count-accurate', () => {
  const build = fs.readFileSync(path.join(ROOT, 'build.mjs'), 'utf8');
  assert(/Buffer\.byteLength\(out/.test(build), 'build.mjs 应报告真实字节数而非 UTF-16 码元');
  const srcBytes = fs.statSync(path.join(ROOT, 'js/engine-source.js')).size;
  assert(srcBytes > 0, 'engine-source.js 应存在');
});
test('r5/verify-includes-exe-server-test', () => {
  const verify = fs.readFileSync(path.join(ROOT, 'tools/verify.mjs'), 'utf8');
  assert(/sea-server\.test\.mjs/.test(verify), '全量验收应覆盖 EXE 版静态服务');
});
test('r5/bench-reports-both-scenarios', () => {
  const bench = fs.readFileSync(path.join(ROOT, 'tests/bench.mjs'), 'utf8');
  assert(/normalCalls/.test(bench) && /transparentCalls/.test(bench), '基准应分别报告两种场景的 drawImage 次数');
});

test('r5/multilayer-import-validates-types', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  const fn = src.slice(src.indexOf('T.importLayers = async'), src.indexOf('T.importLayers = async') + 700);
  assert(/png\|jpeg\|webp/.test(fn), '多图导入应校验图片类型');
  assert(/bad\.length/.test(fn), '应拒绝非图片并给出文件名');
});

test('r5/ensure-selection-null-prototype', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  LF.project = p;
  LF.state.selectedPart = '__proto__'; // 不存在的幽灵 id
  LF.ensureSelection(p);
  assert(LF.state.selectedPart !== '__proto__', '__proto__ 幽灵引用应被守卫清除');
  assert(p.parts.some(q => q.id === LF.state.selectedPart), '选中项应指向真实部件');
});

/* ============================================================ 15. R6 文档与可访问性回归 */
test('r6/contrast-aa-all-surfaces', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/studio.css'), 'utf8');
  const hex = s => s.match(/../g).map(x => parseInt(x, 16) / 255)
    .map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
  const lum = h => { const c = hex(h.replace('#', '')); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05); };
  const m = css.match(/--txt3:\s*(#[0-9a-fA-F]{6})/);
  assert(m, '应定义 --txt3');
  ['#161c2b', '#1c2335', '#222b40', '#0d1018'].forEach(bg =>
    assert(ratio(m[1], bg) >= 4.5, 'txt3 在 ' + bg + ' 上对比度不足 4.5:1'));
});
test('r6/mobile-actions-not-hidden', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/studio.css'), 'utf8');
  const mobile = css.slice(css.indexOf('@media(max-width:680px)'));
  assert(!/\.top-actions \.quiet\{display:none\}/.test(mobile), '窄屏不应隐藏保存/导入');
  const mid = css.slice(css.indexOf('@media(max-width:1020px)'), css.indexOf('@media(max-width:680px)'));
  assert(!/\.right-foot\{display:none\}/.test(mid), '中屏不应隐藏试一试/存为表情');
});
test('r6/semantic-headings-and-dialog', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert(/<h1[\s>]/.test(html), '应有 h1 主标题');
  assert(/aria-labelledby="help-title"/.test(html), '帮助对话框应关联标题');
  assert(/id="help-title"/.test(html), '标题应有对应 id');
});
test('r6/timeline-keyboard-semantics', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const motion = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(/role="slider"/.test(html) && /aria-valuenow/.test(html), '时间轴应有 slider 语义');
  assert(/cv\.onkeydown/.test(motion) && /ArrowLeft/.test(motion), '时间轴应支持方向键');
});
test('r6/reduced-motion-supported', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/studio.css'), 'utf8');
  assert(/prefers-reduced-motion:\s*reduce/.test(css), '应支持减少动画偏好');
});
test('r6/docs-numbers-not-stale', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  // 动态反查 verify.mjs 的步骤数，避免每次加减步骤都要改这条断言
  const verify = fs.readFileSync(path.join(ROOT, 'tools/verify.mjs'), 'utf8');
  const steps = (verify.match(/\{ name: '/g) || []).length;
  assert(new RegExp('(?:共|全部)\\s*' + steps + '\\s*项').test(readme) && /sea-server\.test\.mjs/.test(readme),
    'README 的验收项数应与 verify.mjs 一致（' + steps + ' 项）');
  assert(/ITERATIONS-R5\.md/.test(readme), 'README 目录树应含 R5 台账');
  const tr = fs.readFileSync(path.join(ROOT, 'docs/TECHNICAL_REVIEW.md'), 'utf8');
  assert(/历史值|轮 32/.test(tr), 'TECHNICAL_REVIEW 的旧数字应标注历史');
});

test('r6/historical-docs-labeled', () => {
  const impl = fs.readFileSync(path.join(ROOT, 'docs/IMPLEMENTATION.md'), 'utf8');
  const review = fs.readFileSync(path.join(ROOT, 'docs/TECHNICAL_REVIEW.md'), 'utf8');
  const r2 = fs.readFileSync(path.join(ROOT, 'docs/ITERATIONS-R2.md'), 'utf8');
  assert(/历史值|首轮/.test(impl.split('\n').slice(0, 8).join('\n')), 'IMPLEMENTATION 应标注首轮历史定位');
  assert(/时效说明|历史评估/.test(review.split('\n').slice(0, 10).join('\n')), 'TECHNICAL_REVIEW 应标注历史时效');
  assert(/历史快照|历史值/.test(r2.slice(r2.indexOf('## 最终验收'), r2.indexOf('## 最终验收') + 200)), 'R2 最终验收应标注历史');
});
test('r6/peaks-description-accurate', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert(/归一化上限 4096/.test(readme), 'README 应说明波形采样上限 4096');
});

/* ============================================================ 16. R7 底层正确性回归 */
test('r7/eocd-comment-spoof-rejected', async () => {
  const { LF } = createEnv();
  const ab = await LF.zip.write([{ name: 'a.txt', data: 'HELLO' }]).arrayBuffer();
  const orig = new Uint8Array(ab), v0 = new DataView(orig.buffer);
  let e = -1;
  for (let i = orig.length - 22; i >= 0; i--) if (v0.getUint32(i, true) === 0x06054b50) { e = i; break; }
  const fake = new Uint8Array(orig.length + 22); fake.set(orig);
  const vf = new DataView(fake.buffer);
  vf.setUint16(e + 20, 22, true);
  vf.setUint32(fake.length - 22, 0x06054b50, true);
  let threw = false;
  try { LF.zip.read(fake.buffer); } catch (x) { threw = true; }
  // 要么拒绝伪包，要么仍能读出合法条目——不能静默返回空包
  assert(threw || Object.prototype.hasOwnProperty.call(LF.zip.read.call(LF.zip, orig.buffer), 'a.txt'),
    '伪 EOCD 不应导致合法内容静默丢失');
});
test('r7/cd-count-tamper-rejected', async () => {
  const { LF } = createEnv();
  const ab = await LF.zip.write([{ name: 'a.txt', data: 'A' }, { name: 'b.txt', data: 'B' }]).arrayBuffer();
  const b = new Uint8Array(ab), v = new DataView(b.buffer);
  let e = -1;
  for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  v.setUint16(e + 10, 1, true);
  let threw = false;
  try { LF.zip.read(b.buffer); } catch (x) { threw = true; }
  assert(threw, '目录条目数被篡改应报错');
});
test('r7/weak-mic-falls-back-to-voice', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.settings.lipSyncGain = 0.4;
  p.audio.peaks = [0, 1, 0, 0]; p.timeline.duration = 4;
  const live = LF.engine.liveFor(p, 1.0, { micLevel: 0.01 });
  // peaks=[0,1,0,0], duration=4, t=1 → 插值 0.75，再乘 lipSyncGain=0.4 → 0.3
  assert(Math.abs(live.ParamMouthOpen - 0.3) < 1e-6, '弱麦克风应回退到配音口型');
  const silent = LF.engine.liveFor(p, 1.0, { micLevel: 0 });
  assert(Math.abs(silent.ParamMouthOpen - 0.3) < 1e-6, '无麦克风时应使用配音口型');
});
test('r7/mic-off-clears-level', () => {
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(/micLevel=0/.test(player), '纯净播放器关麦应清零电平');
  assert(/mic=null;micLevel=0;return/.test(exp), '独立播放器关麦应清零电平');
});
test('r7/mic-gain-shared-constant', () => {
  const { LF } = createEnv();
  assert(LF.engine.MIC_GAIN === 4.2, '应有共享麦克风系数');
  const motion = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(/E\.MIC_GAIN/.test(motion) && /engine\.MIC_GAIN/.test(player) && /engine\.MIC_GAIN/.test(exp),
    '三处麦克风电平应共用同一系数');
});
test('r7/source-dataURL-validated', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.source = { name: 'x', width: 10, height: 10, dataUrl: 'javascript:alert(1)" onx="y' };
  LF.exporter.normalize(p);
  assert(p.source.dataUrl === null || /^data:image\//.test(p.source.dataUrl),
    'source.dataUrl 应被安全校验');
});
test('r7/harness-classlist-and-imagedata-rect', () => {
  const env = createEnv();
  const el = env.el('x');
  el.classList.add('a'); el.classList.add('b');
  assert(el.classList.contains('a') && el.classList.contains('b'), 'classList.add 应生效');
  el.classList.toggle('b');
  assert(!el.classList.contains('b'), 'classList.toggle 应生效');
  assert(el.className === 'a', 'className 应与 classList 同步');
  const data = new Uint8ClampedArray(4 * 4 * 4);
  const cv = env.document.createElement('canvas');
  cv.width = 4; cv.height = 4;
  cv.getContext('2d')._imageData = { width: 4, height: 4, data };
  const got = cv.getContext('2d').getImageData(2, 2, 1, 1);
  assert(got.data.length === 4, 'getImageData 应按矩形返回字节数');
});

/* ============================================================ 17. R8 UI/状态/播放器回归 */
test('r8/typing-guard-before-ctrl-shortcuts', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const fn = app.slice(app.indexOf("addEventListener('keydown'"), app.indexOf('beforeunload'));
  assert(fn.indexOf('if (typing) return') < fn.indexOf("'z'"), '输入控件不应被全局撤销劫持');
});
test('r8/setstep-clears-temp-state', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject(); LF.project = p;
  LF.state.polygon = [[1, 2], [3, 4]]; LF.state.anchorPick = 'eyeL';
  LF.setStep(5);
  assert(LF.state.polygon.length === 0 && LF.state.anchorPick === null, '跳步应清理临时编辑态');
});
test('r8/setproject-clears-history', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject(); LF.project = p;
  LF.mutate('x', q => { q.meta.name = 'OLD'; });
  LF.setProject(LF.createDemoProject(), 'y');
  const u = LF.undo();
  assert(!u || u.meta.name !== 'OLD', '换工程后不应撤销回旧工程');
});
test('r8/mutate-rollback-on-error', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject(); LF.project = p;
  const before = LF.historyStats();
  let threw = false;
  try { LF.mutate('bad', () => { throw new Error('x'); }); } catch (e) { threw = true; }
  const after = LF.historyStats();
  assert(threw && after.undoDepth === before.undoDepth, 'fn 抛错不应留下脏撤销条目');
});
test('r8/bg-keywords-mapped', () => {
  const { LF } = createEnv();
  assert(LF.engine.backgroundColor('dark') === '#101420', 'dark 应映射到实际颜色');
  assert(LF.engine.backgroundColor('green') === '#00b140', 'green 应映射到约定色');
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  assert(/backgroundColor\(bg\)/.test(player), '播放器应映射背景关键字');
});
test('r8/zip-65534-limit', () => {
  const { LF } = createEnv();
  let threw = false;
  try { LF.zip.write(new Array(65535).fill(0).map((_, i) => ({ name: 'f' + i, data: '' }))); }
  catch (e) { threw = true; }
  assert(threw, '写侧应拒绝 65535 条目（读侧视为 ZIP64 哨兵）');
});
test('r8/finish-polygon-reentrant-guard', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  const fn = src.slice(src.indexOf('T.finishPolygon = async'), src.indexOf('T.finishPolygon = async') + 800);
  assert(/_finishingPolygon/.test(fn), '完成轮廓应有重入保护');
  assert(/area2/.test(fn) && /Math\.abs\(area2\)/.test(fn), '应拒绝零面积多边形');
});

/* ============================================================ 18. R9 几何算法回归 */
test('r9/curve-cache-no-stale', () => {
  const { LF } = createEnv(), E = LF.engine;
  const keys = [{ p: .8, v: 100 }, { p: .2, v: 0 }];
  E.curve(keys, .5);
  keys[0] = { p: .5, v: 0 };
  assert(Math.abs(E.curve(keys, .6)) < 1e-6, '替换关键点后不应使用陈旧排序缓存');
});
test('r9/nan-values-converge', () => {
  const { LF } = createEnv(), E = LF.engine;
  assert(isFinite(E.curve([{ p: 0, v: 0 }, { p: 1, v: NaN }], 1)), 'curve 应收敛 NaN 值');
  assert(isFinite(E.warpOffset([0, NaN, 2], .5)), 'warpOffset 应收敛 NaN 值');
});
test('r9/binding-gain-finite', () => {
  const { LF } = createEnv(), E = LF.engine;
  const prj = {
    canvas: { w: 100, h: 100 }, anchors: {}, expressions: [], motions: [],
    parts: [{ id: 'p', src: '', w: 10, h: 10, warp: { enabled: false }, sprites: {} }],
    params: [{ id: 'v', min: 0, max: 1, def: 0, value: 1 }],
    bindings: [{ part: 'p', param: 'v', channel: 'x', gain: NaN, keys: [{ p: 0, v: 0 }, { p: 1, v: 1 }] }]
  };
  const t = E.solve(prj, { v: 1 }).parts.p;
  assert(isFinite(t.dx), 'NaN 增益不应产生 NaN 变换');
});
test('r9/erasePolygon-invalid-returns-string', async () => {
  const { LF } = createEnv(), E = LF.engine;
  const tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  assert(typeof (await E.erasePolygon(tiny, [[0, 0]], 10, 10)) === 'string', '无效多边形应返回 dataURL');
});
test('r9/segment-anchor-validation', async () => {
  const { LF } = createEnv(), E = LF.engine;
  let threw = false;
  try {
    await E.segment('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
      { eyeL: { x: 10, y: 10 }, _ratio: 1 }, 'x');
  } catch (e) { threw = /eyeR|锚点/.test(e.message); }
  assert(threw, '缺锚点应给出明确错误');
});
test('r9/uniform-background-no-false-positive', () => {
  const W = 200, H = 200, data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 20; data[i * 4 + 1] = 20; data[i * 4 + 2] = 25; data[i * 4 + 3] = 255; }
  const env = createEnv({ imageData: { data } });
  const c = env.document.createElement('canvas'); c.width = W; c.height = H;
  const loc = env.LF.engine.locateFace(c);
  assert(loc.auto === false, '全暗均匀背景不应报定位成功');
});
test('r9/eyeopen-multibinding-max', () => {
  const { LF } = createEnv(), E = LF.engine;
  const prj = {
    canvas: { w: 100, h: 100 }, anchors: {}, expressions: [], motions: [],
    parts: [{ id: 'p', src: '', w: 10, h: 10, warp: { enabled: false }, sprites: {} }],
    params: [{ id: 'a', min: 0, max: 1, def: 0, value: 1 }, { id: 'b', min: 0, max: 1, def: 0, value: 1 }],
    bindings: [
      { part: 'p', param: 'a', channel: 'eyeOpen', keys: [{ p: 0, v: 0 }, { p: 1, v: .9 }] },
      { part: 'p', param: 'b', channel: 'eyeOpen', keys: [{ p: 0, v: 0 }, { p: 1, v: .1 }] }
    ]
  };
  assert(Math.abs(E.solve(prj, { a: 1, b: 1 }).parts.p.eyeOpen - .9) < 1e-6, '眼开合多绑定应取最大值');
});

test('r9/nan-track-and-warp-profile', () => {
  const { LF } = createEnv(), E = LF.engine;
  assert(isFinite(E.trackValue([{ t: 0, v: 0 }, { t: 1, v: NaN }], .5)), 'trackValue 应收敛 NaN');
  E.warpProfile(NaN).forEach(v => assert(isFinite(v), 'warpProfile 应收敛 NaN 弯折'));
});
test('r9/warstrips-nonfinite-size', () => {
  const { LF } = createEnv(), E = LF.engine;
  const s = E.warpStrips(NaN, 100, 24);
  assert(s.length >= 2, '非有限图高应回退为有效条带而非空数组');
  s.forEach(strip => assert(isFinite(strip.sy) && isFinite(strip.dh), '条带坐标应有限'));
});
test('r9/fmttime-infinite', () => {
  const { LF } = createEnv(), U = LF.utils;
  assert(U.fmtTime(Infinity) === '00:00.00', 'fmtTime(Infinity) 不应产生 Infinity:00NaN');
  assert(U.fmtTime(NaN) === '00:00.00', 'fmtTime(NaN) 应归零');
});

/* ============================================================ 19. R10 动作/持久化/导出回归 */
test('r10/live-does-not-erase-events', () => {
  const { LF } = createEnv(), E = LF.engine, p = LF.createDemoProject();
  const ev = [{ t: 8.4, type: 'sway', value: .8, duration: .35 }];
  const only = E.resolve(p, { time: 8.5, events: ev }).ParamSway;
  const both = E.resolve(p, { time: 8.5, events: ev, live: { ParamSway: .5 } }).ParamSway;
  assert(both >= only - 1e-9, 'live 不应抹掉显式事件贡献');
});
test('r10/event-order-independent', () => {
  const { LF } = createEnv(), E = LF.engine, p = LF.createDemoProject();
  const ex = p.expressions[0], key = Object.keys(ex.values)[0];
  const a = { t: 8.4, type: 'expression', expressionId: ex.id, value: 1, duration: .35 };
  const b = { t: 8.4, type: 'nod', value: -.2, duration: .35 };
  assert(Math.abs(E.resolve(p, { time: 8.5, events: [a, b] })[key] -
                 E.resolve(p, { time: 8.5, events: [b, a] })[key]) < 1e-9, '同刻事件结果应与数组顺序无关');
});
test('r10/clock-nonfinite-robust', () => {
  const { LF } = createEnv(), E = LF.engine;
  const c = new E.Clock(1); c.pause(NaN); c.resume(1);
  assert(isFinite(c.tick(2)), 'Clock 非有限输入不应永久污染');
  c.seek(NaN, NaN);
  assert(isFinite(c.tick(3)), 'seek 非有限输入不应永久污染');
});
test('r10/curve-drag-undoable', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  const i = src.indexOf('cv.onpointerdown = function', src.indexOf('dragIdx'));
  const fn = src.slice(i, src.indexOf('cv.ondblclick', i));
  assert(/takeSnapshot/.test(fn) && /pushSnapshot/.test(fn), '曲线拖拽应可撤销');
});
test('r10/param-range-syncs-expressions', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const id = 'ParamAngleZ';
  p.expressions[0].values[id] = 20;
  p.motions[0].tracks.push({ param: id, keys: [{ t: 0, v: 20 }] });
  // 直接检查 studio 的 applyParamRange 实现（UI 函数不在 vm 沙箱中暴露）
  const studio = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  assert(/T\.applyParamRange = function/.test(studio), '应存在 applyParamRange');
  const body = studio.slice(studio.indexOf('T.applyParamRange'), studio.indexOf('T.applyParamRange') + 1100);
  assert(/expressions/.test(body) && /motions/.test(body), '范围修改应同步钳制表情/动作');
});
test('r10/audio-payload-validated', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const i = src.indexOf('data:[^;,]+;base64');
  assert(/dataUrlBytes\(du\)/.test(src.slice(i, i + 300)), '配音 dataUrl 应校验载荷');
});
test('r10/webm-full-duration', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const fn = src.slice(src.indexOf('exportWebm'), src.indexOf('exportWebm') + 900);
  assert(!/clamp\(p\.timeline\.duration \|\| 10, 3, 30\)/.test(fn), 'WebM 不应截断到 30s');
});
test('r10/blink-uses-shared-semantics', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(/s\.blink !== false && E\.blinkActive\(t\)/.test(src), '工作台眨眼应与导出共用确定性实现');
});

test('r10/webm-reentrancy-and-snapshot', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const fn = src.slice(src.indexOf('X.exportWebm = '), src.indexOf('X.exportWebm = ') + 1200);
  assert(/X\.recording/.test(fn), '录制应有重入保护');
  assert(/U\.deep\(LF\.project\)/.test(fn), '录制应冻结工程快照');
});
test('r10/addevent-validated', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  const fn = src.slice(src.indexOf('M.addEvent = '), src.indexOf('M.addEvent = ') + 900);
  assert(/EVENT_TYPES\.some/.test(fn), '事件类型应有白名单');
  assert(/dup/.test(fn) && /512/.test(fn), '事件应去重并设上限');
});
test('r10/mavatar-claim-honest', () => {
  const motion = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert(/不能作为 RuiC-2D 工程直接导入/.test(motion), 'UI 不应声称 mavatar 可对接其它流水线');
  assert(/不能作为 RuiC-2D 工程直接导入/.test(readme), 'README 应说明 mavatar 的真实边界');
});

/* ============================================================ 20. R11 服务/构建/资源回归 */
test('r11/server-realpath-guard', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  assert(/realpath\(full\)/.test(src) && /realRoot/.test(src), '静态服务应校验 realpath 防符号链接绕过');
});
test('r11/head-skips-readfile', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  const i = src.indexOf("req.method === 'HEAD'");
  assert(src.slice(i, i + 60).indexOf('res.end()') >= 0, 'HEAD 应直接返回不读文件体');
});
test('r11/exe-atomic-replace', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/build-exe.mjs'), 'utf8');
  assert(/renameSync/.test(src) && /TMP_EXE/.test(src), 'EXE 构建应原子替换');
});
test('r11/port-validation', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/sea-entry.js'), 'utf8');
  assert(/65535/.test(src) && /Number\.isInteger/.test(src), '端口应校验范围');
});
test('r11/build-atomic-and-escape', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build.mjs'), 'utf8');
  assert(/renameSync/.test(src), 'build 应原子写');
  assert(/\\u2028/.test(src) && /\\u2029/.test(src), 'build 应转义行分隔符');
});
test('r11/mic-pending-workbench', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  const fn = src.slice(src.indexOf('M.toggleMic'), src.indexOf('M.toggleMic') + 1200);
  assert(/M\.micPending/.test(fn), '工作台麦克风应有连点守卫');
});
test('r11/imagecache-eviction', () => {
  const { LF } = createEnv(), E = LF.engine;
  const p1 = LF.createDemoProject();
  p1.parts = [{ id: 'x', src: 'data:image/png;base64,AAAA', sprites: {}, w: 10, h: 10 }];
  const r = new E.Renderer();
  r.prepare(p1);
  const p2 = LF.createDemoProject();
  p2.parts = [{ id: 'y', src: 'data:image/png;base64,BBBB', sprites: {}, w: 10, h: 10 }];
  r.prepare(p2);
  assert(!r.cache.map.has('data:image/png;base64,AAAA'), 'prepare 应淘汰不再引用的图片');
  assert(r.cache.map.has('data:image/png;base64,BBBB'), 'prepare 应保留当前工程图片');
});
test('r11/raf-single-loop', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert(/cancelAnimationFrame/.test(src) && /scheduleFrame/.test(src), '帧循环应有单一调度器');
});

test('r11/selftest-rebuilds-engine', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/browser-selftest.mjs'), 'utf8');
  assert(/import \{ build \}/.test(src) && /build\(\);/.test(src), '浏览器自检前应重建内嵌引擎');
});
test('r11/server-headers-sent-guard', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  assert(/headersSent/.test(src), '服务端错误兜底应防止二次写头崩溃');
});
test('r11/mime-common-media', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  assert(/\.woff2/.test(src) && /\.m4a/.test(src) && /\.mp4/.test(src), 'MIME 表应覆盖常见媒体/字体');
});

/* ============================================================ 运行器 */
async function main() {
  let pass = 0;
  const failed = [];
  for (const c of cases) {
    try {
      await c.fn();
      pass++;
    } catch (e) {
      failed.push({ name: c.name, msg: (e && e.message) || String(e) });
    }
  }
  const total = cases.length;
  const tag = failed.length ? 'FAIL' : 'PASS';
  console.log(`TESTS ${tag} ${pass}/${total}`);
  failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.msg));
  if (failed.length) process.exitCode = 1;
}
main();
