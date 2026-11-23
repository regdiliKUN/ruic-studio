/* R9 缺陷复现探针。运行：node tests/r9-red-probe.mjs */
import fs from 'node:fs';
import { createEnv } from './harness.mjs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const findings = [];
async function probe(name, fn) {
  try { await fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

await probe('G1/curve-sorted-cache-invalidation', () => {
  const { LF } = createEnv(), E = LF.engine;
  const keys = [{ p: .8, v: 100 }, { p: .2, v: 0 }];
  E.curve(keys, .5); // 建缓存
  keys[0] = { p: .5, v: 0 };
  const got = E.curve(keys, .6);
  bad(Math.abs(got) < 1e-6, '同长度替换关键点后缓存失效，得到 ' + got);
});
await probe('G2/nan-key-value', () => {
  const { LF } = createEnv(), E = LF.engine;
  const got = E.curve([{ p: 0, v: 0 }, { p: 1, v: NaN }], 1);
  bad(isFinite(got), 'NaN 关键点值应被收敛，得到 ' + got);
});
await probe('G3/nan-binding-gain', () => {
  const src = read('js/engine.js');
  const fn = src.slice(src.indexOf('switch (b.channel)') - 400, src.indexOf('switch (b.channel)'));
  bad(/clampNum\(b\.gain|clampNum\(g/.test(fn), 'binding gain 应做数值收敛');
});
await probe('G4/erasePolygon-return-type', async () => {
  const { LF } = createEnv(), E = LF.engine;
  const tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  const got = await E.erasePolygon(tiny, [[0, 0]], 10, 10);
  bad(typeof got === 'string', '无效多边形应返回 dataURL 字符串，得到 ' + typeof got);
});
await probe('G5/segment-anchor-completeness', async () => {
  const src = read('js/engine.js');
  const fn = src.slice(src.indexOf('E.segment = '), src.indexOf('E.segment = ') + 1200);
  bad(/eyeR[\s\S]*mouth[\s\S]*throw|missing|缺失/.test(fn), 'segment 应校验锚点完整性');
});
await probe('G6/resegment-preserves-layer-state', () => {
  const src = read('js/studio.js');
  const fn = src.slice(src.indexOf('T.resegment'), src.indexOf('T.resegment') + 1800);
  bad(/opacity/.test(fn) && /warp/.test(fn) && /\/\*[\s\S]*?built\.parts|old\[q\.id\]/.test(fn),
    'resegment 应保留旧图层的可调校状态');
});

const failed = findings.filter(f => !f.ok);
console.log('R9 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 0/' + findings.length + ')');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));
if (failed.length) process.exitCode = 1;
