/* R8 缺陷复现探针。运行：node tests/r8-red-probe.mjs */
import fs from 'node:fs';
import { createEnv } from './harness.mjs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const findings = [];
function probe(name, fn) {
  try { fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

// U1：Ctrl 快捷键在 typing 之后
probe('U1/ctrl-shortcuts-after-typing-guard', () => {
  const app = read('js/app.js');
  const fn = app.slice(app.indexOf("addEventListener('keydown'"), app.indexOf('beforeunload'));
  const typing = fn.indexOf('if (typing) return');
  const ctrlZ = fn.indexOf("'z'");
  bad(typing < ctrlZ, 'typing 守卫应在 Ctrl+Z/Ctrl+S 分支之前');
});
// U2：setStep 清临时状态
probe('U2/setstep-clears-temp-state', () => {
  const core = read('js/core.js');
  const i = core.indexOf('LF.setStep');
  const fn = core.slice(i, i + 600);
  bad(/polygon\s*=\s*\[\]/.test(fn) && /anchorPick/.test(fn), 'setStep 应清理多边形与锚点拾取状态');
});
// U3：finishPolygon 重入保护
probe('U3/finish-polygon-reentrancy', () => {
  const src = read('js/studio.js');
  const fn = src.slice(src.indexOf('T.finishPolygon = async'), src.indexOf('T.finishPolygon = async') + 800);
  bad(/T\._finishingPolygon\s*=\s*true/.test(fn), 'finishPolygon 应有重入保护');
});
// S1：setProject 清历史
probe('S1/setproject-clears-history', () => {
  const { LF } = createEnv();
  const core = read('js/core.js');
  const fn = core.slice(core.indexOf('LF.setProject = '), core.indexOf('LF.mutate = '));
  bad(/LF\.clearHistory\(\)/.test(fn), 'setProject 应清空撤销栈');
});
// P1：bg=dark 映射
probe('P1/bg-dark-mapped', () => {
  const player = read('player.html');
  const exp = read('js/exporter.js');
  bad(/engine\.backgroundColor\(/.test(player), '纯净播放器应映射背景色关键字');
  bad(/engine\.backgroundColor\(/.test(exp), '独立播放器应映射背景色关键字');
});
// P2：65535 边界
probe('P2/zip-65535-boundary', () => {
  const core = read('js/core.js');
  bad(/files\.length >= 65535/.test(core), '写侧应拒绝 65535 条目（读侧视为 ZIP64）');
});

const failed = findings.filter(f => !f.ok);
console.log('R8 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 0/' + findings.length + ')');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));
