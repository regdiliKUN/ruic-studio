/* RuiC Studio · 纯 Node 回归沙箱
 * 用最小 DOM/Canvas/Image 模拟层，真实加载工作台脚本，使每轮迭代都能离线断言。
 * 不加载 app.js（它会启动 rAF 帧循环），其余模块按浏览器顺序加载。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

function fakeCtx(canvas) {
  const noop = () => { };
  const grad = { addColorStop: noop };
  const base = {
    canvas,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(0, Math.floor(w * h * 4))) }),
    measureText: () => ({ width: 10 }),
    setTransform: noop, scale: noop, save: noop, restore: noop,
    drawImage(...args) { (canvas._drawCalls || (canvas._drawCalls = [])).push(args); },
    clearRect: noop, fillRect: noop, strokeRect: noop,
    setLineDash: noop, closePath: noop
  };
  return new Proxy(base, {
    get(t, k) { return k in t ? t[k] : noop; },
    set(t, k, v) { t[k] = v; return true; },
    has() { return true; }
  });
}

function makeCanvas() {
  const c = {
    width: 300, height: 150, clientWidth: 300, clientHeight: 150,
    style: {}, dataset: {}, hidden: false, value: '', textContent: '', innerHTML: '',
    classList: { add() { }, remove() { }, toggle() { }, contains() { return false; } },
    getContext() { return c._ctx || (c._ctx = fakeCtx(c)); },
    toDataURL() { return PNG_1X1; },
    toBlob(cb) { cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })); },
    getBoundingClientRect() { return { left: 0, top: 0, width: c.width, height: c.height, right: c.width, bottom: c.height }; },
    addEventListener() { }, removeEventListener() { },
    setPointerCapture() { }, appendChild() { }, remove() { }, click() { }, focus() { },
    querySelector() { return null; }, querySelectorAll() { return []; }
  };
  return c;
}

function makeElement() {
  return {
    style: {}, dataset: {}, classList: { add() { }, remove() { }, toggle() { } },
    appendChild() { }, removeChild() { }, remove() { }, click() { }, focus() { },
    addEventListener() { }, removeEventListener() { }, setAttribute() { },
    querySelector() { return null; }, querySelectorAll() { return []; },
    innerHTML: '', textContent: '', value: '', href: '', download: '', checked: false
  };
}

export function createStudio(opts = {}) {
  const store = new Map();
  const byId = { c: makeCanvas(), bar: makeElement(), err: makeElement(), wrap: makeElement() };
  const document = {
    readyState: 'complete', title: '',
    createElement(tag) { return tag === 'canvas' ? makeCanvas() : makeElement(); },
    getElementById(id) { return byId[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() { }, removeEventListener() { },
    body: makeElement()
  };
  const stats = { images: 0 };
  class FakeImage {
    constructor() { stats.images++; this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; this._src = ''; }
    set src(v) {
      this._src = v;
      const bad = opts.brokenImages && opts.brokenImages.test(v);
      this.complete = true;
      this.naturalWidth = bad ? 0 : 2;
      this.naturalHeight = bad ? 0 : 2;
      if (!bad && this.onload) this.onload();
      else if (bad && this.onerror) this.onerror();
    }
    get src() { return this._src; }
  }
  class FakeAudio {
    constructor(src) { this.src = src; this.paused = true; this.currentTime = 0; this.preload = ''; stats.audios = (stats.audios || 0) + 1; }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const ctx = {
    console: { log() { }, warn() { }, error() { }, info() { } },
    document,
    Image: FakeImage, Audio: FakeAudio,
    Blob, URL, URLSearchParams, TextEncoder, TextDecoder,
    atob, btoa, setTimeout, clearTimeout, queueMicrotask,
    performance: { now: () => Date.now() },
    requestAnimationFrame() { return 0; }, cancelAnimationFrame() { },
    navigator: { mediaDevices: null, clipboard: null },
    location: { search: '', href: 'http://127.0.0.1/player.html' },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      clear: () => store.clear()
    },
    devicePixelRatio: 1,
    addEventListener() { }, removeEventListener() { },
    AudioContext: undefined, MediaRecorder: undefined,
    Math, JSON, Date, Promise, Map, Set, WeakMap, Array, Object, Number, String, Boolean, Error, TypeError,
    isFinite, isNaN, parseInt, parseFloat
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.__stats = stats;
  vm.createContext(ctx);

  const files = ['js/engine.js', 'js/core.js', 'js/engine-source.js', 'js/exporter.js', 'js/studio.js', 'js/motion.js'];
  for (const f of files) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
  }
  const LF = ctx.LF;
  LF.renderer = new LF.engine.Renderer();
  LF.runtime = { time: 0, motion: null, events: [], live: {} };
  LF.getValues = () => LF.engine.resolve(LF.project, LF.runtime);
  LF.setProject(LF.createDemoProject(), 'test');
  return ctx;
}
