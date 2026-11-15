/* RuiC Studio · 启动 / 统一帧循环 / 快捷键 */
(function () {
  'use strict';
  var LF = window.LF, U = LF.utils, E = LF.engine;
  LF.renderer = new E.Renderer();
  LF.runtime = { time: 0, motion: null, events: [], live: {} };
  LF.getValues = function () { return E.resolve(LF.project, LF.runtime); };

  var frameCount = 0, drawCount = 0, lastNow = 0, lastAutoSave = 0;
  var dirtyRender = true, lastSig = '';
  /** 外部改动（编辑、切换视图、缩放、素材解码）主动标记需要重绘 */
  LF.requestRender = function () { dirtyRender = true; };
  window.__LF_RENDER_STATS = { frames: 0, draws: 0 };

  /** 静止状态下的渲染签名：比绘制一帧便宜三个数量级 */
  function renderSignature(p, st, values) {
    var cache = LF.renderer.cache;
    var nums = Object.keys(values).map(function (k) { return k + ':' + Math.round(values[k] * 1000); }).join(',');
    return [st.step, st.view, st.isolate, st.selectedPart, st.tool, st.showWarp,
      st.polygon.length, st.time.toFixed(2), st.activeMotion, st.activeExpression,
      p.settings.grid, p.settings.background, p.meta.updated,
      cache.decoded || 0, cache.failed.size, p.events.length, nums].join('|');
  }

  function wire() {
    // setProject / undo / redo 会同时发出 project:replace 与 change，
    // 只监听 change 做全量刷新，避免一次载入重建两遍面板。
    LF.bus.on('change', function () { LF.shell.refresh(); });
    LF.bus.on('step', function () { LF.shell.refresh(); });
    LF.bus.on('param', function () { LF.shell.renderTopActions(); });
    // 自动保存成功后 dirty 会清零，保存药丸必须跟着刷新，否则一直显示「● 未保存」
    LF.bus.on('save', function () { LF.shell.renderTopActions(); });
    ['stage', 'change', 'project:replace', 'step', 'param'].forEach(function (evt) {
      LF.bus.on(evt, LF.requestRender);
    });
    window.addEventListener('resize', function () { LF.shell.fitStage(); LF.requestRender(); });
    window.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); e.shiftKey ? LF.redo() : LF.undo(); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); LF.saveLocal(); return; }
      if (typing) return;
      if (e.code === 'Space') { e.preventDefault(); LF.motion.toggle(); return; }
      if (/^[1-6]$/.test(e.key)) LF.setStep(Number(e.key));
    });
    window.addEventListener('beforeunload', function () {
      if (LF.state.dirty) LF.persistLocal(true);
    });
  }

  function applyTryParam(now) {
    var t = LF.state.tryParam;
    if (!t) return;
    var p = LF.project.params.filter(function (x) { return x.id === t.id; })[0];
    if (!p) { LF.studio.stopTry(); return; }
    var u = (now - t.t0) / t.span;
    var v = p.def + (p.max - p.def) * Math.sin(u * Math.PI * 2);
    LF.setParam(t.id, v, true);
    LF.shell.refreshLight();
  }

  function frame() {
    var now = performance.now() / 1000;
    var dt = lastNow ? Math.min(.05, now - lastNow) : .016;
    lastNow = now;
    frameCount++;
    var p = LF.project, st = LF.state;

    if (st.playing) {
      st.time += dt;
      // 统一按时间轴周期循环：原来按动作时长循环会让时间轴后半段的事件永远触发不了
      var limit = p.timeline.duration || 10;
      if (st.time >= limit) {
        if (p.settings.loop) { st.time = 0; LF.motion.syncAudio(); }
        else { st.time = limit; LF.motion.pause(); }
      }
    }
    applyTryParam(now);
    var motion = st.activeMotion ? p.motions.filter(function (x) { return x.id === st.activeMotion; })[0] : null;
    LF.runtime = {
      time: st.time,
      motionTime: motion ? E.trackTime(motion, st.time) : null,
      motion: motion,
      events: p.events,
      live: LF.motion.computeLive(now)
    };
    var values = LF.getValues();
    var canvas = U.$('#avatar'), ctx = canvas.getContext('2d');
    var ov = U.$('#overlay'), ox = ov.getContext('2d');

    // 静止阶段（①–③ 且未播放）只在签名变化时重绘；实时驱动阶段仍逐帧动画
    var liveMode = st.step >= 4 || st.playing || st.forceLive || !!st.tryParam;
    var sig = liveMode ? null : renderSignature(p, st, values);
    var need = liveMode || dirtyRender || sig !== lastSig;
    if (need) {
      drawCount++;
      var opts = { width: p.canvas.w, height: p.canvas.h };
      if (st.view === 'isolate') opts.isolate = st.isolate || st.selectedPart;
      if (st.view === 'original' && p.source && p.source.dataUrl) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        var im = LF.renderer.cache.get(p.source.dataUrl);
        if (im) ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
      } else {
        LF.renderer.draw(ctx, p, values, opts);
      }
      if (st.step <= 3) {
        E.drawOverlay(ox, p, {
          grid: Number(p.settings.grid) || 0,
          showAnchors: st.tool === 'anchor' || st.step <= 2,
          polygon: st.polygon, polygonClosed: false,
          selectedPart: st.selectedPart,
          showWarp: st.showWarp,
          showSelection: st.tool !== 'select' || true
        });
      } else ox.clearRect(0, 0, ov.width, ov.height);
      lastSig = sig;
      dirtyRender = false;
    }

    // ---- 时间轴 / 状态 ----
    if (st.step >= 4 && st.step <= 5) LF.motion.drawTimeline();
    if (frameCount % 6 === 0) {
      U.$('#tl-time').textContent = U.fmtTime(st.time);
      var lvl = U.$('#level-tag');
      if (lvl) lvl.textContent = Math.round((st.audioLevel || 0) * 100) + '%';
    }
    // 渲染自检：把画布缩到 24×24 统计非透明像素，结果写入状态栏
    if (frameCount % (LF.state.staticMode ? 5 : 90) === 0) {
      var probe = frame.probe || (frame.probe = document.createElement('canvas'));
      probe.width = probe.height = 24;
      var pc = probe.getContext('2d');
      pc.clearRect(0, 0, 24, 24); pc.drawImage(canvas, 0, 0, 24, 24);
      var pd = pc.getImageData(0, 0, 24, 24).data, filled = 0;
      for (var q = 3; q < pd.length; q += 4) if (pd[q] > 8) filled++;
      LF.state.renderFilled = filled;
      window.__LF_RENDER_OK = filled > 12;
      var sr = U.$('#status-right');
      if (sr) sr.textContent = p.canvas.w + ' × ' + p.canvas.h + ' px · ' + p.parts.length + ' 图层 · ' + p.params.length + ' 参数 · 渲染 ' + (window.__LF_RENDER_OK ? '✓' : '…');
      window.__LF_RENDER_STATS.frames = frameCount;
      window.__LF_RENDER_STATS.draws = drawCount;
      // 自检结论优先：否则 ?selftest=1&debug=1 时诊断标题会把 PASS/FAIL 冲掉
      if (new URLSearchParams(location.search).has('debug') && !window.__LF_SELFTEST_RESULT)
        document.title = 'RuiC Studio · pixels=' + filled + '/576 · frames=' + frameCount + ' · draws=' + drawCount + ' · refreshes=' + (LF.state.refreshCount || 0);
    }
    // 轻度自动保存：大配音不写入本机快照，配额失败只提示一次而不是静默丢改动
    if (now - lastAutoSave > 25) {
      lastAutoSave = now;
      if (st.dirty && !LF.persistLocal(true) && !LF.state.localSaveWarned) {
        LF.state.localSaveWarned = true;
        LF.toast('本机自动保存失败（空间不足），请导出 .yxavatar 角色包备份', 'warn');
      }
    }
    if (!LF.state.staticMode) requestAnimationFrame(frame);
    else if (frameCount < 120 && !window.__LF_RENDER_OK) requestAnimationFrame(frame);
  }

  /* 自动化自检：?selftest=1 时逐项验证核心链路，结果写进页面标题 */
  async function selftest() {
    var passed = 0, failed = [], results = [];
    function ok(name, cond) { if (cond) { passed++; results.push(name + ':ok'); } else failed.push(name); }
    try {
      var p = LF.project;
      ok('demo-parts', p.parts.length >= 8);
      ok('demo-params', p.params.length === 15);
      ok('demo-bindings', p.bindings.length > 8);
      ok('demo-sprites', Object.keys(p.parts.filter(function (q) { return q.kind === 'mouth'; })[0].sprites).length >= 4);
      var v = E.resolve(p, { time: 1.2, events: p.events, live: { ParamMouthOpen: .6 } });
      ok('resolve-finite', Object.keys(v).every(function (k) { return isFinite(v[k]); }));
      ok('resolve-clamp', v.ParamMouthOpen <= 1);
      await LF.renderer.cache.ready(p);
      var snap = E.snapshot(LF.renderer, p, v, {});
      var pc = document.createElement('canvas'); pc.width = pc.height = 20;
      var px = pc.getContext('2d'); px.drawImage(snap, 0, 0, 20, 20);
      var d = px.getImageData(0, 0, 20, 20).data, filled = 0;
      for (var i = 3; i < d.length; i += 4) if (d[i] > 8) filled++;
      ok('snapshot-pixels', filled > 20);
      var z = LF.zip.write([{ name: 'a.txt', data: 'hello 灵偶' }, { name: 'b.json', data: '{"x":1}' }]);
      var entries = LF.zip.read(await z.arrayBuffer());
      ok('zip-write-read', U.bytesText(entries['a.txt']) === 'hello 灵偶' && U.bytesText(entries['b.json']) === '{"x":1}');
      var html = await LF.exporter.buildStandaloneHtml();
      ok('standalone-html', html.length > 30000 && html.indexOf('new LF.engine.Renderer') > 0 && html.indexOf('</html>') > 0);
      // 用 srcdoc 真正执行一遍自包含播放器，确认它能独立渲染
      var ifr = document.createElement('iframe');
      ifr.style.cssText = 'width:240px;height:240px;position:fixed;left:-99999px;top:0;border:0';
      ifr.srcdoc = html; document.body.appendChild(ifr);
      await new Promise(function (r) { setTimeout(r, 1600); });
      var iw = ifr.contentWindow, ic = iw.document.getElementById('c');
      var ipc = document.createElement('canvas'); ipc.width = ipc.height = 20;
      var ipx = ipc.getContext('2d'); if (ic) ipx.drawImage(ic, 0, 0, 20, 20);
      var idt = ipx.getImageData(0, 0, 20, 20).data, ifill = 0;
      for (var m = 3; m < idt.length; m += 4) if (idt[m] > 8) ifill++;
      ok('standalone-runs', !!(iw.__RuiCPlayer && ic) && ifill > 20);
      ifr.remove();
      // 独立播放器必须尊重工程里的实时驱动开关
      var idleSaved = p.settings.idle;
      p.settings.idle = false;
      var htmlOff = await LF.exporter.buildStandaloneHtml();
      var ifr2 = document.createElement('iframe');
      ifr2.style.cssText = 'width:200px;height:200px;position:fixed;left:-99999px;top:0;border:0';
      ifr2.srcdoc = htmlOff; document.body.appendChild(ifr2);
      await new Promise(function (r) { setTimeout(r, 900); });
      var api2 = ifr2.contentWindow && ifr2.contentWindow.__RuiCPlayer;
      ok('standalone-settings', !!(api2 && api2.lastLive && api2.lastLive.ParamBreath === undefined && api2.lastLive.ParamMouthOpen === undefined));
      ifr2.remove();
      p.settings.idle = idleSaved;
      // 导出的播放器不能播放音频，但必须靠工程里的波形包络复现配音口型
      var savedAudio = p.audio;
      p.audio = { name: '测试配音', dataUrl: null, packedName: null, peaks: [1, 1, 1, 1] };
      var htmlVoice = await LF.exporter.buildStandaloneHtml();
      var ifr3 = document.createElement('iframe');
      ifr3.style.cssText = 'width:180px;height:180px;position:fixed;left:-99999px;top:0;border:0';
      ifr3.srcdoc = htmlVoice; document.body.appendChild(ifr3);
      await new Promise(function (r) { setTimeout(r, 900); });
      var api3 = ifr3.contentWindow && ifr3.contentWindow.__RuiCPlayer;
      ok('voice-lipsync', !!(api3 && api3.lastLive && api3.lastLive.ParamMouthOpen > .5));
      ifr3.remove();
      p.audio = savedAudio;
      ok('engine-bundle', typeof window.LF_ENGINE_SOURCE === 'string' && window.LF_ENGINE_SOURCE.indexOf('E.Renderer') > 0);
      var pkg = await LF.exporter.buildPackage();
      var names = pkg.files.map(function (f) { return f.name; });
      ok('pack-manifest', names.indexOf('manifest.json') >= 0);
      ok('pack-project', names.indexOf('project.json') >= 0);
      ok('pack-player', names.indexOf('player.html') >= 0);
      ok('pack-readme', names.indexOf('README.txt') >= 0);
      ok('pack-parts', names.filter(function (n) { return n.indexOf('parts/') === 0; }).length >= p.parts.length);
      var zp = LF.zip.read(await LF.zip.write(pkg.files).arrayBuffer());
      ok('pack-zip-roundtrip', JSON.parse(U.bytesText(zp['manifest.json'])).parts === p.parts.length && JSON.parse(U.bytesText(zp['project.json'])).format === 'ruic-studio-project');
      ok('pack-preview-png', zp['preview.png'] && zp['preview.png'][0] === 0x89 && zp['preview.png'][1] === 0x50);
      for (var s = 1; s <= 6; s++) {
        var htmlPanel = (LF.panels[s] && LF.panels[s].render()) || '';
        ok('panel-' + s, htmlPanel.length > 120);
      }
      // 单图自动分层：造一张带三个暗斑的测试图
      var test = document.createElement('canvas'); test.width = test.height = 256;
      var tc = test.getContext('2d'); tc.fillStyle = '#f7d9c8'; tc.fillRect(0, 0, 256, 256);
      [[92, 100], [164, 100], [128, 150]].forEach(function (q) { tc.fillStyle = '#302040'; tc.beginPath(); tc.ellipse(q[0], q[1], 12, 9, 0, 0, Math.PI * 2); tc.fill(); });
      var seg = await E.segment(test.toDataURL('image/png'), null, 'test.png');
      ok('segment-parts', seg.parts.length === 4 && seg.parts[1].sprites.closed && seg.parts[3].sprites.a);
      ok('segment-anchors', seg.anchors.eyeL.x < seg.anchors.eyeR.x);
      try { localStorage.setItem('ruic-studio-live', LF.localSnapshot()); } catch (e) { /* 空间不足时跳过 */ }
      // 拦截下载动作，验证导出按钮真的产出文件
      var captured = [], origDownload = U.download;
      U.download = function (blob, name) { captured.push({ blob: blob, name: name }); };
      try {
        await LF.exporter.exportYxavatar();
        await LF.exporter.exportMavatar();
        LF.exporter.exportJson();
      } finally { U.download = origDownload; }
      ok('export-yxavatar', captured.some(function (c) { return /\.yxavatar$/.test(c.name) && c.blob.size > 10000; }));
      ok('export-mavatar', captured.some(function (c) { return /\.mavatar$/.test(c.name) && c.blob.size > 1000; }));
      ok('export-json', captured.some(function (c) { return /\.json$/.test(c.name) && c.blob.size > 1000; }));
      var round = JSON.parse(JSON.stringify(p)); LF.exporter.normalize(round);
      ok('normalize-roundtrip', round.parts.length === p.parts.length && round.meta.name === p.meta.name);
    } catch (e) { failed.push('EXCEPTION:' + e.message); console.error(e); }
    var msg = 'SELFTEST ' + (failed.length ? 'FAIL ' : 'PASS ') + passed + '/' + (passed + failed.length) + (failed.length ? ' [' + failed.join(',') + ']' : '');
    window.__LF_SELFTEST_RESULT = msg;
    document.title = msg;
    var sEl = U.$('#status-left'); if (sEl) { sEl.textContent = msg; sEl.style.color = failed.length ? '#f2687c' : '#49d6a0'; }
    console.log('[selftest]', results.join(' | '), failed);
  }

  function boot() {
    // 运行异常直接显示在状态栏，便于用户与自动化验证察觉
    window.addEventListener('error', function (e) {
      var s = U.$('#status-left');
      if (s) { s.textContent = '⚠ 运行异常：' + e.message; s.style.color = '#f2687c'; }
      document.title = 'RuiC Studio · ERROR: ' + e.message;
      console.error('[RuiC Studio]', e.error || e.message);
    });
    window.addEventListener('unhandledrejection', function (e) {
      var s = U.$('#status-left');
      if (s) { s.textContent = '⚠ 异步异常：' + (e.reason && e.reason.message ? e.reason.message : e.reason); s.style.color = '#f2687c'; }
    });
    LF.state.staticMode = new URLSearchParams(location.search).has('static'); // 静态模式供自动化截图
    var saved = LF.loadLocal();
    LF.shell.decorate();
    LF.studio.initStage();
    LF.motion.init();
    wire();
    LF.setProject(saved || LF.createDemoProject(), saved ? '已恢复上次的工程' : '已载入示例角色「星野小偶」');
    if (LF.state.audioOmittedFromLocal)
      LF.toast('配音较大未随本机快照保留（波形仍在）；导入 .yxavatar 角色包可恢复配音', 'warn');
    if (LF.state.loadWarnings)
      LF.toast('上次的本机工程已自动修复 ' + LF.state.loadWarnings + ' 处异常', 'warn');
    LF.studio.setTool('select'); // setProject 已经触发统一刷新，此处不再重复重建
    U.$('#timeline-panel').classList.add('collapsed');
    window.__RuiCStudio = LF;
    requestAnimationFrame(frame);
    document.title = 'RuiC Studio · READY';
    if (new URLSearchParams(location.search).has('selftest')) selftest();
    console.log('%c✦ RuiC Studio 已就绪', 'color:#8b7cff;font-weight:bold');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
