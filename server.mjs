/* RuiC Studio · 零依赖本地静态服务（仅绑定 127.0.0.1） */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from './build.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.RUIC_PORT || 8797);
const MIME = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg',
  '.webp':'image/webp','.svg':'image/svg+xml','.wav':'audio/wav','.mp3':'audio/mpeg','.webm':'video/webm',
  '.txt':'text/plain; charset=utf-8','.md':'text/markdown; charset=utf-8','.yxavatar':'application/zip','.mavatar':'application/zip',
  '.m4a':'audio/mp4','.ogg':'audio/ogg','.flac':'audio/flac','.mp4':'video/mp4',
  '.zip':'application/zip','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'
};

build(); // 启动时同步重建内嵌引擎源码，保证导出包与编辑器一致

const TEXT = {'Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff'};
const server = http.createServer(async (req, res) => {
  try {
    // 与 EXE 启动器同名的内部接口：开发模式下无生命周期管理，仅应答，避免页面心跳刷 404
    if (req.url.startsWith('/__ruic/')) {
      if (req.url.startsWith('/__ruic/ping')) { res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'}); return res.end('{"app":"ruic-studio","dev":true}'); }
      res.writeHead(204); return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, Object.assign({Allow:'GET, HEAD'}, TEXT));
      return res.end('只支持 GET / HEAD 请求');
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel;
    try { rel = decodeURIComponent(url.pathname); }
    catch (e) {
      res.writeHead(400, TEXT);
      return res.end('请求路径的 URL 编码无效');
    }
    if (rel === '/') rel = '/index.html';
    // 拒绝隐藏文件 / 目录（.env、.git 等）以及任何 .. 段
    if (rel.split('/').some(seg => seg.startsWith('.'))) {
      res.writeHead(403, TEXT); return res.end('禁止访问隐藏路径或上级目录');
    }
    const full = path.resolve(ROOT, '.' + rel);
    if (!full.startsWith(ROOT + path.sep) && full !== ROOT) {
      res.writeHead(403, TEXT); return res.end('禁止访问应用目录之外的文件');
    }
    // path.resolve 只是词法检查：目录内的 junction / symlink 会让 stat/readFile
    // 跟随到应用目录之外。用 realpath 再校验一次真实路径，杜绝这类绕过。
    let real;
    try { real = await fs.realpath(full); }
    catch (e) { res.writeHead(404, TEXT); return res.end('404 找不到文件'); }
    const realRoot = await fs.realpath(ROOT);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      res.writeHead(403, TEXT); return res.end('禁止访问应用目录之外的文件');
    }
    const st = await fs.stat(real).catch(() => null);
    if (!st || !st.isFile()) {
      res.writeHead(404, TEXT); return res.end('404 找不到文件（目录不提供列表）');
    }
    const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
    const headers = {
      'Content-Type': type,
      'Cache-Control': 'no-cache', 'Content-Length': st.size, 'X-Content-Type-Options': 'nosniff'
    };
    // HEAD 只需头部：读入整个文件再丢弃会浪费内存和 I/O（大音频 / WebM 尤甚）
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    res.end(await fs.readFile(real));
  } catch (e) {
    // 若头部已写出（例如流式中途出错），再 writeHead 会抛 ERR_HTTP_HEADERS_SENT，
    // 在 async handler 里变成未捕获异常。此时直接断开连接即可。
    if (res.headersSent || res.writableEnded) { res.destroy(); return; }
    res.writeHead(400, TEXT);
    res.end('请求处理失败：' + (e && e.message ? e.message : '未知错误'));
  }
});
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已占用，可设置 RUIC_PORT 更换端口` : e.message);
  process.exitCode = 1;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('✦ 灵偶工坊已启动： http://127.0.0.1:' + PORT);
  console.log('  纯净播放器：     http://127.0.0.1:' + PORT + '/player.html?clean=1&bg=transparent');
});
