/* RuiC Studio · 离线回归沙箱
 * 用 Node vm 按浏览器 <script> 顺序真实加载脚本，模拟最小 DOM / Canvas / Image /
 * Audio / localStorage，使核心逻辑可在无浏览器环境下断言。
 *
 * 设计约束：
 * - 不加载 js/app.js（它在载入时自动 boot 并启动帧循环，需要完整 DOM）；
 *   由测试自行提供 LF.renderer / LF.getValues 等原本在 app.js 里定义的胶水。
 * - 每个 createEnv() 返回全新沙箱，测试之间互不污染。
 * - Image 的 onload/onerror 以微任务触发，便于 await ready()。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* 1×1 透明 PNG，作为 canvas.toDataURL 的返回值 */
const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

/** 记录型 2D 上下文：所有绘制方法存在且不抛错，drawImage / getImageData 可观测 */
export class FakeContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.calls = [];
    this.drawImageCalls = [];
    this._imageData = null; // 可由测试注入 { width, height, data }
    this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1;
    this.globalAlpha = 1; this.globalCompositeOperation = 'source-over';
    this.font = '12px sans-serif'; this.lineCap = 'round'; this.lineJoin = 'round';
    this.filter = 'none'; this.imageSmoothingEnabled = true;
  }
  _rec(m, a) { this.calls.push({ m, a }); }
  clearRect(...a) { this._rec('clearRect', a); }
  fillRect(...a) { this._rec('fillRect', a); }
  strokeRect(...a) { this._rec('strokeRect', a); }
  beginPath() { this._rec('beginPath', []); }
  closePath() { this._rec('closePath', []); }
  moveTo(...a) { this._rec('moveTo', a); }
  lineTo(...a) { this._rec('lineTo', a); }
  bezierCurveTo(...a) { this._rec('bezierCurveTo', a); }
  quadraticCurveTo(...a) { this._rec('quadraticCurveTo', a); }
  arc(...a) { this._rec('arc', a); }
  ellipse(...a) { this._rec('ellipse', a); }
  fill(...a) { this._rec('fill', a); }
  stroke(...a) { this._rec('stroke', a); }
  clip(...a) { this._rec('clip', a); }
  save() { this._rec('save', []); }
  restore() { this._rec('restore', []); }
  translate(...a) { this._rec('translate', a); }
  rotate(...a) { this._rec('rotate', a); }
  scale(...a) { this._rec('scale', a); }
  setTransform(...a) { this._rec('setTransform', a); }
  transform(...a) { this._rec('transform', a); }
  setLineDash(...a) { this._rec('setLineDash', a); }
  fillText(...a) { this._rec('fillText', a); }
  strokeText(...a) { this._rec('strokeText', a); }
  drawImage(...a) { this.drawImageCalls.push(a.slice()); this._rec('drawImage', a); }
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
  createPattern() { return {}; }
  measureText(s) { return { width: String(s || '').length * 6 }; }
  getImageData(x, y, w, h) {
    const X = Math.max(0, x | 0), Y = Math.max(0, y | 0);
    const W = Math.max(0, w | 0), H = Math.max(0, h | 0);
    const out = new Uint8ClampedArray(W * H * 4);
    if (this._imageData && this._imageData.data) {
      // 按请求的矩形裁切注入数据：旧实现忽略 x/y/w/h 直接返回整图，
      // 让"采样 1×1 像素"这类断言读到错误位置的数据而假通过。
      const src = this._imageData.data;
      const side = Math.round(Math.sqrt(src.length / 4)) || 1;
      const sw = this._imageData.width || side, sh = this._imageData.height || side;
      for (let row = 0; row < H; row++) for (let col = 0; col < W; col++) {
        const sx = X + col, sy = Y + row;
        if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
        const si = (sy * sw + sx) * 4, di = (row * W + col) * 4;
        for (let c = 0; c < 4; c++) out[di + c] = src[si + c];
      }
    }
    return { width: W, height: H, data: out };
  }
  putImageData() {}
}

