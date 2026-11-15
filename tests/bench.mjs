/* RuiC Studio · 渲染热路径基准（node tests/bench.mjs）
 * cold* = 强制失效缓存（等价优化前行为），warm* = 缓存命中，便于量化每轮性能改动。
 */
import { createStudio } from './harness.mjs';

const ctx = createStudio();
const LF = ctx.LF, E = LF.engine;
const p = LF.project;
const N = 30000;

function time(fn, n) {
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < n; i++) fn(i);
  return Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10; // ms，1 位小数
}
/** 5 次取最小值，压掉 JIT / GC 噪声，让跨轮对比有意义 */
function best(fn, n) {
  let m = Infinity;
  for (let k = 0; k < 5; k++) { const ms = time(fn, n); if (ms < m) m = ms; }
  return m;
}

// cold：乱序数组（等价旧实现每帧 slice().sort()）；warm：工程里真实的有序关键点
const cKeys = [{ p: 1, v: 1 }, { p: .5, v: 0 }, { p: 0, v: -1 }];
const coldCurve = best(i => { cKeys._sorted = null; E.curve(cKeys, (i % 100) / 100, 'linear'); }, N);
const oKeys = [{ p: 0, v: -1 }, { p: .5, v: 0 }, { p: 1, v: 1 }];
const warmCurve = best(i => E.curve(oKeys, (i % 100) / 100, 'linear'), N);

const tKeys = [{ t: 2, v: 1 }, { t: 0, v: 0 }, { t: 1, v: .5 }];
const coldTrack = best(i => { tKeys._sortedT = null; E.trackValue(tKeys, (i % 200) / 100); }, N);
const oTrack = [{ t: 0, v: 0 }, { t: 1, v: .5 }, { t: 2, v: 1 }];
const warmTrack = best(i => E.trackValue(oTrack, (i % 200) / 100), N);

const runtime = { time: 1.2, motion: p.motions[0], events: p.events, live: { ParamMouthOpen: .4 } };
const resolveMs = best(i => E.resolve(p, Object.assign({}, runtime, { time: (i % 400) / 100 })), 1500);
const solveMs = best(() => E.solve(p, E.resolve(p, runtime)), 1500);

const c = ctx.document.createElement('canvas');
const cc = c.getContext('2d');
const r = new E.Renderer(); r.prepare(p);
const v = E.resolve(p, runtime);
const drawMs = best(i => {
  if (c._drawCalls) c._drawCalls.length = 0;
  r.draw(cc, p, v, {});
}, 300);

// 9/10 图层被压到完全透明：优化前仍会走完整绘制链，耗时≈drawMs
const pT = JSON.parse(JSON.stringify(p));
pT.parts.forEach((q, i) => { if (i < pT.parts.length - 1) q.opacity = 0; });
const drawTransparentMs = best(() => {
  if (c._drawCalls) c._drawCalls.length = 0;
  r.draw(cc, pT, v, {});
}, 300);

console.log(JSON.stringify({
  curveColdMs: coldCurve, curveWarmMs: warmCurve,
  trackColdMs: coldTrack, trackWarmMs: warmTrack,
  resolve1500Ms: resolveMs, solve1500Ms: solveMs,
  draw300Ms: drawMs, drawTransparent300Ms: drawTransparentMs
}));
