/* RuiC Studio · 本地服务黑盒检查
 * 在随机端口拉起真实 server.mjs，逐项断言 HTTP 行为，结束后关闭子进程。
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function checkServer() {
  const passed = [], failed = [];
  const ok = (name, cond, extra) => cond ? passed.push(name) : failed.push(name + (extra ? ' → ' + extra : ''));
  const PORT = 8800 + Math.floor(Math.random() * 300);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { RUIC_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('服务启动超时：' + output)); }, 8000);
    const onData = d => { output += d.toString(); if (output.includes('已启动')) { cleanup(); resolve(); } };
    function cleanup() { clearTimeout(timer); child.stdout.removeListener('data', onData); }
    child.stdout.on('data', onData);
    child.stderr.on('data', d => { output += d.toString(); });
    child.on('exit', code => { cleanup(); reject(new Error('服务提前退出 code=' + code + ' ' + output)); });
  });

  function request(method, p) {
    return new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, timeout: 3000 }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', c => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      r.on('error', reject);
      r.on('timeout', () => r.destroy(new Error('请求超时')));
      r.end();
    });
  }

  try {
    await ready;
    const index = await request('GET', '/');
    ok('GET / 返回首页', index.status === 200 && index.body.includes('灵偶工坊'), 'status=' + index.status);
    const script = await request('GET', '/js/engine.js');
    ok('GET 脚本带 JS MIME', script.status === 200 && script.body.includes('E.Renderer') &&
      /javascript/.test(script.headers['content-type'] || ''), 'status=' + script.status);
    const head = await request('HEAD', '/');
    ok('HEAD 返回相同头且无 body', head.status === 200 && head.body === '' &&
      head.headers['content-length'] === index.headers['content-length'], 'status=' + head.status);
    ok('POST 被拒绝', (await request('POST', '/')).status === 405);
    ok('隐藏路径被拒绝', (await request('GET', '/.env')).status === 403);
    ok('编码穿越被拒绝', (await request('GET', '/..%2f..%2fWindows%2fwin.ini')).status === 403);
    ok('目录不列内容', (await request('GET', '/docs/')).status === 404);
    ok('缺失资源 404', (await request('GET', '/missing.js')).status === 404);
    ok('非法 URI 编码 4xx', (await request('GET', '/%ZZ')).status >= 400);
  } catch (e) {
    failed.push('服务检查异常：' + e.message);
  } finally {
    child.kill('SIGTERM');
  }
  return { passed, failed };
}

/* 直接运行时输出可机读结论，供 tools/verify.mjs 调用；被 import 时不触发。 */
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { passed, failed } = await checkServer();
  console.log('SERVER TESTS PASS ' + passed.length + '/' + (passed.length + failed.length));
  failed.forEach(f => console.log('  - ' + f));
  if (failed.length) process.exitCode = 1;
}
