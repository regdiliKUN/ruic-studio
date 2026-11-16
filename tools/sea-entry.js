/* RuiC Studio · SEA 可执行文件入口（Node Single Executable Application）
 * 由 tools/build-exe.mjs 注入到 RuiCStudio.exe。
 * 职责：启动一个与 server.mjs 等价的零依赖静态服务（仅绑定 127.0.0.1），
 * 自动打开浏览器；支持 --create-shortcut 生成桌面快捷方式。
 * 静态资源从 EXE 所在目录读取，因此快捷方式「打开文件位置」可直达包体。
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

const ROOT = process.execPath ? path.dirname(path.resolve(process.execPath)) : __dirname;
const PORT = Number(process.env.RUIC_PORT || 8797);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.yxavatar': 'application/zip', '.mavatar': 'application/zip'
};
const TEXT = { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };

function createShortcut() {
  if (process.platform !== 'win32') {
    console.log('桌面快捷方式自动生成仅支持 Windows；请在桌面手动创建指向本 EXE 的快捷方式。');
    return;
  }
  const exe = path.resolve(process.execPath);
  const desktop = path.join(process.env.USERPROFILE || process.env.HOMEPATH || '', 'Desktop');
  if (!fs.existsSync(desktop)) { console.log('找不到桌面目录，跳过创建。'); return; }
  const link = path.join(desktop, '灵偶工坊 RuiC Studio.lnk');
  // 用 PowerShell WScript.Shell 创建 .lnk，Target 直接指向 EXE（右键「打开文件位置」直达包体）
  const ps = [
    '$s=(New-Object -ComObject WScript.Shell).CreateShortcut(' + JSON.stringify(link) + ');',
    '$s.TargetPath=' + JSON.stringify(exe) + ';',
    '$s.WorkingDirectory=' + JSON.stringify(ROOT) + ';',
    '$s.Description="灵偶工坊 RuiC Studio · 六步做出 Live2D 形象";',
    '$s.Save()'
  ].join(' ');
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore' });
  console.log('✓ 桌面快捷方式已创建：' + link);
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch (e) { /* 无图形环境时忽略 */ }
}

function serve() {
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, Object.assign({ Allow: 'GET, HEAD' }, TEXT));
        return res.end('只支持 GET / HEAD 请求');
      }
      let rel;
      try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
      catch (e) { res.writeHead(400, TEXT); return res.end('请求路径的 URL 编码无效'); }
      if (rel === '/') rel = '/index.html';
      if (rel.split('/').some(seg => seg.startsWith('.'))) {
        res.writeHead(403, TEXT); return res.end('禁止访问隐藏路径或上级目录');
      }
      const full = path.resolve(ROOT, '.' + rel);
      if (!full.startsWith(ROOT + path.sep) && full !== ROOT) {
        res.writeHead(403, TEXT); return res.end('禁止访问应用目录之外的文件');
      }
      const st = await fs.promises.stat(full).catch(() => null);
      if (!st || !st.isFile()) { res.writeHead(404, TEXT); return res.end('404 找不到文件'); }
      const body = await fs.promises.readFile(full);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache', 'Content-Length': body.length, 'X-Content-Type-Options': 'nosniff'
      });
      if (req.method === 'HEAD') return res.end();
      res.end(body);
    } catch (e) {
      res.writeHead(400, TEXT);
      res.end('请求处理失败：' + (e && e.message ? e.message : '未知错误'));
    }
  });
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') console.error('端口 ' + PORT + ' 已占用，可设置环境变量 RUIC_PORT 更换端口');
    else console.error(e.message);
    process.exitCode = 1;
  });
  const url = 'http://127.0.0.1:' + PORT;
  server.listen(PORT, '127.0.0.1', () => {
    console.log('✦ 灵偶工坊已启动： ' + url);
    console.log('  纯净播放器：     ' + url + '/player.html?clean=1&bg=transparent');
    openBrowser(url);
  });
}

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--create-shortcut') >= 0) { createShortcut(); return; }
  if (args.indexOf('--help') >= 0 || args.indexOf('-h') >= 0) {
    console.log('灵偶工坊 RuiC Studio');
    console.log('  双击运行：启动本地服务并打开浏览器');
    console.log('  --create-shortcut：在桌面创建指向本 EXE 的快捷方式');
    console.log('  环境变量 RUIC_PORT：自定义端口（默认 8797）');
    return;
  }
  serve();
}
main();
