/* R5 工具层缺陷复现探针。运行：node tests/r5-red-probe.mjs */
import fs from 'node:fs';
const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const findings = [];
function probe(name, fn) {
  try { fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

// T1：WS 关闭帧判读应在切片前取 opcode
probe('T1/ws-close-frame-opcode', () => {
  const src = read('tools/browser-selftest.mjs');
  const payloadIdx = src.indexOf('const payload = buf.slice(off, off + len)');
  const sliceIdx = src.indexOf('buf = buf.slice(off + len);', payloadIdx);
  const opIdx = src.indexOf('(buf[0] & 0x0f) === 0x8', payloadIdx);
  bad(opIdx < sliceIdx, 'WS opcode 检查应在 buf 切片之前（当前读到的是下一帧首字节）');
});

// T2：CDP send 应有超时机制
probe('T2/cdp-send-timeout', () => {
  const src = read('tools/browser-selftest.mjs');
  const connectBody = src.slice(src.indexOf('function connectWS'), src.indexOf('function requireSsl'));
  bad(/setTimeout|CDP 调用超时/.test(connectBody), 'CDP send 应有超时，避免浏览器卡死时永久挂起');
});

// T3：快捷方式创建应检查 PowerShell 结果
probe('T3/shortcut-result-check', () => {
  const src = read('tools/sea-entry.js');
  const fn = src.slice(src.indexOf('function createShortcut'), src.indexOf('function openBrowser'));
  // 必须监听 spawn 的 close/error 并按退出码报告，不能无条件打印成功
  bad(/on\('close'/.test(fn) && /code === 0/.test(fn) && /on\('error'/.test(fn),
    '快捷方式创建未检查 PowerShell 结果却无条件报成功');
});

// T4：SEA 临时目录应在 main 内创建（可清理）
probe('T4/sea-tmp-in-main', () => {
  const src = read('tools/build-exe.mjs');
  const topMk = /^const TMP = fs\.mkdtempSync/m.test(src);
  bad(!topMk, 'SEA 临时目录不应在模块顶层创建');
});

const failed = findings.filter(f => !f.ok);
console.log('R5 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前预期 0/4)');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));

if (failed.length) process.exitCode = 1;
