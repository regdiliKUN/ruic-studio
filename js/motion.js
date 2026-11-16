/* RuiC Studio · 阶段 4-6 / 时间轴 / 音频口型 / 实时驱动 */
(function () {
  'use strict';
  var LF = window.LF, U = LF.utils, E = LF.engine;
  var M = (LF.motion = {});
  var EVENT_TYPES = [
    ['blink', '眨眼'], ['nod', '点头'], ['tilt', '歪头'], ['sway', '摆尾 / 发丝'], ['expression', '表情']
  ];
  M.eventType = 'blink';
  M.eventExpressionId = null; // 表情事件的目标表情，默认取当前/第一个
  M.demoEnvelope = false;
  M.audioEl = null;
  M.mic = null;
  M._blinkNext = 0;
  M._blinkEnd = 0;
  var actx = null, anAudio = null, anMic = null, bufAudio = null, bufMic = null, audioSrc = null;
  function ac() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function rms(an, buf) {
    if (!an || !buf) return 0;
    an.getByteTimeDomainData(buf);
    var s = 0;
    for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; s += v * v; }
    return Math.min(1, Math.sqrt(s / buf.length) * 4.2);
  }

  /* ------------------------------------------------------------ 实时驱动 */
  M.computeLive = function (now) {
    var p = LF.project, s = p.settings, live = {};
    var enabled = LF.state.step >= 4 || LF.state.playing || LF.state.forceLive;
    if (!enabled || !s.idle) return live;
    var t = now, gain = E.clampNum(s.lipSyncGain, 0, 10, 1.5);
    if (s.breath) live.ParamBreath = .35 + .3 * Math.sin(t * 1.6);
    if (s.sway) {
      live.ParamSway = Math.sin(t * 1.1) * .45 + Math.sin(t * 2.3) * .12;
      live.ParamTail = Math.sin(t * .9 + 1) * .55;
    }
    // 与 E.liveFor（三个导出成品共用）保持同一开关语义：未显式关闭即开启。
    // 否则手改 / 未归一化工程里，工作台预览不跟随视线而导出的播放器跟随，
    // 「预览即所得」被破坏。
    if (s.gaze !== false && s.mouse !== false) {
      live.ParamGazeX = U.clamp((LF.state.pointer.x - .5) * 2, -1, 1);
      live.ParamGazeY = U.clamp((LF.state.pointer.y - .5) * 2, -1, 1);
    }
    if (s.blink) {
      if (!M._blinkNext) M._blinkNext = t + 2.2;
      if (t > M._blinkNext) { M._blinkEnd = t + .16; M._blinkNext = t + 2.4 + Math.random() * 3.2; }
      if (t < M._blinkEnd) { live.ParamEyeLOpen = .04; live.ParamEyeROpen = .04; }
    }
    // 音源优先级：麦克风 > 示例包络 > 正在播放的真实配音 > 离线波形包络。
    // 最后一路让「本机快照剥离配音后重新打开」以及导出的播放器都能继续对口型。
    var level = 0, offline = false;
    if (M.mic) level = rms(anMic, bufMic);
    else if (M.demoEnvelope) level = Math.max(0, Math.sin(t * 8.1) * .55 + Math.sin(t * 13.7) * .22) * .8;
    else if (M.audioEl && !M.audioEl.paused && anAudio) level = rms(anAudio, bufAudio);
    else if (LF.state.playing) offline = true;
    var mouth = offline ? E.voiceLevel(p, LF.state.time || 0, gain) : U.clamp(level * gain, 0, 1);
    LF.state.audioLevel = mouth;
    if (mouth > .005) live.ParamMouthOpen = mouth;
    return live;
  };

  /* ------------------------------------------- 音频元素与工程状态同步 */
  /** 把当前音频元素接到分析器；AudioContext 不可用或已连接时安静跳过 */
  function wireAudio() {
    if (!M.audioEl || anAudio) return false;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    try {
      var ctx = ac();
      audioSrc = ctx.createMediaElementSource(M.audioEl);
      anAudio = ctx.createAnalyser(); anAudio.fftSize = 1024;
      bufAudio = new Uint8Array(anAudio.fftSize);
      audioSrc.connect(anAudio); anAudio.connect(ctx.destination);
      return true;
    } catch (e) { audioSrc = null; anAudio = null; bufAudio = null; return false; }
  }
  function dropAudio() {
    if (M.audioEl) { try { M.audioEl.pause(); } catch (e) { } }
    try { if (audioSrc) audioSrc.disconnect(); if (anAudio) anAudio.disconnect(); } catch (e) { }
    M.audioEl = null; audioSrc = null; anAudio = null; bufAudio = null;
  }
  /** 撤销 / 重做 / 回导 / 载入都会替换工程对象，音频元素必须跟着换，
   *  否则会出现「工程里已没有配音却还在放旧音频」或「回导了配音却不能播放」。 */
  M.syncAudioElement = function () {
    var a = LF.project && LF.project.audio;
    var url = a && typeof a.dataUrl === 'string' && a.dataUrl ? a.dataUrl : null;
    if (M.audioEl && (!url || M.audioEl._dataUrl !== url)) dropAudio();
    if (!url || M.audioEl || typeof Audio === 'undefined') return;
    try {
      var el = new Audio(url);
      el.preload = 'auto'; el._dataUrl = url;
      M.audioEl = el;
    } catch (e) { M.audioEl = null; }
  };

  /* ------------------------------------------------------------ 音频 */
  M.importAudio = async function (file) {
    LF.toast('正在解码配音…');
    try {
      var dataUrl = await U.readFile(file, 'dataurl');
      var arr = U.dataUrlBytes(dataUrl).buffer;
      var ctx = ac();
      var audioBuf = await ctx.decodeAudioData(arr.slice(0));
      var ch = audioBuf.getChannelData(0), N = 500, peaks = [];
      for (var i = 0; i < N; i++) {
        var a = Math.floor(i * ch.length / N), b = Math.floor((i + 1) * ch.length / N), mx = 0;
        for (var j = a; j < b; j += Math.max(1, Math.floor((b - a) / 60))) mx = Math.max(mx, Math.abs(ch[j]));
        peaks.push(mx);
      }
      dropAudio();
      var el = new Audio(dataUrl); el.preload = 'auto'; el._dataUrl = dataUrl;
      M.audioEl = el; M.demoEnvelope = false;
      wireAudio();
      LF.mutate('导入配音', function (p) {
        p.audio = { name: file.name, dataUrl: dataUrl, packedName: null, peaks: peaks };
        p.timeline.duration = Math.min(60, Math.max(6, Math.round(audioBuf.duration)));
      });
      LF.toast('配音已导入，时间轴按音频长度对齐', 'ok');
    } catch (e) { console.error(e); LF.toast('音频解码失败：' + e.message, 'err'); }
  };
  M.useDemoEnvelope = function () {
    M.demoEnvelope = !M.demoEnvelope;
    if (M.audioEl) M.audioEl.pause();
    LF.toast(M.demoEnvelope ? '已开启程序化口播包络，播放即可看到口型' : '已关闭示例包络', 'ok');
    M.refreshTimeline();
  };
  M.toggleMic = async function () {
    if (M.mic) {
      M.mic.getTracks().forEach(function (t) { t.stop(); }); M.mic = null;
      LF.toast('麦克风已关闭', 'ok'); return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return LF.toast('当前环境不支持麦克风', 'warn');
    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      var ctx = ac(), src = ctx.createMediaStreamSource(stream);
      anMic = ctx.createAnalyser(); anMic.fftSize = 1024; bufMic = new Uint8Array(anMic.fftSize);
      src.connect(anMic); // 不连到 destination，避免啸叫
      M.mic = stream;
      LF.toast('麦克风已开启，音量将驱动口型', 'ok');
    } catch (e) { LF.toast('无法访问麦克风：' + e.message, 'err'); }
    M.refreshTimeline();
  };
  M.syncAudio = function () {
    if (!M.audioEl) return;
    var d = LF.project.timeline.duration || 10;
    if (LF.state.playing) {
      wireAudio(); // 回导 / 撤销后重建的元素在首次播放时才接分析器，避免无手势创建 AudioContext
      if (Math.abs(M.audioEl.currentTime - LF.state.time) > .28 || M.audioEl.paused) {
        try { M.audioEl.currentTime = LF.state.time % d; } catch (e) { }
        M.audioEl.play().catch(function () { });
      }
    } else M.audioEl.pause();
  };

  /* ------------------------------------------------------------ 播放控制 */
  M.play = function () { LF.state.playing = true; M.syncAudio(); };
  M.pause = function () { LF.state.playing = false; if (M.audioEl) M.audioEl.pause(); };
  M.toggle = function () { LF.state.playing ? M.pause() : M.play(); M.refreshTimeline(); };
  M.playMotion = function (id) {
    var m = LF.project.motions.filter(function (x) { return x.id === id; })[0];
    LF.state.activeMotion = id; LF.state.time = 0; M.play();
    LF.toast('播放动作「' + (m ? m.name : '') + '」', 'ok');
    M.refreshTimeline();
  };

  /* ------------------------------------------------------------ 时间轴绘制 */
  function tlGeom(cv) {
    return { w: cv.clientWidth, h: cv.clientHeight, ruler: 22, wave: 34, events: 30, motion: 28 };
  }
  M.drawTimeline = function () {
    var cv = U.$('#timeline'); if (!cv || !LF.project) return;
    var g = tlGeom(cv), dpr = window.devicePixelRatio || 1;
    if (!g.w || !g.h) return;
    if (cv.width !== Math.round(g.w * dpr) || cv.height !== Math.round(g.h * dpr)) {
      cv.width = Math.round(g.w * dpr); cv.height = Math.round(g.h * dpr);
    }
    var x = cv.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, g.w, g.h);
    var d = LF.project.timeline.duration || 10, pps = g.w / d;
    var rows = [[0, g.ruler], [g.ruler, g.wave], [g.ruler + g.wave, g.events], [g.ruler + g.wave + g.events, g.motion]];
    rows.forEach(function (r, i) {
      x.fillStyle = i % 2 ? 'rgba(255,255,255,.018)' : 'rgba(0,0,0,.12)';
      x.fillRect(0, r[0], g.w, r[1]);
      x.strokeStyle = 'rgba(120,140,190,.12)'; x.beginPath();
      x.moveTo(0, r[0] + r[1] + .5); x.lineTo(g.w, r[0] + r[1] + .5); x.stroke();
    });
    // 刻度
    x.fillStyle = '#7c89a6'; x.font = '10px system-ui'; x.strokeStyle = 'rgba(120,140,190,.2)';
    var step = d > 20 ? 5 : d > 10 ? 2 : 1;
    for (var t = 0; t <= d; t += step) {
      var px = Math.round(t * pps) + .5;
      x.beginPath(); x.moveTo(px, 0); x.lineTo(px, g.h); x.stroke();
      x.fillText(t + 's', px + 4, 13);
    }
    // 波形
    var peaks = LF.project.audio.peaks;
    var wy = g.ruler, wh = g.wave;
    x.strokeStyle = 'rgba(139,124,255,.75)'; x.lineWidth = 1.4; x.beginPath();
    var n = peaks && peaks.length ? peaks.length : 240;
    for (var i = 0; i < n; i++) {
      var v = peaks && peaks.length ? peaks[i] : (M.demoEnvelope ? Math.abs(Math.sin(i * .22) * .6 + Math.sin(i * .07) * .3) : .06);
      var px2 = i / n * g.w;
      x.moveTo(px2, wy + wh / 2 - v * wh * .44);
      x.lineTo(px2, wy + wh / 2 + v * wh * .44);
    }
    x.stroke();
    x.fillStyle = 'rgba(160,175,205,.5)'; x.font = '10px system-ui';
    x.fillText(LF.project.audio.name || (M.demoEnvelope ? '示例口播包络（程序化）' : '配音波形'), 6, wy + 12);
    // 事件
    var ey = g.ruler + g.wave;
    var colors = { blink: '#4ea8ff', nod: '#49d6a0', tilt: '#f5a524', sway: '#2dd4bf', expression: '#c084fc' };
    (LF.project.events || []).forEach(function (ev) {
      var px3 = ev.t * pps, c = colors[ev.type] || '#8b7cff';
      x.fillStyle = c;
      x.beginPath(); x.moveTo(px3, ey + 5); x.lineTo(px3 + 7, ey + 15); x.lineTo(px3, ey + 25); x.lineTo(px3 - 7, ey + 15); x.closePath(); x.fill();
      x.fillStyle = 'rgba(220,230,250,.75)'; x.font = '10px system-ui';
      var label = (EVENT_TYPES.filter(function (e) { return e[0] === ev.type; })[0] || ['', ev.type])[1];
      if (ev.type === 'expression') {
        var ex = (LF.project.expressions || []).filter(function (q) { return q.id === ev.expressionId; })[0];
        label += ex ? '·' + ex.name : '·未指定';
      }
      x.fillText(label, px3 + 9, ey + 18);
    });
    // 动作条
    var my = g.ruler + g.wave + g.events;
    var m = LF.project.motions.filter(function (q) { return q.id === LF.state.activeMotion; })[0];
    if (m) {
      x.fillStyle = 'rgba(45,212,191,.25)'; x.fillRect(0, my + 4, Math.min(g.w, m.duration * pps), g.motion - 8);
      x.strokeStyle = '#2dd4bf'; x.strokeRect(.5, my + 4.5, Math.min(g.w, m.duration * pps), g.motion - 9);
      x.fillStyle = '#a9f3e6'; x.fillText('▶ ' + m.name, 7, my + g.motion / 2 + 3);
    } else {
      x.fillStyle = 'rgba(160,175,205,.4)'; x.fillText('未选择动作 · 在左侧点选预设或新建动作', 7, my + g.motion / 2 + 3);
    }
    // 播放头
    var head = LF.state.time * pps;
    x.strokeStyle = '#f2687c'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(head, 0); x.lineTo(head, g.h); x.stroke();
    x.fillStyle = '#f2687c'; x.beginPath(); x.moveTo(head - 5, 0); x.lineTo(head + 5, 0); x.lineTo(head, 8); x.fill();
  };

  M.refreshTimeline = function () {
    U.$('#tl-duration').textContent = U.fmtTime(LF.project.timeline.duration || 10);
    U.$('#tl-loop').checked = !!LF.project.settings.loop;
    U.$('#tl-play').innerHTML = U.icon(LF.state.playing ? 'pause' : 'play');
    U.$('#tl-audio-name').textContent = LF.project.audio.name || (M.demoEnvelope ? '示例口播包络' : '未导入音频');
    U.$('#track-labels').innerHTML =
      '<span>时间刻度</span><span>配音 / 口型</span><span>一次性事件</span><span>动作轨道</span>';
    M.drawTimeline();
  };

  /* ------------------------------------------------------------ 初始化 */
  M.init = function () {
    U.$('#tl-back').onclick = function () { LF.state.time = 0; M.refreshTimeline(); };
    U.$('#tl-play').onclick = M.toggle;
    U.$('#tl-loop').onchange = function () { LF.project.settings.loop = this.checked; LF.state.dirty = true; };
    U.$('#tl-audio').onclick = function () { U.$('#file-audio').click(); };
    U.$('#tl-demo-audio').onclick = M.useDemoEnvelope;
    U.$('#tl-clear').onclick = function () { LF.mutate('清空事件', function (p) { p.events = []; }); };
    U.$('#tl-addevent').onclick = function () { M.addEvent((LF.project.timeline.duration || 10) * .5); };
    var cv = U.$('#timeline');
    function timeAt(e) {
      var r = cv.getBoundingClientRect();
      return E.clampEventTime(LF.project, (e.clientX - r.left) / r.width * (LF.project.timeline.duration || 10));
    }
    cv.onclick = function (e) { LF.state.time = timeAt(e); M.syncAudio(); M.refreshTimeline(); };
    cv.ondblclick = function (e) { M.addEvent(timeAt(e)); };
    LF.bus.on('step', function (n) {
      U.$('#timeline-panel').classList.toggle('collapsed', n < 4 || n === 6);
    });
    LF.bus.on('change', function () { M.refreshTimeline(); });
    LF.bus.on('project:replace', function () { M.syncAudioElement(); });
  };
  M.addEvent = function (t, type) {
    var ty = type || M.eventType;
    var time = E.clampEventTime(LF.project, t);
    var ev = {
      id: U.uid('ev'), t: Number(time.toFixed(2)), type: ty,
      duration: ty === 'sway' || ty === 'expression' ? 1.2 : ty === 'nod' ? .6 : .3,
      value: ty === 'nod' ? 9 : ty === 'tilt' ? 8 : ty === 'sway' ? .8 : 1
    };
    if (ty === 'expression') {
      var exs = LF.project.expressions || [];
      var chosen = exs.filter(function (x) { return x.id === M.eventExpressionId; })[0]
        || exs.filter(function (x) { return x.id === LF.state.activeExpression; })[0]
        || exs[0];
      if (!chosen) return LF.toast('请先在上方创建一个表情', 'warn');
      ev.expressionId = chosen.id;
    }
    LF.mutate('添加时间轴事件', function (p) { p.events.push(ev); });
    var label = (EVENT_TYPES.filter(function (e) { return e[0] === ty; })[0] || ['', ty])[1];
    LF.toast('已在 ' + time.toFixed(1) + 's 添加「' + label + '」事件', 'ok');
  };

  /* ------------------------------------------------------------ 面板 4：动作表情 */
  LF.panels[4] = {
    guide: function () { M.playMotion('mo_idle'); },
    render: function () {
      var p = LF.project;
      var expr = p.expressions.map(function (e) {
        return '<button class="expr-card ' + (LF.state.activeExpression === e.id ? 'active' : '') + '" data-ex="' + e.id + '">' +
          '<span class="emo">' + U.esc(e.emoji || '✨') + '</span><b>' + U.esc(e.name) + '</b>' +
          '<span class="del" data-exdel="' + e.id + '">×</span></button>';
      }).join('');
      var motions = p.motions.map(function (m) {
        return '<div class="motion-item ' + (LF.state.activeMotion === m.id ? 'active' : '') + '" data-mo="' + m.id + '">' +
          '<span class="m-name">' + U.esc(m.name) + '</span><span class="m-dur">' + m.duration.toFixed(1) + 's · ' + m.tracks.length + ' 轨道</span>' +
          '<button data-model="' + m.id + '" title="删除">×</button></div>';
      }).join('');
      var defMo = (p.timeline && p.timeline.motionId) || '';
      var moOpts = '<option value="">不播放（仅待机与事件）</option>' + p.motions.map(function (m) {
        return '<option value="' + U.esc(m.id) + '"' + (defMo === m.id ? ' selected' : '') + '>' +
          U.esc(m.name) + ' · ' + m.duration.toFixed(1) + 's</option>';
      }).join('');
      var evOpts = EVENT_TYPES.map(function (e) { return '<option value="' + e[0] + '"' + (e[0] === M.eventType ? ' selected' : '') + '>' + e[1] + '</option>'; }).join('');
      var targetId = M.eventExpressionId || LF.state.activeExpression || (p.expressions[0] || {}).id;
      var exOpts = p.expressions.map(function (e) {
        return '<option value="' + e.id + '"' + (e.id === targetId ? ' selected' : '') + '>' + U.esc(e.name) + '</option>';
      }).join('');
      return '<div class="section"><div class="section-title">表情 <span class="hint">点一下立刻换脸</span></div>' +
        '<div class="expr-grid">' + expr + '</div>' +
        '<button class="quiet full" id="expr-capture" style="margin-top:8px">' + U.icon('plus', 13) + '把当前姿态存为新表情</button></div>' +
        '<div class="section"><div class="section-title">动作 <span class="hint">播放 / 停止</span></div>' +
        '<div class="motion-list">' + motions + '</div>' +
        '<button class="quiet full" id="mo-new" style="margin-top:8px">' + U.icon('plus', 13) + '从当前姿态新建动作</button>' +
        '<label class="field" style="margin-top:9px"><span>成品默认动作</span><select id="mo-default">' + moOpts + '</select></label>' +
        '<p class="note">写进角色包、独立播放器与 WebM；导出后按动作自身时长循环播放。不选择则只保留待机与事件。</p></div>' +
        '<div class="section"><div class="section-title">时间轴</div><div class="card">' +
        '<label class="field"><span>双击添加</span><select id="event-type">' + evOpts + '</select></label>' +
        '<label class="field" id="event-expr-row"><span>目标表情</span><select id="event-expression">' + exOpts + '</select></label>' +
        '<label class="field"><span>时长 (秒)</span><input id="tl-duration-input" type="number" min="3" max="60" step="1" value="' + (p.timeline.duration || 10) + '" style="width:78px"></label>' +
        '<div class="field-row"><button class="secondary small" id="ev-add">＋ 添加事件</button><button class="quiet small" id="ev-clear">清空</button></div>' +
        '<p class="note">双击底部时间轴任意位置，会在该时刻插入一次性事件（前后自动回到自然状态）。</p></div></div>' +
        '<div class="section"><div class="section-title">配音与口型</div><div class="card">' +
        '<div class="field"><span>' + U.icon('music', 13) + '</span><span>' + U.esc(p.audio.name || '未导入音频') + '</span></div>' +
        '<div class="field-row"><button class="secondary small" id="p-audio">导入配音</button><button class="quiet small" id="p-demo">示例包络</button></div>' +
        '<p class="note">导入 WAV / MP3 / M4A 后，口型由真实音量驱动；不导入也能用程序化包络演示。</p></div></div>';
    },
    bind: function (root) {
      U.$$('[data-ex]', root).forEach(function (b) {
        b.onclick = function (e) {
          if (e.target.dataset.exdel) {
            var did = e.target.dataset.exdel;
            LF.mutate('删除表情', function (p) { p.expressions = p.expressions.filter(function (x) { return x.id !== did; }); });
            return;
          }
          var id = b.dataset.ex, ex = LF.project.expressions.filter(function (x) { return x.id === id; })[0];
          if (!ex) return;
          LF.mutate('应用表情', function (p) {
            Object.keys(ex.values || {}).forEach(function (k) {
              var q = p.params.filter(function (y) { return y.id === k; })[0];
              if (q) q.value = LF.clampParam(q, ex.values[k]);
            });
          });
          LF.state.activeExpression = id; LF.shell.refreshLight();
          LF.toast('表情「' + ex.name + '」', 'ok');
        };
      });
      U.$('#expr-capture', root).onclick = function () {
        var vals = {}; LF.project.params.forEach(function (p) { vals[p.id] = p.value; });
        LF.mutate('保存表情', function (p) { p.expressions.push({ id: U.uid('ex'), name: '表情 ' + (p.expressions.length + 1), emoji: '✨', values: vals }); });
      };
      U.$$('[data-mo]', root).forEach(function (b) {
        b.onclick = function (e) {
          if (e.target.dataset.model) {
            var did = e.target.dataset.model;
            LF.mutate('删除动作', function (p) {
              p.motions = p.motions.filter(function (x) { return x.id !== did; });
              if (p.timeline.motionId === did) p.timeline.motionId = null;
            });
            return;
          }
          M.playMotion(b.dataset.mo);
        };
      });
      var moSel = U.$('#mo-default', root);
      if (moSel) moSel.onchange = function () {
        var v = this.value || null;
        LF.mutate('设置成品默认动作', function (p) { p.timeline.motionId = v; });
      };
      U.$('#mo-new', root).onclick = function () {
        var tracks = [];
        LF.project.params.forEach(function (p) {
          if (Math.abs(p.value - p.def) > .001) tracks.push({ param: p.id, keys: [{ t: 0, v: p.def }, { t: 1.2, v: p.value }, { t: 2.4, v: p.def }] });
        });
        if (!tracks.length) tracks.push({ param: 'ParamAngleZ', keys: [{ t: 0, v: 0 }, { t: .8, v: 12 }, { t: 2.4, v: 0 }] });
        var id = U.uid('mo');
        LF.mutate('新建动作', function (p) { p.motions.push({ id: id, name: '自定义动作 ' + (p.motions.length + 1), duration: 2.4, fps: 30, loop: true, tracks: tracks }); });
        M.playMotion(id);
      };
      var exSel = U.$('#event-expression', root);
      if (exSel) {
        M.eventExpressionId = exSel.value || M.eventExpressionId;
        exSel.onchange = function () { M.eventExpressionId = this.value; };
      }
      U.$('#event-type', root).onchange = function () {
        M.eventType = this.value;
        var row = U.$('#event-expr-row', root);
        if (row) row.style.display = this.value === 'expression' ? '' : 'none';
      };
      var row0 = U.$('#event-expr-row', root);
      if (row0) row0.style.display = M.eventType === 'expression' ? '' : 'none';
      U.$('#tl-duration-input', root).onchange = function () {
        var v = U.clamp(Number(this.value) || 10, 3, 60);
        LF.mutate('修改时间轴时长', function (p) {
          p.timeline.duration = v;
          p.events.forEach(function (e) { e.t = E.clampEventTime(p, e.t); });
        });
      };
      U.$('#ev-add', root).onclick = function () { M.addEvent((LF.project.timeline.duration || 10) * .5); };
      U.$('#ev-clear', root).onclick = function () { LF.mutate('清空事件', function (p) { p.events = []; }); };
      U.$('#p-audio', root).onclick = function () { U.$('#file-audio').click(); };
      U.$('#p-demo', root).onclick = M.useDemoEnvelope;
    }
  };

  /* ------------------------------------------------------------ 面板 5：实时预览 */
  function toggleCard(key, label, iconName) {
    var on = !!LF.project.settings[key];
    return '<button class="toggle-card ' + (on ? 'on' : '') + '" data-tg="' + key + '"><span class="dot"></span>' +
      U.icon(iconName, 13) + '<span>' + label + '</span></button>';
  }
  LF.panels[5] = {
    guide: function () { M.openPlayer(); },
    render: function () {
      var p = LF.project;
      return '<div class="section"><div class="section-title">实时驱动 <span class="hint">点卡片开关</span></div>' +
        '<div class="toggle-grid">' +
        toggleCard('idle', '总开关', 'spark') + toggleCard('breath', '呼吸起伏', 'motion') +
        toggleCard('blink', '随机眨眼', 'eye') + toggleCard('sway', '发丝物理', 'spark') +
        toggleCard('gaze', '鼠标视线', 'select') + toggleCard('mouse', '跟随指针', 'monitor') +
        '</div></div>' +
        '<div class="section"><div class="section-title">口型驱动</div><div class="card">' +
        '<label class="field"><span>灵敏度</span><input id="lip-gain" type="range" min="0" max="10" step="0.1" value="' + E.clampNum(p.settings.lipSyncGain, 0, 10, 1.5) + '" style="width:110px"></label>' +
        '<div class="field-row"><button class="secondary small" id="pv-mic">' + U.icon('mic', 13) + (M.mic ? '关闭麦克风' : '开启麦克风') + '</button>' +
        '<button class="quiet small" id="pv-demo">' + U.icon('music', 13) + '示例包络</button></div>' +
        '<div class="field" style="margin-top:9px"><span>当前音量</span><span class="tag on" id="level-tag">0%</span></div>' +
        '<p class="note">麦克风音频只在浏览器本地分析，不上传、不录制。没有麦克风也能用示例包络。</p></div></div>' +
        '<div class="section"><div class="section-title">纯净播放器 / OBS</div><div class="card">' +
        '<button class="primary full" id="pv-open">' + U.icon('monitor', 14) + '打开纯净播放器</button>' +
        '<button class="quiet full" id="pv-copy" style="margin-top:7px">' + U.icon('export', 13) + '复制 OBS 浏览器源地址</button>' +
        '<p class="note">纯净模式只显示角色、不显示界面，背景透明；在 OBS 添加「浏览器」来源即可叠加到直播画面。</p></div></div>' +
        '<div class="section"><div class="section-title">预览背景</div><div class="card tight">' +
        '<div class="field-row">' +
        ['checker:透明棋盘', 'dark:深色', 'green:绿幕', 'white:纯白'].map(function (s) {
          var v = s.split(':')[0];
          return '<button class="quiet small ' + (p.settings.background === v ? 'primary' : '') + '" data-bg="' + v + '">' + s.split(':')[1] + '</button>';
        }).join('') + '</div></div></div>';
    },
    bind: function (root) {
      U.$$('[data-tg]', root).forEach(function (b) {
        b.onclick = function () {
          var k = b.dataset.tg;
          LF.mutate('切换实时驱动', function (p) { p.settings[k] = !p.settings[k]; });
        };
      });
      U.$('#lip-gain', root).oninput = function () { LF.project.settings.lipSyncGain = Number(this.value); LF.state.dirty = true; };
      U.$('#pv-mic', root).onclick = async function () { await M.toggleMic(); LF.shell.renderPanel(); };
      U.$('#pv-demo', root).onclick = function () { M.useDemoEnvelope(); LF.shell.renderPanel(); };
      U.$('#pv-open', root).onclick = M.openPlayer;
      U.$('#pv-copy', root).onclick = function () {
        var url = new URL('player.html', location.href);
        url.search = 'clean=1&bg=transparent';
        if (navigator.clipboard) navigator.clipboard.writeText(url.href).then(function () { LF.toast('OBS 地址已复制', 'ok'); }, function () { LF.toast(url.href); });
        else LF.toast(url.href);
      };
      U.$$('[data-bg]', root).forEach(function (b) {
        b.onclick = function () { LF.mutate('切换背景', function (p) { p.settings.background = b.dataset.bg; }); };
      });
    }
  };
  M.openPlayer = function () {
    try { localStorage.setItem('ruic-studio-live', LF.localSnapshot()); }
    catch (e) {
      LF.toast('本机空间不足，已改为导出独立 HTML 播放器', 'warn');
      return LF.exporter.exportStandaloneHtml(); // 兑现帮助文档里的降级承诺
    }
    var url = new URL('player.html', location.href);
    url.search = 'clean=1&bg=transparent';
    window.open(url.href, '_blank');
    LF.toast('纯净播放器已打开（读取本机工程）', 'ok');
  };

  /* ------------------------------------------------------------ 面板 6：导出打包 */
  var EXPORT_ITEMS = [
    { id: 'yx', icon: 'package', title: '.yxavatar 角色包', desc: '完整可编辑工程 + 图层 PNG + 自包含播放器 + 透明快照。可重新导入继续改。', btn: '导出角色包', fn: function () { LF.exporter.exportYxavatar(); } },
    { id: 'html', icon: 'monitor', title: '独立 HTML 播放器', desc: '单文件，双击即播，无需服务器或联网；适合分享与嵌入网页。', btn: '导出 HTML', fn: function () { LF.exporter.exportStandaloneHtml(); } },
    { id: 'png', icon: 'image', title: '透明 PNG 快照', desc: '当前姿态的透明底图，用于封面、贴纸或缩略图。', btn: '导出 PNG', fn: function () { LF.exporter.exportPng(); } },
    { id: 'webm', icon: 'record', title: 'WebM 动画', desc: '按时间轴录制 30fps 动画。Alpha 保留情况取决于浏览器编码器。', btn: '开始录制', fn: function () { LF.exporter.exportWebm(); } },
    { id: 'mav', icon: 'layers', title: '.mavatar 兼容描述包', desc: '合并底图 + rig.json + 参数/绑定描述；便于对接其它流水线。', btn: '导出兼容包', fn: function () { LF.exporter.exportMavatar(); } },
    { id: 'json', icon: 'save', title: '工程 JSON', desc: '纯文本工程备份，可版本管理，也能随时回导继续编辑。', btn: '导出 JSON', fn: function () { LF.exporter.exportJson(); } }
  ];
  LF.panels[6] = {
    guide: function () { LF.exporter.exportYxavatar(); },
    render: function () {
      var p = LF.project;
      var cards = EXPORT_ITEMS.map(function (it) {
        return '<div class="export-card"><div class="ec-icon">' + U.icon(it.icon, 17) + '</div>' +
          '<div class="ec-body"><b>' + it.title + '</b><p>' + it.desc + '</p></div>' +
          '<button class="primary small" data-exp="' + it.id + '">' + it.btn + '</button></div>';
      }).join('');
      return '<div class="section"><div class="section-title">交付物 <span class="hint">选一种带走</span></div>' +
        '<div class="export-grid">' + cards + '</div></div>' +
        '<div class="section"><div class="section-title">继续编辑</div><div class="card">' +
        '<button class="secondary full" id="ex-import">' + U.icon('folder', 14) + '导入 .yxavatar / 工程 JSON</button>' +
        '<p class="note">角色包解压后也可单独运行 <b>player.html</b>；工程 JSON 与角色包都保留全部素材，可反复修改。</p></div></div>' +
        '<div class="section"><div class="section-title">制作完成清单</div><div class="card">' +
        '<div class="checklist">' +
        '<div class="cl"><i>✓</i><span>' + p.parts.length + ' 个图层 · ' + p.params.length + ' 个参数 · ' + p.bindings.length + ' 条绑定</span></div>' +
        '<div class="cl"><i>✓</i><span>' + p.expressions.length + ' 个表情 · ' + p.motions.length + ' 个动作 · ' + p.events.length + ' 个时间轴事件</span></div>' +
        '<div class="cl"><i>✓</i><span>' + (p.audio.name ? '配音：' + U.esc(p.audio.name.slice(0, 18)) : '未导入配音（口型可现场驱动）') + '</span></div>' +
        '<div class="cl"><i>✓</i><span>画布 ' + p.canvas.w + ' × ' + p.canvas.h + ' · 全部素材留在本机</span></div>' +
        '</div></div></div>';
    },
    bind: function (root) {
      U.$$('[data-exp]', root).forEach(function (b) {
        b.onclick = function () {
          var it = EXPORT_ITEMS.filter(function (x) { return x.id === b.dataset.exp; })[0];
          if (it) it.fn();
        };
      });
      U.$('#ex-import', root).onclick = function () { U.$('#file-json').click(); };
    }
  };
})();
