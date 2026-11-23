/* RuiC Studio · 外壳 / 舞台交互 / 姿态控制台 / 阶段 1-3 面板 */
(function () {
  'use strict';
  var LF = window.LF, U = LF.utils, E = LF.engine;
  LF.panels = {};
  var S = (LF.shell = {});
  var T = (LF.studio = {});

  var STEPS = [
    { n: 1, name: '素材导入', sub: '一张图或示例角色', title: '放进一张图，剩下的交给我们',
      desc: '拖入 PNG / JPG / WebP 立绘，系统会在本机完成五官定位与分层。没有素材？先用内置示例角色把整条流程走一遍。', action: '试用示例角色' },
    { n: 2, name: '模型编辑', sub: '图层 / 锚点 / 网格', title: '把角色拆成能动的零件',
      desc: '在左侧调整图层顺序、可见性与透明度；在画布上拖动锚点、圈选新增部件，或用网格形变让发丝更柔软。', action: '圈选新部件' },
    { n: 3, name: '参数绑定', sub: '让零件听参数的话', title: '告诉每个零件该怎么动',
      desc: '点「一键自动绑定」即可获得一套可用的 Live2D 风格绑定；想更精细，就选中参数并拖动绑定曲线。', action: '一键自动绑定' },
    { n: 4, name: '动作表情', sub: '表情卡 / 时间轴', title: '给它一点性格',
      desc: '点表情卡立刻换脸，播放预设动作，双击时间轴添加眨眼、点头等一次性事件；导入配音可自动对口型。', action: '播放自然呼吸' },
    { n: 5, name: '实时预览', sub: '呼吸 / 视线 / 口型', title: '看看它活起来的样子',
      desc: '打开呼吸、眨眼、发丝物理与鼠标视线跟随；有麦克风就用真实音量驱动口型。纯净播放器可直接作为 OBS 浏览器源。', action: '打开纯净播放器' },
    { n: 6, name: '导出打包', sub: '角色包 / PNG / 视频', title: '打包带走，随时回来改',
      desc: '导出可重新编辑的 .yxavatar 角色包、透明 PNG、WebM 动画或独立 HTML 播放器。导出的工程还能重新打开继续编辑。', action: '导出角色包' }
  ];

  /* ------------------------------------------------------------ 外壳渲染 */
  S.decorate = function () {
    function put(id, html) { var el = U.$('#' + id); if (el) el.innerHTML = html; }
    put('act-undo', U.icon('undo')); put('act-redo', U.icon('redo'));
    put('act-save', U.icon('save') + '保存');
    put('act-import-project', U.icon('folder') + '打开工程');
    put('act-help', U.icon('help'));
    put('act-quick-export', U.icon('export') + '导出形象');
    put('prev-step', '← 上一步'); put('next-step', '下一步 →');
    put('tl-back', U.icon('reset')); put('tl-play', U.icon('play'));
    put('zoom-in', U.icon('zoomIn')); put('zoom-out', U.icon('zoomOut'));
    put('tl-audio', U.icon('mic') + '导入配音');
    put('tl-demo-audio', U.icon('music') + '示例口播包络');
    put('tl-addevent', U.icon('plus') + '添加事件');
    put('tl-clear', U.icon('trash') + '清空事件');
    put('try-param', U.icon('motion') + '试一试（自动往返）');
    put('save-expression', U.icon('smile') + '把当前姿态存为表情');
    U.$$('#tool-group .tool').forEach(function (b) {
      var map = { select: 'select', anchor: 'eye', polygon: 'polygon', warp: 'grid' };
      b.innerHTML = U.icon(map[b.dataset.tool]);
    });
    U.$('#prev-step').onclick = function () { LF.setStep(LF.state.step - 1); };
    U.$('#next-step').onclick = function () { LF.setStep(LF.state.step + 1); };
    U.$('#act-undo').onclick = LF.undo;
    U.$('#act-redo').onclick = LF.redo;
    U.$('#act-save').onclick = LF.saveLocal;
    U.$('#act-quick-export').onclick = function () { LF.setStep(6); };
    U.$('#act-import-project').onclick = function () { U.$('#file-json').click(); };
    U.$('#act-help').onclick = function () { S.showHelp(); };
    U.$('#project-name').onchange = function () {
      var v = this.value.trim() || '未命名形象';
      LF.mutate('重命名工程', function (p) { p.meta.name = v; });
    };
    U.$('#reset-pose').onclick = LF.resetPose;
    U.$$('#tool-group .tool').forEach(function (b) {
      b.onclick = function () { T.setTool(b.dataset.tool); };
    });
    U.$('#grid-step').onchange = function () {
      LF.setViewPref('grid', Number(this.value));
      S.refreshLight(); LF.bus.emit('stage');
    };
    U.$('#view-mode').onchange = function () { LF.state.view = this.value; LF.bus.emit('stage'); S.refreshLight(); };
    U.$('#bg-mode').onchange = function () {
      LF.setViewPref('background', this.value); S.updateStageBg(); S.refreshLight();
    };
    U.$('#zoom-in').onclick = function () { S.setZoom(LF.state.zoom + .15); };
    U.$('#zoom-out').onclick = function () { S.setZoom(LF.state.zoom - .15); };
    U.$('#fit-view').onclick = function () { LF.state.zoom = 1; LF.state.panX = 0; LF.state.panY = 0; S.applyStageTransform(); };
    U.$('#try-param').onclick = function () {
      if (LF.state.tryParam) { T.stopTry(); return; }
      var p = LF.project.params.filter(function (x) { return x.id === LF.state.bindingParam; })[0] || LF.project.params[0];
      LF.state.tryParam = { id: p.id, from: p.value, t0: performance.now() / 1000, span: 2.4 };
      LF.toast('正在试动「' + p.name + '」，再点一次停止', 'ok');
      this.innerHTML = U.icon('pause') + '停止试动';
    };
    U.$('#save-expression').onclick = function () {
      var name = '表情 ' + (LF.project.expressions.length + 1);
      var values = {};
      LF.project.params.forEach(function (p) { values[p.id] = p.value; });
      LF.mutate('保存表情', function (pj) {
        pj.expressions.push({ id: U.uid('ex'), name: name, emoji: '✨', values: values });
      });
      LF.setStep(4);
    };
    U.$('#file-image').onchange = function () { if (this.files[0]) T.importImage(this.files[0]); this.value = ''; };
    U.$('#file-images').onchange = function () { if (this.files.length) T.importLayers(Array.from(this.files)); this.value = ''; };
    U.$('#file-json').onchange = function () { if (this.files[0]) LF.exporter.importAny(this.files[0]); this.value = ''; };
    U.$('#file-audio').onchange = function () { if (this.files[0]) LF.motion.importAudio(this.files[0]); this.value = ''; };
  };

  S.showHelp = function () {
    var d = U.$('#help-dialog');
    U.$('#help-body').innerHTML =
      '<h3>这是一条六步流水线，不是一堆按钮</h3>' +
      '<p>顶部步骤条随时可以跳转；中央画布与右侧「姿态控制台」始终常驻，任何阶段拖滑杆都能立刻看到效果。做完一步点「下一步」即可。</p>' +
      '<h3>① 素材导入</h3><p>拖入一张正面立绘。程序在本机做亮度峰值定位与羽化切层，切出双眼和嘴；自动定位不准时点「补点五官」，依次点左眼、右眼、嘴巴。也可以一次导入多张已经分好层的透明 PNG。</p>' +
      '<h3>② 模型编辑</h3><p>图层自上而下叠放。工具条四个模式：<b>选择</b>拖动部件、<b>锚点</b>修正五官、<b>圈选</b>沿轮廓点出新部件、<b>网格</b>拖动形变控制点。滚轮缩放，按住 Alt 拖动平移。</p>' +
      '<h3>③ 参数绑定</h3><p>参数就是摇杆，绑定就是「摇杆动多少 → 零件动多少」。默认已自动绑定好；进阶用户可以拖动曲线、改通道与增益。头部三组角度参数由头部组统一处理，不必单独绑定。</p>' +
      '<h3>④ 动作表情</h3><p>表情是参数快照，动作是带关键帧的参数轨道。双击时间轴可添加眨眼 / 点头 / 摆尾等一次性事件；导入配音后口型跟随真实音量。</p>' +
      '<h3>⑤ 实时预览</h3><p>呼吸、随机眨眼、发丝物理、鼠标视线跟随、麦克风口型都可独立开关。纯净播放器会读取本机工程，可作为 OBS 浏览器源。</p>' +
      '<h3>⑥ 导出打包</h3><p><code>.yxavatar</code> 是可重新编辑的角色包（内含独立播放器）；另有透明 PNG、WebM、参考描述包、工程 JSON 与单文件 HTML 播放器。角色包与 JSON 都能重新导入继续改。</p>' +
      '<h3>隐私与边界</h3><p>素材、音频、工程只存在于浏览器内存与本机 localStorage，不上传。条带形变是二维近似，不等价于 Cubism 三角网格；单张图无法凭空补出被遮挡的背面内容。摄像头面部追踪需要 MediaPipe 运行时，本版本默认以鼠标视线跟随替代。</p>' +
      '<h3>快捷键</h3><p><code>Ctrl+Z</code> 撤销 · <code>Ctrl+Shift+Z</code> 重做 · <code>Ctrl+S</code> 保存 · <code>空格</code> 播放 / 暂停 · <code>1~6</code> 切换阶段</p>';
    if (!d.open) d.showModal();
    U.$$('[data-close]', d).forEach(function (b) { b.onclick = function () { d.close(); }; });
  };

  S.renderStepper = function () {
    var n = LF.state.step;
    U.$('#stepper').innerHTML = STEPS.map(function (s) {
      var cls = s.n === n ? 'active' : (s.n < n ? 'done' : '');
      return '<button class="step ' + cls + '" data-step="' + s.n + '">' +
        '<span class="num">' + (s.n < n ? U.icon('check', 14) : s.n) + '</span>' +
        '<span class="txt"><b>' + s.name + '</b><small>' + s.sub + '</small></span></button>';
    }).join('');
    U.$$('#stepper .step').forEach(function (b) {
      b.onclick = function () { LF.setStep(Number(b.dataset.step)); };
    });
  };

  S.renderGuide = function () {
    var s = STEPS[LF.state.step - 1];
    U.$('#guide-card').innerHTML =
      '<div class="guide-top">' + U.icon('spark', 13) + ' STEP ' + s.n + ' / 6 · 当前任务</div>' +
      '<h3>' + s.title + '</h3><p>' + s.desc + '</p>' +
      '<div class="guide-action"><button class="primary small" id="guide-action">' + U.icon('play', 13) + s.action + '</button></div>';
    U.$('#guide-action').onclick = function () {
      var p = LF.panels[LF.state.step];
      if (p && p.guide) p.guide();
    };
    U.$('#prev-step').disabled = LF.state.step === 1;
    U.$('#next-step').innerHTML = LF.state.step === 6 ? '完成 ✓' : '下一步 →';
    U.$('#next-step').onclick = function () {
      if (LF.state.step === 6) { LF.saveLocal(); LF.toast('制作流已完成，感谢使用 ✦', 'ok'); }
      else LF.setStep(LF.state.step + 1);
    };
  };

  S.renderTopActions = function () {
    var pill = U.$('#save-pill');
    pill.textContent = LF.state.dirty ? '● 未保存' : '本机工作区';
    pill.classList.toggle('dirty', !!LF.state.dirty);
    U.$('#project-name').value = LF.project.meta.name;
  };

  S.renderParamConsole = function () {
    var groups = {}, order = [];
    LF.project.params.forEach(function (p) {
      if (!groups[p.group]) { groups[p.group] = []; order.push(p.group); }
      groups[p.group].push(p);
    });
    U.$('#param-console').innerHTML = order.map(function (g) {
      return '<div class="param-group"><h4>' + U.esc(g) + '</h4>' + groups[g].map(function (p) {
        var step = (Math.abs(p.max - p.min) < 3 ? .01 : .5);
        return '<div class="param-row" data-param="' + U.esc(p.id) + '">' +
          '<div class="pr-head"><span>' + U.esc(p.name) + '</span><output>' + fmt(p.value, p) + '</output></div>' +
          '<input type="range" data-pid="' + U.esc(p.id) + '" min="' + p.min + '" max="' + p.max + '" step="' + step + '" value="' + p.value + '">' +
          '</div>';
      }).join('') + '</div>';
    }).join('');
    U.$$('#param-console input[type=range]').forEach(function (r) {
      // 滑杆拖动：按下时捕获快照，松开（change）时若有实际变化才提交一条历史，
      // 与「应用表情」等参数变更保持一致的撤销语义；拖动过程中不逐帧压栈。
      r.onpointerdown = function () { r._editSnap = LF.takeSnapshot(); r._editStart = Number(r.value); };
      r.oninput = function () {
        var v = Number(this.value), p = LF.project.params.filter(function (x) { return x.id === r.dataset.pid; })[0];
        LF.setParam(r.dataset.pid, v);
        var out = U.$$('.param-row output', U.$('#param-console')).filter(function (o) {
          return o.parentNode.parentNode.dataset.param === r.dataset.pid;
        })[0];
        if (out) out.textContent = fmt(v, p);
        LF.state.activeExpression = null;
        LF.state.dirty = true; S.renderTopActions();
      };
      r.onchange = function () {
        if (r._editSnap && Number(r.value) !== r._editStart) LF.pushSnapshot(r._editSnap, false);
        r._editSnap = null;
      };
    });
  };
  function fmt(v, p) {
    var s = (Math.abs(v) < 10 && p && Math.abs(p.max - p.min) < 3) ? Number(v).toFixed(2) : Number(v).toFixed(1);
    return s + (p && p.unit ? ' ' + p.unit : '');
  }
  S.refreshLight = function () {
    U.$$('#param-console input[type=range]').forEach(function (r) {
      var p = LF.project.params.filter(function (x) { return x.id === r.dataset.pid; })[0];
      if (!p) return;
      r.value = p.value;
      var out = U.$$('.param-row output', U.$('#param-console')).filter(function (o) {
        return o.parentNode.parentNode.dataset.param === p.id;
      })[0];
      if (out) out.textContent = fmt(p.value, p);
    });
    var bg = U.$('#bg-mode'); if (bg) bg.value = LF.project.settings.background;
    var gs = U.$('#grid-step'); if (gs) gs.value = String(LF.project.settings.grid || 0);
    var vm = U.$('#view-mode'); if (vm) vm.value = LF.state.view;
  };

  S.renderPanel = function () {
    var p = LF.panels[LF.state.step], root = U.$('#panel-body');
    if (!p) { root.innerHTML = ''; return; }
    root.innerHTML = p.render();
    if (p.bind) p.bind(root);
  };

  S.refresh = function () {
    if (!LF.project) return;
    LF.state.refreshCount = (LF.state.refreshCount || 0) + 1; // 供回归自检观察刷新次数
    S.renderStepper(); S.renderGuide(); S.renderPanel();
    S.renderParamConsole(); S.renderTopActions();
    S.fitStage(); S.updateStageBg(); S.refreshLight();
    if (LF.motion && LF.motion.refreshTimeline) LF.motion.refreshTimeline();
    LF.bus.emit('stage');
  };

  S.setZoom = function (z) {
    LF.state.zoom = U.clamp(z, .3, 4);
    S.applyStageTransform();
  };
  S.applyStageTransform = function () {
    var inner = U.$('#stage-inner');
    inner.style.transform = 'translate(' + LF.state.panX + 'px,' + LF.state.panY + 'px) scale(' + LF.state.zoom + ')';
    U.$('#zoom-label').textContent = Math.round(LF.state.zoom * 100) + '%';
  };
  S.fitStage = function () {
    var stage = U.$('#stage'), inner = U.$('#stage-inner');
    var w = LF.project.canvas.w, h = LF.project.canvas.h;
    var rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var scale = Math.min((rect.width - 46) / w, (rect.height - 46) / h);
    inner.style.width = Math.round(w * scale) + 'px';
    inner.style.height = Math.round(h * scale) + 'px';
    var a = U.$('#avatar'), o = U.$('#overlay');
    [a, o].forEach(function (c) {
      if (c.width !== w) c.width = w;
      if (c.height !== h) c.height = h;
    });
    S.applyStageTransform();
    U.$('#status-right').textContent = w + ' × ' + h + ' px · ' + LF.project.parts.length + ' 图层 · ' + LF.project.params.length + ' 参数';
  };
  S.updateStageBg = function () {
    var stage = U.$('#stage');
    stage.className = 'stage ' + (LF.project.settings.background || 'checker');
  };

  /* ------------------------------------------------------------ 导入 */
  T.importImage = async function (file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return LF.toast('请使用 PNG / JPG / WebP 图片', 'warn');
    LF.toast('正在本机定位五官并切层…');
    try {
      var dataUrl = await U.readFile(file, 'dataurl');
      var built = await E.segment(dataUrl, null, file.name);
      var pj = LF.createProject(built, file.name.replace(/\.[^.]+$/, '').slice(0, 30));
      pj.source.auto = built.auto;
      LF.clearHistory(); LF.setProject(pj, built.auto ? '自动定位成功，已生成可动形象' : '已生成形象（建议补点五官）');
      LF.setStep(1);
      if (!built.auto) LF.toast('五官自动定位不太确定，建议点「补点五官」', 'warn');
    } catch (e) { console.error(e); LF.toast('导入失败：' + e.message, 'err'); }
  };

  T.importLayers = async function (files) {
    // 与单图导入一致先校验类型：混选非图片时给出明确文件名，而不是等解码阶段
    // 整批失败并抛出难定位的"图片解码失败"。
    var bad = (files || []).filter(function (f) { return !/^image\/(png|jpeg|webp)$/.test(f.type); });
    if (bad.length) return LF.toast('多图导入只支持 PNG / JPG / WebP；已拒绝：' + bad.map(function (f) { return f.name; }).join('、'), 'warn');
    if (!files || !files.length) return;
    LF.toast('正在组装分层素材…');
    try {
      var urls = await Promise.all(files.map(function (f) { return U.readFile(f, 'dataurl'); }));
      var first = await E.loadImage(urls[0]);
      var base = E.imageCanvas(first, 1024), w = base.width, h = base.height;
      var parts = [];
      for (var i = urls.length - 1; i >= 0; i--) {
        var im = await E.loadImage(urls[i]);
        var src = E.layer(w, h, function (x) { x.drawImage(im, 0, 0, w, h); });
        var kind = i === 0 ? 'base' : 'custom';
        parts.push({
          id: U.uid('p'), name: files[i].name.replace(/\.[^.]+$/, '').slice(0, 22), kind: kind,
          group: i === 0 ? 'body' : 'head', src: src, sprites: {},
          x: 0, y: 0, w: w, h: h,
          pivot: { x: w / 2, y: h * .66 }, visible: true, opacity: 1, locked: false,
          warp: { enabled: false, points: [0, 0, 0, 0, 0] }
        });
      }
      var built = {
        canvas: { w: w, h: h },
        anchors: {
          head: { x: w * .5, y: h * .38 }, eyeL: { x: w * .36, y: h * .4 }, eyeR: { x: w * .64, y: h * .4 },
          mouth: { x: w * .5, y: h * .57 }, chin: { x: w * .5, y: h * .68 },
          headPivot: { x: w * .5, y: h * .66 }, bodyPivot: { x: w * .5, y: h * .95 }
        },
        parts: parts, source: { name: files[0].name, width: first.naturalWidth, height: first.naturalHeight, dataUrl: urls[0] }
      };
      LF.clearHistory(); LF.setProject(LF.createProject(built, '分层形象'), '已组装 ' + files.length + ' 个图层');
      LF.setStep(2);
    } catch (e) { LF.toast('分层导入失败：' + e.message, 'err'); }
  };

  T.useDemo = function () {
    LF.clearHistory(); LF.setProject(LF.createDemoProject(), '已载入示例角色「星野小偶」');
    LF.setStep(1);
  };

  /** 合并绑定：保留所有仍指向现存部件的用户绑定（含自定义参数与手调曲线），
   *  仅为「新增部件 + 尚未覆盖的 参数/通道」补默认绑定。
   *  重建分层只应更新图像与锚点，不该抹掉用户已做的调校。 */
  T.mergeBindings = function (existing, parts) {
    var ids = {};
    parts.forEach(function (q) { ids[q.id] = 1; });
    var kept = (existing || []).filter(function (b) { return !!ids[b.part]; });
    var covered = {};
    kept.forEach(function (b) { covered[b.part + '|' + b.param + '|' + b.channel] = 1; });
    var fresh = LF.defaultBindings(parts).filter(function (b) {
      var k = b.part + '|' + b.param + '|' + b.channel;
      if (covered[k]) return false;
      covered[k] = 1;
      return true;
    });
    return kept.concat(fresh);
  };

  T.resegment = async function (opts) {
    // opts.quiet：锚点拖拽结束时已由 pushSnapshot 提交过历史，此处只更新字段不再压栈
    if (!LF.project.source || !LF.project.source.dataUrl) return LF.toast('示例角色无需重新分层', 'warn');
    LF.toast('正在按新锚点重建分层…');
    var write = (opts && opts.quiet) ? LF.applyQuiet : LF.mutate;
    try {
      var built = await E.segment(LF.project.source.dataUrl, U.deep(LF.project.anchors), LF.project.source.name);
      var customs = LF.project.parts.filter(function (p) { return p.kind === 'custom'; });
      write('重建分层与绑定', function (pj) {
        // built.parts 是全新对象，整体替换会抹掉用户已调的可见性/透明度/位置/形变。
        // 按 id 继承这些字段，只换素材与几何。
        var old = {};
        pj.parts.forEach(function (q) { old[q.id] = q; });
        var rebuilt = built.parts.map(function (q) {
          var prev = old[q.id];
          if (!prev) return q;
          ['name', 'x', 'y', 'visible', 'opacity', 'locked', 'outline', 'sprites'].forEach(function (k) {
            if (prev[k] != null) q[k] = U.deep(prev[k]);
          });
          if (prev.warp) q.warp = U.deep(prev.warp);
          return q;
        });
        pj.parts = rebuilt.concat(customs);
        pj.anchors = built.anchors;
        pj.canvas.w = built.canvas.w; pj.canvas.h = built.canvas.h;
        pj.bindings = T.mergeBindings(pj.bindings, pj.parts);
      });
      LF.toast('分层已更新', 'ok');
    } catch (e) { LF.toast('重建失败：' + e.message, 'err'); }
  };

  /* ------------------------------------------------------------ 舞台交互 */
  T.setTool = function (tool) {
    LF.state.tool = tool;
    LF.state.showWarp = tool === 'warp';
    U.$$('#tool-group .tool').forEach(function (b) { b.classList.toggle('active', b.dataset.tool === tool); });
    var acts = U.$('#polygon-actions');
    if (tool !== 'polygon') { acts.hidden = true; LF.state.polygon = []; }
    else acts.hidden = false;
    var hints = {
      select: '选择：拖动可移动当前选中部件 · 滚轮缩放 · Alt+拖动平移',
      anchor: '锚点：拖动左眼 / 右眼 / 嘴 / 头部枢轴，松开后自动重建分层',
      polygon: '圈选：沿轮廓依次点击，完成后生成独立可动部件',
      warp: '网格形变：拖动青色控制点，让发丝 / 袖子产生柔软弯曲'
    };
    U.$('#stage-hint').textContent = hints[tool] || '';
    LF.bus.emit('stage');
  };

  function toCanvas(e) {
    var r = U.$('#avatar').getBoundingClientRect(), p = LF.project;
    return { x: (e.clientX - r.left) / r.width * p.canvas.w, y: (e.clientY - r.top) / r.height * p.canvas.h };
  }
  function clampAnchor(pt) {
    var c = LF.project.canvas;
    return { x: U.clamp(Math.round(pt.x), 0, c.w), y: U.clamp(Math.round(pt.y), 0, c.h) };
  }
  function nearestAnchor(pt) {
    var best = null, bd = 26;
    Object.keys(LF.project.anchors).forEach(function (k) {
      var a = LF.project.anchors[k], d = Math.hypot(a.x - pt.x, a.y - pt.y);
      if (d < bd) { bd = d; best = k; }
    });
    return best;
  }
  T.initStage = function () {
    var stage = U.$('#stage'), inner = U.$('#stage-inner');
    var drag = null;
    inner.addEventListener('pointerdown', function (e) {
      if (!LF.project) return;
      var pt = toCanvas(e);
      if (e.altKey) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: LF.state.panX, py: LF.state.panY }; inner.setPointerCapture(e.pointerId); return; }
      var tool = LF.state.tool;
      if (tool === 'polygon') {
        var np = [Math.round(pt.x), Math.round(pt.y)], pl = LF.state.polygon;
        // 相邻点去重（双击 / 手抖产生的零长度边），并限制点数防止病态多边形
        var last = pl[pl.length - 1];
        if (pl.length >= 512) LF.toast('轮廓点数已达上限（512）', 'warn');
        else if (!last || Math.hypot(last[0] - np[0], last[1] - np[1]) >= 2) pl.push(np);
        LF.bus.emit('stage'); return;
      }
      if (tool === 'anchor') {
        if (LF.state.anchorPick) {
          LF.project.anchors[LF.state.anchorPick] = clampAnchor(pt);
          var seq = ['eyeL', 'eyeR', 'mouth'], idx = seq.indexOf(LF.state.anchorPick);
          LF.state.anchorPick = idx < 2 ? seq[idx + 1] : null;
          if (!LF.state.anchorPick) { T.resegment(); U.$('#stage-hint').textContent = '三点定位完成，正在按新位置重建分层…'; }
          else U.$('#stage-hint').textContent = '请点击 ' + ({ eyeL: '左眼', eyeR: '右眼', mouth: '嘴巴' })[LF.state.anchorPick] + ' 的位置';
          LF.bus.emit('stage'); return;
        }
        var k = nearestAnchor(pt);
        if (k) { drag = { mode: 'anchor', key: k, snap: LF.takeSnapshot(), from: { x: LF.project.anchors[k].x, y: LF.project.anchors[k].y } }; inner.setPointerCapture(e.pointerId); }
        return;
      }
      if (tool === 'warp') {
        var sel = LF.project.parts.filter(function (p) { return p.id === LF.state.selectedPart; })[0];
        if (sel) {
          var snap = LF.takeSnapshot();
          sel.warp.enabled = true;
          drag = { mode: 'warp', part: sel, snap: snap, before: sel.warp.points.slice() }; inner.setPointerCapture(e.pointerId);
        }
        return;
      }
      // select：拖动当前部件
      var s2 = LF.project.parts.filter(function (p) { return p.id === LF.state.selectedPart; })[0];
      if (s2 && !s2.locked) {
        drag = { mode: 'move', part: s2, sx: pt.x, sy: pt.y, ox: s2.x, oy: s2.y, snap: LF.takeSnapshot() };
        inner.setPointerCapture(e.pointerId);
      }
    });
    inner.addEventListener('pointermove', function (e) {
      var pt = toCanvas(e);
      LF.state.pointer = { x: pt.x / LF.project.canvas.w, y: pt.y / LF.project.canvas.h };
      if (!drag) return;
      if (drag.mode === 'pan') {
        LF.state.panX = drag.px + (e.clientX - drag.sx);
        LF.state.panY = drag.py + (e.clientY - drag.sy);
        S.applyStageTransform();
      } else if (drag.mode === 'anchor') {
        var ap = clampAnchor(pt);
        LF.project.anchors[drag.key] = ap;
        // 同步眼睛 / 嘴部件的枢轴
        var map = { eyeL: 'p_eyeL', eyeR: 'p_eyeR', mouth: 'p_mouth' };
        var target = LF.project.parts.filter(function (p) { return p.id === map[drag.key]; })[0];
        if (target) target.pivot = ap;
        LF.bus.emit('stage');
      } else if (drag.mode === 'warp') {
        var p = drag.part, pts = p.warp.points;
        var idx = U.clamp(Math.round((pt.y - p.y) / p.h * (pts.length - 1)), 0, pts.length - 1);
        pts[idx] = Math.round(U.clamp(pt.x - (p.x + p.w / 2), -p.w / 2, p.w / 2));
        LF.bus.emit('stage');
      } else if (drag.mode === 'move') {
        drag.part.x = Math.round(drag.ox + (pt.x - drag.sx));
        drag.part.y = Math.round(drag.oy + (pt.y - drag.sy));
        LF.bus.emit('stage');
      }
    });
    function endDrag() {
      if (!drag) return;
      if (drag.mode === 'anchor') {
        var a = LF.project.anchors[drag.key] || {};
        if (a.x !== drag.from.x || a.y !== drag.from.y) {
          LF.pushSnapshot(drag.snap, false); // 只在真实位移时提交一次历史
          T.resegment({ quiet: true });
        }
      } else if (drag.mode === 'move') {
        if (drag.part.x !== drag.ox || drag.part.y !== drag.oy) LF.pushSnapshot(drag.snap);
      } else if (drag.mode === 'warp') {
        if (drag.before.some(function (v, i) { return v !== drag.part.warp.points[i]; })) LF.pushSnapshot(drag.snap);
      }
      drag = null;
    }
    inner.addEventListener('pointerup', endDrag);
    inner.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', function (e) {
      e.preventDefault(); S.setZoom(LF.state.zoom + (e.deltaY < 0 ? .1 : -.1));
    }, { passive: false });
    stage.addEventListener('dragover', function (e) { e.preventDefault(); U.$('#drop-overlay').classList.add('show'); });
    stage.addEventListener('dragleave', function (e) { if (e.target === stage) U.$('#drop-overlay').classList.remove('show'); });
    stage.addEventListener('drop', function (e) {
      e.preventDefault(); U.$('#drop-overlay').classList.remove('show');
      var f = e.dataTransfer.files[0]; if (f) T.importImage(f);
    });
    // 离开参数阶段时停止试动并回正，避免参数停在中途的正弦值上
    LF.bus.on('step', function (n) { if (n !== 3 && LF.state.tryParam) T.stopTry(); });
    U.$('#polygon-finish').onclick = T.finishPolygon;
    U.$('#polygon-cancel').onclick = function () { LF.state.polygon = []; LF.bus.emit('stage'); };
  };

  /** 为新圈选部件补一条发丝摆动绑定。
   * 按「该部件自身是否已有绑定」判断，而不是全工程是否存在 ParamSway，
   * 否则只要工程里有任意摆动绑定，后续所有新部件都会漏绑定。 */
  T.ensureSwayBinding = function (pj, partId) {
    var hasParam = pj.params.some(function (q) { return q.id === 'ParamSway'; });
    if (!hasParam) return null;
    var exists = pj.bindings.some(function (b) { return b.part === partId && b.param === 'ParamSway'; });
    if (exists) return null;
    var b = {
      id: U.uid('b'), param: 'ParamSway', part: partId, channel: 'warp', gain: 16,
      keys: [{ p: 0, v: -1 }, { p: 1, v: 1 }], easing: 'smooth'
    };
    pj.bindings.push(b);
    return b;
  };

  T.finishPolygon = async function () {
    var poly = LF.state.polygon;
    if (poly.length < 3) return LF.toast('至少点击 3 个点才能圈出部件', 'warn');
    // 零面积多边形（共线 / 重复点）会生成空部件却仍擦掉底图，必须拒绝
    var area2 = 0;
    for (var pi = 0; pi < poly.length; pi++) {
      var q1 = poly[pi], q2 = poly[(pi + 1) % poly.length];
      area2 += q1[0] * q2[1] - q2[0] * q1[1];
    }
    if (Math.abs(area2) < 4) return LF.toast('轮廓面积太小，请圈出更大的区域', 'warn');
    // 立即清空并置重入标志：函数是 async，await 之前不清空时双击会插入两个部件、
    // 并把底图擦两次。
    LF.state.polygon = [];
    if (T._finishingPolygon) return;
    T._finishingPolygon = true;
    var pj = LF.project, base = pj.parts.filter(function (p) { return p.kind === 'base'; })[0] || pj.parts[0];
    var name = U.$('#polygon-name').value.trim() || '新部件';
    LF.toast('正在裁切新部件…');
    try {
      var src = await E.cutPolygon(base.src, poly, pj.canvas.w, pj.canvas.h);
      var erased = await E.erasePolygon(base.src, poly, pj.canvas.w, pj.canvas.h);
      var ys = poly.map(function (p) { return p[1]; }), xs = poly.map(function (p) { return p[0]; });
      var cx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
      var pivot = { x: cx, y: Math.min.apply(null, ys) };
      LF.mutate('新增可动部件', function (p) {
        var b = p.parts.filter(function (q) { return q.id === base.id; })[0];
        if (b) b.src = erased;
        p.parts.push({
          id: U.uid('p'), name: name, kind: 'custom', group: 'head', src: src, sprites: {},
          x: 0, y: 0, w: p.canvas.w, h: p.canvas.h, pivot: pivot,
          visible: true, opacity: 1, locked: false, outline: U.deep(poly),
          warp: { enabled: false, points: [0, 0, 0, 0, 0] }
        });
        T.ensureSwayBinding(p, p.parts[p.parts.length - 1].id);
      });
      LF.state.polygon = []; T.setTool('select'); S.refresh();
      LF.toast('新部件「' + name + '」已加入图层', 'ok');
    } catch (e) { LF.toast('裁切失败：' + e.message, 'err'); }
    finally { T._finishingPolygon = false; }
  };

  /* ------------------------------------------------------------ 阶段 1 */
  LF.panels[1] = {
    guide: T.useDemo,
    render: function () {
      var p = LF.project, src = p.source;
      var info = src ?
        '<div class="card tight"><div class="field"><span>素材</span><b>' + U.esc(String(src.name || '').slice(0, 22)) + '</b></div>' +
        '<div class="field"><span>原始尺寸</span><span>' + U.esc(String(src.width)) + ' × ' + U.esc(String(src.height)) + '</span></div>' +
        '<div class="field"><span>工作画布</span><span>' + p.canvas.w + ' × ' + p.canvas.h + '</span></div>' +
        '<div class="field"><span>五官定位</span><span class="tag ' + (src.auto === false ? '' : 'on') + '">' + (src.auto === false ? '建议手动补点' : '自动完成') + '</span></div></div>' : '';
      return '<div class="section"><div class="section-title">开始 <span class="hint">素材只留在本机</span></div>' +
        '<div class="dropzone" id="dz"><div class="dz-icon">' + U.icon('image', 22) + '</div>' +
        '<b>把立绘拖到这里</b><span>PNG / JPG / WebP · 推荐正面、双眼清晰</span>' +
        '<div class="dz-actions">' +
        '<button class="primary full" id="pick-image">' + U.icon('import', 14) + '选择一张图片</button>' +
        '<button class="secondary full" id="pick-layers">' + U.icon('layers', 14) + '导入多张分层 PNG</button>' +
        '<button class="quiet full" id="use-demo">' + U.icon('spark', 14) + '试用内置示例角色</button>' +
        '</div></div></div>' + info +
        '<div class="section"><div class="section-title">五官修正</div>' +
        '<div class="card"><p class="note" style="margin:0 0 9px">自动定位不准？按顺序点三下即可覆盖。这一步决定眼睛与嘴巴的切层位置。</p>' +
        '<button class="secondary full" id="pick-anchors">' + U.icon('eye', 14) + '补点五官（左眼 → 右眼 → 嘴）</button>' +
        '<div class="divider"></div><button class="quiet full" id="re-segment">' + U.icon('reset', 14) + '按当前锚点重建分层</button></div></div>' +
        '<div class="card" style="background:rgba(45,212,191,.06);border-color:rgba(45,212,191,.25)">' +
        '<div class="section-title" style="margin-bottom:5px">已自动生成</div>' +
        '<div class="checklist"><div class="cl"><i>✓</i><span>' + p.parts.length + ' 个可独立运动的图层</span></div>' +
        '<div class="cl"><i>✓</i><span>闭眼 / A · I · O 口型差分</span></div>' +
        '<div class="cl"><i>✓</i><span>' + p.params.length + ' 个参数与 ' + p.bindings.length + ' 条默认绑定</span></div></div></div>';
    },
    bind: function (root) {
      var dz = U.$('#dz', root);
      dz.onclick = function (e) { if (e.target === dz || e.target.closest('.dz-icon')) U.$('#file-image').click(); };
      dz.addEventListener('dragover', function (e) { e.preventDefault(); dz.classList.add('hover'); });
      dz.addEventListener('dragleave', function () { dz.classList.remove('hover'); });
      dz.addEventListener('drop', function (e) {
        e.preventDefault(); dz.classList.remove('hover');
        if (e.dataTransfer.files[0]) T.importImage(e.dataTransfer.files[0]);
      });
      U.$('#pick-image', root).onclick = function (e) { e.stopPropagation(); U.$('#file-image').click(); };
      U.$('#pick-layers', root).onclick = function (e) { e.stopPropagation(); U.$('#file-images').click(); };
      U.$('#use-demo', root).onclick = function (e) { e.stopPropagation(); T.useDemo(); };
      U.$('#pick-anchors', root).onclick = function () {
        LF.state.anchorPick = 'eyeL'; T.setTool('anchor');
        U.$('#stage-hint').textContent = '请点击「左眼」的位置（画面左侧）';
        LF.toast('依次点击：左眼 → 右眼 → 嘴巴', 'ok');
      };
      U.$('#re-segment', root).onclick = T.resegment;
    }
  };

  /* ------------------------------------------------------------ 阶段 2 */
  function partKindLabel(k) {
    return ({ base: '底图', body: '身体', head: '脸部', eyeL: '左眼', eyeR: '右眼', mouth: '嘴巴', blush: '腮红', hairFront: '前发', hairBack: '后发', strand: '发丝', tail: '附属', custom: '自定义' })[k] || k;
  }
  LF.panels[2] = {
    guide: function () { T.setTool('polygon'); LF.toast('沿轮廓依次点击，完成后点「完成轮廓」', 'ok'); },
    render: function () {
      var p = LF.project, sel = p.parts.filter(function (x) { return x.id === LF.state.selectedPart; })[0] || p.parts[0];
      var list = p.parts.slice().reverse().map(function (x) {
        return '<div class="layer-item ' + (x.id === sel.id ? 'active' : '') + (!x.visible ? ' hidden-part' : '') + '" data-id="' + U.esc(x.id) + '">' +
          '<img class="thumb" src="' + U.esc(x.src) + '" alt="">' +
          '<div class="li-name">' + U.esc(x.name) + '<br><span class="li-kind">' + partKindLabel(x.kind) + ' · ' + x.group + '</span></div>' +
          '<button class="li-btn" data-act="vis" title="显示/隐藏">' + U.icon(x.visible ? 'eye' : 'eyeoff', 14) + '</button>' +
          '<button class="li-btn" data-act="del" title="移除">' + U.icon('trash', 13) + '</button></div>';
      }).join('');
      return '<div class="section"><div class="section-title">图层 <span class="hint">自上而下叠放 · 共 ' + p.parts.length + ' 层</span></div>' +
        '<div class="layer-list">' + list + '</div>' +
        '<div class="layer-tools"><button class="quiet small" id="layer-up">' + U.icon('up', 13) + '上移</button>' +
        '<button class="quiet small" id="layer-down">' + U.icon('down', 13) + '下移</button>' +
        '<button class="quiet small" id="layer-poly">' + U.icon('polygon', 13) + '圈选新部件</button></div></div>' +
        '<div class="section"><div class="section-title">选中部件属性</div><div class="card">' +
        '<label class="field"><span>名称</span><input id="part-name" type="text" value="' + U.esc(sel.name) + '" maxlength="22"></label>' +
        '<label class="field"><span>所属组</span><select id="part-group"><option value="head"' + (sel.group === 'head' ? ' selected' : '') + '>头部（跟随转头）</option><option value="body"' + (sel.group === 'body' ? ' selected' : '') + '>身体（跟随倾斜）</option></select></label>' +
        '<label class="field"><span>不透明度</span><input id="part-opacity" type="range" min="0" max="1" step="0.01" value="' + sel.opacity + '" style="width:110px"></label>' +
        '<label class="field"><span>锁定位置</span><span class="chk"><input id="part-locked" type="checkbox"' + (sel.locked ? ' checked' : '') + '> 锁定</span></label>' +
        '<label class="field"><span>网格形变</span><span class="chk"><input id="part-warp" type="checkbox"' + (sel.warp.enabled ? ' checked' : '') + '> 启用</span></label>' +
        '<div class="field-row"><button class="quiet small" id="warp-reset">重置形变</button><button class="quiet small" id="part-isolate">单独查看</button></div>' +
        '<p class="note">枢轴：(' + Math.round(sel.pivot.x) + ', ' + Math.round(sel.pivot.y) + ')。拖动类部件以枢轴为旋转中心。</p>' +
        '</div></div>' +
        '<div class="section"><div class="section-title">画布辅助</div><div class="card tight">' +
        '<p class="note" style="margin:0">工具条可切换 <b>5 / 10 / 25 / 50 / 100px</b> 坐标网格；滚轮缩放，按住 <b>Alt</b> 拖动平移。圈选部件会把该区域从底图擦除，避免移动时出现重影。</p></div></div>';
    },
    bind: function (root) {
      function sel() { return LF.project.parts.filter(function (x) { return x.id === LF.state.selectedPart; })[0]; }
      U.$$('.layer-item', root).forEach(function (item) {
        item.onclick = function (e) {
          var act = e.target.closest('[data-act]');
          var id = item.dataset.id;
          if (act && act.dataset.act === 'vis') {
            LF.mutate('切换图层可见性', function (p) {
              var t = p.parts.filter(function (x) { return x.id === id; })[0]; if (t) t.visible = !t.visible;
            }); return;
          }
          if (act && act.dataset.act === 'del') {
            if (LF.project.parts.length <= 1) return LF.toast('至少保留一个图层', 'warn');
            LF.mutate('移除图层', function (p) {
              p.parts = p.parts.filter(function (x) { return x.id !== id; });
              p.bindings = p.bindings.filter(function (b) { return b.part !== id; });
            });
            return; // 选中态由 LF.ensureSelection 在刷新之前统一回退
          }
          LF.state.selectedPart = id; S.renderPanel();
        };
      });
      function move(delta) {
        var p = LF.project, i = p.parts.findIndex(function (x) { return x.id === LF.state.selectedPart; });
        var j = i + delta;
        if (i < 0 || j < 0 || j >= p.parts.length) return;
        LF.mutate('调整图层顺序', function (pj) { var t = pj.parts[i]; pj.parts[i] = pj.parts[j]; pj.parts[j] = t; });
      }
      U.$('#layer-up', root).onclick = function () { move(1); };
      U.$('#layer-down', root).onclick = function () { move(-1); };
      U.$('#layer-poly', root).onclick = function () { T.setTool('polygon'); };
      var pn = U.$('#part-name', root);
      pn.onchange = function () { var v = this.value.trim() || '部件'; LF.mutate('重命名部件', function (p) { sel().name = v; }); };
      U.$('#part-group', root).onchange = function () { var v = this.value; LF.mutate('修改所属组', function () { sel().group = v; }); };
      var op = U.$('#part-opacity', root);
      if (op) {
        op.onpointerdown = function () { op._snap = LF.takeSnapshot(); op._start = Number(op.value); };
        op.oninput = function () { var v = Number(this.value); sel().opacity = v; LF.state.dirty = true; LF.requestRender(); };
        op.onchange = function () {
          if (op._snap && Number(op.value) !== op._start) LF.pushSnapshot(op._snap, false);
          op._snap = null;
        };
      }
      U.$('#part-locked', root).onchange = function () { var v = this.checked; LF.mutate('锁定部件', function () { sel().locked = v; }); };
      U.$('#part-warp', root).onchange = function () { var v = this.checked; LF.mutate('启用网格形变', function () { sel().warp.enabled = v; }); T.setTool(v ? 'warp' : 'select'); };
      U.$('#warp-reset', root).onclick = function () { LF.mutate('重置形变', function () { sel().warp.points = [0, 0, 0, 0, 0]; }); LF.bus.emit('stage'); };
      U.$('#part-isolate', root).onclick = function () {
        LF.state.isolate = LF.state.isolate ? null : LF.state.selectedPart;
        LF.state.view = LF.state.isolate ? 'isolate' : 'animate';
        U.$('#view-mode').value = LF.state.view; LF.bus.emit('stage');
      };
    }
  };

  /* ------------------------------------------------------------ 阶段 3 */
  /** 修改参数范围的唯一入口：校验、钳制、缓存失效一次做完 */
  T.applyParamRange = function (pj, id, mn, mx, df) {
    mn = Number(mn); mx = Number(mx);
    if (!isFinite(mn) || !isFinite(mx) || mn >= mx) return false;
    var q = (pj.params || []).filter(function (x) { return x.id === id; })[0];
    if (!q) return false;
    q.min = mn; q.max = mx;
    var d = Number(df);
    q.def = U.clamp(isFinite(d) ? d : (mn + mx) / 2, mn, mx);
    q.value = U.clamp(isFinite(q.value) ? q.value : q.def, mn, mx);
    // 缩窄范围时同步钳制表情快照与动作轨道：否则内存里是旧值、normalize 后才被
    // 钳死，用户再放大范围也回不去，表情幅度静默丢失。
    (pj.expressions || []).forEach(function (ex) {
      if (ex.values && ex.values[id] != null) ex.values[id] = U.clamp(Number(ex.values[id]) || 0, mn, mx);
    });
    (pj.motions || []).forEach(function (mo) {
      (mo.tracks || []).forEach(function (tr) {
        if (tr.param !== id) return;
        (tr.keys || []).forEach(function (k) { k.v = U.clamp(Number(k.v) || 0, mn, mx); });
      });
    });
    E.invalidate(pj);
    return true;
  };

  var CHANNELS = [
    ['x', '水平位移 px'], ['y', '垂直位移 px'], ['rotate', '旋转 °'], ['scaleX', '横向缩放'],
    ['scaleY', '纵向缩放'], ['alpha', '透明度'], ['eyeOpen', '眼睛开合'], ['mouth', '张嘴'],
    ['mouthForm', '口型 A/I/O'], ['warp', '网格形变']
  ];
  function drawCurve(canvas, b) {
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 220, h = canvas.clientHeight || 92;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var x = canvas.getContext('2d'); x.scale(dpr, dpr); x.clearRect(0, 0, w, h);
    var pad = 10, W = w - pad * 2, H = h - pad * 2;
    x.strokeStyle = 'rgba(120,140,190,.18)'; x.lineWidth = 1;
    for (var i = 0; i <= 4; i++) {
      x.beginPath(); x.moveTo(pad, pad + H * i / 4); x.lineTo(pad + W, pad + H * i / 4); x.stroke();
      x.beginPath(); x.moveTo(pad + W * i / 4, pad); x.lineTo(pad + W * i / 4, pad + H); x.stroke();
    }
    x.strokeStyle = 'rgba(120,140,190,.4)'; x.setLineDash([3, 4]);
    x.beginPath(); x.moveTo(pad, pad + H / 2); x.lineTo(pad + W, pad + H / 2); x.stroke(); x.setLineDash([]);
    var pts = b.keys.slice().sort(function (a, c) { return a.p - c.p; });
    var toXY = function (k) { return { x: pad + W * k.p, y: pad + H * (1 - (k.v + 1) / 2) }; };
    x.strokeStyle = '#8b7cff'; x.lineWidth = 2.2; x.lineJoin = 'round'; x.beginPath();
    pts.forEach(function (k, i) { var q = toXY(k); if (i === 0) x.moveTo(q.x, q.y); else x.lineTo(q.x, q.y); });
    x.stroke();
    pts.forEach(function (k) {
      var q = toXY(k); x.beginPath(); x.arc(q.x, q.y, 4.5, 0, Math.PI * 2);
      x.fillStyle = '#fff'; x.fill(); x.strokeStyle = '#6d5bf0'; x.lineWidth = 2; x.stroke();
    });
    canvas._geo = { pad: pad, W: W, H: H, toXY: toXY };
  }
  LF.panels[3] = {
    guide: function () {
      LF.mutate('一键自动绑定', function (p) { p.bindings = LF.defaultBindings(p.parts); });
      LF.toast('已生成 ' + LF.project.bindings.length + ' 条默认绑定', 'ok');
    },
    render: function () {
      var p = LF.project;
      var active = LF.state.bindingParam || p.params[0].id;
      var param = p.params.filter(function (x) { return x.id === active; })[0] || p.params[0];
      var chips = p.params.map(function (x) {
        return '<button class="param-chip ' + (x.id === param.id ? 'active' : '') + '" data-pchip="' + U.esc(x.id) + '">' + U.esc(x.name) + '</button>';
      }).join('');
      var bs = p.bindings.filter(function (b) { return b.param === param.id; });
      var cards = bs.length ? bs.map(function (b) {
        var part = p.parts.filter(function (q) { return q.id === b.part; })[0];
        var opts = p.parts.map(function (q) { return '<option value="' + U.esc(q.id) + '"' + (q.id === b.part ? ' selected' : '') + '>' + U.esc(q.name) + '</option>'; }).join('');
        var chs = CHANNELS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === b.channel ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('');
        return '<div class="binding-item ' + (LF.state.bindingSelected === b.id ? 'selected' : '') + '" data-bid="' + U.esc(b.id) + '">' +
          '<div class="binding-head"><span class="b-name">' + U.icon('motion', 13) + ' ' + U.esc(part ? part.name : '已移除部件') + '</span>' +
          '<button class="li-btn" data-bdel="' + U.esc(b.id) + '" title="删除绑定">' + U.icon('trash', 13) + '</button></div>' +
          '<label class="field"><span>目标部件</span><select data-bf="part">' + opts + '</select></label>' +
          '<label class="field"><span>通道</span><select data-bf="channel">' + chs + '</select></label>' +
          '<label class="field"><span>增益</span><input type="number" data-bf="gain" step="0.1" value="' + b.gain + '" style="width:78px"></label>' +
          '<label class="field"><span>插值</span><select data-bf="easing"><option value="smooth"' + (b.easing === 'smooth' ? ' selected' : '') + '>平滑</option><option value="linear"' + (b.easing === 'linear' ? ' selected' : '') + '>线性</option></select></label>' +
          '<div class="curve-wrap"><canvas data-curve="' + U.esc(b.id) + '"></canvas></div>' +
          '<p class="note" style="margin:0">横轴＝参数 ' + param.min + ' → ' + param.max + '，纵轴＝输出。拖动白点改曲线，双击添加，右键删除。</p></div>';
      }).join('') : '<div class="card tight"><p class="note" style="margin:0">这个参数还没有绑定。角度类参数由头部 / 身体组统一处理；其余参数可点下方按钮新增。</p></div>';
      return '<div class="section"><div class="section-title">参数 <span class="hint">点选后编辑它的绑定</span></div><div class="param-pick">' + chips + '</div>' +
        '<div class="card tight"><label class="field"><span>范围</span><span>' +
        '<input type="number" id="pmin" value="' + param.min + '" step="0.5" style="width:62px"> ~ ' +
        '<input type="number" id="pmax" value="' + param.max + '" step="0.5" style="width:62px"></span></label>' +
        '<label class="field"><span>默认值</span><input type="number" id="pdef" value="' + param.def + '" step="0.1" style="width:78px"></label>' +
        '<div class="field-row"><button class="quiet small" id="apply-param">应用范围</button><button class="quiet small" id="try-this">试一试</button></div></div></div>' +
        '<div class="section"><div class="section-title">绑定曲线 <span class="hint">' + bs.length + ' 条</span></div>' + cards +
        '<button class="secondary full" id="add-binding">' + U.icon('plus', 13) + '新增一条绑定</button></div>' +
        '<div class="section"><div class="section-title">批量与自定义</div><div class="card">' +
        '<button class="primary full" id="auto-bind">' + U.icon('spark', 14) + '一键自动绑定全部图层</button>' +
        '<div class="divider"></div><div class="field"><input id="new-param-name" type="text" placeholder="新参数名称" style="flex:1"><button class="quiet small" id="new-param">新增</button></div>' +
        '<p class="note">自定义参数同样可以绑定曲线，用来驱动原创部件。参数保存前会校验范围，非法值自动回退。</p></div></div>';
    },
    bind: function (root) {
      var p = LF.project;
      var active = LF.state.bindingParam || p.params[0].id;
      var param = p.params.filter(function (x) { return x.id === active; })[0] || p.params[0];
      U.$$('[data-pchip]', root).forEach(function (b) {
        b.onclick = function () { LF.state.bindingParam = b.dataset.pchip; S.renderPanel(); };
      });
      U.$('#apply-param', root).onclick = function () {
        var mn = Number(U.$('#pmin', root).value), mx = Number(U.$('#pmax', root).value), df = U.$('#pdef', root).value;
        if (!isFinite(mn) || !isFinite(mx) || mn >= mx) return LF.toast('参数范围无效，未修改', 'warn');
        LF.mutate('修改参数范围', function (pj) { T.applyParamRange(pj, param.id, mn, mx, df); });
        LF.toast('参数范围已更新', 'ok');
      };
      U.$('#try-this', root).onclick = function () {
        if (LF.state.tryParam) T.stopTry();
        LF.state.tryParam = { id: param.id, from: param.value, t0: performance.now() / 1000, span: 2.2 };
        LF.toast('试动「' + param.name + '」中', 'ok');
      };
      U.$('#add-binding', root).onclick = function () {
        var part = LF.state.selectedPart || p.parts[0].id;
        var keys = (param.min < 0) ? [{ p: 0, v: -1 }, { p: 1, v: 1 }] : [{ p: 0, v: 0 }, { p: 1, v: 1 }];
        LF.mutate('新增绑定', function (pj) {
          pj.bindings.push({ id: U.uid('b'), param: param.id, part: part, channel: param.id.indexOf('Eye') >= 0 ? 'eyeOpen' : 'x', gain: 10, keys: keys, easing: 'smooth' });
        });
        LF.toast('已新增绑定，记得选一个通道', 'ok');
      };
      U.$('#auto-bind', root).onclick = function () { LF.panels[3].guide(); };
      U.$('#new-param', root).onclick = function () {
        var name = U.$('#new-param-name', root).value.trim();
        if (!name) return LF.toast('请先填写参数名称', 'warn');
        var id = 'ParamCustom_' + U.uid('c').slice(-4);
        LF.mutate('新增自定义参数', function (pj) {
          pj.params.push({ id: id, name: name, group: '自定义', min: -1, max: 1, def: 0, value: 0, unit: '' });
        });
        LF.state.bindingParam = id;
        LF.toast('新参数「' + name + '」已加入右侧控制台', 'ok');
      };
      U.$$('[data-bdel]', root).forEach(function (b) {
        b.onclick = function (e) {
          e.stopPropagation();
          var id = b.dataset.bdel;
          LF.mutate('删除绑定', function (pj) { pj.bindings = pj.bindings.filter(function (x) { return x.id !== id; }); });
        };
      });
      U.$$('.binding-item', root).forEach(function (item) {
        var id = item.dataset.bid;
        var b = p.bindings.filter(function (x) { return x.id === id; })[0];
        if (!b) return;
        item.onclick = function () { LF.state.bindingSelected = id; LF.state.selectedPart = b.part; S.renderPanel(); };
        U.$$('[data-bf]', item).forEach(function (f) {
          f.onchange = function () {
            var key = f.dataset.bf, v = key === 'gain' ? Number(f.value) : f.value;
            if (key === 'gain' && !isFinite(v)) return LF.toast('增益必须是数字', 'warn');
            LF.mutate('修改绑定', function (pj) {
              var t = pj.bindings.filter(function (x) { return x.id === id; })[0]; if (t) t[key] = v;
            });
          };
        });
        var cv = U.$('[data-curve]', item);
        if (!cv) return;
        drawCurve(cv, b);
        var dragIdx = -1;
        function pos(e) {
          var r = cv.getBoundingClientRect();
          return { x: e.clientX - r.left, y: e.clientY - r.top };
        }
        function toData(q) {
          var g = cv._geo;
          return { p: U.clamp((q.x - g.pad) / g.W, 0, 1), v: U.clamp(1 - (q.y - g.pad) / g.H * 2, -1, 1) };
        }
        cv.onpointerdown = function (e) {
          e.stopPropagation();
          var q = pos(e), g = cv._geo, best = -1, bd = 13;
          b.keys.forEach(function (k, i) { var xy = g.toXY(k), d = Math.hypot(xy.x - q.x, xy.y - q.y); if (d < bd) { bd = d; best = i; } });
          if (best >= 0) {
            dragIdx = best;
            // 与滑块 / 形变拖拽一致：按下取快照，松开有变化才压栈
            cv._editSnap = LF.takeSnapshot();
            cv.setPointerCapture(e.pointerId);
          }
        };
        cv.onpointermove = function (e) {
          if (dragIdx < 0) return;
          var d = toData(pos(e));
          b.keys[dragIdx].p = U.clamp(d.p, 0, 1); b.keys[dragIdx].v = U.clamp(d.v, -1, 1);
          drawCurve(cv, b); LF.state.dirty = true; LF.bus.emit('stage');
        };
        cv.onpointerup = function () {
          if (dragIdx >= 0) {
            dragIdx = -1;
            if (cv._editSnap) { LF.pushSnapshot(cv._editSnap, false); cv._editSnap = null; }
            LF.bus.emit('change', '编辑曲线');
          }
        };
        cv.ondblclick = function (e) {
          e.stopPropagation(); var d = toData(pos(e));
          LF.mutate('新增曲线控制点', function () { b.keys.push({ p: d.p, v: d.v }); });
          drawCurve(cv, b);
        };
        cv.oncontextmenu = function (e) {
          e.preventDefault(); e.stopPropagation();
          var q = pos(e), g = cv._geo, best = -1, bd = 13;
          b.keys.forEach(function (k, i) { var xy = g.toXY(k), d = Math.hypot(xy.x - q.x, xy.y - q.y); if (d < bd) { bd = d; best = i; } });
          if (best >= 0 && b.keys.length > 2) {
            LF.mutate('删除曲线控制点', function () { b.keys.splice(best, 1); });
            drawCurve(cv, b);
          }
        };
      });
    }
  };

  T.stopTry = function () {
    var t = LF.state.tryParam;
    if (t) LF.setParam(t.id, t.from, true);
    LF.state.tryParam = null;
    var b = U.$('#try-param'); if (b) b.innerHTML = U.icon('motion') + '试一试（自动往返）';
    S.refreshLight();
  };
})();
