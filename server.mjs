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
  '.txt':'text/plain; charset=utf-8','.md':'text/markdown; charset=utf-8','.yxavatar':'application/zip','.mavatar':'application/zip'
};

build(); // 启动时同步重建内嵌引擎源码，保证导出包与编辑器一致

const TEXT = {'Content-Type':'text/plain; charset=utf-8','X-Content-Type-Options':'nosniff'};
const server = http.createServer(async (req, res) => {
  try {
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
    const st = await fs.stat(full).catch(() => null);
    if (!st || !st.isFile()) {
      res.writeHead(404, TEXT); return res.end('404 找不到文件（目录不提供列表）');
    }
    const body = await fs.readFile(full);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control':'no-cache','Content-Length':body.length,'X-Content-Type-Options':'nosniff'
    });
    if (req.method === 'HEAD') return res.end(); // HEAD 返回同样的头，不写 body
    res.end(body);
  } catch (e) {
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
