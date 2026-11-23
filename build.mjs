/* 把 js/engine.js 打成可在独立播放器内嵌的字符串常量 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
export function build() {
  const src = fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8');
  // JSON.stringify 不转义 U+2028/U+2029（ES2019 前的 JS 解析器会当作换行，
  // 内嵌进 <script> 时是语法错误）。显式转义，播放器与工作台用工具有一致引擎源码。
  var payload = JSON.stringify(src).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const out = '/* 自动生成，请勿手改。由 build.mjs 从 js/engine.js 生成 */\nwindow.LF_ENGINE_SOURCE = ' + payload + ';\n';
  // 原子写：先写临时文件再 rename，避免磁盘满 / 中途终止留下截断的 engine-source.js
  const target = path.join(root, 'js/engine-source.js');
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, out, 'utf8');
  fs.renameSync(tmp, target);
  // 返回真实字节数：out.length 是 UTF-16 码元数，含中文时与文件字节数不同
  // （README 的 engine-byte-count-gate 用的是 fs.statSync().size，两者必须一致）。
  return Buffer.byteLength(out, 'utf8');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const n = build();
  console.log('✓ js/engine-source.js 已生成 (' + n + ' 字节)');
}
