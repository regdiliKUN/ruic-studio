/* RuiC Studio · 离线回归自检
 * 运行：node tests/run.mjs
 * 每轮迭代在此追加断言；任何一轮的改动都必须让全部断言通过。
 */
import { createStudio, ROOT, PNG_1X1 } from './harness.mjs';
import { checkServer } from './server.test.mjs';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const cases = [];
const test = (name, fn) => cases.push({ name, fn });
const assert = (cond, msg) => { if (!cond) throw new Error(msg || '断言失败'); };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const U8 = () => new Uint8Array([1, 2, 3, 4]);
const assertThrows = (fn, keyword) => {
  try { fn(); } catch (e) {
    assert(e.message.indexOf(keyword) >= 0, '错误信息不含「' + keyword + '」：' + e.message);
    return;
  }
  throw new Error('应当抛错但没有');
};

let ctx, LF, U, E, X, M;
function setup() {
  ctx = createStudio();
  LF = ctx.LF; U = LF.utils; E = LF.engine; X = LF.exporter; M = LF.motion;
}

/* ---------------------------------------------------------------- 基线（轮 1） */
test('沙箱加载全部核心脚本', () => {
  setup();
  assert(LF && LF.engine && LF.utils && LF.zip && LF.exporter, '核心命名空间缺失');
  assert(LF.panels[1] && LF.panels[6] && LF.shell && LF.motion, '模块未全部注册');
  assert(typeof LF.createDemoProject === 'function', '示例工程工厂缺失');
});

test('示例工程结构完整', () => {
  const p = LF.project;
  assert(p.format === 'ruic-studio-project', 'format 错误');
  assert(p.parts.length >= 8 && p.params.length === 15, '图层/参数数量异常');
  assert(p.bindings.length > 8 && p.expressions.length >= 6 && p.motions.length >= 6, '默认资产不足');
  assert(p.parts.every(q => q.src && q.pivot && q.warp), '部件字段缺失');
  const mouth = p.parts.filter(q => q.kind === 'mouth')[0];
  assert(['closed', 'a', 'i', 'o'].every(k => mouth.sprites[k]), '口型差分缺失');
});

test('绑定曲线与轨道插值端点正确', () => {
  const keys = [{ p: 0, v: -1 }, { p: .5, v: 0 }, { p: 1, v: 1 }];
  assert(near(E.curve(keys, 0, 'linear'), -1), '曲线左端点');
  assert(near(E.curve(keys, .5, 'linear'), 0), '曲线中点');
  assert(near(E.curve(keys, 1, 'linear'), 1), '曲线右端点');
  assert(near(E.curve(keys, -3, 'linear'), -1), '曲线下界钳制');
  assert(near(E.curve(keys, 9, 'linear'), 1), '曲线上界钳制');
  assert(near(E.curve([], .5), 0), '空曲线应返回 0');
  const tr = [{ t: 0, v: 0 }, { t: 1, v: 1 }];
  assert(near(E.trackValue(tr, .5), .5), '轨道中点');
  assert(near(E.trackValue(tr, 99), 1), '轨道越界取末值');
  assert(E.trackValue([], .5) === null, '空轨道应返回 null');
});

test('参数求值有限且钳制在范围内', () => {
  const p = LF.project;
  const v = E.resolve(p, { time: 1.2, events: p.events, live: { ParamMouthOpen: 99, ParamAngleZ: -999 } });
  assert(Object.keys(v).every(k => isFinite(v[k])), '出现非有限数值');
  assert(v.ParamMouthOpen <= 1 && v.ParamAngleZ >= -30, '未按参数范围钳制');
  assert(v.ParamEyeLOpen >= 0 && v.ParamEyeLOpen <= 1, '眨眼事件越界');
});

test('解算器输出每个部件的变换', () => {
  const s = E.solve(LF.project, LF.getValues());
  assert(Object.keys(s.parts).length === LF.project.parts.length, '部件变换数量不符');
  assert(s.groups.head && s.groups.body && s.groups.head.pivot, '分组/枢轴缺失');
  assert(Object.keys(s.parts).every(k => isFinite(s.parts[k].dx) && isFinite(s.parts[k].alpha)), '变换含非有限值');
});

test('ZIP 写入→读出往返（含中文文件名）', async () => {
  const z = LF.zip.write([
    { name: 'a.txt', data: 'hello 灵偶' },
    { name: 'dir/图.json', data: '{"x":1}' },
    { name: 'bin.dat', data: U8() }
  ]);
  assert(z.size > 100, 'ZIP 体积异常');
  const entries = LF.zip.read(await z.arrayBuffer());
  assert(U.bytesText(entries['a.txt']) === 'hello 灵偶', '文本内容不一致');
  assert(U.bytesText(entries['dir/图.json']) === '{"x":1}', '中文路径不一致');
  assert(entries['bin.dat'][2] === 3, '二进制内容不一致');
});

test('工程归一化幂等', () => {
  const p = JSON.parse(JSON.stringify(LF.project));
  X.normalize(p); X.normalize(p);
  assert(p.parts.length === LF.project.parts.length, '归一化改变了部件数量');
  assert(p.settings.idle === true && p.timeline.duration === 10, '默认设置丢失');
});

test('独立播放器 HTML 自包含', async () => {
  const html = await X.buildStandaloneHtml();
  assert(html.length > 30000, '内嵌引擎缺失');
  assert(html.indexOf('new LF.engine.Renderer') > 0, '播放器未创建渲染器');
  assert(html.indexOf('__PROJECT__') < 0 && html.indexOf('__ENGINE__') < 0, '模板占位符未替换');
  assert(html.indexOf('</html>') > 0, 'HTML 未闭合');
});

test('角色包文件清单与 ZIP 往返', async () => {
  const pkg = await X.buildPackage();
  const names = pkg.files.map(f => f.name);
  ['manifest.json', 'project.json', 'preview.png', 'player.html', 'README.txt'].forEach(n => assert(names.includes(n), '缺少 ' + n));
  assert(names.filter(n => n.startsWith('parts/')).length >= LF.project.parts.length, '图层 PNG 数量不足');
  const z = LF.zip.read(await LF.zip.write(pkg.files).arrayBuffer());
  assert(JSON.parse(U.bytesText(z['project.json'])).format === 'ruic-studio-project', '工程回读失败');
  assert(z['preview.png'][0] === 0x89, '预览图不是 PNG');
});

test('六个阶段面板均可渲染', () => {
  for (let s = 1; s <= 6; s++) {
    const html = (LF.panels[s] && LF.panels[s].render()) || '';
    assert(html.length > 120, '阶段 ' + s + ' 面板为空');
  }
});

test('单图自动分层产出 4 层与差分精灵', async () => {
  const canvas = ctx.document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const seg = await E.segment(PNG_1X1, null, 'test.png');
  assert(seg.parts.length === 4, '分层数量错误');
  assert(seg.parts[1].sprites.closed && seg.parts[3].sprites.a, '闭眼/口型差分缺失');
  assert(seg.anchors.eyeL.x < seg.anchors.eyeR.x, '双眼锚点顺序错误');
});

test('导出三种产物真实产出文件', async () => {
  const captured = [], orig = U.download;
  U.download = (blob, name) => captured.push({ blob, name });
  try {
    await X.exportYxavatar(); await X.exportMavatar(); X.exportJson();
  } finally { U.download = orig; }
  assert(captured.some(c => /\.yxavatar$/.test(c.name) && c.blob.size > 10000), '角色包导出失败');
  assert(captured.some(c => /\.mavatar$/.test(c.name) && c.blob.size > 1000), '兼容包导出失败');
  assert(captured.some(c => /\.json$/.test(c.name) && c.blob.size > 1000), '工程 JSON 导出失败');
});

test('静态资源齐全', () => {
  ['index.html', 'player.html', 'css/studio.css', 'js/engine.js', 'js/core.js', 'js/exporter.js',
    'js/studio.js', 'js/motion.js', 'js/app.js', 'js/engine-source.js', 'README.md', 'docs/IMPLEMENTATION.md']
    .forEach(f => assert(fs.existsSync(path.join(ROOT, f)), '缺少 ' + f));
});

/* ---------------------------------------------------------------- 轮 2 */
test('圈选新部件必定获得独立摆动绑定', () => {
  const p = LF.project; // 示例角色本身已有多条 ParamSway 绑定
  assert(p.bindings.some(b => b.param === 'ParamSway'), '前置条件：工程已有摆动绑定');
  const before = p.bindings.length;
  p.parts.push({ id: 'p_new', kind: 'custom' });
  const b = LF.studio.ensureSwayBinding(p, 'p_new');
  assert(b && b.part === 'p_new' && b.channel === 'warp', '未为新部件补绑定');
  assert(p.bindings.length === before + 1, '绑定数量异常');
  assert(LF.studio.ensureSwayBinding(p, 'p_new') === null, '同一部件被重复添加');
  p.parts.push({ id: 'p_new2', kind: 'custom' });
  assert(LF.studio.ensureSwayBinding(p, 'p_new2'), '第二个新部件漏绑定（旧实现的缺陷）');
});

/* ---------------------------------------------------------------- 轮 3 */
test('删除图层 / 撤销 / 幽灵引用后选中态始终有效', () => {
  const p = LF.project;
  const delId = p.parts[p.parts.length - 1].id;
  LF.state.selectedPart = delId;
  LF.mutate('移除图层', pj => {
    pj.parts = pj.parts.filter(q => q.id !== delId);
    pj.bindings = pj.bindings.filter(b => b.part !== delId);
  });
  assert(LF.state.selectedPart !== delId, '仍指向已删除部件');
  assert(LF.project.parts.some(q => q.id === LF.state.selectedPart), '删除后选中态无效');
  LF.undo();
  assert(LF.project.parts.some(q => q.id === LF.state.selectedPart), '撤销后选中态无效');
  LF.state.isolate = 'ghost'; LF.state.bindingSelected = 'ghost';
  LF.state.bindingParam = 'ghost'; LF.state.activeMotion = 'ghost'; LF.state.activeExpression = 'ghost';
  LF.ensureSelection();
  assert(LF.state.isolate === null && LF.state.bindingSelected === null && LF.state.bindingParam === null, '幽灵引用未清理');
  assert(LF.state.activeMotion === null && LF.state.activeExpression === null, '幽灵动作/表情未清理');
});

/* ---------------------------------------------------------------- 轮 4 */
test('重建分层保留用户绑定与手调曲线，只补缺失项', () => {
  const p = LF.project;
  p.parts.push({ id: 'p_custom', kind: 'custom' });
  p.bindings.push({
    id: 'b_user', param: 'ParamCustom_X', part: 'p_custom', channel: 'x', gain: 42,
    keys: [{ p: 0, v: 0 }, { p: 1, v: 1 }], easing: 'linear'
  });
  const eye = p.bindings.filter(b => b.param === 'ParamEyeLOpen')[0];
  eye.gain = 3.14; // 模拟用户手调
  const merged = LF.studio.mergeBindings(p.bindings, p.parts);
  assert(merged.some(b => b.id === 'b_user'), '自定义参数绑定被抹掉');
  assert(merged.filter(b => b.param === 'ParamEyeLOpen')[0].gain === 3.14, '手调绑定被默认覆盖');
  const reduced = p.parts.filter(q => q.id !== 'p_custom');
  assert(!LF.studio.mergeBindings(p.bindings, reduced).some(b => b.id === 'b_user'), '指向已删部件的绑定未清理');
  const withNewEye = reduced.concat([{ id: 'p_eye_new', kind: 'eyeL' }]);
  const grown = LF.studio.mergeBindings(p.bindings, withNewEye);
  assert(grown.some(b => b.part === 'p_eye_new' && b.param === 'ParamEyeLOpen'), '新增眼层未补默认绑定');
  assert(grown.filter(b => b.part === 'p_eyeL' && b.param === 'ParamEyeLOpen').length === 1, '已有绑定被重复添加');
});

