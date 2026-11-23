/* RuiC Studio · 真机浏览器自检（零依赖 CDP）
 * 运行：node tools/browser-selftest.mjs [chrome路径]
 * 前置：本机 Chrome/Edge + 已启动的 server.mjs（或脚本自动拉起）。
 * 用 Chrome 无头模式 + 远程调试协议真实加载页面，等待 ?selftest=1 写入标题，
 * 校验 SELFTEST PASS n/n 与纯净播放器 PLAYER OK，弥补 Node vm 沙箱无法覆盖的
 * 真实 Canvas / iframe / srcdoc / Image 解码路径。不引入 Playwright 等依赖。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from '../build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.RUIC_PORT || 8797);
const CDP_PORT = 9333 + Math.floor(Math.random() * 500);
const CHROME = process.argv[2] || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
].find(p => fs.existsSync(p));

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  if (!CHROME || !fs.existsSync(CHROME)) {
    console.error('未找到 Chrome/Edge；请传入浏览器可执行文件路径。');
    process.exit(1);
  }
  return CHROME;
}

/** 极简 WebSocket 客户端：用 Node 内置能力实现 CDP 所需的收发帧 */
function connectWS(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const net = u.protocol === 'wss:' ? requireSsl() : require('node:net');
    const opts = { host: u.hostname, port: Number(u.port) };
    const sock = net.connect(opts, () => {
      const key = Buffer.from(Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).toString('base64').slice(0, 24);
      sock.write(
        'GET ' + u.pathname + u.search + ' HTTP/1.1\r\n' +
        'Host: ' + u.host + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n'
      );
    });
    let buf = Buffer.alloc(0), handshaken = false;
    const listeners = [];
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (!handshaken) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx < 0) return;
        const head = buf.slice(0, idx).toString();
        if (!/^HTTP\/1\.1 101/.test(head)) { reject(new Error('WS 握手失败：' + head.slice(0, 80))); return; }
        buf = buf.slice(idx + 4); handshaken = true; resolve(api);
      }
      // 解析 WebSocket 帧
      while (buf.length >= 2) {
        const len0 = buf[1] & 0x7f;
        let len = len0, off = 2;
        if (len0 === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
        else if (len0 === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) break;
        // 必须先用「当前帧」的首字节判断 opcode——buf 一旦切片就会指向下一帧。
        // 旧实现切完片再读 buf[0]，关闭帧(0x8)被误当 JSON 解析，偶发 CDP 握手后异常。
        const opcode = buf[0] & 0x0f;
        const payload = buf.slice(off, off + len).toString();
        buf = buf.slice(off + len);
        if (opcode === 0x8) { sock.end(); return; } // 收到关闭帧主动断开
        if (opcode !== 0x1) continue; // 只处理文本帧，忽略 ping/pong/binary
        try {
          const msg = JSON.parse(payload);
          for (const fn of listeners.slice()) fn(msg);
        } catch (e) { /* 非 JSON 帧忽略 */ }
      }
    });
    sock.on('error', reject);
    let seq = 0;
    const pending = new Map();
    listeners.push(msg => {
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    });
    function send(method, params) {
      return new Promise((res, rej) => {
        const id = ++seq;
        const data = Buffer.from(JSON.stringify({ id, method, params: params || {} }));
        pending.set(id, res);
        const mask = Buffer.from([Math.random() * 255 | 0, Math.random() * 255 | 0, Math.random() * 255 | 0, Math.random() * 255 | 0]);
        let header;
        if (data.length < 126) { header = Buffer.alloc(6); header[0] = 0x81; header[1] = 0x80 | data.length; mask.copy(header, 2); }
        else { header = Buffer.alloc(8); header[0] = 0x81; header[1] = 0x80 | 126; header.writeUInt16BE(data.length, 2); mask.copy(header, 4); }
        const masked = Buffer.alloc(data.length);
        for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i % 4];
        sock.write(Buffer.concat([header, masked]));
      });
    }
    const api = { send, close: () => sock.end() };
    // 每个请求带超时：浏览器崩溃 / CDP 卡死时拒绝 Promise，让自检失败而非永久挂起。
    const SEND_TIMEOUT = 15000;
    const origSend = api.send;
    api.send = function (method, params) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('CDP 调用超时：' + method)), SEND_TIMEOUT);
        origSend(method, params).then(v => { clearTimeout(timer); resolve(v); },
          e => { clearTimeout(timer); reject(e); });
      });
    };
  });
}
function requireSsl() { return require('node:tls'); }

