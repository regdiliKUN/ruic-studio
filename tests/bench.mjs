/* RuiC Studio · 渲染热路径基准（可选）
 * 运行：node tests/bench.mjs
 * 说明：绝对毫秒受 JIT 预热 / 机器负载影响，不可跨环境比较；
 *       应比较「同一次运行内」的冷热对照与透明短路差值。
 */
import { createEnv } from './harness.mjs';

const env = createEnv();
const { LF } = env;
const E = LF.engine;
const p = LF.createDemoProject();

function bench(name, fn, warmup, iter) {
  warmup = warmup == null ? 200 : warmup;
  iter = iter == null ? 1500 : iter;
  for (let i = 0; i < warmup; i++) fn();
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < iter; i++) fn();
  const t1 = process.hrtime.bigint();
  const ms = Number(t1 - t0) / 1e6;
  console.log('  ' + name.padEnd(20) + ms.toFixed(1) + ' ms  (' + iter + 'x)');
  return ms;
}

async function main() {
  console.log('RuiC Studio 热路径基准（相对值参考）');
  const curve = [{ p: 0, v: -1 }, { p: 0.5, v: 0 }, { p: 1, v: 1 }];
  bench('curveCold', () => E.curve(curve.slice(), 0.37, 'smooth'), 0, 400);
  const curveHot = curve.slice();
  bench('curveWarm', () => E.curve(curveHot, 0.37, 'smooth'), 500, 3000);

  const track = [{ t: 0, v: 0 }, { t: 1, v: 1 }, { t: 2, v: 0 }];
  bench('trackWarm', () => E.trackValue(track, 0.63), 500, 3000);

  const values = E.resolve(p, { time: 1 });
  bench('resolve×1500', () => E.resolve(p, { time: 1 }), 200, 1500);
  bench('solve×1500', () => E.solve(p, values), 200, 1500);

  await LF.renderer.cache.ready(p);
  const cv = env.document.createElement('canvas');
  const ctx = cv.getContext('2d');
  bench('draw×300', () => LF.renderer.draw(ctx, p, values, {}), 30, 300);

  const pTransparent = JSON.parse(JSON.stringify(p));
  pTransparent.parts.forEach(part => { part.opacity = 0; });
  LF.renderer.cache.prepare && LF.renderer.cache.prepare(pTransparent);
  const vT = E.resolve(pTransparent, {});
  const drawT = bench('drawTransparent×300', () => LF.renderer.draw(ctx, pTransparent, vT, {}), 30, 300);
  ctx.drawImageCalls.length = 0;
  const drawN = bench('draw×300(again)', () => LF.renderer.draw(ctx, p, values, {}), 30, 300);
  // 分别报告两种场景的 drawImage 次数：此前只清一次计数却打印最后一段（非透明）的调用数，
  // 标签写"透明短路"会误导读者以为透明场景也在画图层。
  const normalCalls = ctx.drawImageCalls.length;
  ctx.drawImageCalls.length = 0;
  LF.renderer.draw(ctx, pTransparent, vT, {});
  const transparentCalls = ctx.drawImageCalls.length;
  console.log('  ' + 'drawImage 次数'.padEnd(18) + '正常=' + normalCalls + '  透明=' + transparentCalls + '（透明应为 0）');
  console.log('  ' + '透明短路耗时比'.padEnd(17) + (drawN > 0 ? (drawT / drawN * 100).toFixed(0) : '—') + '%（透明/正常，越低越好）');
  console.log('  提示：drawTransparent 应显著快于 draw（透明图层短路），curveWarm 应远快于 curveCold（缓存）。');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