/** 最小元素：支持 className / style / textContent / innerHTML / dataset / classList / onclick */
export class FakeElement {
  constructor(tag, id) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.id = id || '';
    this.children = [];
    this.style = {};
    this.dataset = {};
    this._text = ''; this._html = '';
    this.className = '';
    this.hidden = false; this.disabled = false; this.checked = false;
    this.value = ''; this.files = [];
    this.classList = {
      add: (...names) => names.forEach(n => this._classAdd(n)),
      remove: (...names) => names.forEach(n => this._classRemove(n)),
      toggle: (n, force) => {
        const has = this._classHas(n);
        const on = force === undefined ? !has : !!force;
        if (on) this._classAdd(n); else this._classRemove(n);
        return on;
      },
      contains: n => this._classHas(n)
    };
    this.width = 300; this.height = 150;
    this.clientWidth = 800; this.clientHeight = 120;
    this._ctx = null;
    this._listeners = Object.create(null);
  }
  _classNames() { return String(this.className || '').split(/\s+/).filter(Boolean); }
  _classHas(n) { return this._classNames().indexOf(n) >= 0; }
  _classAdd(n) { if (n && !this._classHas(n)) this.className = this._classNames().concat(n).join(' '); }
  _classRemove(n) { this.className = this._classNames().filter(x => x !== n).join(' '); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v == null ? '' : v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v == null ? '' : v); }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; }
  remove() {}
  setAttribute(k, v) { this[k] = v; }
  getAttribute(k) { return this[k]; }
  addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
  removeEventListener(type, fn) {
    const list = this._listeners[type] || [];
    const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1);
  }
  /** 触发已注册监听器，供测试模拟 pointer / wheel / drop 等交互 */
  dispatch(type, event) {
    (this._listeners[type] || []).forEach(fn => fn(event || {}));
    const inline = this['on' + type];
    if (typeof inline === 'function') inline(event || {});
  }
  listenerCount(type) { return (this._listeners[type] || []).length + (typeof this['on' + type] === 'function' ? 1 : 0); }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
  getContext(type) {
    // 真实浏览器：canvas 只支持 '2d'（webgl 等需不同实现），重复请求同类型返回同一对象。
    if (type && type !== '2d') return null;
    return (this._ctx || (this._ctx = new FakeContext(this)));
  }
  toDataURL() { return PNG1; }
  toBlob(cb) { cb(new FakeBlob([new Uint8Array([0x89, 0x50])], 'image/png')); }
  click() {}
  focus() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  closest() { return null; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  showModal() {}
  close() {}
}

/** 可控 Image：src 赋值后按 failSrcs 决定 onload / onerror（微任务触发） */
export class FakeImage {
  constructor() {
    this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0;
    this.onload = null; this.onerror = null; this._src = '';
    this._fail = false;
  }
  set src(v) {
    this._src = String(v);
    const env = FakeImage._env;
    const shouldFail = this._fail || (env && env.failImageSrc(this._src));
    Promise.resolve().then(() => {
      if (shouldFail) {
        this.complete = false; this.naturalWidth = 0;
        if (this.onerror) this.onerror(new Error('image load failed'));
      } else {
        this.complete = true; this.naturalWidth = 32; this.naturalHeight = 32;
        if (this.onload) this.onload();
      }
    });
  }
  get src() { return this._src; }
}
FakeImage._env = null;

/** Blob：Node 18+ 原生 Blob 可用，这里包装以补充 arrayBuffer/text（旧环境兼容） */
export class FakeBlob {
  constructor(parts, opts) {
    this._parts = parts || [];
    this.type = (opts && opts.type) || 'application/octet-stream';
    this.size = this._parts.reduce((n, p) => n + (p && p.byteLength ? p.byteLength : String(p == null ? '' : p).length), 0);
  }
  async arrayBuffer() {
    const chunks = this._parts.map(p => {
      if (ArrayBuffer.isView(p)) return new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
      if (p && p.buffer) return new Uint8Array(p.buffer);
      return new TextEncoder().encode(String(p == null ? '' : p));
    });
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const out = new Uint8Array(total); let pos = 0;
    chunks.forEach(c => { out.set(c, pos); pos += c.length; });
    return out.buffer;
  }
  async text() {
    const buf = await this.arrayBuffer();
    return new TextDecoder().decode(buf);
  }
}

export class FakeAudio {
  constructor(src) { this.src = src; this.paused = true; this.currentTime = 0; this.preload = ''; this._dataUrl = src; }
  pause() { this.paused = true; }
  play() { this.paused = false; return Promise.resolve(); }
}

/** 最小 localStorage（Map 实现），可注入以预置脏快照 */
export function makeStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    key(i) { return Array.from(map.keys())[i] || null; },
    get length() { return map.size; },
    _map: map
  };
}

/**
 * 创建一个隔离的浏览器模拟环境，并按浏览器顺序加载产品脚本。
 * opts:
 *   failImages: string[] | ((src)=>bool)  指定解码失败的素材
 *   storageSeed: object                    预置 localStorage
 *   imageData: {data:Uint8ClampedArray}     注入 getImageData 返回
 *   scripts: string[]                       覆盖默认加载脚本列表
 *   skipApp: boolean (默认 true)
 */
