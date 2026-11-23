/* RuiC Studio · 纯渲染引擎
 * 无 DOM 依赖（除 canvas 绘制），可同时被工作台、纯净播放器与导出包内嵌使用。
 * 暴露 window.LF.engine
 */
(function () {
  'use strict';
  var LF = (window.LF = window.LF || {});
  var E = (LF.engine = {});

  /* ---------------------------------------------------------------- 基础数学 */
  E.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  E.lerp = function (a, b, t) { return a + (b - a) * t; };
  E.smooth = function (t) { t = E.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  /** 把任意输入收敛为 [lo,hi] 内的有限数值；非有限值回退到 def / 区间中点 */
  E.clampNum = function (v, lo, hi, def) {
    var n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n)) n = isFinite(def) ? def : (lo + hi) / 2;
    return E.clamp(n, lo, hi);
  };
  /** 按工程里预存的配音波形包络取时间轴上的口型强度（0..1）。
   *  导出的播放器受浏览器自动播放策略限制不能播放音频，但 peaks 已随工程保存，
   *  因此口型仍可与录制好的配音对齐；无配音 / 非法数据一律返回 0。 */
  E.voiceLevel = function (project, time, gain) {
    var au = project && project.audio, peaks = au && au.peaks;
    var dur = project && project.timeline && project.timeline.duration;
    if (!peaks || !peaks.length || !isFinite(dur) || dur <= 0 || !isFinite(time)) return 0;
    var g = E.clampNum(gain, 0, 10, 1.5);
    if (g <= 0) return 0; // 灵敏度调到 0 就是真静音，不回退默认值
    var n = peaks.length;
    // 500 个采样点覆盖 [0, duration)：末点对应 pos→1，因此映射系数是 n-1 而非 n。
    // 线性插值而不是取相邻两点最大值：peaks 已是每段的峰值，再取 max 相当于做一次
    // 2-tap 膨胀，会把静音间隙整个填平，嘴在停顿处仍然张着。
    var pos = (((time % dur) + dur) % dur) / dur;
    var f = E.clamp(pos * (n - 1), 0, n - 1);
    var i = Math.floor(f), j = Math.min(n - 1, i + 1);
    var a = E.clampNum(peaks[i], 0, 1, 0), b = E.clampNum(peaks[j], 0, 1, 0);
    return E.clampNum(E.lerp(a, b, f - i) * g, 0, 1, 0);
  };

  /* ------------------------------------------------- 成品共用的实时驱动 */
  /** WebM 录制、角色包内播放器、纯净播放器过去各写一份公式，结果 WebM 缺视线跟随、
   *  缺自动眨眼、发丝少一个摆动分量，且「同一工程四处一致」根本无法验证。
   *  这里收敛为唯一实现：t 为动画时钟（秒），暂停时 t 不前进、眨眼自然定格。 */
  /**
   * 统一动画时钟：以真实经过时间推进，而不是每帧累加 min(.05, Δt)。
   * 后台标签页 rAF 被节流到 1fps 时，旧累加每帧只走 0.05s，10 秒真实时间只前进 0.5s，
   * 导致口型 / 动作与 WebM 录制（绝对时钟）完全不同步。这里改为绝对时间基准：
   * t = (now - start) - pausedTotal，暂停期间的时间被扣除，恢复后继续。
   * 单帧跳变上限 MAX_STEP 防止长时间挂起后一次跳过整段动画。
   */
  E.Clock = function (now, maxStep) {
    this.start = now;
    this.pausedAt = null;
    this.pausedTotal = 0;
    this.maxStep = maxStep == null ? 1.0 : maxStep;
    this.last = now;
    this.t = 0;
  };
  E.Clock.prototype.pause = function (now) {
    if (this.pausedAt == null) {
      var n = (now == null ? this.last : now);
      if (!isFinite(n)) return;
      this.pausedAt = n;
    }
  };
  E.Clock.prototype.resume = function (now) {
    if (this.pausedAt != null) {
      var n = (now == null ? this.last : now);
      if (!isFinite(n)) n = this.last; // 非有限时间戳不应把 pausedTotal 污染成 NaN
      this.pausedTotal += n - this.pausedAt;
      this.pausedAt = null;
      this.last = n;
    }
  };
  /** 把动画时间重置到 t（时间轴循环 / 用户拖动播放头时调用）。 */
  E.Clock.prototype.seek = function (t, now) {
    var n = (now == null ? this.last : now);
    if (!isFinite(n)) n = this.last;
    t = isFinite(t) ? t : 0;
    var wasPaused = this.pausedAt != null;
    this.pausedTotal = 0;
    // seek 不应改变暂停语义：原本暂停的时钟 seek 后仍应保持暂停，
    // 否则用户在暂停态拖动播放头会让画面自己往前走。
    this.pausedAt = wasPaused ? n : null;
    this.start = n - t;
    this.last = n;
    this.t = t;
  };
  /** 推进到 now，返回动画时间 t（秒）。 */
  E.Clock.prototype.tick = function (now) {
    // 非有限时间戳会把 t 永久污染成 NaN，导致所有参数求值与导出静默退化。
    // 忽略这一帧，返回上一次有效值。
    if (!isFinite(now)) return this.t;
    this.last = now;
    if (this.pausedAt != null) return this.t;
    var raw = (now - this.start) - this.pausedTotal;
    // 单帧跳变上限：长时间挂起 / 断点恢复后只前进 maxStep 秒，不让动画一次跳过整段。
    if (raw - this.t > this.maxStep) {
      this.start += (raw - this.t) - this.maxStep;
      raw = this.t + this.maxStep;
    }
    if (raw < this.t) raw = this.t;
    this.t = raw;
    return this.t;
  };

  E.BLINK_START = 2.2;
  E.BLINK_CYCLE = 4.1;
  E.BLINK_LEN = .16;
  /** 麦克风 RMS→电平系数：工作台与两个播放器必须共用，否则预览比成品响 5% */
  E.MIC_GAIN = 4.2;
  /** 确定性眨眼节拍：同一 t 在录制与播放中必然得到同一结果，可离线回归；
   *  每个周期按序号做确定性抖动，避免固定节拍显得机械，又不引入随机序列漂移。 */
  E.blinkActive = function (t) {
    if (!isFinite(t) || t < E.BLINK_START) return false;
    var u = t - E.BLINK_START, i = Math.floor(u / E.BLINK_CYCLE);
    var jitter = Math.abs(Math.sin(i * 12.9898 + 4.1)) * 1.8;
    var phase = u - i * E.BLINK_CYCLE - jitter;
    return phase >= 0 && phase < E.BLINK_LEN;
  };
  E.liveFor = function (project, t, ctx) {
    var S = (project && project.settings) || {}, o = ctx || {}, live = {};
    if (S.idle === false || !isFinite(t)) return live;
    if (S.breath !== false) live.ParamBreath = .35 + .3 * Math.sin(t * 1.6);
    if (S.sway !== false) {
      live.ParamSway = Math.sin(t * 1.1) * .45 + Math.sin(t * 2.3) * .12;
      live.ParamTail = Math.sin(t * .9 + 1) * .55;
    }
    if (S.gaze !== false && S.mouse !== false) {
      var ptr = o.ptr || { x: .5, y: .5 };
      live.ParamGazeX = E.clamp((ptr.x - .5) * 2, -1, 1);
      live.ParamGazeY = E.clamp((ptr.y - .5) * 2, -1, 1);
    }
    if (S.blink !== false && E.blinkActive(t)) {
      live.ParamEyeLOpen = .04; live.ParamEyeROpen = .04;
    }
    var mic = Number(o.micLevel) || 0;
    var mg = mic * E.clampNum(S.lipSyncGain, 0, 10, 1.5);
    // 麦克风电平与乘增益后的值都必须越过门限才用 mic；否则回退到离线配音包络。
    // 旧实现只看 mic>.005，弱信号乘 gain 后落到 .005 以下时既不发声也不对口型。
    if (mic > .005 && mg > .005) {
      live.ParamMouthOpen = mg;
    } else {
      var vl = E.voiceLevel(project, t, S.lipSyncGain);
      if (vl > .005) live.ParamMouthOpen = vl;
    }
    return live;
  };
  /** 导出画布的实底色映射：PNG 快照与 WebM 录制共用，避免白 / 暗底录制时变透明 */
  E.backgroundColor = function (bg) {
    return bg === 'green' ? '#00b140' : bg === 'white' ? '#ffffff'
      : bg === 'dark' ? '#101420' : null;
  };
  /** URL 参数 bg 的安全解析：只接受白名单关键字或 #RRGGBB(AA)，拒绝 url()/表达式，
   *  避免外部链接追踪或 CSS 注入。返回 null 表示保持默认透明。 */
  E.safeBackgroundCss = function (bg) {
    if (bg === 'checker') return 'checker';
    if (bg === 'white' || bg === 'dark' || bg === 'green' || bg === 'transparent') return bg;
    if (typeof bg === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(bg)) return bg;
    return null;
  };

  /** 参数的合法边界（容忍损坏工程里的 NaN / 反向范围） */
  function paramBounds(p) {
    var lo = isFinite(p.min) ? p.min : -1, hi = isFinite(p.max) ? p.max : 1;
    if (lo > hi) { var t = lo; lo = hi; hi = t; }
    return { lo: lo, hi: hi, def: isFinite(p.def) ? p.def : (lo + hi) / 2 };
  }

  /** 关键点排序：结果挂在原数组的非枚举属性上，不进入 JSON 序列化。
   *  关键点数量很少（通常 2–8 个），有序时直接复用原数组；
   *  无序时每次现排——不缓存排序结果，因为元素被原地替换（拖拽控制点、
   *  导入新动作）后长度和有序性都可能不变，缓存会返回指向旧对象的陈旧排列。 */
  function sortedBy(arr, field, tag) {
    var ordered = true;
    for (var i = 1; i < arr.length; i++) {
      if (arr[i - 1][field] > arr[i][field]) { ordered = false; break; }
    }
    if (ordered) return arr;
    return arr.slice().sort(function (a, b) { return a[field] - b[field]; });
  }

  /** 绑定曲线求值：keys = [{p:0..1, v:-1..1}] */
  /** 脏工程里的 NaN/Infinity 数值必须收敛，否则 translate(NaN) 会让整块部件消失 */
  function finite(v, fallback) { return isFinite(v) ? v : (fallback || 0); }

  E.curve = function (keys, t, easing) {
    if (!keys || !keys.length) return 0;
    var pts = sortedBy(keys, 'p', '_sorted');
    t = E.clamp(finite(t), 0, 1);
    if (t <= pts[0].p) return finite(pts[0].v);
    if (t >= pts[pts.length - 1].p) return finite(pts[pts.length - 1].v);
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var ap = finite(a.p), bp = finite(b.p);
      if (t >= ap && t <= bp) {
        var u = bp === ap ? 0 : (t - ap) / (bp - ap);
        if (easing === 'smooth') u = E.smooth(u);
        return E.lerp(finite(a.v), finite(b.v), u);
      }
    }
    return 0;
  };

  /** 动作轨道关键帧插值 */
  E.trackValue = function (keys, time) {
    if (!keys || !keys.length) return null;
    var pts = sortedBy(keys, 't', '_sortedT');
    var tm = finite(time);
    if (tm <= pts[0].t) return finite(pts[0].v);
    if (tm >= pts[pts.length - 1].t) return finite(pts[pts.length - 1].v);
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var at = finite(a.t), bt = finite(b.t);
      if (tm >= at && tm <= bt) {
        var u = bt === at ? 0 : (tm - at) / (bt - at);
        return E.lerp(finite(a.v), finite(b.v), E.smooth(u));
      }
    }
    return pts[pts.length - 1].v;
  };

  /* 参数表缓存：工程对象不变且结构未编辑时，resolve / solve 共用同一张表。
   * 用 WeakMap 而非挂在 project 上的属性，避免污染导出的工程 JSON。 */
  var paramMapCache = new WeakMap();
  E.paramMap = function (project) {
    var m = paramMapCache.get(project);
    if (m) return m;
    m = Object.create(null);
    (project.params || []).forEach(function (p) {
      if (p && typeof p.id === 'string' && p.id !== '__proto__') m[p.id] = p;
    });
    paramMapCache.set(project, m);
    return m;
  };
  /** 工程结构（参数增删 / 范围修改 / 替换 / 撤销）变更后调用 */
  E.invalidate = function (project) {
    paramMapCache.delete(project || LF.project);
  };

  /** 成品默认播放的动作：从 timeline.motionId 查找，找不到返回 null。
   *  工作台试播用 state.activeMotion，导出物用这个持久化字段，互不干扰。 */
  E.motionFor = function (project) {
    var id = project && project.timeline && project.timeline.motionId;
    if (typeof id !== 'string' || !id) return null;
    var list = (project && project.motions) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  };
  /** 把「时间轴时间」映射到动作自身的循环周期。
   *  整个成品按 timeline.duration 循环，动作在其中按自己的 duration 重复播放，
   *  四个渲染上下文共用这一约定，避免编辑器与导出物动作速度不一致。 */
  E.trackTime = function (motion, timelineTime) {
    if (!motion || !isFinite(timelineTime)) return null;
    var d = E.clampNum(motion.duration, .1, 600, 2.4);
    return ((timelineTime % d) + d) % d;
  };
  E.motionTime = function (project, timelineTime) {
    return E.trackTime(E.motionFor(project), timelineTime);
  };

  /** 事件最晚只能放在时间轴末尾之前：runtime.time 是 t % duration，永远取不到 duration 本身，
   *  放在正末尾的事件会一次都不触发。归一化 / 添加事件 / 缩短时长三处共用这个上限。 */
  E.EVENT_TAIL = 0.02;
  E.clampEventTime = function (project, t) {
    var d = E.clampNum(project && project.timeline && project.timeline.duration, 3, 600, 10);
    var n = E.clampNum(t, 0, 600, 0);
    return Math.min(n, Math.max(0, d - E.EVENT_TAIL));
  };

  /**
   * 参数求值。runtime：
   * { time, motionTime?, motion, events, live:{}, expression:{} }
   * motionTime 可选：给动作轨道单独的时间基准；不传时沿用 time（向后兼容）。
   * 返回 paramId -> 数值
   */
  E.resolve = function (project, runtime) {
    runtime = runtime || {};
    // 非有限时间会让所有轨道 / 事件算出 NaN，最后被参数钳制静默换成默认值，
    // 表现为「某一帧莫名跳回初始姿态」。统一在引擎入口拦下，不再靠末端兜底。
    var time = runtime.time;
    if (time != null && !isFinite(time)) time = null;
    var mt = runtime.motionTime;
    if (mt != null && !isFinite(mt)) mt = null;
    var map = E.paramMap(project), values = Object.create(null);
    (project.params || []).forEach(function (p) {
      var bd = paramBounds(p);
      var raw = typeof p.value === 'number' ? p.value : bd.def;
      values[p.id] = E.clampNum(raw, bd.lo, bd.hi, bd.def);
    });
    if (runtime.expression) {
      Object.keys(runtime.expression).forEach(function (k) {
        if (values[k] !== undefined) values[k] = runtime.expression[k];
      });
    }
    if (runtime.motion && (mt != null || time != null)) {
      var tTrack = mt != null ? mt : time;
      (runtime.motion.tracks || []).forEach(function (tr) {
        if (values[tr.param] === undefined) return;
        var v = E.trackValue(tr.keys, tTrack);
        if (v != null) values[tr.param] = v;
      });
    }
    // 事件是本帧显式的一次性动作，优先级应高于持续的环境动画（呼吸 / 视线 / 口型 / 摇摆）。
    // 记录被事件触及的参数，live 层只补写未被触及的键，否则事件贡献会被静默抹掉。
    var eventTouched = Object.create(null);
    // 同刻事件的叠加顺序必须与数组顺序无关，否则用户调一下时间轴上的事件顺序
    // 结果就变了。固定优先级：覆盖类（expression/blink）先，叠加类（tilt/sway/nod）后。
    var EVENT_ORDER = { blink: 0, expression: 1, tilt: 2, sway: 2, nod: 2 };
    var orderedEvents = (runtime.events || []).slice().sort(function (a, b) {
      return (EVENT_ORDER[a && a.type] == null ? 3 : EVENT_ORDER[a.type]) -
             (EVENT_ORDER[b && b.type] == null ? 3 : EVENT_ORDER[b.type]);
    });
    orderedEvents.forEach(function (ev) {
      if (time == null || !ev || typeof ev !== 'object') return;
      // 损坏工程里的非有限字段一律整条跳过：回退成默认值会凭空造出一次动作，
      // 用户只会看到「莫名其妙动了一下」，比忽略更难排查。
      if (ev.t != null && !isFinite(Number(ev.t))) return;
      if (ev.duration != null && !isFinite(Number(ev.duration))) return;
      if (ev.value != null && !isFinite(Number(ev.value))) return;
      var d = E.clampNum(ev.duration, .05, 10, .35);
      var et = E.clampNum(ev.t, 0, 600, 0);
      var u = (time - et) / d;
      if (!(u >= 0 && u <= 1)) return; // NaN / 越界一律跳过，不让脉冲污染参数表
      var pulse = Math.sin(u * Math.PI); // 一次性、前后回到自然状态
      // 幅度为 0 是合法设置（不产生位移），不能用 || 回退成默认幅度
      var evv = ev.value == null ? null : Number(ev.value);
      if (ev.type === 'blink') {
        // 从「当前」眼开合值出发按 value 缩放闭合幅度。旧实现硬编码 1-pulse*1.15，
        // 眯眼 / 半睁表情下眨眼起始帧会先猛地睁到 1，且 events[].value 对第五类事件无效。
        // 默认 value=1、全睁 1 时与原行为完全一致，不改变既有工程。
        var amt = E.clampNum(evv == null ? 1 : evv, 0, 1, 1);
        var lo = E.clampNum(values.ParamEyeLOpen, 0, 1, 1);
        var ro = E.clampNum(values.ParamEyeROpen, 0, 1, 1);
        values.ParamEyeLOpen = E.clamp(lo * (1 - pulse * 1.15 * amt), 0, 1);
        values.ParamEyeROpen = E.clamp(ro * (1 - pulse * 1.15 * amt), 0, 1);
        eventTouched.ParamEyeLOpen = eventTouched.ParamEyeROpen = true;
      } else if (ev.type === 'tilt') {
        values.ParamAngleZ = (values.ParamAngleZ || 0) + pulse * (evv == null ? 8 : evv);
        eventTouched.ParamAngleZ = true;
      } else if (ev.type === 'sway') {
        values.ParamSway = (values.ParamSway || 0) + pulse * (evv == null ? .8 : evv);
        eventTouched.ParamSway = true;
      } else if (ev.type === 'nod') {
        values.ParamAngleY = (values.ParamAngleY || 0) + pulse * (evv == null ? 9 : evv);
        eventTouched.ParamAngleY = true;
      } else if (ev.type === 'expression' && ev.expressionId) {
        var ex = (project.expressions || []).filter(function (x) { return x.id === ev.expressionId; })[0];
        if (ex) {
          var amt = E.clampNum(evv == null ? 1 : evv, 0, 1, 1);
          Object.keys(ex.values || {}).forEach(function (k) {
            if (values[k] !== undefined) values[k] = E.lerp(values[k], ex.values[k], pulse * amt);
            eventTouched[k] = true;
          });
        }
      }
    });
    if (runtime.live) {
      Object.keys(runtime.live).forEach(function (k) {
        if (values[k] !== undefined && !eventTouched[k]) values[k] = runtime.live[k];
      });
    }
    Object.keys(values).forEach(function (k) {
      var p = map[k];
      if (p) {
        var bd = paramBounds(p);
        values[k] = E.clampNum(values[k], bd.lo, bd.hi, bd.def);
      }
    });
    return values;
  };

  /* ------------------------------------------------------------ 变换解算 */
  function blankT() {
    return { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, alpha: 1, bend: 0, eyeOpen: null, mouthOpen: null, mouthForm: null };
  }

  /** 计算每个部件的最终变换 */
  E.solve = function (project, values) {
    var map = E.paramMap(project);
    var out = Object.create(null), i;
    var a = project.anchors || {};
    var headPivot = a.headPivot || { x: (project.canvas.w || 1024) / 2, y: (project.canvas.h || 1024) * .66 };
    var bodyPivot = a.bodyPivot || { x: (project.canvas.w || 1024) / 2, y: (project.canvas.h || 1024) * .95 };
    var group = {
      head: {
        pivot: headPivot,
        dx: (values.ParamAngleX || 0) * .85,
        dy: (values.ParamAngleY || 0) * .55,
        rot: (values.ParamAngleZ || 0) * Math.PI / 180,
        breath: 1 + (values.ParamBreath || 0) * .012
      },
      body: {
        pivot: bodyPivot,
        dx: 0, dy: 0,
        rot: (values.ParamBodyAngleZ || 0) * Math.PI / 180,
        breath: 1 + (values.ParamBreath || 0) * .008
      }
    };
    (project.parts || []).forEach(function (part) { out[part.id] = blankT(); });
    // 静态不可见的部件保留占位变换（保持解算结果结构稳定），但不计算其绑定曲线
    var skip = Object.create(null);
    (project.parts || []).forEach(function (part) {
      if (part.visible === false || part.opacity === 0) skip[part.id] = 1;
    });

    (project.bindings || []).forEach(function (b) {
      if (skip[b.part]) return;
      var t = out[b.part], p = map[b.param];
      if (!t || !p) return;
      var bd = paramBounds(p);
      var span = (bd.hi - bd.lo) || 1;
      var raw = values[b.param] != null ? values[b.param] : bd.def;
      var pos = (E.clampNum(raw, bd.lo, bd.hi, bd.def) - bd.lo) / span;
      var v = E.curve(b.keys, pos, b.easing);
      var g = E.clampNum(b.gain, -10000, 10000, 1); // NaN / Infinity 增益会让 translate(NaN) 抹掉整块部件
      switch (b.channel) {
        case 'x': t.dx += v * g; break;
        case 'y': t.dy += v * g; break;
        case 'rotate': t.rot += v * g * Math.PI / 180; break;
        case 'scaleX': t.sx *= Math.max(.05, 1 + v * g); break;
        case 'scaleY': t.sy *= Math.max(.05, 1 + v * g); break;
        case 'alpha': t.alpha *= E.clamp(1 + v * g, 0, 1); break;
        // 这几个是"状态"通道而非叠加量：多条绑定时取最大开合，
        // 避免后处理的低值覆盖先处理的高值导致该睁眼时闭眼。
        case 'eyeOpen': t.eyeOpen = Math.max(t.eyeOpen == null ? -1 : t.eyeOpen, E.clamp(v, 0, 1.2)); break;
        case 'mouth': t.mouthOpen = Math.max(t.mouthOpen == null ? -1 : t.mouthOpen, E.clamp(v, 0, 1)); break;
        case 'mouthForm': t.mouthForm = E.clamp(v * 2 - 1, -1, 1); break;
        case 'warp': t.bend += v * g; break;
      }
    });
    return { parts: out, groups: group };
  };

  /* ------------------------------------------------------------ 图像缓存 */
  function ImageCache() {
    this.map = new Map(); this.pending = new Set(); this.failed = new Set();
  }
  ImageCache.prototype.get = function (src) {
    if (!src || this.failed.has(src)) return null; // 已确认失败的资源不再重试
    var img = this.map.get(src);
    if (img && img.complete && img.naturalWidth) return img;
    if (!this.pending.has(src)) {
      this.pending.add(src);
      var im = new Image();
      var self = this;
      im.onload = function () {
        self.map.set(src, im); self.pending.delete(src); self.failed.delete(src);
        self.decoded = (self.decoded || 0) + 1; // 供帧循环感知异步解码完成
        if (typeof self.onDecoded === 'function') self.onDecoded(src);
      };
      im.onerror = function () {
        self.map.delete(src); self.pending.delete(src); self.failed.add(src);
        self.decoded = (self.decoded || 0) + 1;
        if (typeof self.onDecoded === 'function') self.onDecoded(src);
      };
      im.src = src;
      this.map.set(src, im);
    }
    return null;
  };
  ImageCache.prototype.prepare = function (project) {
    var self = this, needed = Object.create(null);
    (project.parts || []).forEach(function (p) {
      if (p.src) needed[p.src] = 1;
      Object.keys(p.sprites || {}).forEach(function (k) { if (p.sprites[k]) needed[p.sprites[k]] = 1; });
    });
    // 换工程 / 重分层会反复 prepare：Map 是强引用，只加不清会让解码后的大图
    // 与 dataURL 常驻内存。淘汰当前工程不再引用的项（pending/failed 同样清理）。
    [this.map, this.pending, this.failed].forEach(function (store) {
      store.forEach(function (_, key) { if (!needed[key]) store.delete(key); });
    });
    (project.parts || []).forEach(function (p) {
      self.get(p.src);
      Object.keys(p.sprites || {}).forEach(function (k) { self.get(p.sprites[k]); });
    });
  };
  /** 等待工程内所有图层 / 差分图片完成解码。
   *  返回 { total, failed:[src], ok }，让导出方可以就缺层给出明确提示。 */
  ImageCache.prototype.ready = function (project) {
    var self = this, seen = new Set(), urls = [];
    (project.parts || []).forEach(function (p) {
      [p.src].concat(Object.keys(p.sprites || {}).map(function (k) { return p.sprites[k]; }))
        .forEach(function (src) { if (src && !seen.has(src)) { seen.add(src); urls.push(src); } });
    });
    return Promise.all(urls.map(function (src) {
      if (self.failed.has(src)) return Promise.resolve({ src: src, ok: false });
      var cur = self.map.get(src);
      if (cur && cur.complete && cur.naturalWidth) return Promise.resolve({ src: src, ok: true });
      return new Promise(function (resolve) {
        var im = new Image();
        im.onload = function () {
          self.map.set(src, im); self.failed.delete(src); self.pending.delete(src);
          self.decoded = (self.decoded || 0) + 1;
          resolve({ src: src, ok: true });
        };
        im.onerror = function () {
          self.map.delete(src); self.failed.add(src); self.pending.delete(src);
          self.decoded = (self.decoded || 0) + 1;
          resolve({ src: src, ok: false });
        };
        im.src = src;
      });
    })).then(function (results) {
      var failed = results.filter(function (r) { return !r.ok; }).map(function (r) { return r.src; });
      return { total: results.length, failed: failed, ok: failed.length === 0 };
    });
  };

  /* ------------------------------------------------------------ 条带形变绘制 */
  E.warpOffset = function (points, t) {
    if (!points || !points.length) return 0;
    var n = points.length - 1, f = E.clamp(finite(t), 0, 1) * n, i = Math.floor(f), u = f - i;
    if (i >= n) return finite(points[n]);
    return E.lerp(finite(points[i]), finite(points[i + 1]), E.smooth(u));
  };

  /** 动态弯曲的默认轮廓（顶→底）：顶部不动，中下部摆幅最大 */
  E.warpProfile = function (bend) {
    var b = finite(bend);
    return [0, b * .35, b * .8, b, b * .55];
  };
  /** 判断一组静态控制点是否真的产生了形变（全 0 时走快速整图绘制） */
  E.hasWarp = function (points, bend) {
    if (bend) return true;
    if (!points || points.length < 2) return false;
    for (var i = 0; i < points.length; i++) if (isFinite(points[i]) && Math.abs(points[i]) > .01) return true;
    return false;
  };
  /** 把图像与画布切成 n 条互不越界的条带。
   *  源侧用整数边界精确覆盖，目标侧在条间多画 1px 消除缩放缝。 */
  E.warpStrips = function (imgH, boxH, count) {
    // 非有限尺寸会让循环条件失效返回空数组，warp 部件当帧整块消失
    var ih = Math.max(1, Math.floor(finite(imgH, 1))), bh = Math.max(1, Math.floor(finite(boxH, ih)));
    var n = Math.min(Math.max(2, Math.round(finite(count, 24))), Math.max(2, ih));
    var out = [], sy = 0, dy = 0;
    for (var i = 0; i < n; i++) {
      var sy2 = i === n - 1 ? ih : Math.round((i + 1) * ih / n);
      var dy2 = i === n - 1 ? bh : Math.round((i + 1) * bh / n);
      out.push({ sy: sy, sh: Math.max(0, sy2 - sy), dy: dy, dh: Math.max(0, dy2 - dy + (i < n - 1 ? 1 : 0)) });
      sy = sy2; dy = dy2;
    }
    return out;
  };

  function drawWarped(ctx, img, box, bend, staticProfile) {
    var stat = staticProfile && staticProfile.length >= 2 ? staticProfile : null;
    if (!E.hasWarp(stat, bend)) { ctx.drawImage(img, box.x, box.y, box.w, box.h); return; }
    var strips = E.warpStrips(img.naturalHeight, box.h, 24);
    var dyn = E.warpProfile(bend);
    for (var i = 0; i < strips.length; i++) {
      var t = i / (strips.length - 1), s = strips[i];
      var off = E.warpOffset(dyn, t) * .7 + (stat ? E.warpOffset(stat, t) : 0);
      ctx.drawImage(img, 0, s.sy, img.naturalWidth, s.sh,
        box.x + off, box.y + s.dy, box.w, s.dh);
    }
  }

  function pickSprite(part, t, values) {
    var sprites = part.sprites || {};
    if (part.kind === 'eyeL' || part.kind === 'eyeR') {
      var open = t.eyeOpen == null
        ? E.clamp((values['Param' + (part.kind === 'eyeL' ? 'EyeLOpen' : 'EyeROpen')] || 0), 0, 1)
        : t.eyeOpen;
      if (open < .18 && sprites.closed) return { src: sprites.closed, sy: 1, open: open };
      return { src: part.src, sy: Math.max(.06, Math.min(open, 1.2)), open: open };
    }
    if (part.kind === 'mouth') {
      var mo = t.mouthOpen == null ? E.clamp(values.ParamMouthOpen || 0, 0, 1) : t.mouthOpen;
      var form = t.mouthForm == null ? E.clamp(values.ParamMouthForm || 0, -1, 1) : t.mouthForm;
      if (mo < .12) return { src: sprites.closed || part.src, sy: 1, open: mo };
      var key = form < -.38 ? 'i' : form > .38 ? 'o' : 'a';
      if (sprites[key]) return { src: sprites[key], sy: 1, open: mo };
      return { src: part.src, sy: 1 + mo * 1.5, open: mo };
    }
    return { src: part.src, sy: 1, open: 1 };
  }

  /**
   * 主绘制。opts: { background, width, height, isolate, alphaOnly }
   */
  E.Renderer = function () { this.cache = new ImageCache(); };
  E.Renderer.prototype.prepare = function (project) { this.cache.prepare(project); };
  E.Renderer.prototype.draw = function (ctx, project, values, opts) {
    opts = opts || {};
    var w = opts.width || project.canvas.w, h = opts.height || project.canvas.h;
    var solved = E.solve(project, values), i;
    var parts = project.parts || []; // 只读遍历，无需每帧复制数组
    if (opts.clear !== false) ctx.clearRect(0, 0, w, h);
    for (i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part.visible) continue;
      if (opts.isolate && opts.isolate !== part.id) continue;
      var t = solved.parts[part.id];
      var alpha = E.clamp((part.opacity == null ? 1 : part.opacity) * t.alpha, 0, 1);
      if (alpha <= 0) continue; // 完全透明：跳过精灵选择、缓存查找与整条变换链
      var sp = pickSprite(part, t, values);
      var img = this.cache.get(sp.src);
      if (!img) continue;
      var gr = solved.groups[part.group] || solved.groups.body;
      var pv = part.pivot || gr.pivot;
      ctx.save();
      ctx.globalAlpha = alpha;
      // 父组：绕枢轴旋转、转头平移、呼吸纵向缩放
      ctx.translate(gr.pivot.x, gr.pivot.y);
      ctx.rotate(gr.rot);
      ctx.scale(1, gr.breath);
      ctx.translate(-gr.pivot.x, -gr.pivot.y);
      ctx.translate(gr.dx, gr.dy);
      // 部件自身变换（绑定驱动）
      ctx.translate(pv.x, pv.y);
      ctx.rotate(t.rot);
      ctx.scale(t.sx * 1, t.sy * sp.sy);
      ctx.translate(-pv.x, -pv.y);
      ctx.translate(t.dx, t.dy);
      var bend = t.bend;
      var profile = (part.warp && part.warp.enabled && part.warp.points && part.warp.points.length >= 2)
        ? part.warp.points : null;
      drawWarped(ctx, img, { x: part.x, y: part.y, w: part.w, h: part.h }, bend, profile);
      ctx.restore();
    }
    return solved;
  };

  /** 编辑器叠加层：网格 / 锚点 / 选中框 / 轮廓 / 形变控制点 */
  E.drawOverlay = function (ctx, project, opts) {
    opts = opts || {};
    var w = project.canvas.w, h = project.canvas.h;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (opts.grid) {
      // 脏工程 / 外部调用可能传入极小步长，绘制数万条线会卡死主线程。
      // 下限 5px：既保留网格可用性，又把每方向线数限制在画布宽度/5 以内。
      var step = Math.max(5, Number(opts.grid) || 0);
      if (!isFinite(step)) step = 5;
      ctx.strokeStyle = 'rgba(140,160,220,.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var x = 0; x <= w; x += step) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, h); }
      for (var y = 0; y <= h; y += step) { ctx.moveTo(0, y + .5); ctx.lineTo(w, y + .5); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(140,160,220,.26)';
      ctx.beginPath();
      for (var x2 = 0; x2 <= w; x2 += step * 5) { ctx.moveTo(x2 + .5, 0); ctx.lineTo(x2 + .5, h); }
      for (var y2 = 0; y2 <= h; y2 += step * 5) { ctx.moveTo(0, y2 + .5); ctx.lineTo(w, y2 + .5); }
      ctx.stroke();
    }
    if (opts.showAnchors) {
      var colors = { eyeL: '#4ea8ff', eyeR: '#4ea8ff', mouth: '#ff9d5c', head: '#a78bfa', headPivot: '#f472b6', bodyPivot: '#f472b6', chin: '#94a3b8' };
      Object.keys(project.anchors || {}).forEach(function (k) {
        var p = project.anchors[k]; if (!p) return;
        ctx.strokeStyle = colors[k] || '#94a3b8'; ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(p.x - 12, p.y); ctx.lineTo(p.x + 12, p.y);
        ctx.moveTo(p.x, p.y - 12); ctx.lineTo(p.x, p.y + 12); ctx.stroke();
        ctx.font = '12px system-ui'; ctx.fillText(k, p.x + 11, p.y - 9);
      });
    }
    if (opts.polygon && opts.polygon.length) {
      ctx.strokeStyle = '#f59e0b'; ctx.fillStyle = 'rgba(245,158,11,.12)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(opts.polygon[0][0], opts.polygon[0][1]);
      opts.polygon.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
      if (opts.polygonClosed) ctx.closePath();
      ctx.fill(); ctx.stroke();
      opts.polygon.forEach(function (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, Math.PI * 2); ctx.fillStyle = '#fbbf24'; ctx.fill(); });
    }
    var sel = (project.parts || []).filter(function (p) { return p.id === opts.selectedPart; })[0];
    if (sel && opts.showSelection !== false) {
      ctx.strokeStyle = '#7c6cff'; ctx.lineWidth = 2; ctx.setLineDash([8, 5]);
      ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
      ctx.setLineDash([]);
      ctx.fillStyle = '#7c6cff';
      ctx.fillRect(sel.x - 4, sel.y - 4, 8, 8);
      ctx.fillRect(sel.x + sel.w - 4, sel.y + sel.h - 4, 8, 8);
      if (sel.outline && sel.outline.length) {
        ctx.strokeStyle = 'rgba(124,108,255,.7)'; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(sel.outline[0][0], sel.outline[0][1]);
        sel.outline.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
        ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
      }
      if (opts.showWarp) {
        var pts = (sel.warp && sel.warp.points) || [0, 0, 0, 0, 0];
        ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 2;
        ctx.beginPath();
        for (var j = 0; j < pts.length; j++) {
          var yy = sel.y + sel.h * j / (pts.length - 1), xx = sel.x + sel.w / 2 + pts[j];
          if (j === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.stroke();
        for (var j2 = 0; j2 < pts.length; j2++) {
          var cy = sel.y + sel.h * j2 / (pts.length - 1), cx = sel.x + sel.w / 2 + pts[j2];
          ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#2dd4bf'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
    }
    ctx.restore();
  };

  /* ------------------------------------------------------------ Canvas 工具 */
  E.layer = function (w, h, fn) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); fn(x, w, h);
    return c.toDataURL('image/png');
  };
  /** 错误里带素材摘要（不泄漏 base64 全文），便于多图导入 / 重建分层时定位坏图 */
  function srcHint(src) {
    var s = String(src == null ? '' : src);
    if (s.indexOf('data:') === 0) {
      var comma = s.indexOf(',');
      return s.slice(0, Math.min(comma < 0 ? 40 : comma, 40)) + (comma >= 0 ? '(base64 ' + (s.length - comma - 1) + ' 字符)' : '');
    }
    return s.slice(0, 60);
  }
  E.loadImage = function (src) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { reject(new Error('图片解码失败：' + srcHint(src))); };
      im.src = src;
    });
  };
  E.imageCanvas = function (im, maxSide) {
    var iw = Math.max(1, Number(im && im.naturalWidth) || 1);
    var ih = Math.max(1, Number(im && im.naturalHeight) || 1);
    // maxSide 非法（NaN / 负 / 0）时退化为原尺寸，而不是产生 NaN×NaN 的画布
    var cap = Number(maxSide);
    if (!isFinite(cap) || cap <= 0) cap = Math.max(iw, ih);
    var s = Math.min(1, cap / Math.max(iw, ih));
    var w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(im, 0, 0, w, h);
    return c;
  };

  /* ------------------------------------------------------------ 示例角色 */
  E.createDemo = function () {
    var W = 1024, H = 1024;
    var A = {
      head: { x: 512, y: 386 }, eyeL: { x: 428, y: 402 }, eyeR: { x: 596, y: 402 },
      mouth: { x: 512, y: 505 }, chin: { x: 512, y: 578 },
      headPivot: { x: 512, y: 610 }, bodyPivot: { x: 512, y: 960 }
    };
    function grad(x, x0, y0, x1, y1, c0, c1) {
      var g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, c0); g.addColorStop(1, c1); return g;
    }
    function ellipse(x, cx, cy, rx, ry, fill) {
      x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fillStyle = fill; x.fill();
    }
    function stroke(x, col, w) { x.strokeStyle = col; x.lineWidth = w || 5; x.lineCap = 'round'; x.lineJoin = 'round'; }

    var hairBack = E.layer(W, H, function (x) {
      x.fillStyle = grad(x, 300, 120, 760, 850, '#8d73ee', '#4b359c');
      x.beginPath();
      x.moveTo(512, 118);
      x.bezierCurveTo(760, 118, 800, 330, 770, 520);
      x.bezierCurveTo(790, 660, 760, 790, 706, 852);
      x.lineTo(318, 852);
      x.bezierCurveTo(264, 790, 234, 660, 254, 520);
      x.bezierCurveTo(224, 330, 264, 118, 512, 118);
      x.closePath(); x.fill();
      x.globalAlpha = .35; x.fillStyle = '#c9b6ff';
      x.beginPath(); x.ellipse(512, 250, 190, 90, 0, 0, Math.PI * 2); x.fill();
      x.globalAlpha = 1;
    });

    var body = E.layer(W, H, function (x) {
      // 手臂
      stroke(x, '#ffe0cf', 56);
      x.beginPath(); x.moveTo(348, 690); x.quadraticCurveTo(280, 800, 320, 890); x.stroke();
      x.beginPath(); x.moveTo(676, 690); x.quadraticCurveTo(744, 800, 704, 890); x.stroke();
      // 连衣裙
      x.fillStyle = grad(x, 340, 620, 700, 990, '#ff9fc0', '#e25d93');
      x.beginPath();
      x.moveTo(390, 636); x.quadraticCurveTo(512, 600, 634, 636);
      x.lineTo(742, 968); x.quadraticCurveTo(512, 1010, 282, 968);
      x.closePath(); x.fill();
      // 领口
      x.fillStyle = '#fff6fa';
      x.beginPath(); x.moveTo(420, 630); x.lineTo(512, 700); x.lineTo(604, 630);
      x.quadraticCurveTo(512, 664, 420, 630); x.closePath(); x.fill();
      // 腰带与褶皱
      stroke(x, 'rgba(255,255,255,.55)', 8);
      x.beginPath(); x.moveTo(330, 870); x.quadraticCurveTo(512, 910, 694, 870); x.stroke();
      x.beginPath(); x.moveTo(430, 730); x.lineTo(400, 950); x.moveTo(594, 730); x.lineTo(624, 950); x.stroke();
      // 蝴蝶结
      x.fillStyle = '#ffd3e4';
      x.beginPath(); x.ellipse(472, 682, 30, 18, -.5, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.ellipse(552, 682, 30, 18, .5, 0, Math.PI * 2); x.fill();
      ellipse(x, 512, 682, 12, 12, '#fff');
      // 脖子
      x.fillStyle = '#f7cdbb';
      x.fillRect(478, 560, 68, 76);
    });

    var head = E.layer(W, H, function (x) {
      // 耳朵
      x.fillStyle = '#f9d2c1';
      x.beginPath(); x.ellipse(322, 400, 26, 42, -.2, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.ellipse(702, 400, 26, 42, .2, 0, Math.PI * 2); x.fill();
      // 脸
      x.fillStyle = grad(x, 380, 200, 640, 590, '#fff0e4', '#ffd9c6');
      x.beginPath();
      x.moveTo(512, 176);
      x.bezierCurveTo(690, 176, 712, 330, 700, 440);
      x.bezierCurveTo(690, 550, 610, 600, 512, 600);
      x.bezierCurveTo(414, 600, 334, 550, 324, 440);
      x.bezierCurveTo(312, 330, 334, 176, 512, 176);
      x.closePath(); x.fill();
      // 颈部阴影
      x.globalAlpha = .28; x.fillStyle = '#e7a991';
      x.beginPath(); x.ellipse(512, 560, 78, 22, 0, 0, Math.PI * 2); x.fill();
      x.globalAlpha = 1;
      // 眉毛
      stroke(x, '#6c4a86', 9);
      x.beginPath(); x.moveTo(378, 330); x.quadraticCurveTo(428, 310, 476, 330); x.stroke();
      x.beginPath(); x.moveTo(548, 330); x.quadraticCurveTo(596, 310, 646, 330); x.stroke();
      // 鼻子
      stroke(x, 'rgba(224,150,130,.7)', 5);
      x.beginPath(); x.moveTo(508, 452); x.quadraticCurveTo(520, 462, 528, 452); x.stroke();
    });

    function eyeLayer(cx, cy) {
      return E.layer(W, H, function (x) {
        // 眼白
        x.fillStyle = '#fffafd';
        x.beginPath(); x.ellipse(cx, cy, 54, 64, 0, 0, Math.PI * 2); x.fill();
        // 虹膜
        x.save();
        x.beginPath(); x.ellipse(cx, cy + 4, 50, 60, 0, 0, Math.PI * 2); x.clip();
        ellipse(x, cx, cy + 12, 40, 46, grad(x, cx, cy - 30, cx, cy + 60, '#a78bfa', '#3d2a7a'));
        ellipse(x, cx, cy + 24, 22, 24, '#241a4d');
        ellipse(x, cx - 16, cy - 14, 14, 17, 'rgba(255,255,255,.92)');
        ellipse(x, cx + 18, cy + 30, 7, 8, 'rgba(255,255,255,.55)');
        x.restore();
        // 上睫毛
        stroke(x, '#3a2a60', 12);
        x.beginPath(); x.moveTo(cx - 58, cy - 14);
        x.quadraticCurveTo(cx, cy - 88, cx + 58, cy - 12); x.stroke();
        stroke(x, '#3a2a60', 6);
        x.beginPath(); x.moveTo(cx + 52, cy - 24); x.lineTo(cx + 68, cy - 38); x.stroke();
        // 下眼睑
        stroke(x, 'rgba(120,80,120,.45)', 4);
        x.beginPath(); x.moveTo(cx - 46, cy + 52); x.quadraticCurveTo(cx, cy + 72, cx + 46, cy + 50); x.stroke();
      });
    }
    function closedEye(cx, cy) {
      return E.layer(W, H, function (x) {
        stroke(x, '#3a2a60', 11);
        x.beginPath(); x.moveTo(cx - 54, cy + 6);
        x.quadraticCurveTo(cx, cy + 44, cx + 54, cy + 4); x.stroke();
        stroke(x, '#3a2a60', 5);
        x.beginPath(); x.moveTo(cx + 46, cy + 16); x.lineTo(cx + 60, cy + 28); x.stroke();
      });
    }
    var mouthClosed = E.layer(W, H, function (x) {
      stroke(x, '#a04a6b', 7);
      x.beginPath(); x.moveTo(482, 505); x.quadraticCurveTo(512, 528, 542, 505); x.stroke();
    });
    function mouthSprite(kind) {
      return E.layer(W, H, function (x) {
        var cx = 512, cy = 508;
        if (kind === 'a') {
          ellipse(x, cx, cy, 30, 26, '#8e3f5d');
          ellipse(x, cx, cy + 14, 18, 9, '#f08aa2');
        } else if (kind === 'i') {
          x.fillStyle = '#8e3f5d';
          x.beginPath(); x.ellipse(cx, cy, 40, 11, 0, 0, Math.PI * 2); x.fill();
        } else {
          ellipse(x, cx, cy, 20, 26, '#8e3f5d');
          ellipse(x, cx, cy + 12, 11, 8, '#f08aa2');
        }
      });
    }
    var blush = E.layer(W, H, function (x) {
      x.globalAlpha = .55;
      ellipse(x, 372, 474, 44, 20, '#ff9ab0');
      ellipse(x, 652, 474, 44, 20, '#ff9ab0');
      x.globalAlpha = 1;
      stroke(x, 'rgba(255,255,255,.5)', 3);
      x.beginPath(); x.moveTo(352, 470); x.lineTo(364, 480); x.moveTo(382, 468); x.lineTo(392, 480); x.stroke();
    });
    var hairFront = E.layer(W, H, function (x) {
      x.fillStyle = grad(x, 320, 140, 720, 500, '#a58bf5', '#6046b8');
      x.beginPath();
      x.moveTo(310, 350);
      x.bezierCurveTo(300, 190, 400, 132, 512, 132);
      x.bezierCurveTo(640, 132, 724, 200, 714, 350);
      x.lineTo(660, 300);
      x.quadraticCurveTo(620, 350, 578, 288);
      x.quadraticCurveTo(540, 350, 492, 286);
      x.quadraticCurveTo(444, 348, 398, 292);
      x.quadraticCurveTo(356, 336, 310, 350);
      x.closePath(); x.fill();
      // 侧发
      x.beginPath(); x.moveTo(316, 300); x.bezierCurveTo(286, 460, 300, 600, 348, 690);
      x.lineTo(392, 664); x.bezierCurveTo(348, 560, 344, 420, 366, 310); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(708, 300); x.bezierCurveTo(738, 460, 724, 600, 676, 690);
      x.lineTo(632, 664); x.bezierCurveTo(676, 560, 680, 420, 658, 310); x.closePath(); x.fill();
      // 高光
      x.globalAlpha = .3; x.fillStyle = '#e7dcff';
      x.beginPath(); x.ellipse(500, 196, 150, 34, -.12, 0, Math.PI * 2); x.fill();
      x.globalAlpha = 1;
      // 猫耳
      x.fillStyle = '#7c5fdc';
      x.beginPath(); x.moveTo(338, 208); x.lineTo(300, 96); x.lineTo(410, 160); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(686, 208); x.lineTo(724, 96); x.lineTo(614, 160); x.closePath(); x.fill();
      x.fillStyle = '#ffb3c9';
      x.beginPath(); x.moveTo(340, 186); x.lineTo(318, 124); x.lineTo(390, 166); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(684, 186); x.lineTo(706, 124); x.lineTo(634, 166); x.closePath(); x.fill();
    });
    var ahoge = E.layer(W, H, function (x) {
      stroke(x, '#8d73ee', 16);
      x.beginPath(); x.moveTo(514, 146);
      x.bezierCurveTo(500, 88, 560, 56, 592, 84);
      x.bezierCurveTo(618, 108, 584, 132, 566, 116); x.stroke();
    });
    var tail = E.layer(W, H, function (x) {
      stroke(x, '#7c5fdc', 54);
      x.beginPath(); x.moveTo(700, 880);
      x.bezierCurveTo(810, 900, 900, 840, 890, 740);
      x.bezierCurveTo(884, 676, 826, 656, 812, 704); x.stroke();
      stroke(x, '#b9a2ff', 16);
      x.beginPath(); x.moveTo(812, 704); x.quadraticCurveTo(846, 672, 878, 708); x.stroke();
    });

    function part(id, name, kind, group, src, sprites, pivot) {
      return {
        id: id, name: name, kind: kind, group: group, src: src, sprites: sprites || {},
        x: 0, y: 0, w: W, h: H, pivot: pivot, visible: true, opacity: 1, locked: false,
        warp: { enabled: false, points: [0, 0, 0, 0, 0] }
      };
    }
    var parts = [
      part('p_hairback', '后发', 'hairBack', 'head', hairBack, {}, A.headPivot),
      part('p_tail', '尾巴', 'tail', 'body', tail, {}, { x: 700, y: 880 }),
      part('p_body', '身体 / 服装', 'body', 'body', body, {}, A.bodyPivot),
      part('p_head', '脸部', 'head', 'head', head, {}, A.headPivot),
      part('p_eyeL', '左眼', 'eyeL', 'head', eyeLayer(A.eyeL.x, A.eyeL.y), { closed: closedEye(A.eyeL.x, A.eyeL.y) }, A.eyeL),
      part('p_eyeR', '右眼', 'eyeR', 'head', eyeLayer(A.eyeR.x, A.eyeR.y), { closed: closedEye(A.eyeR.x, A.eyeR.y) }, A.eyeR),
      part('p_blush', '腮红', 'blush', 'head', blush, {}, A.headPivot),
      part('p_mouth', '嘴巴', 'mouth', 'head', mouthClosed, { closed: mouthClosed, a: mouthSprite('a'), i: mouthSprite('i'), o: mouthSprite('o') }, A.mouth),
      part('p_hairfront', '前发 / 猫耳', 'hairFront', 'head', hairFront, {}, A.headPivot),
      part('p_ahoge', '呆毛', 'strand', 'head', ahoge, {}, { x: 514, y: 146 })
    ];
    return { canvas: { w: W, h: H }, anchors: A, parts: parts, source: null };
  };

  /* ------------------------------------------------------------ 单图自动分层 */
  E.locateFace = function (canvas) {
    var w = canvas.width, h = canvas.height;
    var ctx = canvas.getContext('2d');
    var data;
    try { data = ctx.getImageData(0, 0, w, h).data; } catch (e) { data = null; }
    var def = {
      head: { x: w * .5, y: h * .38 }, eyeL: { x: w * .36, y: h * .40 }, eyeR: { x: w * .64, y: h * .40 },
      mouth: { x: w * .5, y: h * .57 }, chin: { x: w * .5, y: h * .68 },
      headPivot: { x: w * .5, y: h * .66 }, bodyPivot: { x: w * .5, y: h * .95 }
    };
    if (!data) return { anchors: def, auto: false };
    function darkness(cx, cy, rx, ry) {
      var n = 0, sum = 0, step = 3;
      for (var y = Math.max(0, Math.floor(cy - ry)); y < Math.min(h, Math.ceil(cy + ry)); y += step) {
        for (var x = Math.max(0, Math.floor(cx - rx)); x < Math.min(w, Math.ceil(cx + rx)); x += step) {
          var i = (y * w + x) * 4;
          // 透明像素不计入"暗斑"：透明区 RGB 常为 0，忽略 alpha 会把整片空白
          // 当成眼睛/嘴，透明底立绘的自动定位会锁到角色之外（实测可复现）。
          var alpha = data.length > i + 3 ? data[i + 3] : 255;
          if (alpha < 40) continue;
          var l = .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2];
          if (l < 115) sum += (115 - l) / 115;
          n++;
        }
      }
      // 采样区几乎全透明时返回 0，让 best() 不会把空白区当成高分候选
      return n >= 3 ? sum / n : 0;
    }
    function best(x0, x1, y0, y1) {
      var bx = (x0 + x1) / 2, by = (y0 + y1) / 2, bs = -1, lo = Infinity, hi = -Infinity;
      for (var y = y0; y < y1; y += Math.max(6, h / 34)) {
        for (var x = x0; x < x1; x += Math.max(6, w / 34)) {
          var s = darkness(x, y, w * .035, h * .022);
          if (s < lo) lo = s;
          if (s > hi) hi = s;
          if (s > bs) { bs = s; bx = x; by = y; }
        }
      }
      // 整片均匀（例如全暗背景）时分数近乎常数，best() 会锁到搜索窗左上角
      // 却报告 auto=true——这种"假成功"比老实降级更有害。
      return { x: bx, y: by, score: bs, spread: hi - lo };
    }
    var L = best(w * .24, w * .47, h * .25, h * .52);
    var R = best(w * .53, w * .76, h * .25, h * .52);
    // 嘴部置信度也参与 auto 判定：遮嘴角色此前仍报 auto=true，UI 不提示补点
    var ok = L.score > .055 && R.score > .055 && Math.abs(L.y - R.y) < h * .1 &&
      L.spread > .015 && R.spread > .015;
    if (!ok) return { anchors: def, auto: false };
    var ey = (L.y + R.y) / 2;
    var M = best(w * .42, w * .58, ey + h * .06, Math.min(h * .8, ey + h * .22));
    var mouthOk = M.score > .02 && M.spread > .01;
    var mouth = mouthOk ? { x: M.x, y: M.y } : { x: w * .5, y: ey + h * .15 };
    var a = {
      head: { x: (L.x + R.x) / 2, y: ey - h * .06 },
      eyeL: { x: L.x, y: L.y }, eyeR: { x: R.x, y: R.y },
      mouth: mouth,
      chin: { x: mouth.x, y: mouth.y + h * .1 },
      headPivot: { x: (L.x + R.x) / 2, y: mouth.y + h * .12 },
      bodyPivot: { x: w * .5, y: h * .95 }
    };
    return { anchors: a, auto: mouthOk };
  };

  function featheredCut(srcCanvas, cx, cy, rx, ry) {
    var w = srcCanvas.width, h = srcCanvas.height;
    return E.layer(w, h, function (x) {
      x.drawImage(srcCanvas, 0, 0);
      x.globalCompositeOperation = 'destination-in';
      x.save(); x.translate(cx, cy); x.scale(rx, ry);
      var g = x.createRadialGradient(0, 0, .55, 0, 0, 1);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.78, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.beginPath(); x.arc(0, 0, 1, 0, Math.PI * 2); x.fillStyle = g; x.fill();
      x.restore();
    });
  }

  /** 由单张立绘生成可动工程骨架 */
  E.segment = function (imageDataUrl, anchorsOverride, name) {
    return E.loadImage(imageDataUrl).then(function (im) {
      var c = E.imageCanvas(im, 1024);
      var w = c.width, h = c.height;
      var loc = E.locateFace(c);
      // 归一化 _ratio 时必须复制调用方对象：过去直接引用并 delete A._ratio，
      // 会篡改调用方持有的锚点（违反引擎 API 的纯函数预期，且让重复调用结果漂移）。
      var A = anchorsOverride ? JSON.parse(JSON.stringify(anchorsOverride)) : loc.anchors;
      // 锚点按比例归一到实际画布
      if (anchorsOverride && anchorsOverride._ratio) {
        var r = anchorsOverride._ratio;
        Object.keys(A).forEach(function (k) {
          if (A[k] && typeof A[k].x === 'number') A[k] = { x: A[k].x * r, y: A[k].y * r };
        });
        delete A._ratio;
      }
      var rx = Math.max(18, w * .062), ry = Math.max(12, h * .038);
      // 手动补点 / 外部工程可能只带部分锚点：缺键时给出明确错误，而不是
      // 在 A.eyeR.x 处抛 TypeError 让整批导入失败且无法定位。
      var need = ['eyeL', 'eyeR', 'mouth'];
      for (var ni = 0; ni < need.length; ni++) {
        var na = A[need[ni]];
        if (!na || !isFinite(na.x) || !isFinite(na.y)) {
          throw new Error('五官锚点「' + need[ni] + '」缺失或非法，请重新补点');
        }
        na.x = E.clampNum(na.x, 0, w, w / 2);
        na.y = E.clampNum(na.y, 0, h, h / 2);
      }
      // 手动补点路径此前不重算头部锚点，导致移动眼睛后歪头仍绕旧枢轴。
      // 与自动定位路径保持同一套推导规则。
      if (anchorsOverride) {
        var ex = (A.eyeL.x + A.eyeR.x) / 2, ey = (A.eyeL.y + A.eyeR.y) / 2;
        if (!A.head || !isFinite(A.head.x)) A.head = { x: ex, y: ey - h * .06 };
        if (!A.chin || !isFinite(A.chin.x)) A.chin = { x: A.mouth.x, y: A.mouth.y + h * .1 };
        if (!A.headPivot || !isFinite(A.headPivot.x)) {
          A.headPivot = { x: ex, y: Math.max(A.mouth.y + h * .12, ey + h * .05) };
        }
      }
      var eyeL = featheredCut(c, A.eyeL.x, A.eyeL.y, rx, ry);
      var eyeR = featheredCut(c, A.eyeR.x, A.eyeR.y, rx, ry);
      var mouth = featheredCut(c, A.mouth.x, A.mouth.y, rx * .82, ry * .8);
      // 底图：把眼/嘴区域用上方邻近像素近似补底
      var base = E.layer(w, h, function (x) {
        x.drawImage(c, 0, 0);
        [A.eyeL, A.eyeR, A.mouth].forEach(function (p, idx) {
          x.save();
          x.beginPath(); x.ellipse(p.x, p.y, rx * (idx === 2 ? .82 : 1) * 1.06, ry * (idx === 2 ? .8 : 1) * 1.08, 0, 0, Math.PI * 2);
          x.clip();
          x.filter = 'blur(9px)';
          x.drawImage(c, 0, -ry * 1.9, w, h);
          x.filter = 'none';
          x.restore();
        });
      });
      function strokeLayer(fn) { return E.layer(w, h, fn); }
      var dark = '#4a3355';
      // 采样原图嘴部颜色
      try {
        var d = c.getContext('2d').getImageData(Math.round(A.mouth.x), Math.round(A.mouth.y), 1, 1).data;
        if (d[0] + d[1] + d[2] < 600) dark = 'rgb(' + Math.max(40, d[0] * .6) + ',' + Math.max(25, d[1] * .6) + ',' + Math.max(35, d[2] * .6) + ')';
      } catch (e) { /* ignore */ }
      function drawStroke(x, col, lw) { x.strokeStyle = col; x.lineWidth = lw || 7; x.lineCap = 'round'; x.lineJoin = 'round'; }
      var closedL = strokeLayer(function (x) {
        drawStroke(x, dark, 8);
        x.beginPath(); x.moveTo(A.eyeL.x - rx * .8, A.eyeL.y + 2);
        x.quadraticCurveTo(A.eyeL.x, A.eyeL.y + ry * .9, A.eyeL.x + rx * .8, A.eyeL.y + 2); x.stroke();
      });
      var closedR = strokeLayer(function (x) {
        drawStroke(x, dark, 8);
        x.beginPath(); x.moveTo(A.eyeR.x - rx * .8, A.eyeR.y + 2);
        x.quadraticCurveTo(A.eyeR.x, A.eyeR.y + ry * .9, A.eyeR.x + rx * .8, A.eyeR.y + 2); x.stroke();
      });
      function mouthSprite(kind) {
        return strokeLayer(function (x) {
          var cx = A.mouth.x, cy = A.mouth.y;
          x.fillStyle = dark;
          if (kind === 'closed') {
            drawStroke(x, dark, 6);
            x.beginPath(); x.moveTo(cx - rx * .6, cy); x.quadraticCurveTo(cx, cy + ry * .45, cx + rx * .6, cy); x.stroke();
          } else if (kind === 'a') {
            x.beginPath(); x.ellipse(cx, cy, rx * .5, ry * .8, 0, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#e7849b'; x.beginPath(); x.ellipse(cx, cy + ry * .45, rx * .28, ry * .28, 0, 0, Math.PI * 2); x.fill();
          } else if (kind === 'i') {
            x.beginPath(); x.ellipse(cx, cy, rx * .62, ry * .24, 0, 0, Math.PI * 2); x.fill();
          } else {
            x.beginPath(); x.ellipse(cx, cy, rx * .32, ry * .78, 0, 0, Math.PI * 2); x.fill();
          }
        });
      }
      function part(id, nm, kind, group, src, sprites, pivot) {
        return {
          id: id, name: nm, kind: kind, group: group, src: src, sprites: sprites || {},
          x: 0, y: 0, w: w, h: h, pivot: pivot, visible: true, opacity: 1, locked: false,
          warp: { enabled: false, points: [0, 0, 0, 0, 0] }
        };
      }
      var parts = [
        part('p_base', '底图', 'base', 'body', base, {}, A.bodyPivot),
        part('p_eyeL', '左眼', 'eyeL', 'head', eyeL, { closed: closedL }, A.eyeL),
        part('p_eyeR', '右眼', 'eyeR', 'head', eyeR, { closed: closedR }, A.eyeR),
        part('p_mouth', '嘴巴', 'mouth', 'head', mouth, {
          closed: mouthSprite('closed'), a: mouthSprite('a'), i: mouthSprite('i'), o: mouthSprite('o')
        }, A.mouth)
      ];
      return {
        canvas: { w: w, h: h }, anchors: A, parts: parts, auto: loc.auto,
        source: { name: name || '立绘', width: im.naturalWidth, height: im.naturalHeight, dataUrl: imageDataUrl }
      };
    });
  };

  /** 按多边形从底图裁出新部件 */
  /** 多边形至少需要 3 个有效顶点才能构成裁切区域。作为公共引擎 API，
   *  空 / 退化输入必须安全降级而不是抛 TypeError（UI 虽有守卫，导出脚本与外部
   *  调用不受其约束）。 */
  function validPolygon(poly) {
    return Array.isArray(poly) && poly.length >= 3 && poly.every(function (p) {
      return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]);
    });
  }
  E.cutPolygon = function (baseSrc, polygon, w, h) {
    if (!validPolygon(polygon)) return Promise.resolve(E.layer(w, h, function () {}));
    return E.loadImage(baseSrc).then(function (im) {
      return E.layer(w, h, function (x) {
        x.drawImage(im, 0, 0, w, h);
        x.globalCompositeOperation = 'destination-in';
        x.beginPath(); x.moveTo(polygon[0][0], polygon[0][1]);
        for (var i = 1; i < polygon.length; i++) x.lineTo(polygon[i][0], polygon[i][1]);
        x.closePath(); x.fillStyle = '#000'; x.fill();
      });
    });
  };

  /** 从底图擦除多边形区域（新增独立部件时避免重影）。无效多边形返回未擦除的底图。 */
  E.erasePolygon = function (baseSrc, polygon, w, h) {
    // 与 cutPolygon 一致：无效多边形返回 dataURL 字符串，而不是 Image 对象
    // （调用方把结果直接当 part.src 用，对象会被字符串化成 "[object Image]"）。
    if (!validPolygon(polygon)) return E.loadImage(baseSrc).then(function (im) {
      return E.layer(w, h, function (x) { x.drawImage(im, 0, 0, w, h); });
    });
    return E.loadImage(baseSrc).then(function (im) {
      return E.layer(w, h, function (x) {
        x.drawImage(im, 0, 0, w, h);
        x.globalCompositeOperation = 'destination-out';
        x.beginPath(); x.moveTo(polygon[0][0], polygon[0][1]);
        for (var i = 1; i < polygon.length; i++) x.lineTo(polygon[i][0], polygon[i][1]);
        x.closePath(); x.fillStyle = '#000'; x.fill();
      });
    });
  };

  /** 导出快照：新建离屏 canvas 并绘制当前姿态 */
  E.snapshot = function (renderer, project, values, opts) {
    opts = opts || {};
    var c = document.createElement('canvas');
    c.width = opts.width || project.canvas.w;
    c.height = opts.height || project.canvas.h;
    var ctx = c.getContext('2d');
    if (opts.background && opts.background !== 'transparent' && opts.background !== 'checker') {
      ctx.fillStyle = opts.background; ctx.fillRect(0, 0, c.width, c.height);
    }
    renderer.draw(ctx, project, values, { width: c.width, height: c.height, clear: false });
    return c;
  };
})();
