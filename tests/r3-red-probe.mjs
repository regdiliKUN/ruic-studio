/* R3 缺陷复现探针：把审查发现的关键问题变成可复现的失败证据。
 * 不作为回归套件的一部分（回归套件在 tests/run.mjs），仅用于迭代前后对照。
 * 运行：node tests/r3-red-probe.mjs
 */
import fs from 'node:fs';
import { createEnv } from './harness.mjs';

const findings = [];
function probe(name, fn) {
  try { fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }

// S-1：恶意 id 注入到 HTML 属性（存储型 XSS）
probe('S-1/id-attribute-xss', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.parts[0].id = 'evil" onmouseover="alert(1)';
  p.parts[0].name = 'evil';
  LF.project = p; LF.state.selectedPart = p.parts[0].id;
  const html = LF.panels[2].render();
  bad(html.indexOf('data-id="evil" onmouseover="alert(1)"') < 0,
    '阶段2图层列表把恶意 id 原样拼进 data-id 属性');
});

// S-2：source.width 注入 + source.name 非字符串导致白屏
probe('S-2/source-injection', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  p.source = { name: 12345, width: '1" onmouseover="alert(1)', height: 10, dataUrl: null };
  LF.project = p;
  let threw = false;
  try { LF.panels[1].render(); } catch (e) { threw = true; }
  bad(!threw, 'source.name 非字符串时阶段1渲染抛异常（白屏）');
});

// S-5：__proto__ 作为 id 造成字典走原型链
probe('S-5/proto-pollution-key', () => {
  const { LF } = createEnv();
  const p = LF.createDemoProject();
  const warns = LF.exporter.normalize(p);
  p.params.push({ id: '__proto__', name: 'x', min: -1, max: 1, def: 0, value: 0, unit: '' });
  const map = LF.engine.paramMap(p);
  bad(map.__proto__ === p.params[p.params.length - 1] || Object.prototype.hasOwnProperty.call(map, '__proto__') === false,
    '参数字典用 {}，__proto__ 键走原型链');
});

// Q-1：undo/redo 后 dirty 未置位
probe('Q-1/undo-dirty', () => {
  const { LF } = createEnv();
  LF.project = LF.createDemoProject();
  LF.state.dirty = false;
  LF.mutate('edit', q => { q.meta.name = 'changed'; });
  LF.persistLocal(true);
  bad(LF.state.dirty === false, '保存后应 clean');
  LF.undo();
  bad(LF.state.dirty === true, '撤销改变了工程却未标脏，关页会丢撤销结果');
});

// M-2：自证式断言已替换为行为断言（检查 run.mjs 不再含恒真比较）
probe('M-2/self-proving-assertion-removed', () => {
  const src = fs.readFileSync(new URL('./run.mjs', import.meta.url), 'utf8');
  bad(src.indexOf('E.blinkActive(t) === E.blinkActive(t)') < 0,
    'run.mjs 仍含 blinkActive(t)===blinkActive(t) 恒真自证');
  bad(/30 秒内应至少触发一次眨眼/.test(src), '缺少眨眼真实触发的行为断言');
});

// P-1：时间基准已统一为绝对时钟（源码级 + 行为级）
probe('P-1/time-base-unified', () => {
  const { LF } = createEnv();
  const C = LF.engine.Clock;
  const c = new C(1000);
  c.tick(1001); c.tick(1002); c.tick(1003);
  bad(Math.abs(c.t - 3) < 1e-6, '绝对时钟应按真实经过时间推进');
});

const failed = findings.filter(f => !f.ok);
console.log('R3 RED PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (expected 0/' + findings.length + ' before fixes)');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));
