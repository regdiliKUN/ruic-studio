/* RuiC Studio · 导出 / 打包 / 回导 */
(function () {
  'use strict';
  var LF = window.LF, U = LF.utils, E = LF.engine;
  var X = (LF.exporter = {});

  function values() { return LF.getValues ? LF.getValues() : E.resolve(LF.project, {}); }
  function stamp() {
    var d = new Date(), p = function (x) { return String(x).padStart(2, '0'); };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function safeName() {
    // 文件名进入 Content-Disposition / 下载属性：过滤路径分隔、通配符和控制字符（含 CRLF）
    return (LF.project.meta.name || 'avatar').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').slice(0, 36);
  }
  function pngBytes(canvas) { return U.dataUrlBytes(canvas.toDataURL('image/png')); }
  /** 导出前统一等待解码；缺层时明确提示，不再静默产出空白快照 */
  async function ensureImages() {
    var res = await LF.renderer.cache.ready(LF.project);
    if (!res.ok) LF.toast('有 ' + res.failed.length + ' 张图层素材无法解码，导出画面可能缺层', 'warn');
    return res;
  }
  async function snapshot() {
    await ensureImages();
    var fill = E.backgroundColor(LF.project.settings.background);
    return E.snapshot(LF.renderer, LF.project, values(), { background: fill });
  }
  function nonEmpty(list) { return list.filter(Boolean).join(''); }
  function audioMime(name) {
    var ext = String(name || '').split('.').pop().toLowerCase();
    return ({ mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
      webm: 'audio/webm', flac: 'audio/flac' })[ext] || 'application/octet-stream';
  }
  function audioExt(dataUrl) {
    var m = /^data:audio\/([\w.+-]+)/i.exec(String(dataUrl || ''));
    if (!m) return 'bin';
    return ({ mpeg: 'mp3', mp4: 'm4a', 'x-wav': 'wav', wav: 'wav', 'x-m4a': 'm4a' })[m[1].toLowerCase()] || m[1].toLowerCase();
  }
  /** 播放器只需要参数 / 图层 / 波形包络，不需要原始音频二进制 */
  X.playerProject = function (p) {
    var q = U.deep(p || LF.project);
    if (q.audio) { q.audio.dataUrl = null; q.audio.packedName = null; }
    return q;
  };

  /* ------------------------------------------------------------ 透明 PNG */
  X.exportPng = async function () {
    await ensureImages();
    var c = E.snapshot(LF.renderer, LF.project, values(), {});
    c.toBlob(function (b) {
      if (!b) return LF.toast('PNG 生成失败', 'err');
      U.download(b, safeName() + '-' + stamp() + '.png');
      LF.toast('透明 PNG 已导出', 'ok');
    }, 'image/png');
  };

  /* ------------------------------------------------------------ 工程 JSON */
  X.exportJson = function () {
    var p = U.deep(LF.project);
    p.meta.updated = Date.now();
    U.download(U.blob(JSON.stringify(p, null, 2), 'application/json'), safeName() + '-' + stamp() + '.json');
    LF.toast('工程 JSON 已导出，可随时回导继续编辑', 'ok');
  };

  /* ------------------------------------------------------------ 独立播放器模板 */
  var PLAYER_TPL = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>__TITLE__ · 灵偶工坊播放器</title>',
    '<style>',
    'html,body{margin:0;height:100%;overflow:hidden;background:transparent;color:#dfe6f5;font:13px/1.6 system-ui,"Microsoft YaHei",sans-serif}',
    '#wrap{position:relative;width:100%;height:100%;display:grid;place-items:center}',
    'canvas{max-width:100%;max-height:100%;width:auto;height:auto;display:block}',
    '#bar{position:absolute;left:12px;bottom:10px;font-size:11px;opacity:.6;background:rgba(10,14,22,.6);padding:4px 10px;border-radius:8px;pointer-events:none}',
    'body.chk{background-image:linear-gradient(45deg,#22283a 25%,transparent 25%),linear-gradient(-45deg,#22283a 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#22283a 75%),linear-gradient(-45deg,transparent 75%,#22283a 75%);background-size:22px 22px;background-position:0 0,0 11px,11px -11px,-11px 0}',
    '</style></head><body><div id="wrap"><canvas id="c"></canvas><div id="bar">__TITLE__ · 灵偶工坊独立播放器 · 按 M 开/关麦克风</div></div>',
    '<script>__ENGINE__<\/script>',
    '<script>',
    '(function(){',
    'var P=__PROJECT__,q=new URLSearchParams(location.search),clean=q.has("clean")||q.get("chrome")==="0",debugDone=false;',
    'if(!P||!P.parts||!P.canvas||!isFinite(P.canvas.w)||!isFinite(P.canvas.h)){document.body.innerHTML="<div style=\\"padding:24px\\">形象数据不完整，请重新导出播放器</div>";return}',
    'if(clean){var b=document.getElementById("bar");if(b)b.style.display="none"}',
    'var bg=LF.engine.safeBackgroundCss(q.get("bg"));var resolved=LF.engine.backgroundColor(bg)||bg;if(bg==="checker")document.body.classList.add("chk");else if(resolved&&resolved!=="transparent")document.body.style.background=resolved;',
    'var c=document.getElementById("c"),ctx=c.getContext("2d");c.width=P.canvas.w;c.height=P.canvas.h;',
    'var R=new LF.engine.Renderer();R.prepare(P);',
    'var clock=new LF.engine.Clock(performance.now()/1000);',
    'var paused=false,mic=null,micPending=false,micLevel=0,ptr={x:.5,y:.5},micAc=null,micSrc=null;',
    'var API={project:P,renderer:R,lastLive:null,lastValues:null};window.__RuiCPlayer=API;',
    'addEventListener("pointermove",function(e){ptr.x=e.clientX/innerWidth;ptr.y=e.clientY/innerHeight});',
    'addEventListener("keydown",function(e){if(e.code==="Space"){e.preventDefault();paused=!paused}if(e.key==="m"||e.key==="M")toggleMic()});',
    'function toggleMic(){',
    ' if(mic){mic.stream.getTracks().forEach(function(t){t.stop()});',
    '  if(micSrc){try{micSrc.disconnect()}catch(e){}micSrc=null}',
    '  if(micAc&&micAc.close){micAc.close().catch(function(){});micAc=null}mic=null;micLevel=0;return}',
    ' if(micPending)return;',
    ' if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return;micPending=true;',
    ' navigator.mediaDevices.getUserMedia({audio:true}).then(function(stream){',
    '  if(mic){stream.getTracks().forEach(function(t){t.stop()});micPending=false;return}',
    '  var Ctor=window.AudioContext||window.webkitAudioContext;',
    '  if(micAc){micAc.close().catch(function(){})}',
    '  var ac=micAc=new Ctor(),src=micSrc=ac.createMediaStreamSource(stream),an=ac.createAnalyser();',
    '  an.fftSize=1024;src.connect(an);mic={stream:stream,an:an,buf:new Uint8Array(an.fftSize)};micPending=false;',
    ' }).catch(function(){micPending=false})',
    '}',
    'function frame(){',
    ' var now=performance.now()/1000;if(paused)clock.pause(now);else clock.resume(now);var t=clock.tick(now);',
    ' if(mic){mic.an.getByteTimeDomainData(mic.buf);var s=0;for(var i=0;i<mic.buf.length;i++){var v=(mic.buf[i]-128)/128;s+=v*v}micLevel=Math.min(1,Math.sqrt(s/mic.buf.length)*LF.engine.MIC_GAIN)}',
    ' var live=LF.engine.liveFor(P,t,{ptr:ptr,micLevel:micLevel});',
    ' API.lastLive=live;',
    ' var d=(P.timeline&&P.timeline.duration)||10;',
    ' var tt=t%d,mo=LF.engine.motionFor(P),mt=LF.engine.motionTime(P,tt);',
    ' var v=LF.engine.resolve(P,{time:tt,motionTime:mt,motion:mo,events:P.events||[],live:live});',
    ' API.lastValues=v;',
    ' R.draw(ctx,P,v,{});',
    ' if(q.has("debug")&&!debugDone){',
    '  var pc=document.createElement("canvas");pc.width=pc.height=20;var px=pc.getContext("2d");px.drawImage(c,0,0,20,20);',
    '  var pd=px.getImageData(0,0,20,20).data,f=0;for(var k=3;k<pd.length;k+=4)if(pd[k]>8)f++;',
    '  if(f>20||t>=4){document.title="PLAYER "+(f>20?"OK":"EMPTY")+" pixels="+f;debugDone=true}',
    ' }',
    ' if(!q.has("static"))requestAnimationFrame(frame)',
    '}',
    'frame();',
    '})();',
    '<\/script></body></html>'
  ].join('\n');

  async function engineSource() {
    if (window.LF_ENGINE_SOURCE) return window.LF_ENGINE_SOURCE;
    try {
      var r = await fetch('js/engine.js');
      if (r.ok) return await r.text();
    } catch (e) { /* file:// 下无 fetch */ }
    throw new Error('缺少 js/engine-source.js，请在应用目录运行 node build.mjs 后重试');
  }
  function buildPlayerHtml(project, src) {
    var title = (project.meta.name || '我的形象').replace(/[<>&"]/g, '');
    return PLAYER_TPL.split('__ENGINE__').join(src)
      .split('__PROJECT__').join(JSON.stringify(project).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'))
      .split('__TITLE__').join(title);
  }

  X.buildStandaloneHtml = async function () {
    var src = await engineSource();
    return buildPlayerHtml(X.playerProject(), src);
  };
  X.exportStandaloneHtml = async function () {
    try {
      var html = await X.buildStandaloneHtml();
      U.download(U.blob(html, 'text/html;charset=utf-8'), safeName() + '-' + stamp() + '-player.html');
      LF.toast('独立 HTML 播放器已导出（双击即可播放）', 'ok');
    } catch (e) { console.error(e); LF.toast(e.message, 'err'); }
  };

  /* ------------------------------------------------------------ .yxavatar 角色包 */
  X.buildPackage = async function () {
    var p = U.deep(LF.project), src = await engineSource();
    var files = [];
    var packMotion = E.motionFor(p);
    var manifest = {
      format: 'ruic-studio-yxavatar', version: 1, generator: 'RuiC Studio',
      name: p.meta.name, exportedAt: new Date().toISOString(),
      canvas: p.canvas, parts: p.parts.length, params: p.params.length,
      bindings: p.bindings.length, expressions: p.expressions.length, motions: p.motions.length,
      defaultMotion: p.timeline.motionId || null
    };
    // 配音作为独立二进制文件入包，不再把 base64 塞进 project.json
    var audioBytes = p.audio && typeof p.audio.dataUrl === 'string' ? U.dataUrlBytes(p.audio.dataUrl) : null;
    var audioName = null;
    if (audioBytes && audioBytes.length) {
      var ext = audioExt(p.audio.dataUrl);
      var rawName = String(p.audio.name || ('voice.' + ext)).split(/[\\/]/).pop().replace(/\s+/g, '_');
      var clean = LF.zip.cleanName(rawName);
      if (!/\.[a-z0-9]{1,5}$/i.test(clean)) clean += '.' + ext;
      audioName = 'audio/' + clean;
      files.push({ name: audioName, data: audioBytes });
      p.audio.packedName = audioName;
      p.audio.dataUrl = null;
    }
    manifest.audio = !!audioBytes;
    files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
    files.push({ name: 'project.json', data: JSON.stringify(p, null, 2) });
    files.push({ name: 'preview.png', data: pngBytes(await snapshot()) });
    var skipped = [], blank = U.dataUrlBytes(BLANK_PNG) || new Uint8Array(0);
    function packed(src, label) {
      var bytes = U.dataUrlBytes(src);
      if (!bytes) { skipped.push(label); return blank; }
      return bytes;
    }
    p.parts.forEach(function (part, i) {
      var prefix = 'parts/' + String(i).padStart(2, '0') + '-' + part.id;
      files.push({ name: prefix + '.png', data: packed(part.src, part.name) });
      Object.keys(part.sprites || {}).forEach(function (k) {
        files.push({ name: prefix + '-' + k + '.png', data: packed(part.sprites[k], part.name + '/' + k) });
      });
    });
    files.push({ name: 'player.html', data: buildPlayerHtml(X.playerProject(p), src) });
    files.push({
      name: 'README.txt', data: [
        'RuiC Studio · 灵偶工坊角色包', '================================',
        '角色：' + p.meta.name, '导出时间：' + new Date().toLocaleString(), '',
        '【直接看】双击 player.html（自包含，不需要服务器、不需要联网）。',
        '【继续改】打开工作台，点「打开工程」选择本 .yxavatar 或 project.json。',
        '【接 OBS】python -m http.server 8080 后，浏览器源填',
        '  http://127.0.0.1:8080/player.html?clean=1&bg=transparent',
        '【内容】project.json 是完整可编辑工程；parts/ 是各图层与差分 PNG；preview.png 是透明快照。',
        '【默认动作】' + (packMotion ? packMotion.name + '（' + packMotion.duration.toFixed(1) + 's，按自身时长循环）' : '未设置，仅待机驱动与时间轴事件') + '。',
        audioName ? '【配音】' + audioName + ' 是原始音频；回导本包时会自动恢复。' : '',
        skipped.length ? '【注意】以下图层素材无法解码，包内已用空白 PNG 占位：' + skipped.join('、') : '',
        '', '素材、配音与工程只在本机处理，不上传任何服务器。'
      ].join('\n')
    });
    return { files: files, manifest: manifest, project: p, warnings: skipped };
  };
  X.exportYxavatar = async function () {
    LF.toast('正在打包角色包…');
    try {
      var pkg = await X.buildPackage();
      U.download(LF.zip.write(pkg.files), safeName() + '-' + stamp() + '.yxavatar');
      LF.toast('角色包已导出（含独立播放器，可重新编辑）', 'ok');
      if (pkg.warnings.length) LF.toast(pkg.warnings.length + ' 张图层素材无效，已用空白图占位', 'warn');
    } catch (e) { console.error(e); LF.toast('打包失败：' + e.message, 'err'); }
  };

  /* ------------------------------------------------------------ .mavatar 兼容描述包 */
  X.exportMavatar = async function () {
    var p = LF.project;
    await ensureImages();
    var flat = E.snapshot(LF.renderer, p, values(), {});
    var files = [
      { name: 'avatar.json', data: JSON.stringify({ format: 'mesh-avatar', version: 1, name: p.meta.name, source: 'base.png', lipSync: { granularity: .65, openness: .65, closeSpeed: .65 } }, null, 2) },
      { name: 'rig.json', data: JSON.stringify({ version: 1, image: { width: p.canvas.w, height: p.canvas.h }, head: { cx: p.anchors.head.x, cy: p.anchors.head.y, pivotX: p.anchors.headPivot.x, pivotY: p.anchors.headPivot.y }, body: { pivotX: p.anchors.bodyPivot.x, pivotY: p.anchors.bodyPivot.y }, eyes: [{ cx: p.anchors.eyeL.x, cy: p.anchors.eyeL.y }, { cx: p.anchors.eyeR.x, cy: p.anchors.eyeR.y }], mouth: { cx: p.anchors.mouth.x, cy: p.anchors.mouth.y }, view: { padTop: .12, padSide: .12 } }, null, 2) },
      { name: 'model.json', data: JSON.stringify({ format: 'ruic-studio-compat', note: '参数与绑定的完整定义请见 project.json / .yxavatar', params: p.params, bindings: p.bindings, expressions: p.expressions, motions: p.motions }, null, 2) },
      { name: 'built/base.png', data: pngBytes(flat) },
      { name: 'README.txt', data: 'RuiC Studio 兼容描述包：包含合并底图、rig.json 与参数/绑定描述。\n这不是 Cubism .moc3 模型；完整可编辑工程请导出 .yxavatar 或 project.json。\n' }
    ];
    U.download(LF.zip.write(files), safeName() + '-' + stamp() + '.mavatar');
    LF.toast('兼容描述包已导出', 'ok');
  };

  /* ------------------------------------------------------------ WebM 录制 */
  X.exportWebm = function () {
    if (X.recording) return LF.toast('已有录制在进行中', 'warn'); // 连点会生成两个 MediaRecorder 和两份下载
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      return LF.toast('当前浏览器不支持画布录制，请使用最新版 Chrome / Edge', 'warn');
    }
    X.recording = true;
    // 录制期间冻结工程快照：tick 每帧若读实时 LF.project，用户拖滑杆 / 缩短时间轴
    // 会让画面按新值走、却按旧 dur 停止，成品与所见不一致。
    var p = U.deep(LF.project), w = p.canvas.w, h = p.canvas.h;
    E.invalidate(p);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    var mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].filter(function (m) {
      return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m);
    })[0];
    if (!mime) { X.recording = false; return LF.toast('浏览器没有可用的 WebM 编码器', 'warn'); }
    var stream = c.captureStream(30);
    var rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
    var chunks = [], dur = U.clamp(p.timeline.duration || 10, 3, 600), t0 = performance.now() / 1000;
    // 之前静默钳到 30s，与时间轴允许的 600s 不符；现在按真实时长录制，
    // 但对超长录制给出体积提示（6Mbps × 600s 可达数百 MB）。
    if (dur > 60) LF.toast('将录制 ' + dur + ' 秒，文件可能达数百 MB，请耐心等待', 'warn');
    rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
    rec.onerror = function (e) {
      X.recording = false;
      stream.getTracks().forEach(function (t) { t.stop(); }); // 编码器异常也要释放采集轨道
      LF.toast('录制失败：' + ((e && e.error && e.error.message) || '浏览器编码器异常'), 'err');
    };
    rec.onstop = function () {
      X.recording = false;
      stream.getTracks().forEach(function (t) { t.stop(); });
      if (!chunks.length) { LF.toast('录制没有产生数据，请重试', 'err'); return; }
      U.download(new Blob(chunks, { type: 'video/webm' }), safeName() + '-' + stamp() + '.webm');
      LF.toast('WebM 已导出。Alpha 是否保留取决于浏览器编码器与剪辑软件', 'ok');
    };
    var bg = E.backgroundColor(p.settings.background);
    var recPtr = { x: .5, y: .5 };
    X.lastLive = null;
    function tick() {
      if (rec.state === 'inactive') return; // 编码器异常结束，不再空转
      var t = performance.now() / 1000 - t0;
      // 与两个播放器逐键共用 E.liveFor；录制画布没有指针 / 麦克风输入，取中心指针与零电平
      var live = E.liveFor(p, t, { ptr: recPtr, micLevel: 0 });
      X.lastLive = live;
      var tt = t % (p.timeline.duration || 10);
      var mo = E.motionFor(p), mt = E.motionTime(p, tt);
      var v = E.resolve(p, { time: tt, motionTime: mt, motion: mo, events: p.events, live: live });
      ctx.clearRect(0, 0, w, h);
      if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
      LF.renderer.draw(ctx, p, v, { width: w, height: h, clear: false });
      if (t < dur) requestAnimationFrame(tick);
      else if (rec.state !== 'inactive') rec.stop();
    }
    rec.start(100); tick();
    LF.toast('开始录制 ' + dur.toFixed(0) + ' 秒动画…', 'ok');
  };

  /* ------------------------------------------------------------ 回导 */
  /** 从文件内容解析工程；按文件类型分流，给出可操作的错误提示（可离线测试） */
  X.unpackBuffer = function (buf, filename) {
    var bytes = new Uint8Array(buf), p = null, entries = null;
    var tag = filename ? '「' + filename + '」' : '';
    var isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4B;
    if (isZip) {
      entries = LF.zip.read(buf); // 损坏包由 ZIP.read 抛出「角色包损坏：…」
      if (entries['project.json']) {
        try { p = JSON.parse(U.bytesText(entries['project.json'])); }
        catch (e) { throw new Error('角色包内的 project.json 解析失败：' + e.message); }
      } else if (entries['model.json']) {
        throw new Error('这是 .mavatar 兼容描述包，不含可编辑工程；请导入 .yxavatar 或工程 JSON');
      } else {
        throw new Error('角色包中缺少 project.json，可能不是灵偶工坊导出的角色包');
      }
    } else {
      try { p = JSON.parse(new TextDecoder().decode(bytes)); }
      catch (e) { throw new Error('无法识别的文件' + tag + '：既不是角色包，也不是有效的工程 JSON'); }
    }
    if (!p || p.format !== 'ruic-studio-project') {
      throw new Error('不是灵偶工坊工程文件' + tag + '（format 字段不匹配）');
    }
    return { project: p, entries: entries };
  };
  X.parseProjectBuffer = function (buf, filename) { return X.unpackBuffer(buf, filename).project; };
  /** 从角色包的独立音频文件恢复 dataUrl。
   *  返回 'ok' / 'missing' / 'none'；无论成败都清掉 packedName，
   *  避免从包里单独取出 project.json 回导时留下指向不存在文件的悬空引用。 */
  X.restorePackedAudio = function (p, entries) {
    var a = p && p.audio;
    if (!a || !a.packedName) return 'none';
    var want = typeof a.packedName === 'string' ? LF.zip.cleanName(a.packedName) : '';
    var safe = want === a.packedName && want.indexOf('audio/') === 0 && want.length > 6;
    var data = safe && entries && Object.prototype.hasOwnProperty.call(entries, want) ? entries[want] : null;
    a.packedName = null;
    if (!data || !data.length) return 'missing';
    a.dataUrl = U.bytesDataUrl(data, audioMime(want));
    return 'ok';
  };

  X.importAny = async function (file) {
    LF.toast('正在读取工程…');
    try {
      var buf = await U.readFile(file, 'buffer');
      var pack = X.unpackBuffer(buf, file && file.name);
      var p = pack.project;
      var audioState = X.restorePackedAudio(p, pack.entries);
      var warnings = X.normalize(p);
      LF.clearHistory(); LF.setProject(p, '已载入「' + p.meta.name + '」');
      if (warnings.length) LF.toast('工程已自动修复 ' + warnings.length + ' 处异常', 'warn');
      if (audioState === 'ok') LF.toast('已从角色包恢复配音「' + (p.audio.name || 'voice') + '」', 'ok');
      else if (audioState === 'missing') LF.toast('配音不在该文件里（保存在角色包 audio/ 目录），请导入完整 .yxavatar', 'warn');
    } catch (e) { console.error(e); LF.toast(e.message, 'err'); }
  };
  var BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  var EVENT_KINDS = ['blink', 'nod', 'tilt', 'sway', 'expression'];
  var BACKGROUNDS = ['checker', 'dark', 'green', 'white', 'transparent'];
  function num(v, fallback) { return typeof v === 'number' && isFinite(v) ? v : fallback; }
  /** ID 会进入 data-* 属性与 CSS 选择器，收敛为 [A-Za-z0-9_-] 且拒绝原型污染键。
   *  这是存储型 XSS 的根因修复：即使某处漏了转义，危险字符也无法进入 id。 */
  var RESERVED_KEYS = ['__proto__', 'constructor', 'prototype'];
  function safeId(raw, prefix) {
    var s = typeof raw === 'string' ? raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) : '';
    if (!s || RESERVED_KEYS.indexOf(s) >= 0) s = prefix + '_' + U.uid('x').slice(-6);
    return s;
  }
  X.safeId = safeId;
  /** 等距降采样到上限：保留首尾与整体形状，用于约束来自脏工程的异常海量采样点。
   *  mapFn 负责把源元素转成合法值。返回的数组长度 = min(len, cap)。 */
  function boundedSamples(arr, cap, mapFn) {
    var n = arr.length;
    if (n <= cap) return arr.map(mapFn);
    var out = [];
    for (var i = 0; i < cap; i++) {
      out.push(mapFn(arr[Math.floor(i * n / cap)]));
    }
    return out;
  }
  /** 图层素材必须是可解码的 data URL；脏字符串（手改工程 / 外部生成器常见）会被
   *  当成图片交给 Image，导致该图层在整个生命周期里反复解码失败。归一化阶段直接
   *  降级为占位 PNG，兑现「单坏图层不拖垮整包」的承诺，也让工程 JSON 不留垃圾串。
   *  只扫头部，不扫描数 MB base64。 */
  function safeImageSrc(src) {
    if (typeof src !== 'string') return BLANK_PNG;
    var m = /^data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=]*)$/i.exec(src);
    // 必须匹配完整字符串：MIME 段与 base64 段都不允许出现引号 / 尖括号 / 空白，
    // 否则 src 拼进 <img src="..."> 时可闭合属性注入 onerror。
    if (!m || !m[1] || !m[2] || m[2].length % 4 !== 0) return BLANK_PNG;
    return src;
  }
  function point(v, def) {
    return (v && typeof v === 'object' && isFinite(v.x) && isFinite(v.y))
      ? { x: v.x, y: v.y } : { x: def.x, y: def.y };
  }

  /** 把任意（含手改 / 残缺 / 跨版本）工程修成可安全编辑的状态，返回修复说明。 */
  X.normalize = function (p) {
    var warn = [];
    function flag(msg) { if (warn.indexOf(msg) < 0) warn.push(msg); }
    /** 集合条目上限：手改 / 外部生成的工程可能塞入万级条目，导致每帧全量遍历卡死。
     *  用 slice 截断并明确告警，保留前 N 项（工程序列表有顺序语义）。 */
    function cap(arr, n, label) {
      if (Array.isArray(arr) && arr.length > n) {
        flag(label + '过多，已截断到 ' + n + ' 项');
        return arr.slice(0, n);
      }
      return arr;
    }
    p.format = 'ruic-studio-project';
    p.version = num(p.version, 1);

    var c = (p.canvas && typeof p.canvas === 'object') ? p.canvas : {};
    var cw = Math.round(U.clamp(num(c.w, 1024), 64, 4096));
    var ch = Math.round(U.clamp(num(c.h, 1024), 64, 4096));
    if (cw !== c.w || ch !== c.h) flag('画布尺寸已修正');
    p.canvas = { w: cw, h: ch, background: BACKGROUNDS.indexOf(c.background) >= 0 ? c.background : 'checker' };

    var defA = {
      head: { x: cw * .5, y: ch * .38 }, eyeL: { x: cw * .36, y: ch * .4 },
      eyeR: { x: cw * .64, y: ch * .4 }, mouth: { x: cw * .5, y: ch * .57 },
      chin: { x: cw * .5, y: ch * .68 }, headPivot: { x: cw * .5, y: ch * .66 },
      bodyPivot: { x: cw * .5, y: ch * .95 }
    };
    p.anchors = (p.anchors && typeof p.anchors === 'object') ? p.anchors : {};
    Object.keys(defA).forEach(function (k) {
      var a = p.anchors[k];
      if (!a || !isFinite(a.x) || !isFinite(a.y)) flag('缺失锚点 ' + k + ' 已补默认');
      p.anchors[k] = point(a, defA[k]);
    });

    var ids = Object.create(null);
    p.parts = cap(Array.isArray(p.parts) ? p.parts : [], 256, '图层').map(function (q, i) {
      q = (q && typeof q === 'object') ? q : {};
      var id = safeId(q.id, 'p');
      if (id !== q.id) flag('图层 ID 含非法字符已净化');
      if (ids[id]) { id = id + '_' + i; flag('重复部件 ID 已重命名'); }
      ids[id] = 1; q.id = id;
      q.name = (typeof q.name === 'string' && q.name) ? q.name.slice(0, 256) : ('部件 ' + (i + 1));
      q.kind = typeof q.kind === 'string' ? q.kind : 'custom';
      q.group = q.group === 'body' ? 'body' : 'head';
      var fixedSrc = safeImageSrc(q.src);
      if (fixedSrc !== q.src) flag('图层「' + q.name + '」素材无效，已用占位图');
      q.src = fixedSrc;
      var sprites = {};
      if (q.sprites && typeof q.sprites === 'object') {
        Object.keys(q.sprites).slice(0, 64).forEach(function (k) {
          var fixedSp = safeImageSrc(q.sprites[k]);
          if (fixedSp !== q.sprites[k]) flag('差分「' + k + '」素材无效，已用占位图');
          sprites[k] = fixedSp;
        });
      }
      q.sprites = sprites;
      var wp = q.warp && typeof q.warp === 'object' ? q.warp : {};
      var pts = Array.isArray(wp.points) ? wp.points.slice(0, 64).map(function (v) { return num(v, 0); }) : [0, 0, 0, 0, 0];
      if (pts.length < 2) pts = [0, 0];
      q.warp = { enabled: !!wp.enabled, points: pts };
      q.pivot = point(q.pivot, { x: cw / 2, y: ch / 2 });
      q.visible = q.visible !== false;
      q.locked = !!q.locked;
      q.opacity = U.clamp(num(q.opacity, 1), 0, 1);
      q.x = num(q.x, 0); q.y = num(q.y, 0);
      q.w = Math.max(1, num(q.w, cw)); q.h = Math.max(1, num(q.h, ch));
      return q;
    });
    if (!p.parts.length) {
      flag('工程没有图层，已补一个空白底图');
      p.parts.push({
        id: 'p_placeholder', name: '空白底图', kind: 'base', group: 'body', src: BLANK_PNG,
        sprites: {}, x: 0, y: 0, w: cw, h: ch, pivot: { x: cw / 2, y: ch * .95 },
        visible: true, opacity: 1, locked: false, warp: { enabled: false, points: [0, 0, 0, 0, 0] }
      });
    }

    p.params = cap(Array.isArray(p.params) && p.params.length ? p.params : LF.defaultParams(), 128, '参数').map(function (q, i) {
      q = (q && typeof q === 'object') ? q : {};
      q.id = safeId(q.id, 'ParamCustom');
      q.name = (typeof q.name === 'string' && q.name) ? q.name : q.id;
      q.group = (typeof q.group === 'string' && q.group) ? q.group : '自定义';
      q.unit = typeof q.unit === 'string' ? q.unit : '';
      var mn = num(q.min, -1), mx = num(q.max, 1);
      if (mn >= mx) { mx = mn + 1; flag('参数 ' + q.id + ' 范围已修正'); }
      q.min = mn; q.max = mx;
      q.def = U.clamp(num(q.def, (mn + mx) / 2), mn, mx);
      q.value = U.clamp(num(q.value, q.def), mn, mx);
      return q;
    });
    var pmap = Object.create(null);
    p.params.forEach(function (q) { pmap[q.id] = q; });

    var partIds = Object.create(null);
    p.parts.forEach(function (q) { partIds[q.id] = 1; });
    p.bindings = cap(Array.isArray(p.bindings) ? p.bindings : [], 2048, '绑定').filter(function (b) {
      var keep = b && pmap[b.param] && partIds[b.part] && Array.isArray(b.keys) && b.keys.length >= 2;
      if (!keep) flag('已移除失效绑定');
      return keep;
    }).map(function (b) {
      b.id = safeId(b.id, 'b');
      b.channel = typeof b.channel === 'string' ? b.channel : 'x';
      b.easing = b.easing === 'linear' ? 'linear' : 'smooth';
      b.gain = num(b.gain, 1);
      var rawKeys = b.keys;
      // 曲线每帧由 sortedBy 做 O(n) 有序性检查与线性区间查找；512 点时单次约
      // 672ns（3 点的 27×），满配绑定会造成可测量掉帧。128 点已远超手工可调精度，
      // 等距降采样保留整体形状。
      b.keys = boundedSamples(rawKeys, 128, function (k) {
        return { p: U.clamp(num(k && k.p, 0), 0, 1), v: U.clamp(num(k && k.v, 0), -1, 1) };
      });
      if (rawKeys.length > 128) flag('绑定曲线控制点过多，已降采样到 128 点');
      return b;
    });

    p.expressions = cap(Array.isArray(p.expressions) ? p.expressions : LF.defaultExpressions(), 64, '表情').map(function (e, i) {
      e = (e && typeof e === 'object') ? e : {};
      e.id = safeId(e.id, 'ex');
      e.name = (typeof e.name === 'string' && e.name) ? e.name : ('表情 ' + (i + 1));
      e.emoji = typeof e.emoji === 'string' ? e.emoji : '✨';
      var vals = Object.create(null);
      if (e.values && typeof e.values === 'object') Object.keys(e.values).forEach(function (k) {
        if (pmap[k]) vals[k] = U.clamp(num(e.values[k], pmap[k].def), pmap[k].min, pmap[k].max);
      });
      e.values = vals;
      return e;
    });
    p.motions = cap(Array.isArray(p.motions) ? p.motions : LF.defaultMotions(), 64, '动作').map(function (m, i) {
      m = (m && typeof m === 'object') ? m : {};
      m.id = safeId(m.id, 'mo');
      m.name = (typeof m.name === 'string' && m.name) ? m.name : ('动作 ' + (i + 1));
      m.duration = U.clamp(num(m.duration, 2), .1, 600);
      m.fps = U.clamp(num(m.fps, 30), 1, 120);
      m.loop = m.loop !== false;
      m.tracks = cap(Array.isArray(m.tracks) ? m.tracks : [], 128, '动作轨道').filter(function (t) {
        return t && pmap[t.param] && Array.isArray(t.keys) && t.keys.length;
      }).map(function (t) {
        t.keys = t.keys.map(function (k) {
          return { t: num(k && k.t, 0), v: num(k && k.v, 0) };
        }).sort(function (a, b) { return a.t - b.t; });
        return t;
      });
      return m;
    });
    // timeline 必须先归一化：事件位置要按 duration 收敛，顺序反了会拿到脏值
    p.timeline = (p.timeline && typeof p.timeline === 'object') ? p.timeline : {};
    p.timeline.duration = U.clamp(num(p.timeline.duration, 10), 3, 600);
    // 成品默认动作：指向已存在的动作才保留，删除动作 / 手改工程后不留悬空引用
    var mid = p.timeline.motionId;
    if (mid != null && (typeof mid !== 'string' || !p.motions.some(function (m) { return m.id === mid; }))) {
      flag('成品默认动作已失效，已清除');
      mid = null;
    }
    p.timeline.motionId = typeof mid === 'string' ? mid : null;

    var rawEvents = (Array.isArray(p.events) ? p.events : []).filter(function (e) { return e && typeof e === 'object'; });
    var EVENT_MAX = 512;
    if (rawEvents.length > EVENT_MAX) flag('时间轴事件过多，已等距降采样');
    p.events = boundedSamples(rawEvents, EVENT_MAX, function (e) {
        e.id = safeId(e.id, 'ev');
        var rawT = Number(e.t); if (!isFinite(rawT)) rawT = 0;
        var clampedT = E.clampEventTime(p, rawT);
        if (Math.abs(clampedT - rawT) > .001) flag('时间轴事件位置已收敛到有效范围');
        e.t = clampedT;
        e.type = EVENT_KINDS.indexOf(e.type) >= 0 ? e.type : 'blink';
        e.duration = U.clamp(num(e.duration, .3), .05, 10);
        e.value = U.clamp(num(e.value, 1), 0, 10);
        if (e.type === 'expression') {
          var okEx = p.expressions.some(function (x) { return x.id === e.expressionId; });
          if (!okEx) {
            e.expressionId = p.expressions.length ? safeId(p.expressions[0].id, 'ex') : null;
            flag('表情事件目标已修正');
          }
        }
        return e;
      });

    var s = (p.settings && typeof p.settings === 'object' && !Array.isArray(p.settings)) ? p.settings : {};
    if (!p.settings || typeof p.settings !== 'object') flag('设置项已恢复默认');
    p.settings = Object.assign({ showGuides: true, loop: true, grid: 0, lipSyncGain: 1.5, background: 'checker' }, s);
    ['idle', 'blink', 'breath', 'sway', 'gaze', 'mouse', 'loop', 'showGuides'].forEach(function (k) {
      p.settings[k] = p.settings[k] !== false;
    });
    // 与 engine.clampNum / UI 滑杆统一为 [0,10]：0 表示真静音，不能被悄悄抬成 0.1
    p.settings.lipSyncGain = U.clamp(num(p.settings.lipSyncGain, 1.5), 0, 10);
    p.settings.grid = U.clamp(num(p.settings.grid, 0), 0, 200);
    if (BACKGROUNDS.indexOf(p.settings.background) < 0) p.settings.background = 'checker';

    var a = (p.audio && typeof p.audio === 'object') ? p.audio : {};
    var packed = typeof a.packedName === 'string' ? a.packedName : null;
    if (packed && (packed.indexOf('audio/') !== 0 || LF.zip.cleanName(packed) !== packed)) {
      packed = null; flag('非法的配音包内路径已忽略');
    }
    var du = typeof a.dataUrl === 'string' ? a.dataUrl : null;
    // 只校验 data URI 头部，避免对数 MB base64 做全文扫描；合法值由 U.bytesDataUrl 生成。
    // 脏串会让包标记「含配音」却静默无声，还会被写进本机快照与工程 JSON。
    if (du && !/^data:[^;,]+;base64,/i.test(du)) {
      du = null; flag('无效的配音数据已忽略');
    }
    // 头部合法不代表 base64 载荷合法："data:audio/wav;base64,!!!!bad" 会通过上面的
    // 正则却解不出字节，导入后播放器静默无声。这里实际解码一次确认载荷完整。
    if (du && !U.dataUrlBytes(du)) { du = null; flag('配音数据载荷损坏已忽略'); }
    // 波形包络正常为 500 点。手改 / 外部生成的工程可能塞入海量采样点，
    // 既拖慢每次 normalize，又会被原样写进 localStorage 与导出 JSON（挤爆配额）。
    //超过上限时等距降采样，保留整体包络形状而非直接截断后段。
    var rawPeaks = Array.isArray(a.peaks) ? a.peaks : [];
    var PEAK_MAX = 4096;
    if (rawPeaks.length > PEAK_MAX) flag('配音波形采样点过多，已等距降采样');
    var peaks = boundedSamples(rawPeaks, PEAK_MAX, function (v) { return U.clamp(num(v, 0), 0, 1); });
    p.audio = {
      name: typeof a.name === 'string' ? a.name : null,
      dataUrl: du,
      packedName: packed,
      peaks: peaks
    };
    // source 来自导入文件的元数据，可能是任意 JSON：name 必须收敛为字符串，
    // width/height 必须是有限数，否则阶段 1 的 name.slice() 会抛错导致面板白屏，
    // width 拼进 innerHTML 时还会携带事件属性（存储型 XSS）。
    var rawSource = (p.source && typeof p.source === 'object') ? p.source : null;
    if (!rawSource) p.source = null;
    else {
      var sn = typeof rawSource.name === 'string' ? rawSource.name : '';
      var sw = num(rawSource.width, 0), sh = num(rawSource.height, 0);
      // source.dataUrl 为空必须保持 null（下游据此判断能否重建分层）；
      // 非空串则与 part.src 走同一套安全校验，避免畸形 dataUrl 进入工程。
      var fixedSource = typeof rawSource.dataUrl === 'string' ? safeImageSrc(rawSource.dataUrl) : null;
      if (sn !== rawSource.name || sw !== rawSource.width || sh !== rawSource.height ||
          fixedSource !== rawSource.dataUrl) flag('素材元信息已规范化');
      p.source = {
        name: sn.slice(0, 256), width: sw, height: sh,
        dataUrl: fixedSource, auto: rawSource.auto
      };
    }
    p.meta = (p.meta && typeof p.meta === 'object') ? p.meta : {};
    p.meta.name = (typeof p.meta.name === 'string' && p.meta.name) ? p.meta.name : '导入的形象';
    p.meta.id = p.meta.id || U.uid('avatar');
    p.meta.created = num(p.meta.created, Date.now());
    p.meta.updated = num(p.meta.updated, Date.now());
    p.meta.note = typeof p.meta.note === 'string' ? p.meta.note : '';
    E.invalidate(p);
    return warn;
  };
  // 注入给 core.js：本机快照载入与「打开工程」使用同一套归一化
  LF.normalizeProject = X.normalize;
})();
