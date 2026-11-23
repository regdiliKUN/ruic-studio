/* RuiC Studio · 静态服务黑盒测试
 * 运行：node tests/server.test.mjs （自启服务，用随机高位端口，结束自动关闭）
 * 覆盖：200/404/405/HEAD、隐藏路径、路径穿越、MIME、nosniff、engine-source 同步。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 41000 + Math.floor(Math.random() * 8000);

let passed = 0; const failed = [];
function ok(name, cond, extra) {
  if (cond) passed++;
  else failed.push(name + (extra ? ' — ' + extra : ''));
}
function req(method, urlPath) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    r.end();
  });
}
async function waitUp(timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const r = await req('GET', '/'); if (r.status === 200) return true; } catch (e) { /* 未就绪 */ }
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}

async function main() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT, env: Object.assign({}, process.env, { RUIC_PORT: String(PORT) }), stdio: 'ignore'
  });
  try {
    const up = await waitUp();
    ok('server/boots', up, '服务未能在超时内启动');
    if (!up) return;

    let r = await req('GET', '/');
    ok('http/root-200', r.status === 200, 'status=' + r.status);
    ok('http/root-is-html', /<html[\s>]/i.test(r.body.toString()), '首页非 HTML');
    ok('http/nosniff', r.headers['x-content-type-options'] === 'nosniff', JSON.stringify(r.headers));
    ok('http/no-cache', /no-cache/.test(r.headers['cache-control'] || ''), JSON.stringify(r.headers));

    r = await req('GET', '/js/engine.js');
    ok('http/js-mime', /javascript/.test(r.headers['content-type'] || ''), r.headers['content-type']);
    ok('http/js-served', r.body.length > 1000, '字节=' + r.body.length);

    r = await req('HEAD', '/index.html');
    ok('http/head-200', r.status === 200, 'status=' + r.status);
    ok('http/head-no-body', r.body.length === 0, 'body=' + r.body.length);
    const g = await req('GET', '/index.html');
    ok('http/head-same-length', r.headers['content-length'] === g.headers['content-length'], 'HEAD/GET 长度不一致');

    r = await req('GET', '/does-not-exist.xyz');
    ok('http/404', r.status === 404, 'status=' + r.status);

    r = await req('POST', '/');
    ok('http/405', r.status === 405 && /GET, HEAD/.test(r.headers['allow'] || ''), 'status=' + r.status);

    r = await req('GET', '/.env');
    ok('http/hidden-file-403', r.status === 403, 'status=' + r.status);
    r = await req('GET', '/%2e%2e%2fserver.mjs');
    ok('http/traversal-encoded-blocked', r.status === 403 || r.status === 404, 'status=' + r.status);
    r = await req('GET', '/%ZZ');
    ok('http/bad-encoding-400', r.status === 400, 'status=' + r.status);

    r = await req('GET', '/css/studio.css');
    ok('http/css-mime', /text\/css/.test(r.headers['content-type'] || ''), r.headers['content-type']);
    r = await req('GET', '/README.md');
    ok('http/md-mime', /markdown|text\/plain/.test(r.headers['content-type'] || ''), r.headers['content-type']);

    // engine-source 应能被服务读取且与 engine.js 同步
    r = await req('GET', '/js/engine-source.js');
    const src = fs.readFileSync(path.join(ROOT, 'js/engine.js'), 'utf8');
    const m = r.body.toString().match(/window\.LF_ENGINE_SOURCE = ([\s\S]*);\s*$/);
    ok('http/engine-source-served', !!m && JSON.parse(m[1]) === src, '服务返回的引擎与源文件不同步');
  } finally {
    child.kill('SIGTERM');
  }
  const total = passed + failed.length;
  console.log('SERVER TESTS ' + (failed.length ? 'FAIL ' : 'PASS ') + passed + '/' + total);
  failed.forEach(f => console.log('  ✗ ' + f));
  if (failed.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
