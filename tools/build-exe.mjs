/* RuiC Studio · 从源码可复现构建 RuiCStudio.exe（Node SEA）
 * 运行：node tools/build-exe.mjs
 * 前置：Node.js 20.5+（含 --experimental-sea-config）、本机 Node 运行时。
 * 步骤：生成 sea 配置 → 生成 blob → 复制 node 可执行文件 → 注入 blob → 复制图标。
 * 产物：与 server.mjs 等价的静态服务 + 自动开浏览器 + --create-shortcut 的单文件 EXE。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(ROOT, 'tools');
const ENTRY = path.join(TOOLS, 'sea-entry.js');
const OUT = path.join(ROOT, process.platform === 'win32' ? 'RuiCStudio.exe' : 'RuiCStudio-bin');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ruic-sea-'));
const CONFIG = path.join(TMP, 'sea-config.json');
const BLOB = path.join(TMP, 'sea-prep.blob');

function nodeExe() {
  return process.execPath; // 用当前 Node 运行时作为 SEA 宿主
}
function extForExe() {
  return process.platform === 'win32' ? '.exe' : '';
}

function run(cmd, args, opts) {
  console.log('  $ ' + path.basename(cmd) + ' ' + args.join(' '));
  execFileSync(cmd, args, Object.assign({ stdio: 'inherit', cwd: ROOT }, opts || {}));
}

/** 将 blob 注入可执行文件。优先用内置 postject CLI（若已全局安装）；
 *  否则给出明确的安装命令，而不是静默失败。 */
function inject(target, blob) {
  const candidates = [
    { cmd: 'postject', args: [target, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'] },
  ];
  // node_modules/.bin/postject 常见位置
  for (const p of [path.join(ROOT, 'node_modules', '.bin', 'postject' + extForExe())]) {
    if (fs.existsSync(p)) candidates.unshift({ cmd: p, args: candidates[0].args });
  }
  for (const c of candidates) {
    try { run(c.cmd, c.args); return true; } catch (e) { /* 尝试下一个 */ }
  }
  console.error('\n✗ 未能注入 SEA blob。请先安装 postject：');
  console.error('    npm i -D postject');
  console.error('  然后重新运行： node tools/build-exe.mjs');
  return false;
}

function main() {
  console.log('✦ 构建 RuiC Studio 可执行文件（Node SEA）');
  if (!fs.existsSync(ENTRY)) { console.error('缺少入口：' + ENTRY); process.exitCode = 1; return; }
  try {
    // 1) 先同步内嵌引擎，保证 EXE 旁边资源与编辑器一致
    run(process.execPath, ['build.mjs']);

    // 2) sea 配置：主入口为 sea-entry.js，输出 blob 到临时目录
    const config = { main: ENTRY, output: BLOB, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false };
    fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));

    // 3) 生成 blob
    run(process.execPath, ['--experimental-sea-config', CONFIG]);
    if (!fs.existsSync(BLOB)) throw new Error('SEA blob 未生成');

    // 4) 复制宿主可执行文件到输出路径
    fs.copyFileSync(nodeExe(), OUT);
    if (process.platform !== 'win32') fs.chmodSync(OUT, 0o755);

    // 5) 注入 blob
    if (!inject(OUT, BLOB)) { process.exitCode = 1; return; }

    // 6) Windows 下替换图标（若 rcedit 可用，非必需）
    const ico = path.join(ROOT, 'RuiCStudio.ico');
    if (process.platform === 'win32' && fs.existsSync(ico)) {
      const rcedit = path.join(ROOT, 'node_modules', '.bin', 'rcedit' + extForExe());
      if (fs.existsSync(rcedit)) {
        try { run(rcedit, [OUT, '--set-icon', ico]); } catch (e) { console.log('  （跳过图标替换：rcedit 不可用）'); }
      }
    }

    const size = (fs.statSync(OUT).size / 1024 / 1024).toFixed(1);
    console.log('✓ 已生成 ' + path.basename(OUT) + '（' + size + ' MB）');
    console.log('  将本 EXE 与 index.html / js / css / docs / player.html 放在同一目录；');
    console.log('  双击运行即启动本地服务并打开浏览器。');
  } catch (e) {
    console.error('构建失败：' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略清理失败 */ }
  }
}
main();
