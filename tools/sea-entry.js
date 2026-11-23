/* 灵偶工坊 RuiC Studio · EXE 启动器（Node Single Executable Application 入口）
 * 由 tools/build-exe.mjs 注入到 RuiCStudio.exe，并把 PE 子系统改为 GUI —— 双击不再弹黑色控制台。
 *
 * 启动流程（v2 启动器）：
 *   1. 单实例：若 127.0.0.1:端口 上已有灵偶工坊在运行，直接再开一个窗口后退出，不再报「端口被占用」。
 *   2. 端口被其他程序占用时，自动顺延到下一个空闲端口（并提示：浏览器本机存档按地址区分）。
 *   3. 以「应用窗口」打开：默认浏览器是 Edge / Chrome 等 Chromium 内核时用 --app 独立窗口
 *      （无地址栏、无标签页，像原生软件），沿用默认用户配置，因此旧的本机存档照常可见；否则用默认浏览器打开。
 *   4. 生命周期：页面定时发心跳；最后一个窗口关闭后约 15 秒服务自动退出，不会留下后台进程。
 *   5. 出错时弹出系统对话框说明原因，同时写入 %LOCALAPPDATA%\RuiCStudio\launcher.log。
 *
 * 参数：
 *   --create-shortcut  在桌面与开始菜单创建快捷方式（带专属图标）
 *   --server           只启动服务、不开窗口、不自动退出（OBS 长期挂载 / 调试用）
 *   --help             查看说明
 * 环境变量：RUIC_PORT（默认 8797）、RUIC_ROOT（资源根目录）、RUIC_NO_BROWSER（测试用：不开窗口、不自动退出）
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execFile } = require('node:child_process');

// SEA 二进制中 process.execPath 就是 EXE 本身；源码运行（node sea-entry.js）时指向 Node，
// 因此允许 RUIC_ROOT 覆盖资源根目录——既让工具可黑盒测试，也支持 EXE 与素材分目录部署。
const ROOT = process.env.RUIC_ROOT
  ? path.resolve(process.env.RUIC_ROOT)
  : (process.execPath ? path.dirname(path.resolve(process.execPath)) : __dirname);
const APP_NAME = '灵偶工坊 RuiC Studio';
const PORT = Number(process.env.RUIC_PORT || 8797);
const PORT_TRIES = 10;            // 端口被别的程序占用时最多顺延 10 个
const IDLE_GRACE_MS = 15 * 1000;  // 最后一个窗口关闭后多久退出（留给刷新页面的时间）
const STALE_MS = 10 * 60 * 1000;  // 窗口无任何心跳多久视为已消失（后台标签页定时器会被浏览器降频）
const FIRST_CONTACT_MS = 5 * 60 * 1000; // 启动后一直没有窗口连上，多久放弃
const IS_WIN = process.platform === 'win32';
const HAS_CONSOLE = !!(process.stdout && process.stdout.isTTY);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.zip': 'application/zip',
  '.yxavatar': 'application/zip', '.mavatar': 'application/zip', '.woff': 'font/woff', '.woff2': 'font/woff2'
};
const TEXT = { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };

/* ------------------------------------------------------------------ 日志与对话框 */
const LOG_DIR = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'RuiCStudio');
const LOG_FILE = path.join(LOG_DIR, 'launcher.log');
function log(msg) {
  if (HAS_CONSOLE) console.log(msg);
  if (process.env.RUIC_NO_BROWSER) return; // 测试环境不写用户目录
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const st = fs.statSync(LOG_FILE, { throwIfNoEntry: false });
    if (st && st.size > 256 * 1024) fs.writeFileSync(LOG_FILE, ''); // 简单滚动，避免无限增长
    fs.appendFileSync(LOG_FILE, new Date().toISOString() + '  ' + msg + os.EOL);
  } catch (e) { /* 日志失败不影响运行 */ }
}

/** GUI 子系统下没有控制台，结果与错误需要用系统对话框告诉用户。
 *  文本经环境变量传入 PowerShell，避免任何引号 / 特殊字符转义问题。 */
function notify(text, kind) {
  log((kind === 'error' ? '[错误] ' : '') + text);
  if (HAS_CONSOLE || process.env.RUIC_NO_BROWSER || !IS_WIN) return Promise.resolve();
  const icon = kind === 'error' ? 'Error' : kind === 'warn' ? 'Warning' : 'Information';
  const ps = 'Add-Type -AssemblyName PresentationFramework;' +
    '[void][System.Windows.MessageBox]::Show($env:RUIC_MSG,$env:RUIC_TITLE,"OK","' + icon + '")';
  return new Promise(resolve => {
    try {
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
        stdio: 'ignore', windowsHide: true,
        env: Object.assign({}, process.env, { RUIC_MSG: text, RUIC_TITLE: APP_NAME })
      });
      child.on('error', resolve); child.on('close', resolve);
    } catch (e) { resolve(); }
  });
}

