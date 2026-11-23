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
const CONFIG_NAME = 'sea-config.json';
const BLOB_NAME = 'sea-prep.blob';
let TMP, CONFIG, BLOB; // 在 main() 内初始化，避免模块加载阶段创建临时目录后异常退出残留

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
    TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ruic-sea-'));
    CONFIG = path.join(TMP, CONFIG_NAME);
    BLOB = path.join(TMP, BLOB_NAME);
    // 1) 先同步内嵌引擎，保证 EXE 旁边资源与编辑器一致
    run(process.execPath, ['build.mjs']);

    // 2) sea 配置：主入口为 sea-entry.js，输出 blob 到临时目录
    const config = { main: ENTRY, output: BLOB, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false };
    fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2));

    // 3) 生成 blob
    run(process.execPath, ['--experimental-sea-config', CONFIG]);
    if (!fs.existsSync(BLOB)) throw new Error('SEA blob 未生成');

    // 4) 复制到临时目标，成功后再原子替换 OUT。
    //    旧实现直接 copyFileSync 到 OUT：注入失败时会先摧毁原有可用 EXE，
    //    再留下一个与 node.exe 等长的裸可执行文件（名字却叫 RuiCStudio.exe）。
    const TMP_EXE = path.join(TMP, 'staged-' + path.basename(OUT));
    fs.copyFileSync(nodeExe(), TMP_EXE);
    if (process.platform !== 'win32') fs.chmodSync(TMP_EXE, 0o755);

    // 5) 注入 blob 到临时副本
    if (!inject(TMP_EXE, BLOB)) { process.exitCode = 1; return; }

    // 6) Windows 下替换图标（若 rcedit 可用，非必需）
    const ico = path.join(ROOT, 'RuiCStudio.ico');
    if (process.platform === 'win32' && fs.existsSync(ico)) {
      const rcedit = path.join(ROOT, 'node_modules', '.bin', 'rcedit' + extForExe());
      if (fs.existsSync(rcedit)) {
        try { run(rcedit, [TMP_EXE, '--set-icon', ico]); } catch (e) { console.log('  （跳过图标替换：rcedit 不可用）'); }
      }
    }

    // 全部步骤成功才原子替换：Windows 上 renameSync 目标存在会失败，先移走旧的
    try {
      if (fs.existsSync(OUT)) fs.renameSync(OUT, path.join(TMP, 'old-' + path.basename(OUT)));
      fs.renameSync(TMP_EXE, OUT);
    } catch (e) {
      // 跨盘符 rename 可能失败（TMP 与 OUT 不同盘），退回复制 + 保留旧文件
      fs.copyFileSync(TMP_EXE, OUT);
    }
    const size = (fs.statSync(OUT).size / 1024 / 1024).toFixed(1);
    console.log('✓ 已生成 ' + path.basename(OUT) + '（' + size + ' MB）');
    console.log('  将本 EXE 与 index.html / js / css / docs / player.html 放在同一目录；');
    console.log('  双击运行即启动本地服务并打开浏览器。');
  } catch (e) {
    console.error('构建失败：' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  } finally {
    try { if (TMP) fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 忽略清理失败 */ }
  }
}
main();