/* ---------------------------------------------------------------- 轮 5 */
test('条带切分不越界，网格控制点按高度产生不同偏移', () => {
  const strips = E.warpStrips(1000, 500, 24);
  assert(strips.length === 24, '条带数量错误');
  assert(strips.every(s => s.sh >= 0 && s.dh >= 0 && s.sy + s.sh <= 1000), '源矩形越过图像底边');
  assert(strips[23].sy + strips[23].sh === 1000, '源侧未精确覆盖到底');
  assert(strips[23].dy + strips[23].dh === 500, '目标侧未精确覆盖到底');
  assert(strips.slice(0, -1).every(s => s.dh > 500 / 24), '条间缺少重叠补偿');
  assert(E.warpStrips(2, 1024, 24).length === 2, '极小图应自动减少条数');
  assert(E.hasWarp([0, 0, 0, 0, 0], 0) === false, '全零点应走快速路径');
  assert(E.hasWarp([0, 0, 30, 0, 0], 0) === true, '非零控制点应触发形变');
  assert(E.warpProfile(10)[3] === 10, '动态轮廓峰值错误');

  const p = JSON.parse(JSON.stringify(LF.project));
  const part = p.parts[0];
  p.parts = [part]; p.bindings = [];
  part.warp.enabled = true; part.warp.points = [0, 10, 40, 20, -30];
  const r = new E.Renderer();
  r.cache.map.set(part.src, { naturalWidth: 200, naturalHeight: 100, complete: true });
  const c = ctx.document.createElement('canvas');
  r.draw(c.getContext('2d'), p, E.resolve(p, {}), {});
  const calls = (c._drawCalls || []).filter(a => a.length === 9);
  assert(calls.length >= 20, '未走条带形变路径，实际 ' + calls.length);
  assert(new Set(calls.map(a => a[5])).size > 5, '网格点仍是整体平移而非逐条带弯曲');
});

/* ---------------------------------------------------------------- 轮 6 */
test('坏图片只加载一次，并如实报告缺层', async () => {
  const bad = createStudio({ brokenImages: /BROKEN/ });
  const p = bad.LF.project, badSrc = 'data:image/png;base64,BROKEN-pixel';
  p.parts[0].src = badSrc;
  const r = new bad.LF.engine.Renderer();
  r.prepare(p);
  const n0 = bad.__stats.images;
  r.prepare(p); r.prepare(p);
  assert(bad.__stats.images === n0, '失败资源被反复重新加载');
  assert(r.cache.failed.has(badSrc), '未记录失败资源');
  assert(r.cache.get(PNG_1X1) !== null, '正常图层被误判为失败');
  const n1 = bad.__stats.images;
  const res = await r.cache.ready(p);
  assert(res.ok === false && res.failed.indexOf(badSrc) >= 0, 'ready 未如实报告缺层');
  assert(res.total >= 2, '未等待全部图层资源');
  await r.cache.ready(p);
  assert(bad.__stats.images === n1, '重复 ready 又发起了失败请求');
});

/* ---------------------------------------------------------------- 轮 7 */
test('关键点排序缓存命中、可失效且不污染工程 JSON', () => {
  const keys = [{ p: 1, v: 1 }, { p: .5, v: 0 }, { p: 0, v: -1 }];
  assert(near(E.curve(keys, .5, 'linear'), 0), '排序缓存改变了求值结果');
  assert(keys._sorted && keys._sorted.length === 3 && keys._sorted[0].p === 0, '排序结果未缓存');
  assert(JSON.stringify(keys).indexOf('_sorted') < 0, '缓存属性污染了 JSON');
  assert(E.curve(keys, .5, 'linear') === 0 && keys._sorted.length === 3, '重复求值不应重建缓存');
  keys[0].p = -1; // 模拟用户拖动控制点导致顺序变化
  assert(E.curve(keys, 0, 'linear') === -1, '顺序变化后未自动重排');
  const tr = [{ t: 2, v: 1 }, { t: 0, v: 0 }, { t: 1, v: .5 }];
  assert(near(E.trackValue(tr, 1), .5), '轨道缓存改变了插值结果');
  assert(tr._sortedT && tr._sortedT[0].t === 0, '轨道排序未缓存');
  assert(JSON.stringify(tr).indexOf('_sortedT') < 0, '轨道缓存污染了 JSON');
});

/* ---------------------------------------------------------------- 轮 8 */
test('参数表按工程缓存，结构变更自动失效且不污染导出', () => {
  const p = LF.project;
  const a = E.paramMap(p);
  assert(a === E.paramMap(p), '重复求值未命中缓存');
  assert(a.ParamAngleX.min === -30, '参数表内容错误');
  assert(JSON.stringify(p).indexOf('paramMapCache') < 0, '缓存泄露到工程 JSON');
  E.invalidate(p);
  assert(E.paramMap(p) !== a, '显式失效后未重建');
  LF.mutate('新增参数', pj => pj.params.push({
    id: 'ParamTmp', name: '临时', group: '自定义', min: 0, max: 1, def: 0, value: 0, unit: ''
  }));
  assert(!!E.paramMap(LF.project).ParamTmp, 'mutate 后缓存未刷新（新参数会失效）');
  const v = E.resolve(LF.project, { live: { ParamTmp: 5 } });
  assert(v.ParamTmp === 1, '新参数未按范围钳制');
  LF.undo();
  assert(!E.paramMap(LF.project).ParamTmp, '撤销后缓存仍残留旧参数');
});

/* ---------------------------------------------------------------- 轮 9 */
test('零透明度图层跳过绘制，恢复后正常绘制', () => {
  const p = JSON.parse(JSON.stringify(LF.project));
  p.parts = [p.parts[0]]; p.bindings = [];
  p.parts[0].warp.enabled = false;
  p.parts[0].warp.points = [0, 0, 0, 0, 0];
  const r = new E.Renderer();
  r.cache.map.set(p.parts[0].src, { complete: true, naturalWidth: 200, naturalHeight: 100 });
  const c = ctx.document.createElement('canvas');
  const cc = c.getContext('2d');
  p.parts[0].opacity = 0;
  r.draw(cc, p, E.resolve(p, {}), {});
  assert((c._drawCalls || []).filter(a => a.length >= 5).length === 0, '零透明度仍执行了 drawImage');
  p.parts[0].opacity = 1;
  r.draw(cc, p, E.resolve(p, {}), {});
  assert((c._drawCalls || []).some(a => a.length >= 5), '恢复透明度后未绘制');
});

/* ---------------------------------------------------------------- 轮 11 */
test('一次工程替换只触发一遍全量刷新', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const motSrc = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  const expSrc = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const stuSrc = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  assert(!/bus\.on\('project:replace'[\s\S]{0,120}shell\.refresh/.test(appSrc), 'app 仍在 project:replace 上重复刷新');
  assert(!/bus\.on\('project:replace'[\s\S]{0,120}refreshTimeline/.test(motSrc), 'motion 仍在 project:replace 上重复刷新');
  assert(!/setProject\([^)]*\)[\s\S]{0,140}LF\.shell\.refresh\(\)/.test(expSrc), '回导后仍显式重复刷新');
  assert(stuSrc.indexOf('S.fitStage(); S.refresh();') < 0, '重建分层后仍重复刷新');
  let changes = 0, replaces = 0;
  LF.bus.on('change', () => changes++);
  LF.bus.on('project:replace', () => replaces++);
  LF.setProject(LF.createDemoProject(), 'verify');
  assert(changes === 1 && replaces === 1, '事件数量异常 change=' + changes + ' replace=' + replaces);
});

/* ---------------------------------------------------------------- 轮 12 */
test('ZIP 读取对损坏 / 截断 / 注释均有可控行为', async () => {
  const z = new Uint8Array(await LF.zip.write([
    { name: 'a.txt', data: 'hi' }, { name: 'dir/b.json', data: '{}' }
  ]).arrayBuffer());
  const eocd = z.length - 22;
  assert(U.bytesText(LF.zip.read(z)['a.txt']) === 'hi', '正常包读取失败');

  assertThrows(() => LF.zip.read(new Uint8Array(4)), '角色包损坏');
  assertThrows(() => LF.zip.read(new Uint8Array(200)), '角色包损坏');
  assertThrows(() => LF.zip.read(z.subarray(0, z.length - 10)), '角色包损坏');

  const badOff = new Uint8Array(z);
  new DataView(badOff.buffer).setUint32(eocd + 16, 999999, true);
  assertThrows(() => LF.zip.read(badOff), '角色包损坏');

  const badLocal = new Uint8Array(z);
  new DataView(badLocal.buffer).setUint32(0, 0, true);
  assertThrows(() => LF.zip.read(badLocal), '角色包损坏');

  const badCount = new Uint8Array(z);
  new DataView(badCount.buffer).setUint16(eocd + 8, 9, true);
  assertThrows(() => LF.zip.read(badCount), '角色包损坏');

  // 合法 ZIP 注释：仍要能正确读出（原实现未校验注释长度，属于盲区）
  const withComment = new Uint8Array(z.length + 5);
  withComment.set(z, 0);
  new DataView(withComment.buffer).setUint16(eocd + 20, 5, true);
  withComment.set([104, 101, 108, 108, 111], z.length);
  assert(U.bytesText(LF.zip.read(withComment)['dir/b.json']) === '{}', '带注释 ZIP 读取失败');
});

/* ---------------------------------------------------------------- 轮 13 */
test('ZIP 写入规范化路径、去重、写入真实时间戳', async () => {
  const blob = LF.zip.write([
    { name: '../evil.txt', data: 'x' },
    { name: 'a/b.txt', data: '1' },
    { name: 'a/b.txt', data: '2' },
    { name: '/abs\\win.txt', data: '3' }
  ]);
  const b = new Uint8Array(await blob.arrayBuffer());
  const entries = LF.zip.read(b);
  const names = Object.keys(entries);
  assert(names.every(n => n.indexOf('..') < 0 && n.charAt(0) !== '/' && n.indexOf('\\') < 0), '非法路径未清理');
  assert(names.length === 4, '重名条目被覆盖，实际 ' + names.length);
  assert(U.bytesText(entries['a/b.txt']) === '1' && U.bytesText(entries['a/b-2.txt']) === '2', '去重后内容错乱');
  const now = new Date();
  const expDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const dv = new DataView(b.buffer), eocd = b.length - 22;
  const cdOff = dv.getUint32(eocd + 16, true);
  assert(dv.getUint16(12, true) === expDate, '本地头仍是硬编码日期');
  assert(dv.getUint16(cdOff + 14, true) === expDate, '中央目录仍是硬编码日期');
  assertThrows(() => LF.zip.write([{ name: 'x', data: 123 }]), '数据格式无效');
});

/* ---------------------------------------------------------------- 轮 14 */
test('残缺工程归一化后可解算、可导出且不再崩溃', async () => {
  const broken = {
    format: 'ruic-studio-project', canvas: { w: 0, h: 'abc' }, anchors: {},
    parts: [
      { id: 'dup', name: 'A', kind: 'eyeL', src: PNG_1X1, sprites: { closed: 123 } },
      { id: 'dup', name: 'B', kind: 'mouth', src: PNG_1X1 }
    ],
    params: [
      { id: 'ParamAngleX', name: '头', min: NaN, max: 10, def: 999, value: 'oops' },
      { id: 'ParamMouthOpen', min: 0, max: 1, def: 0, value: 0 }
    ],
    bindings: [
      { id: 'b1', param: 'ParamAngleX', part: 'dup', channel: 'x', gain: 'bad', keys: [{ p: 0, v: 0 }, { p: 1, v: 1 }] },
      { id: 'b2', param: 'NOT_EXIST', part: 'dup', channel: 'y', keys: [{ p: 0, v: 0 }, { p: 1, v: 1 }] },
      { id: 'b3', param: 'ParamMouthOpen', part: 'ghost', keys: [{ p: 0, v: 0 }, { p: 1, v: 1 }] }
    ],
    expressions: [{ id: 'e1', name: '坏', values: { ParamAngleX: 'x', Ghost: 5 } }],
    motions: [{ id: 'm1', duration: -5, tracks: [{ param: 'ParamAngleX', keys: [{ t: 2, v: 1 }, { t: 0, v: 0 }] }] }],
    events: [{ t: 'x', type: '???' }, null],
    settings: 'not-an-object', audio: { peaks: 'no' }, timeline: { duration: 0 }, meta: { name: 123 }
  };
  const warn = X.normalize(broken);
  assert(warn.length >= 4, '未报告修复项');
  assert(broken.canvas.w >= 64 && broken.canvas.h >= 64, '画布尺寸未修复');
  assert(broken.anchors.head && isFinite(broken.anchors.head.x), '锚点未补齐');
  assert(new Set(broken.parts.map(q => q.id)).size === broken.parts.length, '重复部件 ID 未处理');
  assert(broken.params.every(q => isFinite(q.min) && isFinite(q.max) && q.min < q.max && isFinite(q.value)), '参数未修复');
  assert(broken.bindings.length === 1 && isFinite(broken.bindings[0].gain), '失效绑定未清理');
  assert(broken.motions[0].duration > 0 && broken.motions[0].tracks[0].keys[0].t === 0, '动作轨道未修复');
  assert(broken.events.length === 1 && broken.events[0].type === 'blink', '事件未修复');
  assert(broken.settings.idle === true && Array.isArray(broken.audio.peaks), '设置/音频未修复');
  assert(broken.timeline.duration >= 3 && typeof broken.meta.name === 'string', '时长/名称未修复');
  const vals = E.resolve(broken, { time: 1, events: broken.events });
  assert(Object.keys(vals).every(k => isFinite(vals[k])), '归一化后仍出现非有限值');
  assert(Object.keys(E.solve(broken, vals).parts).length === broken.parts.length, '解算结构异常');
  LF.setProject(broken, 'broken-normalized');
  const captured = [], orig = U.download;
  U.download = (b, n) => captured.push({ b, n });
  try { await X.exportMavatar(); } finally { U.download = orig; }
  assert(captured.length === 1, '归一化后 .mavatar 导出失败（锚点缺失曾导致崩溃）');
  LF.setProject(LF.createDemoProject(), 'restore');
});