/* ------------------------------------------------------------------ 快捷方式 */
function createShortcut() {
  if (!IS_WIN) {
    console.log('桌面快捷方式自动生成仅支持 Windows；请在桌面手动创建指向本 EXE 的快捷方式。');
    return;
  }
  const exe = path.resolve(process.execPath);
  const ico = path.join(ROOT, 'RuiCStudio.ico');
  const iconLoc = fs.existsSync(ico) ? ico + ',0' : exe + ',0';
  // USERPROFILE + Desktop 会忽略 OneDrive / 重定向桌面；用系统 API 取真实路径。
  // 同时写入开始菜单（可搜索「灵偶」启动、可固定到任务栏）。路径经环境变量传入，免转义。
  const ps = [
    '$ErrorActionPreference="Stop";[Console]::OutputEncoding=[Text.Encoding]::UTF8;', // 中文路径回传不乱码
    '$d=[Environment]::GetFolderPath("Desktop");',
    'if(-not $d -or -not (Test-Path -LiteralPath $d)){Write-Output "NO_DESKTOP";exit 0}',
    '$sm=Join-Path ([Environment]::GetFolderPath("Programs")) "灵偶工坊";',
    'New-Item -ItemType Directory -Force -Path $sm | Out-Null;',
    '$w=New-Object -ComObject WScript.Shell;',
    'foreach($link in @((Join-Path $d "灵偶工坊.lnk"),(Join-Path $sm "灵偶工坊 RuiC Studio.lnk"))){',
    '$s=$w.CreateShortcut($link);',
    '$s.TargetPath=$env:RUIC_EXE;$s.WorkingDirectory=$env:RUIC_DIR;$s.IconLocation=$env:RUIC_ICON;',
    '$s.Description="灵偶工坊 RuiC Studio · 六步做出 Live2D 形象";$s.Save();Write-Output ("OK:" + $link)}',
    // 旧版快捷方式名称不同，生成新版后删掉旧的，避免桌面出现两个图标
    // （只删指向 RuiCStudio.exe 的旧快捷方式，绝不碰同名的其他文件）
    'foreach($n in @("灵偶工坊 RuiC Studio.lnk","RuiC Studio.lnk")){$old=Join-Path $d $n;',
    'if((Test-Path -LiteralPath $old) -and ($w.CreateShortcut($old).TargetPath -like "*RuiCStudio.exe")){Remove-Item -LiteralPath $old -Force}}'
  ].join(' ');
  let psOut = '';
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
    stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    env: Object.assign({}, process.env, { RUIC_EXE: exe, RUIC_DIR: ROOT, RUIC_ICON: iconLoc })
  });
  child.stdout.on('data', d => { psOut += String(d); });
  child.on('error', function () { notify('✗ 快捷方式创建失败（无法启动 PowerShell），请手动创建指向本 EXE 的快捷方式。', 'error'); });
  child.on('close', function (code) {
    if (code === 0) {
      if (/^NO_DESKTOP/m.test(psOut)) { notify('找不到桌面目录，跳过创建。', 'warn'); return; }
      const links = [];
      psOut.replace(/OK:(.*)/g, (_, p) => { links.push(p.trim()); return _; });
      if (links.length) notify('✓ 快捷方式已创建：\n' + links.join('\n') + '\n\n以后双击桌面上的「灵偶工坊」即可启动。');
      return;
    }
    notify('✗ 快捷方式创建失败（PowerShell 退出码 ' + code + '），请手动创建。', 'error');
  });
}

