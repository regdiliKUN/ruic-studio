/* RuiC Studio · EXE 版静态服务黑盒测试（sea-entry.js）
 * 运行：node tests/sea-server.test.mjs
 * 覆盖：与 server.mjs 等价的 200/404/405/HEAD/隐藏路径/穿越/MIME/nosniff。
 * 原因：EXE 版服务与 server.mjs 是两份独立实现，此前只测了后者；
 *      安全加固若不覆盖 EXE 版，用户双击 EXE 时走的是未测试路径。
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 45000 + Math.floor(Math.random() * 4000);

let passed = 0; const failed = [];
function ok(name, cond, extra) {
  if (cond) passed++; else failed.push(name + (extra ? ' — ' + extra : ''));
}
function req(method, urlPath) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject); r.end();
  });
}
async function waitUp(timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const r = await req('GET', '/'); if (r.status === 200) return true; } catch (e) { }
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}

async function main() {
  // 传一个不存在的"浏览器"路径无关紧要：openBrowser 用系统命令且忽略异常。
  const child = spawn(process.execPath, ['tools/sea-entry.js'], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { RUIC_PORT: String(PORT), RUIC_ROOT: ROOT, RUIC_NO_BROWSER: '1' }),
    stdio: 'ignore'
  });
  try {
    const up = await waitUp();
    ok('sea/boots', up, 'EXE 版服务未能在超时内启动');
    if (up) {
    let r = await req('GET', '/');
    ok('sea/root-200', r.status === 200, 'status=' + r.status);
    ok('sea/nosniff', r.headers['x-content-type-options'] === 'nosniff', JSON.stringify(r.headers));
    ok('sea/no-cache', /no-cache/.test(r.headers['cache-control'] || ''));
    r = await req('HEAD', '/index.html');
    ok('sea/head-no-body', r.status === 200 && r.body.length === 0);
    r = await req('POST', '/');
    ok('sea/405', r.status === 405 && /GET, HEAD/.test(r.headers['allow'] || ''));
    r = await req('GET', '/.env');
    ok('sea/hidden-403', r.status === 403, 'status=' + r.status);
    r = await req('GET', '/%2e%2e%2fserver.mjs');
    ok('sea/traversal-blocked', r.status === 403 || r.status === 404, 'status=' + r.status);
    r = await req('GET', '/%ZZ');
    ok('sea/bad-encoding-400', r.status === 400, 'status=' + r.status);
    r = await req('GET', '/js/engine.js');
    ok('sea/js-mime', /javascript/.test(r.headers['content-type'] || ''));
    r = await req('GET', '/does-not-exist.xyz');
    ok('sea/404', r.status === 404);
    // v2 启动器：单实例探测 / 窗口心跳 / 关闭信号 / 图标 MIME / 大文件流式发送
    r = await req('GET', '/__ruic/ping');
    ok('sea/ping-signature', r.status === 200 && JSON.parse(String(r.body)).app === 'ruic-studio', String(r.body));
    r = await req('GET', '/__ruic/heartbeat?id=t1');
    ok('sea/heartbeat-204', r.status === 204, 'status=' + r.status);
    r = await req('GET', '/__ruic/ping');
    ok('sea/heartbeat-counted', JSON.parse(String(r.body)).clients === 1, String(r.body));
    r = await req('POST', '/__ruic/bye?id=t1');
    ok('sea/bye-204', r.status === 204, 'status=' + r.status);
    r = await req('GET', '/__ruic/ping');
    ok('sea/bye-removes-client', JSON.parse(String(r.body)).clients === 0, String(r.body));
    r = await req('GET', '/RuiCStudio.ico');
    ok('sea/ico-mime', r.headers['content-type'] === 'image/x-icon', r.headers['content-type']);
    r = await req('GET', '/js/engine-source.js');
    ok('sea/stream-full-body', r.status === 200 && r.body.length === Number(r.headers['content-length']));
    }
  } finally {
    child.kill('SIGTERM');
  }
  const total = passed + failed.length;
  console.log('SEA SERVER TESTS ' + (failed.length ? 'FAIL ' : 'PASS ') + passed + '/' + total);
  failed.forEach(f => console.log('  ✗ ' + f));
  if (failed.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