/* ---------------------------------------------------------------- 轮 15 */
test('非法 data URL 可判定，坏图层不影响整包导出', async () => {
  assert(U.dataUrlBytes('not-a-data-url') === null, '普通路径未被识别为无效');
  assert(U.dataUrlBytes('data:image/png;base64,@@@') === null, '非法 base64 未返回 null');
  assert(U.dataUrlBytes('data:text/plain,hello') === null, '非 base64 data URL 未拒绝');
  assert(U.dataUrlBytes('') === null, '空字符串未拒绝');
  const good = U.dataUrlBytes(PNG_1X1);
  assert(good && good[0] === 0x89, '合法 PNG 解码失败');
  assert(U.bytesDataUrl(good) === PNG_1X1, 'dataURL 往返不一致');
  assert(typeof U.bytesDataUrl(null) === 'string', '空输入未降级');
  const big = new Uint8Array(70000);
  for (let i = 0; i < big.length; i++) big[i] = i % 251;
  assert(U.bytesDataUrl(big).length > 90000, '大数组分块拼接失败');
  assert(U.dataUrlBytes(U.bytesDataUrl(big))[69999] === big[69999], '大数据往返内容不一致');

  const p = LF.project;
  const original = p.parts[0].src;
  p.parts[0].src = 'data:image/png;base64,@@broken@@';
  try {
    const pkg = await X.buildPackage();
    assert(pkg.warnings.length === 1, '未报告坏图层');
    assert(pkg.files.every(f => f.data && f.data.length > 0), '包内出现 0 字节文件');
    const readme = pkg.files.filter(f => f.name === 'README.txt')[0].data;
    assert(String(readme).indexOf('占位') > 0, 'README 未提示降级');
    const entries = LF.zip.read(await LF.zip.write(pkg.files).arrayBuffer());
    assert(entries['project.json'] && entries['player.html'], '降级后包结构不完整');
  } finally { p.parts[0].src = original; }
});

/* ---------------------------------------------------------------- 轮 16 */
test('回导错误可诊断，失败路径有明确反馈与降级', async () => {
  const proj = JSON.stringify(LF.project);
  const good = await LF.zip.write([{ name: 'project.json', data: proj }]).arrayBuffer();
  assert(X.parseProjectBuffer(good, 'a.yxavatar').format === 'ruic-studio-project', '角色包解析失败');
  const txt = U.textBytes(proj);
  assert(X.parseProjectBuffer(txt.buffer.slice(txt.byteOffset, txt.byteOffset + txt.byteLength), 'a.json').format === 'ruic-studio-project', 'JSON 解析失败');

  const mav = await LF.zip.write([{ name: 'model.json', data: '{}' }]).arrayBuffer();
  assertThrows(() => X.parseProjectBuffer(mav, 'x.mavatar'), '兼容描述包');
  const emptyZip = await LF.zip.write([{ name: 'readme.txt', data: 'x' }]).arrayBuffer();
  assertThrows(() => X.parseProjectBuffer(emptyZip, 'x.zip'), '缺少 project.json');
  const bad = new Uint8Array(await LF.zip.write([{ name: 'project.json', data: '{}' }]).arrayBuffer());
  new DataView(bad.buffer).setUint32(bad.length - 22 + 16, 999999, true);
  assertThrows(() => X.parseProjectBuffer(bad.buffer, 'bad.yxavatar'), '角色包损坏');
  assertThrows(() => X.parseProjectBuffer(U.textBytes('{oops').buffer, 'bad.json'), '工程 JSON');
  assertThrows(() => X.parseProjectBuffer(U.textBytes('{"format":"other"}').buffer, 'x.json'), 'format');

  const origSet = ctx.localStorage.setItem;
  ctx.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  const captured = [], od = U.download;
  U.download = (b, n) => captured.push(n);
  try { await M.openPlayer(); } finally { ctx.localStorage.setItem = origSet; U.download = od; }
  assert(captured.some(n => /-player\.html$/.test(n)), '本机空间不足时未降级导出独立播放器');

  const src = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(src.indexOf('rec.onerror') > 0 && src.indexOf('stream.getTracks().forEach') > 0, 'WebM 失败路径未完善');
});

/* ---------------------------------------------------------------- 轮 17 */
test('本地服务符合 HTTP 规范并拒绝越界访问', async () => {
  const r = await checkServer();
  assert(r.failed.length === 0, r.failed.join('；'));
  assert(r.passed.length >= 9, '服务检查项不足：' + r.passed.length);
});

/* ---------------------------------------------------------------- 轮 18 */
test('参数钳制在引擎 / 数据层 / 面板三处保持一致', () => {
  const p = LF.project;
  const angle = p.params.filter(q => q.id === 'ParamAngleX')[0];
  assert(LF.clampParam(angle, 999) === 30, '越界值未钳制');
  assert(LF.clampParam(angle, NaN) === angle.def, 'NaN 未回退到默认值');
  assert(LF.clampParam(angle, '12') === 12, '数字字符串未解析');
  LF.setParam('ParamAngleX', NaN);
  assert(isFinite(LF.paramValue('ParamAngleX')), 'setParam 写入了 NaN');
  LF.setParam('ParamAngleX', 0);

  assert(LF.studio.applyParamRange(p, 'ParamAngleX', 0, 10, NaN) === true, '合法范围被误拒');
  const q = p.params.filter(x => x.id === 'ParamAngleX')[0];
  assert(isFinite(q.def) && q.def >= 0 && q.def <= 10, '非法默认值污染了 def');
  assert(q.value >= 0 && q.value <= 10, '改范围后 value 未重新钳制');
  assert(LF.studio.applyParamRange(p, 'ParamAngleX', 5, 5, 1) === false, '反向范围未拒绝');
  assert(LF.studio.applyParamRange(p, 'ParamAngleX', NaN, 10, 1) === false, 'NaN 范围未拒绝');

  const broken = JSON.parse(JSON.stringify(p));
  broken.params[0].min = NaN; broken.params[0].max = NaN;
  broken.params[0].def = NaN; broken.params[0].value = NaN;
  E.invalidate(broken);
  const vals = E.resolve(broken, { live: { ParamAngleX: NaN, ParamMouthOpen: 99 } });
  assert(Object.keys(vals).every(k => isFinite(vals[k])), 'resolve 泄漏 NaN');
  const solved = E.solve(broken, vals);
  assert(Object.keys(solved.parts).every(k => isFinite(solved.parts[k].dx) && isFinite(solved.parts[k].alpha)), 'solve 泄漏 NaN');

  assert(LF.defaultExpressions().every(e => Object.keys(e.values).every(k => {
    const dp = p.params.filter(x => x.id === k)[0];
    return !dp || (e.values[k] >= dp.min && e.values[k] <= dp.max);
  })), '默认表情出厂数据仍含越界值');
  const eye = p.params.filter(x => x.id === 'ParamEyeLOpen')[0];
  assert(LF.clampParam(eye, 1.5) <= eye.max, '越界表情应用未钳制');
  const motSrc = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(motSrc.indexOf('q.value = LF.clampParam(q, ex.values[k])') > 0, '表情应用未走统一钳制');

  q.min = -30; q.max = 30; q.def = 0; q.value = 0; E.invalidate(p);
});

/* ---------------------------------------------------------------- 轮 19 */
test('表情事件带目标表情并能真实驱动参数', () => {
  const p = LF.project;
  M.eventType = 'expression';
  M.eventExpressionId = 'ex_smile';
  const before = p.events.length;
  M.addEvent(2.5);
  const ev = p.events[p.events.length - 1];
  assert(p.events.length === before + 1, '事件未添加');
  assert(ev.expressionId === 'ex_smile', '表情事件缺少目标');
  assert(ev.duration >= 1, '表情事件时长过短');

  const ex = p.expressions.filter(x => x.id === 'ex_smile')[0];
  const atPeak = E.resolve(p, { time: ev.t + ev.duration / 2, events: [ev] });
  const beforeEv = E.resolve(p, { time: ev.t - 1, events: [ev] });
  assert(near(atPeak.ParamAngleZ, ex.values.ParamAngleZ, .01), '表情事件峰值未生效');
  assert(near(beforeEv.ParamAngleZ, 0, .01), '事件区间外仍影响参数');
  const weak = E.resolve(p, { time: ev.t + ev.duration / 2, events: [Object.assign({}, ev, { value: 0 })] });
  assert(near(weak.ParamAngleZ, 0, .01), 'value 未作为混合强度生效');

  const panel4 = LF.panels[4].render();
  assert(panel4.indexOf('id="event-expression"') > 0, '面板缺少目标表情选择器');
  const bad = JSON.parse(JSON.stringify(p));
  bad.events.push({ id: 'e2', t: 1, type: 'expression', expressionId: 'ghost', duration: 1, value: 1 });
  X.normalize(bad);
  assert(bad.events[bad.events.length - 1].expressionId === bad.expressions[0].id, '无效表情目标未修正');

  p.events.pop(); M.eventType = 'blink'; M.eventExpressionId = null;
});

/* ---------------------------------------------------------------- 轮 20 */
test('两个播放器与工作台的实时驱动语义一致', async () => {
  const html = await X.buildStandaloneHtml();
  const ph = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  ['LF.engine.liveFor(P,t,{ptr:ptr,micLevel:micLevel})', 'API.lastLive=live',
    'if(!paused)clock+=dt'].forEach(s => {
      assert(html.indexOf(s) > 0, '独立播放器模板缺少 ' + s);
      assert(ph.indexOf(s) > 0, '纯净播放器缺少 ' + s);
    });
  assert(html.indexOf('S.idle!==false') < 0 && ph.indexOf('S.idle!==false') < 0,
    '播放器仍有各自一份实时驱动开关');
  assert(html.indexOf('ParamBreath:.35') < 0, '模板仍在无条件写入呼吸');
  assert(html.indexOf('e.code==="Space"') > 0, '模板缺少空格暂停');
  assert(html.indexOf('q.has("debug")') > 0, '模板缺少渲染自检');
  assert(html.indexOf('__TITLE__') < 0 && html.indexOf('__PROJECT__') < 0, '模板占位符未替换');
});