/* ------------------------------------------------------------------ 打开窗口 */
function regQuery(key, value) {
  return new Promise(resolve => {
    const args = ['query', key].concat(value ? ['/v', value] : ['/ve']);
    execFile('reg', args, { windowsHide: true, timeout: 3000 }, (err, out) => {
      if (err) return resolve('');
      const m = /REG_(?:EXPAND_)?SZ\s+(.*)$/m.exec(String(out));
      resolve(m ? m[1].trim() : '');
    });
  });
}
/** 默认浏览器若是 Chromium 内核，返回其 exe 路径，用于 --app 独立窗口模式 */
async function chromiumDefaultBrowser() {
  if (!IS_WIN) return null;
  const progId = await regQuery('HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice', 'ProgId');
  if (!progId) return null;
  const cmd = await regQuery('HKCR\\' + progId + '\\shell\\open\\command');
  const m = /^"([^"]+)"|^(\S+\.exe)/i.exec(cmd);
  const exe = m && (m[1] || m[2]);
  if (!exe || !fs.existsSync(exe)) return null;
  return /^(msedge|chrome|brave|vivaldi|chromium|opera)\.exe$/i.test(path.basename(exe)) ? exe : null;
}

async function openBrowser(url) {
  if (process.env.RUIC_NO_BROWSER) return; // 测试环境：避免 detached 孙进程无法回收
  try {
    const exe = await chromiumDefaultBrowser();
    if (exe) {
      spawn(exe, ['--app=' + url], { stdio: 'ignore', detached: true, windowsHide: false }).unref();
      log('以应用窗口打开：' + path.basename(exe));
      return;
    }
  } catch (e) { /* 回退到默认浏览器 */ }
  const cmd = IS_WIN ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = IS_WIN ? ['/c', 'start', '', url] : [url];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref(); } catch (e) { /* 无图形环境时忽略 */ }
}

/* ------------------------------------------------------------------ 单实例探测 */
function probe(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/__ruic/ping', timeout: 1200 }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body).app === 'ruic-studio'); } catch (e) { resolve(false); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

/* ------------------------------------------------------------------ 窗口心跳 / 自动退出 */
function createLifecycle(enabled) {
  const clients = new Map(); // id → 最后心跳时间
  const started = Date.now();
  let everConnected = false, emptySince = null;
  function beat(id) { clients.set(id, Date.now()); everConnected = true; emptySince = null; }
  function bye(id) { clients.delete(id); if (!clients.size) emptySince = Date.now(); }
  function tick() {
    const now = Date.now();
    for (const [id, t] of clients) if (now - t > STALE_MS) clients.delete(id);
    if (!clients.size && everConnected && emptySince == null) emptySince = now;
    const quit = everConnected ? (!clients.size && now - emptySince > IDLE_GRACE_MS) : now - started > FIRST_CONTACT_MS;
    if (quit) { log('所有窗口已关闭，服务退出'); process.exit(0); }
  }
  if (enabled) setInterval(tick, 3000).unref();
  return { beat, bye, count: () => clients.size };
}

/* ------------------------------------------------------------------ 静态服务 */
function createServer(life) {
  let realRoot = null;
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      // 启动器内部接口：单实例探测 / 窗口心跳 / 窗口关闭（sendBeacon 只能 POST）
      if (url.pathname.startsWith('/__ruic/')) {
        const id = String(url.searchParams.get('id') || '').slice(0, 64);
        const name = url.pathname.slice(8);
        if (name === 'ping') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(JSON.stringify({ app: 'ruic-studio', clients: life.count() }));
        }
        if (name === 'heartbeat' && id) { life.beat(id); res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
        if (name === 'bye' && id) { life.bye(id); res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
        res.writeHead(404, TEXT); return res.end('404');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, Object.assign({ Allow: 'GET, HEAD' }, TEXT));
        return res.end('只支持 GET / HEAD 请求');
      }
      let rel;
      try { rel = decodeURIComponent(url.pathname); }
      catch (e) { res.writeHead(400, TEXT); return res.end('请求路径的 URL 编码无效'); }
      if (rel === '/') rel = '/index.html';
      if (rel.split('/').some(seg => seg.startsWith('.'))) {
        res.writeHead(403, TEXT); return res.end('禁止访问隐藏路径或上级目录');
      }
      const full = path.resolve(ROOT, '.' + rel);
      if (!full.startsWith(ROOT + path.sep) && full !== ROOT) {
        res.writeHead(403, TEXT); return res.end('禁止访问应用目录之外的文件');
      }
      // path.resolve 只是词法检查：目录内的 junction / symlink 会跟随到应用目录之外，用 realpath 复核
      let real;
      try { real = await fs.promises.realpath(full); }
      catch (e) { res.writeHead(404, TEXT); return res.end('404 找不到文件'); }
      if (!realRoot) realRoot = await fs.promises.realpath(ROOT);
      if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
        res.writeHead(403, TEXT); return res.end('禁止访问应用目录之外的文件');
      }
      const st = await fs.promises.stat(real).catch(() => null);
      if (!st || !st.isFile()) { res.writeHead(404, TEXT); return res.end('404 找不到文件'); }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache', 'Content-Length': st.size, 'X-Content-Type-Options': 'nosniff'
      });
      if (req.method === 'HEAD') return res.end();
      // 流式发送：大配音 / 视频不必整块读入内存
      const stream = fs.createReadStream(real);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (e) {
      if (res.headersSent || res.writableEnded) { res.destroy(); return; }
      res.writeHead(400, TEXT);
      res.end('请求处理失败：' + (e && e.message ? e.message : '未知错误'));
    }
  });
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onErr = e => { server.removeListener('listening', onOk); reject(e); };
    const onOk = () => { server.removeListener('error', onErr); resolve(port); };
    server.once('error', onErr);
    server.once('listening', onOk);
    server.listen(port, '127.0.0.1');
  });
}

