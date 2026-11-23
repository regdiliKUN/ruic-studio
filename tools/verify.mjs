/* RuiC Studio · 一键全量验收
 * 运行：node tools/verify.mjs
 * 顺序执行交付包承诺的全部离线验证：语法 → 构建同步 → 回归断言 → 服务黑盒 → 基准。
 * 任一环节失败即以非零码退出，避免「只跑了部分测试就以为全绿」。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const steps = [
  { name: '语法检查（全部 JS / MJS）', cmd: process.execPath, args: ['--check', 'js/engine.js'] },
  { name: '内嵌引擎同步（build.mjs）', cmd: process.execPath, args: ['build.mjs'], expect: /已生成/ },
  { name: '离线回归断言（run.mjs）', cmd: process.execPath, args: ['tests/run.mjs'], expect: /(^|\n)TESTS PASS \d+\/\d+/ },
  { name: '静态服务黑盒（server.test.mjs）', cmd: process.execPath, args: ['tests/server.test.mjs'], expect: /(^|\n)SERVER TESTS PASS \d+\/\d+/ },
  { name: 'EXE 静态服务黑盒（sea-server.test.mjs）', cmd: process.execPath, args: ['tests/sea-server.test.mjs'], expect: /(^|\n)SEA SERVER TESTS PASS \d+\/\d+/ },
  { name: '缺陷复现探针 R3', cmd: process.execPath, args: ['tests/r3-red-probe.mjs'], expect: /R3 RED PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R4', cmd: process.execPath, args: ['tests/r4-red-probe.mjs'], expect: /R4 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R5', cmd: process.execPath, args: ['tests/r5-red-probe.mjs'], expect: /R5 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R6', cmd: process.execPath, args: ['tests/r6-red-probe.mjs'], expect: /R6 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R7', cmd: process.execPath, args: ['tests/r7-red-probe.mjs'], expect: /R7 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R8', cmd: process.execPath, args: ['tests/r8-red-probe.mjs'], expect: /R8 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R9', cmd: process.execPath, args: ['tests/r9-red-probe.mjs'], expect: /R9 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R10', cmd: process.execPath, args: ['tests/r10-red-probe.mjs'], expect: /R10 PROBE: \d+\/\d+ passed/ },
  { name: '缺陷复现探针 R11', cmd: process.execPath, args: ['tests/r11-red-probe.mjs'], expect: /R11 PROBE: \d+\/\d+ passed/ },
  { name: '热路径基准（bench.mjs）', cmd: process.execPath, args: ['tests/bench.mjs'], expect: /curveCold/ },
];

function run(step) {
  const r = spawnSync(step.cmd, step.args, { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0 && (!step.expect || step.expect.test(out));
  console.log((ok ? '  ✓ ' : '  ✗ ') + step.name);
  if (!ok) {
    const lines = out.trim().split('\n');
    lines.slice(-12).forEach(l => console.log('      ' + l));
  }
  return ok;
}

function main() {
  console.log('✦ RuiC Studio 全量验收\n');
  let pass = 0;
  for (const s of steps) {
    if (run(s)) pass++;
    else { console.log('\n✗ 验收中断：' + s.name); process.exitCode = 1; break; }
  }
  if (pass === steps.length) {
    console.log('\n✓ 全部 ' + pass + ' 项验收通过');
  }
}
main();