/* ---------------------------------------------------------------- 轮 21 */
test('配音作为独立文件入包，project.json / 播放器不再内嵌音频 base64', async () => {
  const p = LF.project, savedAudio = p.audio;
  const bytes = new Uint8Array(4096);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
  const dataUrl = U.bytesDataUrl(bytes, 'audio/wav');
  p.audio = { name: '../我的 配音.WAV', dataUrl: dataUrl, packedName: null, peaks: [0, .5, 1, 0] };
  try {
    const pkg = await X.buildPackage();
    const audioFile = pkg.files.filter(f => f.name.indexOf('audio/') === 0)[0];
    assert(audioFile, '配音没有作为独立文件入包');
    assert(audioFile.name === 'audio/我的_配音.WAV', '配音路径未规范化：' + audioFile.name);
    assert(audioFile.data.length === bytes.length && audioFile.data.every((v, i) => v === bytes[i]), '音频字节不一致');
    assert(pkg.manifest.audio === true, 'manifest 未标记配音');

    const projectText = pkg.files.filter(f => f.name === 'project.json')[0].data;
    const pj = JSON.parse(projectText);
    assert(pj.audio.dataUrl === null && pj.audio.packedName === audioFile.name, 'project.json 未改成引用');
    assert(projectText.indexOf('data:audio') < 0, 'project.json 仍内嵌音频 base64');
    assert(pj.audio.peaks.length === 4, '波形包络丢失');
    const playerHtml = pkg.files.filter(f => f.name === 'player.html')[0].data;
    assert(String(playerHtml).indexOf('data:audio') < 0, '包内播放器仍内嵌音频 base64');
    assert(String(pkg.files.filter(f => f.name === 'README.txt')[0].data).indexOf(audioFile.name) > 0, 'README 未说明配音文件');

    const zip = await LF.zip.write(pkg.files).arrayBuffer();
    const pack = X.unpackBuffer(zip, 'round.yxavatar');
    assert(X.restorePackedAudio(pack.project, pack.entries) === 'ok', '回导未恢复配音');
    const back = pack.project;
    assert(back.audio.packedName === null, '回导后仍留悬空引用');
    const restored = U.dataUrlBytes(back.audio.dataUrl);
    assert(restored && restored.length === bytes.length && restored.every((v, i) => v === bytes[i]), '回导配音字节不一致');
    X.normalize(back);
    assert(back.audio.dataUrl && U.dataUrlBytes(back.audio.dataUrl).length === bytes.length && back.audio.peaks.length === 4,
      '归一化丢掉了已恢复的配音或波形');

    const standalone = await X.buildStandaloneHtml();
    assert(standalone.indexOf('data:audio') < 0, '独立 HTML 仍内嵌音频 base64');
  } finally { p.audio = savedAudio; }
});

test('配音文件名无扩展名 / X-WAV MIME 能正确推导', async () => {
  const p = LF.project, savedAudio = p.audio;
  const bytes = new Uint8Array([9, 8, 7, 6]);
  p.audio = { name: '旁白', dataUrl: U.bytesDataUrl(bytes, 'audio/x-wav'), packedName: null, peaks: [] };
  try {
    const pkg = await X.buildPackage();
    const name = pkg.files.filter(f => f.name.indexOf('audio/') === 0)[0].name;
    assert(name === 'audio/旁白.wav', 'X-WAV 未推导出 .wav：' + name);
    const pack = X.unpackBuffer(await LF.zip.write(pkg.files).arrayBuffer(), 'v.yxavatar');
    assert(X.restorePackedAudio(pack.project, pack.entries) === 'ok', 'X-WAV 回导失败');
    assert(pack.project.audio.dataUrl.indexOf('data:audio/wav;base64,') === 0, '回导 MIME 不正确');
  } finally { p.audio = savedAudio; }
});

test('配音缺失 / 恶意路径可诊断且不留下悬空引用', () => {
  const mk = n => ({ format: 'ruic-studio-project', audio: { name: 'v.wav', dataUrl: null, packedName: n, peaks: [] } });
  const a = mk('audio/v.wav');
  assert(X.restorePackedAudio(a, null) === 'missing' && a.audio.packedName === null, '单独导入 project.json 未清理引用');
  const b = mk('__proto__');
  assert(X.restorePackedAudio(b, {}) === 'missing' && b.audio.dataUrl === null, '原型链键被误当音频读取');
  const c = mk('audio/../../secret');
  assert(X.restorePackedAudio(c, {}) === 'missing' && c.audio.packedName === null, '越界包内路径未被拒绝');
  const d = mk('audio/v.wav');
  assert(X.restorePackedAudio(d, { 'audio/v.wav': new Uint8Array([1, 2]) }) === 'ok', '正常音频条目被拒绝');
  const e = mk('../../evil');
  const warn = X.normalize(e);
  assert(e.audio.packedName === null && warn.some(w => w.indexOf('配音包内路径') >= 0), '归一化未拦截非法配音路径');
});

test('本机快照剥离大配音但保住图层 / 参数 / 时间轴', () => {
  const p = LF.project, savedAudio = p.audio, key = 'ruic-studio-project-v1';
  const huge = 'data:audio/wav;base64,' + 'A'.repeat(500 * 1024);
  p.audio = { name: '长配音.wav', dataUrl: huge, packedName: null, peaks: [.2, .8] };
  try {
    const snap = LF.localSnapshot();
    assert(snap.indexOf('data:audio') < 0, '本机快照仍写入配音 base64');
    const q = JSON.parse(snap);
    assert(q.audio.dataUrl === null && q.audio.omittedFromLocal === true, '未标记配音被省略');
    assert(q.parts.length === p.parts.length && q.params.length === p.params.length &&
      q.bindings.length === p.bindings.length && q.events.length === p.events.length, '快照丢了编辑数据');
    assert(q.audio.peaks.length === 2 && q.timeline.duration === p.timeline.duration, '波形 / 时间轴丢失');
    assert(p.audio.dataUrl === huge, '内存中的工程被快照误改');

    ctx.localStorage.setItem(key, snap);
    const loaded = LF.loadLocal();
    assert(loaded && LF.state.audioOmittedFromLocal === true, '恢复时未提示配音被省略');
    assert(loaded.audio.omittedFromLocal === undefined, '临时标记污染了工程 schema');

    p.audio = { name: '短配音.mp3', dataUrl: 'data:audio/mpeg;base64,AAAA', packedName: null, peaks: [] };
    LF.saveLocal();
    const small = LF.loadLocal();
    assert(LF.state.audioOmittedFromLocal === false && small.audio.dataUrl === p.audio.dataUrl, '小配音被误删');
  } finally {
    p.audio = savedAudio;
    ctx.localStorage.removeItem(key);
    LF.state.audioOmittedFromLocal = false;
  }
  const appSrc = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const motSrc = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(appSrc.indexOf('LF.persistLocal(true)') > 0 && appSrc.indexOf('audioOmittedFromLocal') > 0, '自动保存 / 恢复提示未接入');
  assert(motSrc.indexOf('LF.localSnapshot()') > 0, '纯净播放器仍写入完整音频');
});

/* ---------------------------------------------------------------- 轮 22 */
test('配音波形包络可求口型强度，非法输入一律降级为 0', () => {
  const p = { audio: { peaks: [0, .5, 1, 0] }, timeline: { duration: 10 } };
  assert(E.voiceLevel({ audio: { peaks: [] }, timeline: { duration: 10 } }, 1) === 0, '无配音仍有口型');
  assert(E.voiceLevel({ audio: { peaks: [1] }, timeline: { duration: 0 } }, 1) === 0, '时长非法仍有口型');
  // 轮 28 起改为 (n-1) 映射 + 线性插值，不再用相邻两点最大值膨胀包络
  assert(near(E.voiceLevel(p, 0, 1), 0), '起点应取首个采样点，不应被相邻峰值抬高');
  assert(near(E.voiceLevel(p, 5, 1), .75), '中点应线性插值到 0.75');
  assert(near(E.voiceLevel(p, -1, 1), .3), '负时间未按循环取模插值');
  assert(E.voiceLevel(p, 25, 1) === E.voiceLevel(p, 5, 1), '跨周期未对齐');
  assert(near(E.voiceLevel(p, 5, 0), 0), '增益 0 未静音');
  assert(near(E.voiceLevel(p, 5, NaN), 1), '非法增益未回退默认');
  assert(near(E.voiceLevel({ audio: { peaks: [NaN, 'x'] }, timeline: { duration: 10 } }, 1, 1), 0), '坏波形未降级');
  assert(E.voiceLevel(p, NaN, 1) === 0, '非有限时间未降级');
});

test('独立播放器 / 纯净播放器 / WebM 共用波形口型与设置开关', async () => {
  const p = LF.project, saved = p.audio;
  p.audio = { name: 'v.wav', dataUrl: null, packedName: null, peaks: [0, 1, 0] };
  try {
    assert(X.playerProject().audio.peaks.length === 3, '播放器工程丢了波形包络');
    const html = await X.buildStandaloneHtml();
    const ph = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
    const ex = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
    const es = fs.readFileSync(path.join(ROOT, 'js/engine-source.js'), 'utf8');
    ['LF.engine.liveFor(P,t,{ptr:ptr,micLevel:micLevel})', 'API.lastLive=live'].forEach(s => {
      assert(html.indexOf(s) > 0, '独立播放器缺少 ' + s);
      assert(ph.indexOf(s) > 0, '纯净播放器缺少 ' + s);
    });
    assert(html.indexOf('E.voiceLevel = function') > 0, '独立播放器的内嵌引擎缺少 voiceLevel');
    assert(html.indexOf('E.liveFor = function') > 0, '独立播放器的内嵌引擎缺少 liveFor');
    assert(es.indexOf('E.voiceLevel = function') > 0, 'engine-source.js 未同步，请重跑 node build.mjs');
    assert(es.indexOf('E.liveFor = function') > 0, 'engine-source.js 缺少公共实时驱动');
    assert(ex.indexOf('var live = E.liveFor(p, t, { ptr: recPtr, micLevel: 0 })') > 0, 'WebM 未走公共实时驱动');
    assert(ex.indexOf('X.lastLive = live') > 0, 'WebM 未暴露实时参数供回归验证');
    assert(ex.indexOf('ParamMouthOpen: Math.max(0, Math.sin(t * 8)') < 0, 'WebM 仍在用凭空正弦口型');
  } finally { p.audio = saved; }
});

/* ---------------------------------------------------------------- 轮 23 */
test('最终交付清单 / 静态资源引用 / 内嵌引擎 / 文档数字一致', () => {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const exists = f => fs.existsSync(path.join(ROOT, f));
  const refs = [];
  [read('index.html'), read('player.html')].forEach(src => {
    const re = /(?:src|href)="([^"]+)"/g;
    let m;
    while ((m = re.exec(src))) if (/^(js|css)\//.test(m[1])) refs.push(m[1]);
  });
  assert(refs.length >= 8, '静态资源引用过少，页面结构可能损坏');
  refs.forEach(r => assert(exists(r), '页面引用了不存在的文件：' + r));

  ['README.md', 'docs/IMPLEMENTATION.md', 'docs/ITERATIONS.md', 'player.html',
    'server.mjs', 'build.mjs', 'tests/harness.mjs', 'tests/run.mjs',
    'tests/bench.mjs', 'tests/server.test.mjs'].forEach(f =>
      assert(exists(f), '交付清单缺文件：' + f));

  const engine = read('js/engine.js'), bundle = read('js/engine-source.js');
  assert(bundle.indexOf(JSON.stringify(engine)) > 0,
    'js/engine-source.js 与 js/engine.js 不同步，请重跑 node build.mjs');

  const readme = read('README.md'), impl = read('docs/IMPLEMENTATION.md'), iters = read('docs/ITERATIONS.md');
  ['node tests/run.mjs', 'node build.mjs', 'docs/ITERATIONS.md', 'audio/', 'SELFTEST PASS 32/32']
    .forEach(s => assert(readme.indexOf(s) > 0 || impl.indexOf(s) > 0, '文档未同步：' + s));
  assert(impl.indexOf('audio.packedName') > 0 && impl.indexOf('E.voiceLevel') > 0, '实现方案缺少最终架构说明');
  const appSrc = read('js/app.js');
  assert(appSrc.indexOf('!window.__LF_SELFTEST_RESULT') > 0 && appSrc.indexOf('window.__LF_SELFTEST_RESULT = msg') > 0,
    'selftest=1&debug=1 时自检结论会被帧诊断标题覆盖');
  assert(iters.indexOf('<!-- TABLE-ROWS -->') < 0, '迭代汇总表仍是占位符');
  const rounds = iters.match(/^### 轮 \d+/gm) || [];
  const rows = (iters.match(/^\| \d+ \|/gm) || []).length;
  assert(rounds.length >= 20 && rounds.length === rows,
    '迭代明细与汇总表轮数不一致：' + rounds.length + ' / ' + rows);
  const tailAt = iters.indexOf('## 最终版本相对初始版本的整体提升');
  assert(tailAt > 0, '缺少整体提升章节');

  // 轮 32：数字不再写死在断言里，而是由「当前实际断言数 / 实际轮数」反查文档。
  // 以后每加一轮或一条断言，闸门会精确指出哪份文档的哪个数字没同步。
  const expected = cases.length; // 执行器运行时所有 test 已注册完毕
  const checked = [
    ['README.md', readme],
    ['docs/IMPLEMENTATION.md', impl],
    ['docs/ITERATIONS.md（整体提升章节）', iters.slice(tailAt)]
  ];
  checked.forEach(function (entry) {
    const name = entry[0], text = entry[1];
    const passes = [...text.matchAll(/TESTS PASS (\d+)\/(\d+)/g)];
    assert(passes.length > 0, name + ' 未声明离线回归结果');
    passes.forEach(m => assert(+m[1] === expected && +m[2] === expected,
      name + ' 的 TESTS PASS ' + m[1] + '/' + m[2] + ' 与当前 ' + expected + ' 条断言不符'));
    [/(\d+) 轮迭代记录/g, /(\d+) 轮迭代完善/g, /(\d+) 轮全部/g].forEach(re => {
      [...text.matchAll(re)].forEach(m => assert(+m[1] === rounds.length,
        name + ' 的「' + m[0] + '」与 ' + rounds.length + ' 轮明细不符'));
    });
  });
});