export function createEnv(opts = {}) {
  const ids = new Map();
  const elements = new Map();
  function el(tag, id) {
    const e = new FakeElement(tag, id);
    if (opts.imageData && String(tag).toLowerCase() === 'canvas') e.getContext('2d')._imageData = opts.imageData;
    if (id) { elements.set(id, e); ids.set('#' + id, e); }
    return e;
  }
  function elById(id) {
    if (!elements.has(id)) el('div', id);
    return elements.get(id);
  }
  const storage = makeStorage(opts.storageSeed);
  const rafQueue = [];
  const timeouts = [];

  const failList = opts.failImages || [];
  const failImageSrc = (src) => {
    if (typeof failList === 'function') return !!failList(src);
    return failList.some(f => String(src).indexOf(f) >= 0);
  };

  const document = {
    readyState: 'complete',
    title: '',
    body: el('body'),
    documentElement: el('html'),
    createElement(tag) {
      if (tag === 'canvas') {
        const c = el('canvas'); c.width = 300; c.height = 150;
        return c;
      }
      if (tag === 'img' || tag === 'image') return new FakeImage();
      return el(tag);
    },
    createTextNode(t) { const e = el('text'); e.textContent = t; return e; },
    getElementById: elById,
    querySelector(sel) {
      if (typeof sel !== 'string') return null;
      if (sel.charAt(0) === '#') return elById(sel.slice(1));
      return ids.get(sel) || el('div', '__q_' + sel);
    },
    querySelectorAll(sel) {
      const one = ids.get(sel);
      return one ? [one] : [];
    },
    addEventListener() {}, removeEventListener() {},
    documentElementStyle: {}
  };

  const sandbox = {
    console,
    document,
    localStorage: storage,
    TextEncoder, TextDecoder,
    atob, btoa,
    URL, URLSearchParams,
    performance: { now: () => Date.now() },
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
    clearTimeout: () => {},
    setInterval: () => 0, clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    location: new URL(opts.href || 'http://127.0.0.1:8797/'),
    navigator: { mediaDevices: null, clipboard: null, userAgent: 'node-harness' },
    Image: FakeImage,
    Audio: FakeAudio,
    Blob: FakeBlob,
    FileReader: class {
      readAsDataURL(file) { this.result = (file && file.dataUrl) || PNG1; this.onload && this.onload(); }
      readAsArrayBuffer(file) { this.result = (file && file.buffer) || new ArrayBuffer(1); this.onload && this.onload(); }
      readAsText(file) { this.result = (file && file.text) || ''; this.onload && this.onload(); }
    },
    AudioContext: undefined,
    webkitAudioContext: undefined,
    MediaRecorder: undefined,
    addEventListener() {}, removeEventListener() {},
    fetch: opts.fetch || (async () => ({ ok: false })),
    getComputedStyle: () => ({})
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  FakeImage._env = { failImageSrc };

  vm.createContext(sandbox);

  const scripts = opts.scripts || ['engine.js', 'core.js', 'engine-source.js', 'exporter.js', 'studio.js', 'motion.js'];
  const loaded = [];
  for (const rel of scripts) {
    const file = path.join(ROOT, 'js', rel);
    if (!fs.existsSync(file)) throw new Error('缺少脚本：' + rel);
    vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: 'js/' + rel });
    loaded.push(rel);
  }

  const LF = sandbox.LF;
  // app.js 里定义的胶水：由测试环境补齐，保持与真实运行时一致
  if (LF && LF.engine) {
    if (!LF.renderer) LF.renderer = new LF.engine.Renderer();
    if (!LF.getValues) LF.getValues = () => LF.engine.resolve(LF.project, {});
  }

  return {
    sandbox, window: sandbox, LF, document, storage, rafQueue, timeouts, loaded,
    el: elById,
    makeImageData(data, w, h) { return { data, width: w, height: h }; },
    /** 同步触发所有已排队的微任务不可行，测试用 await Promise.resolve() 即可 */
    failImageSrc
  };
}

/** 断言工具：与测试框架无关的最小实现 */
export function assert(cond, msg) {
  if (!cond) throw new Error(msg || '断言失败');
}
export function approx(a, b, eps, msg) {
  if (!(Math.abs(a - b) <= (eps == null ? 1e-6 : eps))) {
    throw new Error((msg || '数值不相等') + '：' + a + ' vs ' + b);
  }
}
