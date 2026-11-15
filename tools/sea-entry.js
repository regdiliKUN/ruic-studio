/* RuiC Studio · Windows EXE 启动器（Node SEA 入口，CommonJS）
 *
 * 双击 RuiCStudio.exe 即启动本机静态服务并打开默认浏览器。
 * 资源不内嵌：从 EXE 所在目录读取，因此桌面快捷方式的 Target 就是这个 EXE，
 * 右键「打开文件所在位置」会直接跳到包体目录。
 *
 * 用法：
 *   RuiCStudio.exe                    启动软件（服务 + 打开浏览器）
 *   RuiCStudio.exe --create-shortcut 在桌面创建/更新快捷方式后退出
 *   RuiCStudio.exe --help            显示说明后退出
 * 环境变量 RUIC_PORT 可改端口（默认 8797）。
 */
'use strict';
var http = require('node:http');
var fs = require('node:fs');
var path = require('node:path');
var spawn = require('node:child_process').spawn;
var spawnSync = require('node:child_process').spawnSync;

var ROOT = path.dirname(process.execPath);
var PORT = Number(process.env.RUIC_PORT || 8797);
if (!isFinite(PORT) || PORT < 1 || PORT > 65535) PORT = 8797;
var MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.lnk': 'application/octet-stream', '.exe': 'application/octet-stream',
  '.yxavatar': 'application/zip', '.mavatar': 'application/zip'
};

function openBrowser(url) {
  try {
    var c = spawn('cmd.exe', ['/c', 'start', '', url],
      { detached: true, stdio: 'ignore', windowsHide: true });
    c.unref();
  } catch (e) {
    console.log('请手动打开：' + url);
  }
}

function createShortcut() {
  var exe = process.execPath;
  function q(s) { return "'" + s.replace(/'/g, "''") + "'"; }
  // 快捷方式用包体里自带的图标（不改 EXE 的 PE 资源，避免破坏 SEA blob）
  var iconFile = path.join(ROOT, 'RuiCStudio.ico');
  var icon = fs.existsSync(iconFile) ? iconFile : exe;
  var lines = [
    "$ErrorActionPreference='Stop'",
    "$desktop=[Environment]::GetFolderPath('DesktopDirectory')",
    "$lnk=Join-Path $desktop 'RuiC Studio.lnk'",
    "$sh=New-Object -ComObject WScript.Shell",
    "$s=$sh.CreateShortcut($lnk)",
    '$s.TargetPath=' + q(exe),
    '$s.WorkingDirectory=' + q(ROOT),
    '$s.IconLocation=' + q(icon + ',0'),
    "$s.Description='RuiC Studio · 灵偶工坊'",
    '$s.Save()',
    'Write-Output $lnk'
  ];
  // UTF-16LE + base64，避免 EXE 位于中文目录时命令行编码损坏
  var encoded = Buffer.from(lines.join(';'), 'utf16le').toString('base64');
  var r = spawnSync('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { encoding: 'utf8' });
  if (r.status !== 0) {
    console.log('创建快捷方式失败：' + String(r.stderr || r.error || '未知错误').trim());
    return false;
  }
  console.log('桌面快捷方式已创建：' + String(r.stdout || '').trim());
  console.log('右键该快捷方式 →「打开文件所在位置」即可直达：' + ROOT);
  return true;
}

var args = process.argv.slice(2);
if (args.indexOf('--help') >= 0 || args.indexOf('/?') >= 0) {
  console.log('RuiC Studio · 灵偶工坊');
  console.log('  双击本文件启动软件；服务地址 http://127.0.0.1:' + PORT + '/');
  console.log('  包体目录：' + ROOT);
  console.log('  --create-shortcut  在桌面创建快捷方式');
  console.log('  关闭本窗口即停止服务。');
  process.exit(0);
}
if (args.indexOf('--create-shortcut') >= 0) {
  process.exit(createShortcut() ? 0 : 1);
}

// 让控制台能正确显示中文提示
try { spawnSync('cmd.exe', ['/c', 'chcp', '65001'], { stdio: 'ignore' }); } catch (e) { }

var TEXT = { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };
var server = http.createServer(function (req, res) {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, Object.assign({ Allow: 'GET, HEAD' }, TEXT));
      return res.end('只支持 GET / HEAD 请求');
    }
    var rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
    catch (e) { res.writeHead(400, TEXT); return res.end('请求路径的 URL 编码无效'); }
    if (rel === '/') rel = '/index.html';
    if (rel.split('/').some(function (seg) { return seg.charAt(0) === '.'; })) {
      res.writeHead(403, TEXT); return res.end('禁止访问隐藏路径或上级目录');
    }
    var full = path.resolve(ROOT, '.' + rel);
    if (full !== ROOT && full.indexOf(ROOT + path.sep) !== 0) {
      res.writeHead(403, TEXT); return res.end('禁止访问应用目录之外的文件');
    }
    var st = null;
    try { st = fs.statSync(full); } catch (e) { }
    if (!st || !st.isFile()) {
      res.writeHead(404, TEXT); return res.end('404 找不到文件');
    }
    var body = fs.readFileSync(full);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache', 'Content-Length': body.length,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    res.end(body);
  } catch (e) {
    res.writeHead(400, TEXT);
    res.end('请求处理失败：' + (e && e.message ? e.message : '未知错误'));
  }
});

server.on('error', function (e) {
  if (e && e.code === 'EADDRINUSE') {
    console.log('端口 ' + PORT + ' 已被占用，可能已有一个实例在运行。');
    console.log('直接为你打开浏览器；若要换端口请设置环境变量 RUIC_PORT。');
    openBrowser('http://127.0.0.1:' + PORT + '/');
    setTimeout(function () { process.exit(0); }, 600);
    return;
  }
  console.log('启动失败：' + (e && e.message ? e.message : '未知错误'));
  process.exitCode = 1;
});

server.listen(PORT, '127.0.0.1', function () {
  console.log('');
  console.log('  ✦ 灵偶工坊 RuiC Studio 已启动');
  console.log('    浏览器地址： http://127.0.0.1:' + PORT + '/');
  console.log('    包体目录：   ' + ROOT);
  console.log('    关闭本窗口即停止服务（Ctrl+C 也可以）');
  console.log('');
  console.log('    第一次使用？双击同目录的 create-desktop-shortcut.bat 可创建桌面快捷方式。');
  console.log('');
  openBrowser('http://127.0.0.1:' + PORT + '/');
});