/* ---------------------------------------------------------------- 轮 24 */
test('工作台 / 播放器的物理开关与口型增益彻底一致', () => {
  const p = LF.project, s = p.settings, st = LF.state;
  const savedS = { idle: s.idle, sway: s.sway, lipSyncGain: s.lipSyncGain };
  const savedSt = { step: st.step, playing: st.playing, forceLive: st.forceLive, time: st.time, audioLevel: st.audioLevel };
  const savedAudio = p.audio;
  st.forceLive = true; st.step = 1; st.playing = false;
  try {
    s.idle = true; s.sway = false; s.lipSyncGain = 0;
    p.audio = { name: 'v.wav', dataUrl: null, packedName: null, peaks: [1, 1, 1, 1] };
    const off = M.computeLive(3);
    assert(off.ParamTail === undefined && off.ParamSway === undefined, '关闭 sway 后尾巴 / 发丝仍在摆');
    assert(off.ParamMouthOpen === undefined, 'lipSyncGain=0 没有静音');

    s.sway = true; s.lipSyncGain = 1; st.playing = true; st.time = 2.5;
    const on = M.computeLive(3);
    assert(on.ParamTail !== undefined && on.ParamSway !== undefined, '开启 sway 后未恢复摆动');
    assert(on.ParamMouthOpen > .5, '无音频元素时未用离线波形包络兜底');
    assert(st.audioLevel === on.ParamMouthOpen, 'UI 音量读数与口型不一致');

    st.playing = false;
    assert(M.computeLive(3).ParamMouthOpen === undefined, '暂停时仍在驱动口型');
    s.idle = false;
    assert(Object.keys(M.computeLive(3)).length === 0, '关闭 idle 后仍有自动驱动');
  } finally {
    Object.assign(s, savedS); Object.assign(st, savedSt); p.audio = savedAudio;
  }
  const ex = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const ph = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const eng = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
  const es = fs.readFileSync(path.join(ROOT, 'js/engine-source.js'), 'utf8');
  // 轮 33 起增益钳制收敛到 E.liveFor，三处成品不再各自算一遍；0 仍必须是真静音
  const gainExpr = 'mic * E.clampNum(S.lipSyncGain, 0, 10, 1.5)';
  assert(eng.indexOf(gainExpr) > 0 && es.indexOf(gainExpr) > 0, '公共实时驱动未统一钳制增益');
  const mute = { settings: { idle: true, lipSyncGain: 0 }, audio: { peaks: [1, 1, 1, 1] }, timeline: { duration: 10 } };
  assert(E.liveFor(mute, 3, { ptr: { x: .5, y: .5 }, micLevel: .8 }).ParamMouthOpen === undefined,
    '增益 0 在公共实时驱动中未静音');
  assert(ex.indexOf('S.lipSyncGain||') < 0 && ph.indexOf('S.lipSyncGain||') < 0, '旧增益写法仍有残留');
  const mo = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(mo.indexOf('E.clampNum(s.lipSyncGain, 0, 10, 1.5)') > 0, '工作台未使用统一增益钳制');
  assert(mo.indexOf('live.ParamTail = Math.sin(t * .9 + 1) * .55;') > 0, '尾巴摆动未归入 sway 分支');
});

/* ---------------------------------------------------------------- 轮 25 */
test('本机快照载入与打开工程走同一套归一化，脏数据不会崩面板', () => {
  const key = 'ruic-studio-project-v1', original = LF.project;
  assert(LF.normalizeProject === X.normalize, 'core.js 未注入归一化钩子');
  ctx.localStorage.setItem(key, JSON.stringify(original));
  const clean = LF.loadLocal();
  assert(clean && LF.state.loadWarnings === 0, '正常工程被误报修复：' + LF.state.loadWarnings);
  assert(clean.parts.length === original.parts.length && clean.params.length === original.params.length, '正常工程结构被改坏');

  const dirty = JSON.parse(JSON.stringify(original));
  delete dirty.anchors.headPivot;
  dirty.params[0].value = NaN;
  dirty.parts[1].id = dirty.parts[0].id;
  dirty.settings.background = 'neon';
  dirty.audio = { name: 'v.wav', dataUrl: 'not-a-dataurl', packedName: '../evil', peaks: [2, -1, NaN] };
  dirty.events.push({ id: 'x', t: -5, type: 'ghost', duration: 0, value: 99, expressionId: 'no' });
  ctx.localStorage.setItem(key, JSON.stringify(dirty));
  const fixed = LF.loadLocal();
  assert(fixed && LF.state.loadWarnings > 0, '脏工程未触发修复');
  assert(fixed.anchors.headPivot && isFinite(fixed.anchors.headPivot.x), '缺锚点未补齐');
  assert(new Set(fixed.parts.map(q => q.id)).size === fixed.parts.length, '重复部件 ID 未处理');
  assert(fixed.settings.background === 'checker', '非法背景未回退');
  assert(fixed.audio.packedName === null, '非法配音路径未清理');
  assert(fixed.audio.peaks.every(v => v >= 0 && v <= 1), '波形未钳制');
  const vals = E.resolve(fixed, { time: 1, events: fixed.events });
  assert(Object.keys(vals).every(k => isFinite(vals[k])), '归一化后仍出现 NaN');
  try {
    LF.setProject(fixed, 'test');
    for (let s = 1; s <= 6; s++) assert((LF.panels[s].render() || '').length > 120, '面板 ' + s + ' 渲染异常');
  } finally { LF.setProject(original, 'test'); ctx.localStorage.removeItem(key); }

  const core = fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8');
  const ex = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const mo = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(core.indexOf('LF.normalizeProject(p)') > 0 && ex.indexOf('LF.normalizeProject = X.normalize') > 0, '归一化钩子未接通');
  assert(app.indexOf('loadWarnings') > 0, '启动时未告知修复结果');
  assert(mo.indexOf('packedName: null, peaks: peaks') > 0, '导入配音未写入完整 audio schema');
});

/* ---------------------------------------------------------------- 轮 26 */
test('工程替换后音频元素始终对应当前配音，且失败路径可控', () => {
  const p = LF.project, savedAudio = p.audio, savedEl = M.audioEl;
  const urlA = 'data:audio/wav;base64,AAAA', urlB = 'data:audio/wav;base64,BBBB';
  const AudioCtor = ctx.Audio;
  try {
    p.audio = { name: 'a.wav', dataUrl: urlA, packedName: null, peaks: [0, 1] };
    M.syncAudioElement();
    assert(M.audioEl && M.audioEl._dataUrl === urlA, '未为新配音创建播放元素');
    const first = M.audioEl;
    M.syncAudioElement();
    assert(M.audioEl === first, '同一段配音被重复创建元素');

    p.audio = { name: 'b.wav', dataUrl: urlB, packedName: null, peaks: [0, 1] };
    M.syncAudioElement();
    assert(M.audioEl && M.audioEl !== first && M.audioEl._dataUrl === urlB, '换配音后仍持有旧元素');
    assert(first.paused === true, '旧音频未暂停，会与工程不同步地继续出声');

    p.audio = { name: '', dataUrl: null, packedName: null, peaks: [0, 1] };
    M.syncAudioElement();
    assert(M.audioEl === null, '撤销 / 剥离配音后仍持有音频元素');

    ctx.Audio = undefined; // 无 Audio 构造器的环境（如受限沙箱）不能抛异常
    p.audio = { name: 'c.wav', dataUrl: urlA, packedName: null, peaks: [] };
    M.syncAudioElement();
    assert(M.audioEl === null, 'Audio 不可用时未安静降级');
  } finally {
    ctx.Audio = AudioCtor; p.audio = savedAudio; M.audioEl = savedEl;
  }
  const mo = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(mo.indexOf("LF.bus.on('project:replace', function () { M.syncAudioElement(); })") > 0,
    '回导 / 撤销事件未接音频同步');
  assert(mo.indexOf('wireAudio()') > 0 && mo.indexOf('dropAudio()') > 0, '音频分析器生命周期未收敛');
  assert(mo.indexOf('(s.lipSyncGain || 1.5)') < 0, '工作台仍有旧增益写法');
});

test('纯净播放器内联脚本在沙箱里真实跑帧循环（不依赖浏览器标签是否前台）', () => {
  const c = createStudio();
  c.localStorage.setItem('ruic-studio-live', JSON.stringify(c.LF.project));
  c.location = { search: '?debug=1&clean=1', href: 'http://127.0.0.1/player.html' };
  let nowMs = 1000;
  c.performance = { now: () => nowMs };
  const queue = [];
  c.requestAnimationFrame = cb => { queue.push(cb); return queue.length; };
  const html = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const m = /<script>\s*([\s\S]*?)<\/script>/.exec(html);
  assert(m, 'player.html 缺少内联脚本');
  vm.runInContext(m[1], c, { filename: 'player.html' });
  assert(c.__RuiCPlayer && c.__RuiCPlayer.renderer, '播放器未初始化');
  for (let i = 0; i < 150 && queue.length; i++) { nowMs += 17; queue.shift()(); }
  assert(c.__RuiCPlayer.lastLive && typeof c.__RuiCPlayer.lastLive === 'object', '帧循环未执行');
  assert(c.document.title.indexOf('PLAYER ') === 0, '玩家 debug 自检未触发：' + c.document.title);
  assert(c.__RuiCPlayer.lastLive.ParamBreath !== undefined, '待机呼吸未驱动');

  // 关闭待机驱动后，同一段脚本不应再写入呼吸 / 口型
  const c2 = createStudio();
  const off = c2.LF.project;
  off.settings.idle = false;
  c2.localStorage.setItem('ruic-studio-live', JSON.stringify(off));
  let t2 = 1000;
  c2.performance = { now: () => t2 };
  const q2 = [];
  c2.requestAnimationFrame = cb => { q2.push(cb); return q2.length; };
  vm.runInContext(m[1], c2, { filename: 'player.html' });
  for (let i = 0; i < 40 && q2.length; i++) { t2 += 17; q2.shift()(); }
  assert(c2.__RuiCPlayer.lastLive.ParamBreath === undefined && c2.__RuiCPlayer.lastLive.ParamMouthOpen === undefined,
    '关闭 idle 后纯净播放器仍在自动驱动');
});

