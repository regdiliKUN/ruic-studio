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
const APP_VERSION = '2.0.0'; // 写入 EXE 文件属性（右键 → 属性 → 详细信息）
const BLOB_NAME = 'sea-prep.blob';
let TMP, CONFIG, BLOB; // 在 main() 内初始化，避免模块加载阶段创建临时目录后异常退出残留

function nodeExe() {
  return process.execPath; // 用当前 Node 运行时作为 SEA 宿主
}
function extForExe() {
  return process.platform === 'win32' ? '.exe' : '';
}

/** 在 node_modules/.bin 或 RUIC_TOOLS_DIR/node_modules/.bin 中查找构建工具 */
function localBin(name) {
  const dirs = [ROOT, process.env.RUIC_TOOLS_DIR].filter(Boolean);
  for (const d of dirs) {
    for (const ext of process.platform === 'win32' ? ['.cmd', '.exe', ''] : ['']) {
      const p = path.join(d, 'node_modules', '.bin', name + ext);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/** 把 PE 可选头里的 Subsystem 从 3（控制台）改为 2（GUI）：双击 EXE 不再弹出黑色控制台窗口。
 *  只改 1 个字段；Node 在无控制台时会把 stdout 接到空设备，不影响运行。 */
function setGuiSubsystem(file) {
  const fd = fs.openSync(file, 'r+');
  try {
    const head = Buffer.alloc(4096);
    fs.readSync(fd, head, 0, head.length, 0);
    const pe = head.readUInt32LE(0x3c);
    if (head.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('不是有效的 PE 文件');
    const off = pe + 24 + 68; // PE 签名(4) + COFF 头(20) 之后是可选头，Subsystem 位于其 +68
    const cur = head.readUInt16LE(off);
    if (cur !== 2 && cur !== 3) throw new Error('意外的子系统值 ' + cur);
    const b = Buffer.alloc(2); b.writeUInt16LE(2, 0);
    fs.writeSync(fd, b, 0, 2, off);
  } finally { fs.closeSync(fd); }
}

function run(cmd, args, opts) {
  console.log('  $ ' + path.basename(cmd) + ' ' + args.join(' '));
  // npm 的 .cmd 包装脚本不能直接 execFile（Node 20+ 安全限制）：改为用 node 运行同目录包的 JS 入口
  if (/\.cmd$/i.test(cmd)) {
    const js = cmdShimTarget(cmd);
    if (js && /\.exe$/i.test(js)) cmd = js;
    else if (js) { cmd = process.execPath; args = [js].concat(args); }
  }
  execFileSync(cmd, args, Object.assign({ stdio: 'inherit', cwd: ROOT }, opts || {}));
}
/** 从 npm 生成的 xxx.cmd 中取出真实入口（.js 交给 node，.exe 直接运行） */
function cmdShimTarget(cmdFile) {
  const txt = fs.readFileSync(cmdFile, 'utf8');
  // 包装脚本里通常先出现 "%dp0%\node.exe"（可选的本地 node），取第一个真实存在的目标
  const re = /"%(?:~dp0|dp0%)\\?([^"]+\.(?:js|exe))"/gi;
  for (let m; (m = re.exec(txt));) {
    const p = path.join(path.dirname(cmdFile), m[1]);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** 将 blob 注入可执行文件。优先用内置 postject CLI（若已全局安装）；
 *  否则给出明确的安装命令，而不是静默失败。 */
function inject(target, blob) {
  const candidates = [
    { cmd: 'postject', args: [target, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'] },
  ];
  // node_modules/.bin/postject 常见位置
  const pj = localBin('postject');
  if (pj) candidates.unshift({ cmd: pj, args: candidates[0].args });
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

    // 4.5) Windows：先写图标与版本信息再注入（注入后再改资源可能破坏 SEA blob）。
    //      用自带的 tools/win-resources.ps1（仅调用 kernel32 资源 API），不再依赖第三方 rcedit。
    const ico = path.join(ROOT, 'RuiCStudio.ico');
    if (process.platform === 'win32') {
      const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(TOOLS, 'win-resources.ps1'), '-Exe', TMP_EXE, '-Version', APP_VERSION];
      if (fs.existsSync(ico)) args.push('-Ico', ico);
      run('powershell.exe', args);
    }

    // 5) 注入 blob 到临时副本
    if (!inject(TMP_EXE, BLOB)) { process.exitCode = 1; return; }

    // 6) 改为 GUI 子系统（双击不弹控制台）
    if (process.platform === 'win32') { setGuiSubsystem(TMP_EXE); console.log('  ✓ 已设为 GUI 子系统（无控制台窗口）'); }

    // 全部步骤成功才原子替换：Windows 上 renameSync 目标存在会失败，先移走旧的
    // 旧 EXE 先改名到同目录（同盘 rename 即使 EXE 正在运行也允许），
    // 新 EXE 跨盘时 rename 会失败则改用复制；任何一步失败都把旧 EXE 换回来。
    const backup = OUT + '.old';
    try { fs.rmSync(backup, { force: true }); } catch (e) { /* 上次的旧文件仍被占用，忽略 */ }
    const hadOld = fs.existsSync(OUT) && !fs.existsSync(backup);
    if (hadOld) fs.renameSync(OUT, backup);
    try {
      try { fs.renameSync(TMP_EXE, OUT); } catch (e) { fs.copyFileSync(TMP_EXE, OUT); }
    } catch (e) {
      if (hadOld) { try { fs.rmSync(OUT, { force: true }); fs.renameSync(backup, OUT); } catch (e2) { /* 尽力恢复 */ } }
      throw e;
    }
    try { if (hadOld) fs.rmSync(backup, { force: true }); } catch (e) { /* 旧 EXE 仍在运行：留待下次构建清理 */ }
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
