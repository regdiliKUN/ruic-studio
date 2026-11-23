/* R6 缺陷复现探针：文档准确性 + 可访问性。运行：node tests/r6-red-probe.mjs */
import fs from 'node:fs';
const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const findings = [];
function probe(name, fn) {
  try { fn(); findings.push({ name, ok: true }); }
  catch (e) { findings.push({ name, ok: false, why: e.message }); }
}
function bad(cond, msg) { if (!cond) throw new Error(msg); }
const wc = p => read(p).split('\n').length - (read(p).endsWith('\n') ? 1 : 0);

// D1：TECHNICAL_REVIEW 声称的实测行数
probe('D1/doc-line-counts', () => {
  const doc = read('docs/TECHNICAL_REVIEW.md');
  const line = doc.split('\n').find(l => l.includes('文件规模'));
  bad(line && /历史值|轮 32/.test(line), 'TECHNICAL_REVIEW 的行数声称应标注为历史值');
  bad(/1,124|1124/.test(doc), '应在附近给出当前实测行数');
});
// D2：README verify 项数
probe('D2/readme-verify-count', () => {
  const doc = read('README.md');
  const verify = read('tools/verify.mjs');
  const steps = (verify.match(/\{ name: '/g) || []).length;
  const line = doc.split('\n').find(l => l.includes('一键全量验收（推荐'));
  bad(line && new RegExp('(?:共|全部)\\s*' + steps + '\\s*项').test(line),
    'README 一键验收说明应反映 verify.mjs 的实际步骤数（' + steps + '）');
});
// D3：README 目录树含新文件
probe('D3/readme-dir-tree', () => {
  const doc = read('README.md');
  bad(/ITERATIONS-R5\.md/.test(doc) && /r5-red-probe\.mjs/.test(doc), 'README 目录树缺 R5 文档或探针');
});
// A1：h1 存在
probe('A1/h1-present', () => {
  bad(/<h1[\s>]/.test(read('index.html')), 'index.html 缺 h1 主标题');
});
// A2：窄屏不隐藏保存/导入
probe('A2/mobile-actions-visible', () => {
  const css = read('css/studio.css');
  const mobile = css.slice(css.indexOf('@media(max-width:680px)'));
  bad(!/\.top-actions \.quiet\{display:none\}/.test(mobile), '窄屏隐藏了保存/导入按钮');
});
// A3：对比度达标
probe('A3/contrast-aa', () => {
  const css = read('css/studio.css');
  const m = css.match(/--txt3:\s*(#[0-9a-fA-F]{6})/);
  bad(m && m[1].toLowerCase() !== '#6d7b98', 'txt3 颜色未提亮，对比度仍低于 4.5:1');
});
// A4：reduced-motion
probe('A4/reduced-motion', () => {
  bad(/prefers-reduced-motion/.test(read('css/studio.css')), 'CSS 缺 prefers-reduced-motion 支持');
});
// A5：dialog aria-labelledby
probe('A5/dialog-labelledby', () => {
  bad(/aria-labelledby/.test(read('index.html')), '帮助对话框未关联标题');
});

const failed = findings.filter(f => !f.ok);
console.log('R6 PROBE: ' + (findings.length - failed.length) + '/' + findings.length + ' passed (修复前 0/' + findings.length + ')');
failed.forEach(f => console.log('  ✗ ' + f.name + ' — ' + f.why));

if (failed.length) process.exitCode = 1;