async function serve(opts) {
  const openWindow = !opts.serverOnly;
  // 1) 单实例：已有灵偶工坊在跑，就只再开一个窗口
  if (openWindow && await probe(PORT)) {
    log('检测到已在运行，直接打开窗口');
    await openBrowser('http://127.0.0.1:' + PORT);
    return;
  }
  if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
    await notify('找不到 index.html。\n\n请保持整个文件夹完整：RuiCStudio.exe 需要与 index.html、js、css 放在同一目录。\n当前目录：' + ROOT, 'error');
    process.exitCode = 1; return;
  }
  const life = createLifecycle(openWindow && !process.env.RUIC_NO_BROWSER);
  const server = createServer(life);
  // 2) 端口被其他程序占用时顺延
  let port = null, lastErr = null;
  for (let p = PORT; p < Math.min(PORT + PORT_TRIES, 65536); p++) {
    try { port = await listen(server, p); break; }
    catch (e) {
      lastErr = e;
      if (e.code !== 'EADDRINUSE') break;
      if (p !== PORT && openWindow && await probe(p)) { await openBrowser('http://127.0.0.1:' + p); return; }
    }
  }
  if (port == null) {
    const why = lastErr && lastErr.code === 'EADDRINUSE'
      ? '端口 ' + PORT + '–' + (PORT + PORT_TRIES - 1) + ' 均被占用，可设置环境变量 RUIC_PORT 更换端口。'
      : (lastErr ? lastErr.message : '未知错误');
    await notify('启动失败：' + why, 'error');
    process.exitCode = 1; return;
  }
  server.on('error', e => log('服务错误：' + e.message));
  const url = 'http://127.0.0.1:' + port;
  log('✦ 灵偶工坊已启动： ' + url + '（目录 ' + ROOT + '）');
  if (HAS_CONSOLE) console.log('  纯净播放器：     ' + url + '/player.html?clean=1&bg=transparent');
  if (port !== PORT) {
    notify('默认端口 ' + PORT + ' 被其他程序占用，本次改用 ' + port + '。\n\n' +
      '注意：浏览器的本机存档按地址区分，本次看不到之前在 ' + PORT + ' 下保存的工程；' +
      '关闭占用该端口的程序后重新打开即可恢复。', 'warn');
  }
  if (openWindow) await openBrowser(url);
}

function main() {
  // 非法端口会让 server.listen 同步抛 RangeError，打印一堆 Node 堆栈；提前给出中文提示
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    notify('RUIC_PORT 必须是 1–65535 的整数，收到：' + process.env.RUIC_PORT, 'error').then(() => process.exit(1));
    return;
  }
  const args = process.argv.slice(2);
  if (args.indexOf('--create-shortcut') >= 0) { createShortcut(); return; }
  if (args.indexOf('--help') >= 0 || args.indexOf('-h') >= 0) {
    notify([APP_NAME,
      '  双击运行：启动本地服务，并以独立窗口打开工作台；关闭全部窗口后自动退出',
      '  --create-shortcut：在桌面与开始菜单创建快捷方式',
      '  --server：只启动服务（不开窗口、不自动退出），适合 OBS 长期挂载',
      '  环境变量 RUIC_PORT：自定义端口（默认 8797）',
      '  运行日志：' + LOG_FILE].join('\n'));
    return;
  }
  process.on('uncaughtException', e => {
    notify('灵偶工坊遇到意外错误：' + (e && e.message ? e.message : e) + '\n\n详情见 ' + LOG_FILE, 'error')
      .then(() => process.exit(1));
  });
  serve({ serverOnly: args.indexOf('--server') >= 0 });
}
main();
