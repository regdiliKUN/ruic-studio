/* R11 缺陷复现探针。运行：node tests/r11-red-probe.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { createEnv } from './harness.mjs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const findings = [];
function probe(name, fn) {
  try { fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

probe('S1/symlink-guard', () => {
  const src = read('server.mjs');
  bad(/realpath|lstat/.test(src), '静态服务应对 realpath 再做前缀校验或用 lstat 拒绝链接');
});
probe('B1/exe-atomic-replace', () => {
  const src = read('tools/build-exe.mjs');
  bad(/renameSync/.test(src), 'EXE 构建应原子替换，失败不覆盖旧产物');
});
probe('B2/port-validation', () => {
  const src = read('tools/sea-entry.js');
  bad(/RUIC_PORT/.test(src) && /65535/.test(src), 'RUIC_PORT 应校验 1-65535');
});
probe('B3/atomic-build-write', () => {
  const src = read('build.mjs');
  bad(/renameSync/.test(src), 'build.mjs 应写临时文件后原子 rename');
});
probe('B4/desktop-folder-api', () => {
  const src = read('tools/sea-entry.js');
  bad(/GetFolderPath\('Desktop'\)|GetFolderPath\("Desktop"\)/.test(src), '应使用系统 API 取真实桌面');
});
probe('B5/line-separator-escaped', () => {
  const src = read('build.mjs');
  bad(/\\u2028/.test(src) && /\\u2029/.test(src), 'build.mjs 应转义 U+2028/U+2029');
});
probe('R1/mic-pending-guard', () => {
  const src = read('js/motion.js');
  const fn = src.slice(src.indexOf('M.toggleMic'), src.indexOf('M.toggleMic') + 1200);
  bad(/micPending/.test(fn), '工作台麦克风应有连点守卫，与播放器一致');
});
probe('R2/imagecache-eviction', () => {
  const src = read('js/engine.js');
  const fn = src.slice(src.indexOf('ImageCache.prototype.prepare'), src.indexOf('ImageCache.prototype.ready'));
  bad(/clear\(\)|delete|evict|淘汰/.test(fn), 'ImageCache.prepare 应淘汰不再使用的项');
});
probe('R3/raf-single-loop', () => {
  const src = read('js/app.js');
  bad(/cancelAnimationFrame/.test(src), '应有 cancelAnimationFrame 避免并行双循环');
});

const failed = findings.filter(f => !f.ok);
console.log('R11 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 0/' + findings.length + ')');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));
if (failed.length) process.exitCode = 1;