/* ---------------------------------------------------------------- 轮 27 */
test('轮 27｜撤销栈不复制大配音且撤销 / 重做无损', () => {
  setup();
  const big = 'data:audio/wav;base64,' + 'A'.repeat(200000);
  LF.project.audio = { name: 'voice.wav', dataUrl: big, packedName: null, peaks: [0, .5, 0] };
  for (let i = 0; i < 12; i++) LF.mutate('改名 ' + i, p => { p.meta.name = 'v' + i; });
  const withAudio = LF.historyStats();
  assert(withAudio.snapshots === 12 && withAudio.audioRefs === 12, '快照数 / 配音引用数不对：' + JSON.stringify(withAudio));
  assert(withAudio.audioBytes === big.length, '配音长度统计不对');

  // 同一批编辑在「无配音」工程上的栈体积应几乎一致；若配音进了 JSON，差值是 12×200KB
  setup();
  for (let i = 0; i < 12; i++) LF.mutate('改名 ' + i, p => { p.meta.name = 'v' + i; });
  const withoutAudio = LF.historyStats().jsonBytes;
  assert(Math.abs(withAudio.jsonBytes - withoutAudio) < 3000,
    '配音仍被复制进撤销栈 JSON：有配音 ' + withAudio.jsonBytes + ' / 无配音 ' + withoutAudio);
  assert(withoutAudio === 0 || withAudio.jsonBytes < big.length * 2, '栈体积异常膨胀');

  // 无损恢复：撤销 / 连续撤销 / 重做都要带回同一段配音
  setup();
  LF.project.audio = { name: 'voice.wav', dataUrl: big, packedName: null, peaks: [0, .5, 0] };
  for (let i = 0; i < 12; i++) LF.mutate('改名 ' + i, p => { p.meta.name = 'v' + i; });
  LF.undo();
  assert(LF.project.audio.dataUrl === big, '撤销后配音丢失或被改写');
  assert(LF.project.meta.name === 'v10', '撤销未回到上一状态：' + LF.project.meta.name);
  LF.undo();
  assert(LF.project.audio.dataUrl === big && LF.project.meta.name === 'v9', '连续撤销异常');
  LF.redo();
  assert(LF.project.audio.dataUrl === big && LF.project.meta.name === 'v10', '重做后配音丢失');
  assert(LF.project.audio.peaks.length === 3, '撤销 / 重做丢失了波形数据');

  // 无配音工程与栈上限仍需正常
  setup();
  LF.mutate('无配音改动', p => { p.meta.name = 'plain'; });
  LF.undo();
  assert(LF.project.audio.dataUrl === null, '无配音工程撤销异常');
  for (let i = 0; i < 50; i++) LF.mutate('x', p => { p.meta.name = 'x' + i; });
  assert(LF.historyStats().snapshots === 40, '撤销栈 40 层上限失效');
  LF.clearHistory();
  assert(LF.historyStats().snapshots === 0 && LF.historyStats().audioRefs === 0, '清空历史未释放配音引用');
});

/* ---------------------------------------------------------------- 轮 28 */
test('轮 28｜波形口型包络线性插值、静音不拖尾、边界不产生 NaN', () => {
  setup();
  const mk = (peaks, duration = 10) => ({ audio: { peaks }, timeline: { duration } });

  // 线性斜坡在中点必须恰好是中点值；旧实现取相邻 max 会抬高到 0.75
  const ramp = mk([0, .25, .5, .75, 1]);
  assert(near(E.voiceLevel(ramp, 5, 1), .5), '斜坡中点应线性插值到 0.5，实际 ' + E.voiceLevel(ramp, 5, 1));
  assert(near(E.voiceLevel(ramp, 0, 1), 0), '起点应为 0');
  assert(near(E.voiceLevel(ramp, 10, 1), 0), 't=duration 应循环回起点');
  assert(near(E.voiceLevel(ramp, -5, 1), .5), '负时间未按循环取模');
  assert(near(E.voiceLevel(ramp, 2.5, 1), .25), '四分之一处插值不对');

  // 静音间隙不能被右邻峰值撑开
  const gap = mk([0, 0, 1, 0, 0, 0, 0, 0]);
  const v = E.voiceLevel(gap, 1.42, 1); // f≈1，恰好落在零采样点
  assert(v < .05, '静音段被相邻峰值污染：' + v);
  assert(E.voiceLevel(gap, 2.86, 1) > .9, '峰值时刻未被采样到');

  // 灵敏度语义：0 真静音，非法值收敛，输出恒在 [0,1]
  const loud = mk([1]);
  assert(E.voiceLevel(loud, 3, 0) === 0, 'gain=0 应真静音');
  assert(near(E.voiceLevel(loud, 3, 1), 1), '单采样点应返回该值');
  assert(near(E.voiceLevel(loud, 3, NaN), 1), '非法 gain 应收敛到默认后钳制');
  assert(E.voiceLevel(loud, 3, 10) <= 1 && E.voiceLevel(loud, 3, 10) >= 0, '输出越界');

  // 边界：无波形、非法时长 / 时间、脏采样值一律 0 或有限值
  [mk([]), mk(null), { audio: { peaks: [1] }, timeline: {} }, mk([1], 0), mk([1], NaN)].forEach(p => {
    assert(E.voiceLevel(p, 2, 1) === 0, '非法工程未安全降级');
  });
  [NaN, Infinity, -Infinity].forEach(t => {
    assert(E.voiceLevel(ramp, t, 1) === 0, '非法时间未拦截：' + t);
  });
  const dirty = mk([NaN, 'x', null, -3, 9]);
  const dv = E.voiceLevel(dirty, 4, 1);
  assert(isFinite(dv) && dv >= 0 && dv <= 1, '脏采样值产生了非法结果：' + dv);

  // 四个渲染上下文必须共用同一份引擎实现
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(player.indexOf('LF.engine.liveFor') > 0, '纯净播放器未走公共实时驱动');
  assert(tpl.indexOf('LF.engine.liveFor') > 0, '独立播放器模板未走公共实时驱动');
  assert(tpl.indexOf('E.liveFor(p, t,') > 0, 'WebM 录制未走公共实时驱动');
});

/* ---------------------------------------------------------------- 轮 29 */
test('轮 29｜灵敏度 0 三处一致，事件非法字段与吞零不再让参数跳变', () => {
  setup();
  // 1) 归一化：0 = 真静音，不能被抬成 0.1
  LF.project.settings.lipSyncGain = 0;
  X.normalize(LF.project);
  assert(LF.project.settings.lipSyncGain === 0, '归一化把静音设置改掉了');
  assert(E.voiceLevel({ audio: { peaks: [1] }, timeline: { duration: 10 } }, 2, 0) === 0, '运行时仍对静音张嘴');

  // 2) UI：滑杆下限放开，且显示真实值而不是被 || 回退的 1.5
  let html = '';
  for (let s = 1; s <= 6; s++) html += (LF.panels[s] && LF.panels[s].render()) || '';
  assert(/id="lip-gain"[^>]*min="0"/.test(html), '灵敏度滑杆下限仍不允许 0');
  assert(/id="lip-gain"[^>]*value="0"/.test(html), '静音设置在 UI 上被回退成默认值');
  LF.project.settings.lipSyncGain = 1.5;
  X.normalize(LF.project);

  // 3) NaN 时间：轨道与事件都不应生效，否则参数被末端钳制静默换成默认值
  const base = U.deep(LF.project);
  const motion = base.motions[0];
  const evs = [{ id: 'e1', t: 1, type: 'blink', duration: .4, value: 1 }];
  const vNaN = E.resolve(base, { time: NaN, events: evs, motion: motion });
  const vNull = E.resolve(base, { time: null, events: evs, motion: motion });
  Object.keys(vNull).forEach(k => assert(near(vNaN[k], vNull[k]),
    'NaN 时间让 ' + k + ' 跳变：' + vNaN[k] + ' vs ' + vNull[k]));

  // 4) 事件幅度 0 是合法设置；duration=0 / value=NaN 不得注入 NaN 脉冲
  const probe = t => E.resolve(base, { time: t, events: [] });
  const zero = U.deep(base);
  zero.events = [{ id: 'z', t: 1, type: 'nod', duration: .5, value: 0 }];
  assert(near(E.resolve(zero, { time: 1.2, events: zero.events }).ParamAngleY, probe(1.2).ParamAngleY),
    '幅度 0 被 || 吞掉后仍产生点头');
  const dirty = U.deep(base);
  dirty.events = [
    { id: 'd1', t: NaN, type: 'tilt', duration: 0, value: NaN },
    { id: 'd2', t: 1, type: 'nod', duration: 0, value: NaN },
    { id: 'd3', t: 1, type: 'sway', duration: NaN, value: NaN }
  ];
  const vd = E.resolve(dirty, { time: 1.2, events: dirty.events });
  ['ParamAngleZ', 'ParamAngleY', 'ParamSway'].forEach(k => {
    assert(near(vd[k], probe(1.2)[k]), '非法事件字段让 ' + k + ' 跳变：' + vd[k]);
  });
  Object.keys(vd).forEach(k => assert(isFinite(vd[k]), '参数表出现非有限值：' + k));

  // 5) 三处范围定义必须一致
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const eng = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
  const mo = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(exp.indexOf('num(p.settings.lipSyncGain, 1.5), 0, 10') > 0, '归一化灵敏度范围漂移');
  assert(eng.indexOf('E.clampNum(gain, 0, 10, 1.5)') > 0, '引擎灵敏度范围漂移');
  assert(mo.indexOf('E.clampNum(s.lipSyncGain, 0, 10, 1.5)') > 0, '工作台灵敏度范围漂移');
});

/* ---------------------------------------------------------------- 轮 30 */
const MOTION_FIXTURE = () => ({
  id: 'mo_test', name: '测试动作', duration: 4, fps: 30, loop: true,
  tracks: [{ param: 'ParamAngleZ', keys: [{ t: 0, v: -20 }, { t: 2, v: 20 }, { t: 4, v: -20 }] }]
});

test('轮 30｜动作轨道有独立时间基准，且不传 motionTime 时行为不变', () => {
  setup();
  const p = LF.project, mo = MOTION_FIXTURE();
  p.motions.push(mo);
  p.timeline.motionId = 'mo_test';

  assert(E.motionFor(p) === mo, 'motionFor 未找到成品默认动作');
  assert(E.motionFor({ timeline: {}, motions: [mo] }) === null, '无 motionId 时不应选动作');
  assert(E.motionFor({ timeline: { motionId: '__proto__' }, motions: [mo] }) === null, '非法 id 未拒绝');
  assert(near(E.trackTime(mo, 5), 1) && near(E.trackTime(mo, -1), 3), 'trackTime 未按动作时长循环');
  assert(E.trackTime(null, 1) === null && E.trackTime(mo, NaN) === null, 'trackTime 边界未降级');
  assert(near(E.motionTime(p, 9), 1), 'motionTime 未映射到动作周期');

  const base = E.resolve(p, { time: 1, events: [] });
  const a = E.resolve(p, { time: 1, motionTime: 2, motion: mo, events: [] });   // 轨道峰值 +20
  const b = E.resolve(p, { time: 1, motionTime: 0, motion: mo, events: [] });   // 轨道起点 -20
  assert(a.ParamAngleZ > base.ParamAngleZ + 5, '动作轨道未进入参数求值');
  assert(Math.abs(a.ParamAngleZ - b.ParamAngleZ) > 10, 'motionTime 未改变轨道取值');
  const legacy = E.resolve(p, { time: 2, motion: mo, events: [] });
  assert(near(legacy.ParamAngleZ, a.ParamAngleZ), '不传 motionTime 时向后兼容被破坏');

  // 事件仍按 time 求值，不能被 motionTime 带偏
  const ev = { id: 'ev1', t: 1, type: 'blink', duration: 2, value: 1 };
  const c3 = E.resolve(p, { time: 1, motionTime: 3, motion: mo, events: [] });
  const mixed = E.resolve(p, { time: 1.5, motionTime: 3, motion: mo, events: [ev] });
  assert(mixed.ParamEyeLOpen < 1, '事件误用了动作时间基准');
  assert(near(mixed.ParamAngleZ, c3.ParamAngleZ), '轨道误用了时间轴基准');
});

