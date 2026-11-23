/* R10 缺陷复现探针。运行：node tests/r10-red-probe.mjs */
import fs from 'node:fs';
import { createEnv } from './harness.mjs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const findings = [];
function probe(name, fn) {
  try { fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

probe('M1/live-not-erasing-events', () => {
  const { LF } = createEnv(), E = LF.engine, p = LF.createDemoProject();
  const ev = [{ t: 8.4, type: 'sway', value: .8, duration: .35 }];
  const only = E.resolve(p, { time: 8.5, events: ev }).ParamSway;
  const withLive = E.resolve(p, { time: 8.5, events: ev, live: { ParamSway: .5 } }).ParamSway;
  bad(withLive >= only - 1e-9, 'live 不应把事件贡献抹成更小值（' + only + '→' + withLive + '）');
});
probe('M2/clock-nonfinite-guard', () => {
  const { LF } = createEnv(), E = LF.engine;
  const c = new E.Clock(1); c.pause(NaN); c.resume(1);
  bad(isFinite(c.tick(2)), 'Clock.pause(NaN) 不应让时间永久变 NaN');
});
probe('B1/curve-drag-undoable', () => {
  const src = read('js/studio.js');
  const i = src.indexOf('cv.onpointerdown = function', src.indexOf('dragIdx'));
  const fn = src.slice(i, src.indexOf('cv.ondblclick', i));
  bad(/pushSnapshot/.test(fn), '曲线拖拽结束应压入撤销快照');
});
probe('B2/param-range-clamps-expressions', () => {
  const fn = read('js/studio.js');
  const i = fn.indexOf('T.applyParamRange');
  const body = fn.slice(i, i + 600);
  bad(/expressions|motions/.test(body), '缩窄参数范围应同步钳制表情/动作值');
});
probe('B3/audio-dataurl-payload-validated', () => {
  const src = read('js/exporter.js');
  const i = src.indexOf('p.audio.dataUrl');
  const around = src.slice(Math.max(0, i - 250), i + 250);
  bad(/dataUrlBytes|safeAudio/.test(around), '配音 dataUrl 应校验载荷而非仅头部');
});
probe('E1/webm-duration-not-30capped', () => {
  const src = read('js/exporter.js');
  const fn = src.slice(src.indexOf('exportWebm'), src.indexOf('exportWebm') + 900);
  bad(!/clamp\(p\.timeline\.duration \|\| 10, 3, 30\)/.test(fn), 'WebM 不应静默截断到 30s');
});

const failed = findings.filter(f => !f.ok);
console.log('R10 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 0/' + findings.length + ')');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));
if (failed.length) process.exitCode = 1;