/** 用 System.import 加载 ESM 下的 node:net / node:tls（connectWS 内 require 兼容） */
import net from 'node:net';
import tls from 'node:tls';
globalThis.require = name => name === 'node:net' || name === 'net' ? net : name === 'node:tls' || name === 'tls' ? tls : (() => { throw new Error('require ' + name); })();

async function getTargetList() {
  const r = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/version');
  const info = await r.json();
  return info.webSocketDebuggerUrl;
}

async function newTab(url) {
  const r = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/new?' + encodeURIComponent(url), { method: 'PUT' });
  return await r.json();
}

async function waitTitle(ws, pattern, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const r = await ws.send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    const title = r.result && r.result.result && r.result.result.value;
    if (title && pattern.test(title)) return title;
    await sleep(150);
  }
  return null;
}

async function main() {
  // 无论是否已有服务在跑，先重建内嵌引擎：已有服务启动时不会重建，
  // 否则改了 engine.js 后自检仍在跑旧的 engine-source.js（假绿）。
  build();
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ruic-cdp-'));
  let server = null, browser = null;
  // 若服务未启动则自动拉起
  try { const r = await fetch('http://127.0.0.1:' + PORT + '/'); if (!r.ok) throw 0; }
  catch (e) {
    server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, RUIC_PORT: String(PORT) }, stdio: 'ignore' });
    await sleep(900);
  }
  browser = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--remote-allow-origins=*', '--remote-debugging-port=' + CDP_PORT,
    '--user-data-dir=' + profile, 'about:blank'
  ], { stdio: 'ignore' });

  let passed = 0, total = 0;
  const fail = [];
  function check(name, cond, extra) { total++; if (cond) passed++; else fail.push(name + (extra ? ' — ' + extra : '')); }
  try {
    // 等 CDP 就绪
    let up = false;
    for (let i = 0; i < 60; i++) {
      try { await getTargetList(); up = true; break; } catch (e) { await sleep(150); }
    }
    check('cdp/ready', up);
    if (!up) throw new Error('CDP 未就绪');

    // 1) 浏览器自检
    const tab = await newTab('http://127.0.0.1:' + PORT + '/?selftest=1');
    const ws = await connectWS(tab.webSocketDebuggerUrl);
    const title = await waitTitle(ws, /^SELFTEST (PASS|FAIL)/, 15000);
    check('selftest/completed', !!title, '标题未写入自检结果');
    check('selftest/all-pass', !!(title && /^SELFTEST PASS \d+\/\d+$/.test(title)), title || '(none)');
    if (title) console.log('  浏览器自检标题：' + title);
    ws.close();

    // 2) 纯净播放器 debug
    const tab2 = await newTab('http://127.0.0.1:' + PORT + '/player.html?debug=1');
    const ws2 = await connectWS(tab2.webSocketDebuggerUrl);
    const ptitle = await waitTitle(ws2, /^PLAYER (OK|EMPTY)/, 12000);
    check('player/renders', !!(ptitle && /^PLAYER OK pixels=\d+$/.test(ptitle)), ptitle || '(none)');
    if (ptitle) console.log('  纯净播放器标题：' + ptitle);
    ws2.close();
  } catch (e) {
    fail.push('EXCEPTION: ' + e.message);
  } finally {
    if (browser) browser.kill('SIGKILL');
    if (server) server.kill('SIGTERM');
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { }
  }
  console.log('BROWSER SELFTEST ' + (fail.length ? 'FAIL ' : 'PASS ') + passed + '/' + total);
  fail.forEach(f => console.log('  ✗ ' + f));
  if (fail.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