test('轮 30｜默认动作被归一化、UI、角色包与独立播放器完整保留', async () => {
  setup();
  const p = LF.project, mo = MOTION_FIXTURE();
  p.motions.push(mo);
  p.timeline.motionId = 'mo_test';

  const bad = U.deep(p);
  bad.timeline.motionId = 'ghost';
  const warnings = X.normalize(bad);
  assert(bad.timeline.motionId === null, '失效的 motionId 未清除');
  assert(warnings.some(w => w.indexOf('成品默认动作') >= 0), '未告知用户默认动作被清除');
  const good = U.deep(p);
  X.normalize(good);
  assert(good.timeline.motionId === 'mo_test', '合法的 motionId 被误删');

  const panel = LF.panels[4].render();
  assert(panel.indexOf('id="mo-default"') > 0, '阶段 4 缺少成品默认动作选择器');
  assert(/value="mo_test" selected/.test(panel), '选择器未回显当前默认动作');

  const html = await X.buildStandaloneHtml();
  assert(html.indexOf('motionTime') > 0 && html.indexOf('motionFor') > 0, '独立播放器未接动作轨道');
  assert(html.indexOf('"motionId":"mo_test"') > 0, '独立播放器工程丢了 motionId');

  const pkg = await X.buildPackage();
  const get = n => pkg.files.filter(f => f.name === n)[0].data;
  assert(String(get('project.json')).indexOf('"motionId"') > 0, '角色包 project.json 丢了 motionId');
  assert(String(get('README.txt')).indexOf('测试动作') > 0, '角色包 README 未说明默认动作');
  assert(String(get('manifest.json')).indexOf('"defaultMotion": "mo_test"') > 0, 'manifest 未标注默认动作');
  const playerSrc = String(get('player.html'));
  assert(playerSrc.indexOf('motionTime') > 0, '包内播放器未接动作轨道');

  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const pl = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const mo2 = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  assert(app.indexOf('motionTime: motion ? E.trackTime') > 0, '工作台未传动作时间基准');
  assert(app.indexOf('var limit = p.timeline.duration || 10') > 0, '工作台仍按动作时长循环');
  assert(exp.indexOf('var mo = E.motionFor(p), mt = E.motionTime(p, tt)') > 0, 'WebM 未接动作轨道');
  assert(pl.indexOf('mo=LF.engine.motionFor(P)') > 0, '纯净播放器未接动作轨道');
  assert(mo2.indexOf('if (p.timeline.motionId === did)') > 0, '删除动作未清理默认动作');
  setup();
  assert(LF.project.timeline.motionId === null, '默认工程未带 motionId 字段');
});

test('轮 30｜纯净播放器真实执行默认动作（无默认动作时参数恒定）', async () => {
  const player = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const inline = /<script>([\s\S]*?)<\/script>/.exec(player);
  assert(inline && inline[1], '未找到纯净播放器的内联脚本');
  const mo = MOTION_FIXTURE();

  function run(withMotion) {
    const c = createStudio(), proj = c.LF.project;
    proj.motions.push(U.deep(mo));
    proj.timeline.motionId = withMotion ? 'mo_test' : null;
    c.localStorage.setItem('ruic-studio-live', JSON.stringify(proj));
    let now = 1000;
    c.performance = { now: () => now };
    const queue = [];
    c.requestAnimationFrame = cb => { queue.push(cb); return queue.length; };
    vm.runInContext(inline[1], c, { filename: 'player.html' });
    const vals = [];
    for (let i = 0; i < 150 && queue.length; i++) {
      now += 17; queue.shift()();
      if (c.__RuiCPlayer.lastValues) vals.push(c.__RuiCPlayer.lastValues.ParamAngleZ);
    }
    return vals;
  }

  const on = run(true), off = run(false);
  assert(on.length > 100 && off.length > 100, '播放器帧循环未跑满');
  assert(new Set(on.map(v => v.toFixed(2))).size > 8, '默认动作未在纯净播放器中产生动画：' + new Set(on.map(v => v.toFixed(2))).size);
  assert(new Set(off.map(v => v.toFixed(2))).size <= 2, '未设默认动作时参数仍在漂移');

  // 独立播放器模板同样真实跑帧，而不是只检查生成了含 motionTime 的字符串
  setup();
  const sp = LF.project;
  sp.motions.push(U.deep(mo));
  sp.timeline.motionId = 'mo_test';
  const standalone = await X.buildStandaloneHtml();
  const scripts = [...standalone.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]);
  assert(scripts.length >= 2, '独立播放器脚本结构异常：' + scripts.length);
  const c3 = createStudio();
  let now3 = 1000;
  c3.performance = { now: () => now3 };
  const q3 = [];
  c3.requestAnimationFrame = cb => { q3.push(cb); return q3.length; };
  scripts.forEach((s, i) => vm.runInContext(s, c3, { filename: 'standalone-' + i + '.js' }));
  const vals3 = [];
  for (let i = 0; i < 150 && q3.length; i++) {
    now3 += 17; q3.shift()();
    if (c3.__RuiCPlayer && c3.__RuiCPlayer.lastValues) vals3.push(c3.__RuiCPlayer.lastValues.ParamAngleZ);
  }
  assert(vals3.length > 100 && new Set(vals3.map(v => v.toFixed(2))).size > 8,
    '独立播放器未播放默认动作：' + new Set(vals3.map(v => v.toFixed(2))).size);
});

/* ---------------------------------------------------------------- 轮 31 */
test('轮 31｜末尾事件可触发，缩短时长后越界事件自动收敛', () => {
  setup();
  const p = LF.project;
  p.timeline.duration = 10;

  assert(near(E.clampEventTime(p, 10), 9.98), '末尾事件未收敛到可触发位置');
  assert(E.clampEventTime(p, -3) === 0 && E.clampEventTime(p, NaN) === 0, '非法时间未归零');
  assert(near(E.clampEventTime(p, 999), 9.98), '超大时间未收敛');
  assert(near(E.clampEventTime({ timeline: { duration: 3 } }, 3), 2.98), '短时间轴未收敛');
  assert(E.clampEventTime({ timeline: {} }, 5) === 5, '脏工程的时长回退异常');

  // 放在正末尾的事件确实永不触发（修复前的静默失效），收敛后必须触发
  const dead = { id: 'dead', t: 10, type: 'blink', duration: .3, value: 1 };
  assert(E.resolve(p, { time: 9.99, events: [dead] }).ParamEyeLOpen >= 1, '对照组：末尾事件本应失效');
  const live = { id: 'live', t: E.clampEventTime(p, 10), type: 'blink', duration: .3, value: 1 };
  assert(E.resolve(p, { time: 9.99, events: [live] }).ParamEyeLOpen < 1, '收敛后的末尾事件仍未触发');

  // 归一化：时长缩到 5 后，t=8 的事件必须被收敛并告知用户；脏时间值一并处理
  const dirty = U.deep(p);
  dirty.timeline.duration = 5;
  dirty.events = [
    { id: 'e1', t: 8, type: 'blink', duration: .3, value: 1 },
    { id: 'e2', t: 2, type: 'nod', duration: .3, value: 9 },
    { id: 'e3', t: NaN, type: 'tilt', duration: .3, value: 8 },
    { id: 'e4', t: '7', type: 'tilt', duration: .3, value: 8 }
  ];
  const warnings = X.normalize(dirty);
  assert(warnings.some(w => w.indexOf('时间轴事件位置') >= 0), '未告知用户事件被收敛');
  assert(dirty.events.every(e => e.t < dirty.timeline.duration && isFinite(e.t)), '仍有事件落在时间轴外或为非有限值');
  assert(dirty.events[1].t === 2, '有效事件被误改');
  assert(dirty.events[0].t < 5 - .01, '缩短时长后越界事件未收敛');
  const after = E.resolve(dirty, { time: dirty.events[0].t + .01, events: dirty.events });
  assert(after.ParamEyeLOpen < 1, '归一化后仍存在永不触发的事件');

  // 双击时间轴最右端添加事件，也不能再产生死事件
  const before = p.events.length;
  M.addEvent(10, 'blink');
  const added = p.events[p.events.length - 1];
  assert(p.events.length === before + 1 && added.t < 10, '添加末尾事件未收敛');
  assert(E.resolve(p, { time: added.t + .01, events: [added] }).ParamEyeLOpen < 1, '新添加的末尾事件不触发');

  const mo = fs.readFileSync(path.join(ROOT, 'js/motion.js'), 'utf8');
  const exp = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(mo.indexOf('var time = E.clampEventTime(LF.project, t)') > 0, '添加事件未走统一边界');
  assert(mo.indexOf('p.events.forEach(function (e) { e.t = E.clampEventTime(p, e.t); })') > 0, '修改时长未收敛已有事件');
  assert(exp.indexOf('var clampedT = E.clampEventTime(p, rawT)') > 0, '归一化未走统一边界');
});

/* ---------------------------------------------------------------- 轮 33 · 一致性收尾 */
/* 本轮断言刻意先于产品修复落地：它们描述的是用户可见行为（数值、异常、状态），
 * 而不是「源码里有没有写某一行」。先跑一次让它们失败，再逐项修到转绿。 */

