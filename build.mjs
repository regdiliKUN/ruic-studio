/* 把 js/engine.js 打成可在独立播放器内嵌的字符串常量 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
export function build() {
  const src = fs.readFileSync(path.join(root, 'js/engine.js'), 'utf8');
  const out = '/* 自动生成，请勿手改。由 build.mjs 从 js/engine.js 生成 */\nwindow.LF_ENGINE_SOURCE = ' + JSON.stringify(src) + ';\n';
  fs.writeFileSync(path.join(root, 'js/engine-source.js'), out, 'utf8');
  return out.length;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const n = build();
  console.log('✓ js/engine-source.js 已生成 (' + n + ' 字节)');
}
