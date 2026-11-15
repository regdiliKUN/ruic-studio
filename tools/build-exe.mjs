/* 生成 Windows 版 RuiCStudio.exe（Node 22+ Single Executable Application）
 * 用法：node tools/build-exe.mjs [输出路径]
 * 依赖：npm 可访问 registry（首次会下载 postject 注入工具），无需 npm install 到项目。
 * 产物是真正的 PE 可执行文件，自带 Node 运行时；朋友电脑不需要装 Node.js。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(TOOLS);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ruic-sea-'));
const CONFIG = path.join(TMP, 'sea-config.json');
const BLOB = path.join(TMP, 'sea.blob');
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'RuiCStudio.exe');
// 第三个参数可指定作为宿主的 node.exe（默认当前 Node）。SEA 的 sentinel fuse
// 会随 Node 版本变化，直接从二进制里探测，不硬编码文档里的旧常量。
const BASE_NODE = process.argv[3] ? path.resolve(process.argv[3]) : process.execPath;
const base = fs.readFileSync(BASE_NODE);
const at = base.indexOf('NODE_SEA_FUSE_');
const FUSE = at >= 0
  ? base.slice(at, at + 96).toString('latin1').match(/NODE_SEA_FUSE_[0-9a-f]+/)[0]
  : 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b0922f0e7c5';
console.log('宿主 Node: ' + BASE_NODE);
console.log('SEA fuse : ' + FUSE);

fs.writeFileSync(CONFIG, JSON.stringify({
  main: path.join(TOOLS, 'sea-entry.js').replace(/\\/g, '/'),
  output: BLOB.replace(/\\/g, '/'),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false
}, null, 2));

// 全部用 node 直接执行 JS CLI，避免 cmd.exe / shell 的引号与编码问题
function run(args, exe) {
  const bin = exe || process.execPath;
  const r = spawnSync(bin, args, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('构建失败：' + bin + ' ' + args.join(' '));
    process.exit(r.status || 1);
  }
}

const NPM_CLI = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');

console.log('1/4 生成 SEA blob');
run(['--experimental-sea-config', CONFIG], BASE_NODE);
console.log('2/4 复制 Node 运行时为 RuiCStudio.exe');
fs.copyFileSync(BASE_NODE, OUT);
console.log('3/4 准备 postject 注入工具（临时目录，不污染项目）');
run([NPM_CLI, 'install', '--prefix', TMP, 'postject@1.0.0-alpha.6',
  '--no-save', '--no-audit', '--no-fund', '--silent']);
console.log('4/4 注入 blob');
const pjDir = path.join(TMP, 'node_modules', 'postject');
const pjPkg = JSON.parse(fs.readFileSync(path.join(pjDir, 'package.json'), 'utf8'));
const pjBin = typeof pjPkg.bin === 'string' ? pjPkg.bin : (pjPkg.bin.postject || Object.values(pjPkg.bin)[0]);
run([path.join(pjDir, pjBin), OUT, 'NODE_SEA_BLOB', BLOB, '--sentinel-fuse', FUSE]);
console.log('');
console.log('完成：' + OUT);
console.log('把它放在含 index.html / js / css 的包体目录里，双击即可启动。');