test('轮 33｜角色包 CRC 篡改必被拒绝，第三方 CRC=0 仍可导入', async () => {
  setup();
  const blob = LF.zip.write([{ name: 'a.txt', data: 'HELLO-WORLD' }]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert(U.bytesText(LF.zip.read(bytes.buffer.slice(0))['a.txt']) === 'HELLO-WORLD', '干净包读取失败');

  // 数据区起点 = 本地头 30 + 文件名 5；翻转一个字节后必须被明确拒绝
  const bad = bytes.slice();
  bad[35] ^= 1;
  assertThrows(() => LF.zip.read(bad.buffer.slice(0)), '重新导出');

  // 第三方工具可能把中央目录 CRC 留空：只校验非零 CRC，避免误拒合法旧包
  const noCrc = bytes.slice();
  new DataView(noCrc.buffer).setUint32(46 + 16, 0, true); // 46 = 30 + 5 + 11
  assert(U.bytesText(LF.zip.read(noCrc.buffer.slice(0))['a.txt']) === 'HELLO-WORLD', 'CRC=0 的第三方包被误拒');
});

test('轮 33｜眨眼事件尊重 value，眯眼下不再瞬间睁大', () => {
  setup();
  const p = LF.project, ex = { ParamEyeLOpen: .5, ParamEyeROpen: .5 };
  const ev = v => [{ id: 'b', t: 5, duration: .4, type: 'blink', value: v }];
  const at = (t, v) => E.resolve(p, { time: t, expression: ex, events: ev(v) });
  assert(near(E.resolve(p, { time: 5, expression: ex }).ParamEyeLOpen, .5), '眯眼基线不是 0.5');
  assert(at(5, 1).ParamEyeLOpen <= .5 + 1e-9, '眨眼起始帧把眯眼瞬间睁大');
  assert(near(at(5.2, 0).ParamEyeLOpen, .5), 'value=0 应完全不闭眼');
  assert(at(5.2, .2).ParamEyeLOpen > at(5.2, 1).ParamEyeLOpen, 'value 未改变眨眼强度');
  assert(at(5.2, .2).ParamEyeROpen > at(5.2, 1).ParamEyeROpen, '右眼未跟随左眼');
  [0, .2, 1].forEach(v => assert(at(5.2, v).ParamEyeLOpen <= .5 + 1e-9, 'value=' + v + ' 时眼睛被睁大'));
});

test('轮 33｜回导新工程时清空旧工程的瞬时编辑状态', () => {
  setup();
  const st = LF.state;
  st.view = 'isolate'; st.isolate = LF.project.parts[0].id;
  st.polygon = [[1, 2], [3, 4]]; st.polygonClosed = true;
  st.playing = true; st.tool = 'polygon'; st.showWarp = true; st.time = 7;
  LF.setProject(LF.createDemoProject(), '回导另一个工程');
  assert(st.view === 'animate' && st.isolate === null, '隔离视图残留，新形象会只画单层');
  assert(st.polygon.length === 0 && st.polygonClosed === false, '圈选点残留');
  assert(st.playing === false && st.time === 0, '播放状态 / 时间轴位置残留');
  assert(st.tool === 'select' && st.showWarp === false, '工具 / 形变网格残留');
  assert(st.dirty === true, '回导后应标记为待保存');
});

test('轮 33｜自动 / 关页 / 手动保存共用剥离大配音的快照，成功后清 dirty', () => {
  setup();
  const big = 'data:audio/wav;base64,' + 'A'.repeat(500 * 1024);
  LF.project.audio = { name: '长配音', dataUrl: big, packedName: null, peaks: [0, .5, 1] };
  LF.state.dirty = true;
  assert(typeof LF.persistLocal === 'function', '缺少统一的本机持久化入口');
  assert(LF.persistLocal(true) === true, '自动保存返回失败');
  const saved = JSON.parse(ctx.localStorage.getItem('ruic-studio-project-v1'));
  assert(saved.audio.dataUrl === null && saved.audio.omittedFromLocal === true, '大配音仍被写入本机快照');
  assert(LF.state.dirty === false, '自动保存成功后 dirty 未清零，药丸会一直显示未保存');

  const orig = ctx.localStorage.setItem;
  ctx.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  LF.state.dirty = true;
  assert(LF.persistLocal(true) === false, '配额失败却返回成功');
  assert(LF.state.dirty === true, '配额失败后 dirty 被误清');
  ctx.localStorage.setItem = orig;
  LF.saveLocal();
  assert(LF.state.dirty === false, '手动保存未清零 dirty');

  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert(app.indexOf('JSON.stringify(LF.project)') < 0, '关页仍在做全量同步序列化');
  assert((app.match(/LF\.persistLocal\(/g) || []).length >= 2, '自动保存 / 关页未走同一入口');
  assert(app.indexOf("LF.bus.on('save'") > 0, '保存成功后药丸不会刷新');
});

test('轮 33｜WebM 录制与两个播放器逐帧算出同一组实时参数', async () => {
  setup();
  const p = LF.project;
  Object.assign(p.settings, {
    idle: true, breath: true, sway: true, gaze: true, mouse: true, blink: true, lipSyncGain: 1.5
  });
  p.audio = { name: '波形', dataUrl: null, packedName: null, peaks: [0, 1, 0, 1, 0] };
  assert(typeof E.liveFor === 'function', '缺少三处共用的实时驱动实现');

  // 1) 纯净播放器：真实执行内联脚本，取首帧（t=0）暴露的 lastLive
  const ph = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const inline = /<script>([\s\S]*?)<\/script>/.exec(ph)[1];
  const c1 = createStudio();
  c1.performance = { now: () => 1000 };
  c1.requestAnimationFrame = () => 0;
  c1.localStorage.setItem('ruic-studio-live', JSON.stringify(X.playerProject()));
  vm.runInContext(inline, c1, { filename: 'player.html' });
  const pure = c1.__RuiCPlayer && c1.__RuiCPlayer.lastLive;

  // 2) 独立 HTML 播放器：同样真实跑一遍内嵌引擎 + 播放器逻辑
  const standalone = await X.buildStandaloneHtml();
  const scripts = [...standalone.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]);
  assert(scripts.length >= 2, '独立播放器脚本结构异常');
  const c2 = createStudio();
  c2.performance = { now: () => 1000 };
  c2.requestAnimationFrame = () => 0;
  scripts.forEach((s, i) => vm.runInContext(s, c2, { filename: 'standalone-' + i }));
  const alone = c2.__RuiCPlayer && c2.__RuiCPlayer.lastLive;

  // 3) WebM：注入最小编码器 stub，真实执行 tick() 首帧
  function FakeRecorder(stream) { this.state = 'recording'; this.stream = stream; }
  FakeRecorder.isTypeSupported = () => true;
  FakeRecorder.prototype.start = function () { };
  FakeRecorder.prototype.stop = function () { this.state = 'inactive'; };
  ctx.MediaRecorder = FakeRecorder;
  ctx.HTMLCanvasElement = { prototype: { captureStream() { return { getTracks: () => [] }; } } };
  const origCreate = ctx.document.createElement;
  ctx.document.createElement = function (tag) {
    const el = origCreate(tag);
    if (tag === 'canvas') el.captureStream = () => ({ getTracks: () => [] });
    return el;
  };
  const origPerf = ctx.performance, origRaf = ctx.requestAnimationFrame;
  const origRecorder = ctx.MediaRecorder, origCanvasCtor = ctx.HTMLCanvasElement;
  ctx.performance = { now: () => 1000 };
  ctx.requestAnimationFrame = () => 0;
  try { X.exportWebm(); }
  finally {
    ctx.document.createElement = origCreate;
    ctx.performance = origPerf; ctx.requestAnimationFrame = origRaf;
    ctx.MediaRecorder = origRecorder; ctx.HTMLCanvasElement = origCanvasCtor;
  }
  const webm = X.lastLive;

  assert(pure && alone && webm, '三处成品没有全部暴露 lastLive');
  const keys = [...new Set([...Object.keys(pure), ...Object.keys(alone), ...Object.keys(webm)])];
  keys.forEach(k => {
    assert(pure[k] !== undefined && alone[k] !== undefined && webm[k] !== undefined,
      '参数 ' + k + ' 只在部分成品中出现');
    assert(near(pure[k], alone[k]) && near(alone[k], webm[k]),
      '参数 ' + k + ' 三处数值不一致：' + [pure[k], alone[k], webm[k]].join(' / '));
  });
  assert(keys.indexOf('ParamGazeX') >= 0 && keys.indexOf('ParamGazeY') >= 0, '视线跟随未进入成品');
  keys.forEach(k => assert(isFinite(pure[k]) && isFinite(alone[k]) && isFinite(webm[k]),
    '参数 ' + k + ' 出现非有限值'));
  const direct = E.liveFor(p, 0, { ptr: { x: .5, y: .5 }, micLevel: 0 });
  keys.forEach(k => assert(near(pure[k], direct[k]), '播放器结果偏离公共实时驱动：' + k));
});

test('轮 33｜公共实时驱动尊重全部开关，眨眼节拍确定可复现', () => {
  setup();
  const p = LF.project;
  Object.assign(p.settings, {
    idle: true, breath: true, sway: true, gaze: true, mouse: true, blink: true, lipSyncGain: 1.5
  });
  p.audio = { name: '波形', dataUrl: null, packedName: null, peaks: [1, 1, 1, 1] };
  const c = { ptr: { x: .8, y: .2 }, micLevel: 0 };
  const a = E.liveFor(p, 1, c);
  assert(near(a.ParamGazeX, .6) && near(a.ParamGazeY, -.6), '视线未跟随指针');
  assert(near(a.ParamSway, Math.sin(1.1) * .45 + Math.sin(2.3) * .12), '发丝摆动缺二次项');
  assert(a.ParamMouthOpen > .5, '波形包络未驱动口型');
  p.settings.gaze = false;
  assert(E.liveFor(p, 1, c).ParamGazeX === undefined, 'gaze 开关失效');
  p.settings.gaze = true; p.settings.idle = false;
  assert(Object.keys(E.liveFor(p, 1, c)).length === 0, 'idle 开关失效');
  p.settings.idle = true; p.settings.lipSyncGain = 0;
  assert(E.liveFor(p, 1, { ptr: c.ptr, micLevel: .8 }).ParamMouthOpen === undefined, '静音设置被 mic 覆盖');

  assert(E.blinkActive(0) === false, '起始帧不应眨眼');
  let hits = 0, blinkT = null;
  for (let t = 2.2; t < 12; t += .01) {
    if (E.blinkActive(t)) { hits++; if (blinkT === null) blinkT = t; }
  }
  assert(hits > 10 && hits < 120, '确定性眨眼节拍缺失或持续时间异常：' + hits);
  let span = 0;
  for (let t = blinkT; t < blinkT + .3 && E.blinkActive(t); t += .01) span++;
  assert(span >= 10 && span <= 20, '单次眨眼持续时长异常：' + span);
  const on = E.liveFor(p, blinkT, c);
  assert(on.ParamEyeLOpen === .04 && on.ParamEyeROpen === .04, '眨眼未作用于眼开合参数');
  assert(E.liveFor(p, 1, c).ParamEyeLOpen === undefined, '非眨眼时刻误闭眼');
});

test('轮 33｜WebM 与 PNG 快照共用同一套背景色', () => {
  setup();
  assert(E.backgroundColor('green') === '#00b140' && E.backgroundColor('white') === '#ffffff'
    && E.backgroundColor('dark') === '#101420', '三色背景映射不一致');
  assert(E.backgroundColor('checker') === null && E.backgroundColor('transparent') === null,
    '棋盘 / 透明底被误填充');
  const ex = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  assert(ex.indexOf('E.backgroundColor(LF.project.settings.background)') > 0, 'PNG 快照未走统一背景');
  assert(ex.indexOf('E.backgroundColor(p.settings.background)') > 0, 'WebM 未走统一背景');
});

test('轮 33｜视图偏好标记脏但不占用撤销栈', () => {
  setup();
  const before = LF.historyStats().snapshots;
  LF.state.dirty = false;
  assert(typeof LF.setViewPref === 'function', '缺少视图偏好统一入口');
  LF.setViewPref('background', 'white');
  assert(LF.project.settings.background === 'white', '背景未写入工程');
  assert(LF.state.dirty === true, '视图偏好未标记待保存');
  LF.setViewPref('grid', 24);
  assert(LF.project.settings.grid === 24, '网格未写入工程');
  assert(LF.historyStats().snapshots === before, '视图偏好占用了撤销栈');
  LF.undo();
  assert(LF.project.settings.grid === 24, 'Ctrl+Z 撤掉了视图偏好');
  const stu = fs.readFileSync(path.join(ROOT, 'js/studio.js'), 'utf8');
  assert(stu.indexOf("LF.setViewPref('grid'") > 0 && stu.indexOf("LF.setViewPref('background'") > 0,
    'UI 仍直接写 settings');
});

test('轮 33｜X.normalize 丢弃非法配音 dataUrl', () => {
  setup();
  const bad = U.deep(LF.project);
  bad.audio = { name: '坏配音', dataUrl: 'not-a-dataurl', packedName: null, peaks: [0, 1] };
  const warns = X.normalize(bad);
  assert(bad.audio.dataUrl === null, '非法 dataUrl 未清除，包会标记含配音却静默无声');
  assert(warns.some(w => w.indexOf('配音') >= 0), '未告知用户配音被丢弃');
  const good = U.deep(LF.project);
  good.audio = { name: '好配音', dataUrl: 'data:audio/wav;base64,AAAA', packedName: null, peaks: [] };
  X.normalize(good);
  assert(good.audio.dataUrl === 'data:audio/wav;base64,AAAA', '合法 dataUrl 被误删');
});

test('轮 33｜三处成品只保留一份实时驱动公式', async () => {
  setup();
  const ex = fs.readFileSync(path.join(ROOT, 'js/exporter.js'), 'utf8');
  const ph = fs.readFileSync(path.join(ROOT, 'player.html'), 'utf8');
  const html = await X.buildStandaloneHtml();
  // 独立播放器内嵌了整份引擎源码，只取最后一段「播放器逻辑」比较，避免把引擎实现误判成手写公式
  const aloneLogic = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]).pop();
  [['exporter', ex], ['player', ph], ['standalone', aloneLogic]].forEach(entry => {
    const src = entry[1];
    assert(src.indexOf('liveFor(') > 0, entry[0] + ' 未调用公共实时驱动');
    assert(src.indexOf('Math.sin(t*1.1)*.45') < 0 && src.indexOf('Math.sin(t * 1.1) * .45') < 0,
      entry[0] + ' 仍手写一份摆动公式');
  });
  assert(ex.indexOf("p.settings.background === 'green'") < 0, 'WebM 仍只认绿幕');
});

/* ==== APPEND TESTS HERE ==== */

/* ---------------------------------------------------------------- 执行器 */
(async () => {
  let passed = 0; const failed = [];
  for (const c of cases) {
    try { await c.fn(); passed++; }
    catch (e) { failed.push(c.name + ' → ' + e.message); }
  }
  const total = cases.length;
  console.log(failed.length
    ? `TESTS FAIL ${passed}/${total}\n  - ` + failed.join('\n  - ')
    : `TESTS PASS ${passed}/${total}`);
  if (failed.length) process.exitCode = 1;
})();
