/* RuiC Studio · 由 tools/icon/*.svg 生成多尺寸 RuiCStudio.ico 与 PNG 预览
 * 运行：node tools/build-icon.mjs
 * 原理：用本机 Edge / Chrome 无头模式在 canvas 上光栅化 SVG（16/24/32 用简化版），
 *       --dump-dom 取回各尺寸 PNG，再拼成 PNG 内嵌式 ICO（Windows Vista+ 均支持）。零 npm 依赖。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ICON_DIR = path.join(ROOT, 'tools', 'icon');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const SMALL_MAX = 32; // ≤32px 用简化版图形

function findBrowser() {
  const env = process.env;
  const list = [
    env.RUIC_BROWSER,
    path.join(env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(env.ProgramFiles || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'
  ];
  return list.find(p => p && fs.existsSync(p));
}

function buildIco(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, o); head.writeUInt8(size >= 256 ? 0 : size, o + 1);
    head.writeUInt8(0, o + 2); head.writeUInt8(0, o + 3);
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map(p => p.data)]);
}

function main() {
  const browser = findBrowser();
  if (!browser) { console.error('✗ 未找到 Edge / Chrome，可用环境变量 RUIC_BROWSER 指定浏览器路径'); process.exitCode = 1; return; }
  const big = fs.readFileSync(path.join(ICON_DIR, 'ruic-icon.svg'), 'utf8');
  const small = fs.readFileSync(path.join(ICON_DIR, 'ruic-icon-small.svg'), 'utf8');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ruic-icon-'));
  try {
    const page = path.join(tmp, 'render.html');
    fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><body><pre id="out"></pre><script>
      const SV = ${JSON.stringify({ big, small })}, SIZES = ${JSON.stringify(SIZES)}, SMALL_MAX = ${SMALL_MAX};
      function load(svg){return new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=no;
        im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);});}
      Promise.all([load(SV.big),load(SV.small)]).then(([B,S])=>{
        const out=SIZES.map(n=>{const c=document.createElement('canvas');c.width=c.height=n;
          const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(n<=SMALL_MAX?S:B,0,0,n,n);
          return n+'='+c.toDataURL('image/png');});
        document.getElementById('out').textContent='ICONS\\n'+out.join('\\n')+'\\nEND';
      });
    </script>`);
    const profile = path.join(tmp, 'profile');
    const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + profile,
      '--virtual-time-budget=8000', '--dump-dom', pathToFileURL(page).href], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 60000 });
    // Windows 下 dump-dom 输出为 CRLF，按任意空白切分
    const m = /ICONS\s+([\s\S]*?)\s+END/.exec(dom);
    if (!m) throw new Error('浏览器未返回渲染结果');
    const pngs = m[1].split(/\s+/).map(line => {
      const i = line.indexOf('='), n = line.slice(0, i), url = line.slice(i + 1); // base64 尾部也可能含 =
      return { size: Number(n), data: Buffer.from(url.replace(/^data:image\/png;base64,/, ''), 'base64') };
    });
    fs.writeFileSync(path.join(ROOT, 'RuiCStudio.ico'), buildIco(pngs));
    for (const p of pngs) if (p.size === 256 || p.size === 32) fs.writeFileSync(path.join(ICON_DIR, 'preview-' + p.size + '.png'), p.data);
    console.log('✓ RuiCStudio.ico 已生成（' + pngs.map(p => p.size).join('/') + ' px）');
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 浏览器可能仍占用 profile，忽略 */ }
  }
}
main();
