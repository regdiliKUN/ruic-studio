/* R4 缺陷复现探针：第三轮未覆盖的引擎工具层问题。
 * 运行：node tests/r4-red-probe.mjs
 */
import fs from 'node:fs';
import { createEnv } from './harness.mjs';

const findings = [];
async function probe(name, fn) {
  try { await fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

// B-1：透明像素被当成暗斑
await probe('B1/transparent-pixel-face-detection', () => {
  const W = 200, H = 200, data = new Uint8ClampedArray(W * H * 4); // 全透明
  for (let y = 60; y < 140; y++) for (let x = 60; x < 140; x++) {
    const i = (y * W + x) * 4; data[i] = 255; data[i + 1] = 230; data[i + 2] = 210; data[i + 3] = 255;
  }
  const env = createEnv({ imageData: { data } });
  const c = env.document.createElement('canvas'); c.width = W; c.height = H;
  const loc = env.LF.engine.locateFace(c);
  // 修复后：全透明背景不应给出 auto=true 的五官（应降级为默认/auto=false）
  bad(loc.auto === false, '透明背景仍被判定为自动定位成功（把透明像素当暗斑）');
});

// B-2：segment 篡改调用方锚点
await probe('B2/segment-mutates-caller-anchors', async () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const A = LF.utils.deep(p.anchors); A._ratio = 0.5;
  await LF.engine.segment('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', A, 'x');
  bad(Object.prototype.hasOwnProperty.call(A, '_ratio'), 'segment 删除了调用方对象的 _ratio');
  bad(A.eyeL.x === p.anchors.eyeL.x, 'segment 原地缩放了调用方锚点');
});

// B-3：imageCanvas 非法 maxSide
await probe('B3/imageCanvas-invalid-maxside', () => {
  const { LF } = createEnv();
  const im = { naturalWidth: 100, naturalHeight: 80 };
  let threw = false, c = null;
  try { c = LF.engine.imageCanvas(im, 0); } catch (e) { threw = true; }
  bad(!threw && c && c.width > 0 && c.height > 0, 'maxSide=0 时画布尺寸应退化到有效值');
});

// B-4：drawOverlay 极小网格步长
await probe('B4/drawOverlay-grid-step-floor', () => {
  const src = fs.readFileSync(new URL('../js/engine.js', import.meta.url), 'utf8');
  bad(/step = Math\.max\(/.test(src) || /gridStep/.test(src), 'drawOverlay 网格步长应设下限');
});

const failed = findings.filter(f => !f.ok);
console.log('R4 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 1/4)');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));

if (failed.length) process.exitCode = 1;
