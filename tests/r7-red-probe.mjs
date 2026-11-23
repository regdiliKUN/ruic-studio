/* R7 底层缺陷复现探针。运行：node tests/r7-red-probe.mjs */
import fs from 'node:fs';
import { createEnv } from './harness.mjs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const findings = [];
async function probe(name, fn) {
  try { await fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

// Z1：EOCD 注释伪签名
await probe('Z1/eocd-comment-spoof', async () => {
  const { LF } = createEnv();
  const ab = await LF.zip.write([{ name: 'a.txt', data: 'HELLO' }]).arrayBuffer();
  const orig = new Uint8Array(ab);
  // 找一个真实 EOCD，把注释长度改成 22 并追加一个伪 EOCD
  let e = -1; const v0 = new DataView(orig.buffer);
  for (let i = orig.length - 22; i >= 0; i--) if (v0.getUint32(i, true) === 0x06054b50) { e = i; break; }
  const fake = new Uint8Array(orig.length + 22);
  fake.set(orig); const vf = new DataView(fake.buffer);
  vf.setUint16(e + 20, 22, true);
  vf.setUint32(fake.length - 22, 0x06054b50, true); // 伪 EOCD: count=0
  const out = LF.zip.read(fake.buffer);
  bad(Object.prototype.hasOwnProperty.call(out, 'a.txt'), '注释中的伪 EOCD 欺骗了读侧，合法条目丢失');
});

// Z2：中央目录条目数篡改
await probe('Z2/cd-count-truncation', async () => {
  const { LF } = createEnv();
  const ab = await LF.zip.write([
    { name: 'a.txt', data: 'A' }, { name: 'b.txt', data: 'B' }
  ]).arrayBuffer();
  const b = new Uint8Array(ab), v = new DataView(b.buffer);
  let e = -1;
  for (let i = b.length - 22; i >= 0; i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  v.setUint16(e + 10, 1, true); // count 2→1
  let threw = false;
  try { LF.zip.read(b.buffer); } catch (x) { threw = true; }
  bad(threw, '中央目录条目数与实际数据不符应报错，而不是静默丢文件');
});

// A1：关麦后 micLevel 残留
await probe('A1/mic-off-resets-level', () => {
  const player = read('player.html');
  const tpl = read('js/exporter.js');
  const off = player.slice(player.indexOf('function toggleMic'), player.indexOf('navigator.mediaDevices.getUserMedia', player.indexOf('function toggleMic')));
  bad(/micLevel\s*=\s*0/.test(off), '关闭麦克风应清零 micLevel');
  const tplOff = tpl.slice(tpl.indexOf('function toggleMic'), tpl.indexOf('if(!navigator.mediaDevices', tpl.indexOf('function toggleMic')));
  bad(/micLevel\s*=\s*0/.test(tplOff), '导出播放器关闭麦克风应清零 micLevel');
});

// A2：弱麦克风回退
await probe('A2/weak-mic-fallback', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.settings.lipSyncGain = 0.4;
  p.audio.peaks = [0, 1, 0, 0];
  p.timeline.duration = 4;
  // mic=0.01, gain=0.4 → mg=0.004 (<=.005)：应回退 voiceLevel
  const live = LF.engine.liveFor(p, 1.0, { micLevel: 0.01 });
  bad(live.ParamMouthOpen !== undefined, '弱麦克风时应回退到配音口型，而不是完全静音');
});

// T1：恒真断言
await probe('T1/no-tautological-assert', () => {
  const src = read('tests/run.mjs');
  bad(!/assert\(threw \|\| true/.test(src), 'r3/zip-duplicate 存在 assert(threw || true) 恒真断言');
});

const failed = findings.filter(f => !f.ok);
console.log('R7 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 0/' + findings.length + ')');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));

if (failed.length) process.exitCode = 1;
