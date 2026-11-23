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

// SEA 二进制中 process.execPath 就是 EXE 本身；源码运行（node sea-entry.js）时指向 Node，
// 因此允许 RUIC_ROOT 覆盖资源根目录——既让工具可黑盒测试，也支持 EXE 与素材分目录部署。
const ROOT = process.env.RUIC_ROOT
  ? path.resolve(process.env.RUIC_ROOT)
  : (process.execPath ? path.dirname(path.resolve(process.execPath)) : __dirname);
const PORT = Number(process.env.RUIC_PORT || 8797);
// 非法端口会让 server.listen 同步抛 RangeError，打印一堆 Node 堆栈；提前给出中文提示
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error('RUIC_PORT 必须是 1–65535 的整数，收到：' + process.env.RUIC_PORT);
  process.exit(1);
}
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
  // USERPROFILE + Desktop 会忽略 OneDrive / 重定向桌面；用系统 API 取真实路径。
  // 把整段逻辑放进 PowerShell：解析路径、校验目录、创建快捷方式一次完成。
  const ps = [
    '$d=[Environment]::GetFolderPath("Desktop");',
    'if(-not $d -or -not (Test-Path -LiteralPath $d)){Write-Output "NO_DESKTOP";exit 0}',
    '$link=Join-Path $d "灵偶工坊 RuiC Studio.lnk";',
    '$s=(New-Object -ComObject WScript.Shell).CreateShortcut($link);',
    '$s.TargetPath=' + JSON.stringify(exe) + ';',
    '$s.WorkingDirectory=' + JSON.stringify(ROOT) + ';',
    '$s.Description="灵偶工坊 RuiC Studio · 六步做出 Live2D 形象";',
    '$s.Save();Write-Output ("OK:" + $link)'
  ].join(' ');
  let psOut = '';
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: ['ignore', 'pipe', 'ignore'] });
  child.stdout.on('data', d => { psOut += String(d); });
  child.on('error', function () { console.log('✗ 快捷方式创建失败（无法启动 PowerShell），请手动创建指向本 EXE 的快捷方式。'); });
  child.on('close', function (code) {
    if (code === 0) {
      if (/^NO_DESKTOP/m.test(psOut)) return console.log('找不到桌面目录，跳过创建。');
      const m = /OK:(.*)/m.exec(psOut);
      if (m) console.log('✓ 桌面快捷方式已创建：' + m[1].trim());
      return;
    }
    console.log('✗ 快捷方式创建失败（PowerShell 退出码 ' + code + '），请手动创建。');
  });
}

function openBrowser(url) {
  if (process.env.RUIC_NO_BROWSER) return; // 测试环境：避免 detached 孙进程无法回收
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
