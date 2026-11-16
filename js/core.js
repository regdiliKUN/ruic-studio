/* RuiC Studio · 核心数据层：工程 schema / 状态 / 事件 / 撤销 / ZIP / 工具 */
(function () {
  'use strict';
  var LF = (window.LF = window.LF || {});
  var E = LF.engine;

  /* --------------------------------------------------------------- 通用工具 */
  var U = (LF.utils = {});
  U.$ = function (s, root) { return (root || document).querySelector(s); };
  U.$$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  U.uid = function (p) { return (p || 'id') + '_' + Math.random().toString(36).slice(2, 9); };
  U.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  U.fmtTime = function (t) {
    t = Math.max(0, t || 0);
    var m = Math.floor(t / 60), s = t - m * 60;
    return String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0');
  };
  /** 解码 data URL；输入不是合法 base64 图片时返回 null（由调用方决定降级，不让整包失败） */
  U.dataUrlBytes = function (dataUrl) {
    var s = String(dataUrl == null ? '' : dataUrl), comma = s.indexOf(',');
    if (s.slice(0, 5) !== 'data:' || comma < 0) return null;
    if (s.slice(5, comma).indexOf(';base64') < 0) return null;
    var bin;
    try { bin = atob(s.slice(comma + 1).trim()); }
    catch (e) { return null; }
    if (!bin.length) return null;
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  U.bytesDataUrl = function (bytes, mime) {
    if (!bytes || typeof bytes.length !== 'number') bytes = new Uint8Array(0);
    var s = '', chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray ? bytes.subarray(i, i + chunk) : bytes.slice(i, i + chunk));
    }
    return 'data:' + (mime || 'image/png') + ';base64,' + btoa(s);
  };
  U.textBytes = function (s) { return new TextEncoder().encode(s); };
  U.bytesText = function (b) { return new TextDecoder().decode(b); };
  U.readFile = function (file, as) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('文件读取失败')); };
      if (as === 'buffer') r.readAsArrayBuffer(file);
      else if (as === 'text') r.readAsText(file);
      else r.readAsDataURL(file);
    });
  };
  U.download = function (blob, filename) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  };
  U.blob = function (data, mime) { return new Blob([data], { type: mime || 'application/octet-stream' }); };
  U.deep = function (o) { return JSON.parse(JSON.stringify(o)); };

  /* --------------------------------------------------------------- 图标 */
  var P = {
    import: '<path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5M3 17l9 5 9-5"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    motion: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.6"/>',
    export: '<path d="M12 16V4m0 0 4 4m-4-4L8 8M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    save: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v6h8V4M8 20v-6h8v6"/>',
    play: '<path d="m7 4 13 8-13 8V4Z"/>',
    pause: '<path d="M8 4v16M16 4v16"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    eyeoff: '<path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.9A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-2.4 3.1M6.2 7.2A17 17 0 0 0 2 12s3.5 6 10 6c1 0 2-.1 2.9-.4"/>',
    up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    camera: '<path d="M3 8h4l2-2h6l2 2h4v11H3z"/><circle cx="12" cy="13" r="3.4"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    close: '<path d="M5 5l14 14M19 5 5 19"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 3.4 2.5c-.7.3-1 .9-1 1.7v.3M12 17h.01"/>',
    grid: '<path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18"/>',
    polygon: '<path d="m12 3 8 6-3 10H7L4 9z"/><circle cx="12" cy="3" r="1.6"/><circle cx="20" cy="9" r="1.6"/>',
    select: '<path d="m4 3 7 17 2.5-6.5L20 11 4 3Z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.6"/><path d="m4 17 5-5 4 4 3-3 4 4"/>',
    folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
    record: '<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5"/>',
    zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15 15 6 6M10.5 7v7M7 10.5h7"/>',
    zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15 15 6 6M7 10.5h7"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    brush: '<path d="m14 5 5 5-8 8-5-5 8-8Z"/><path d="M6 13c-2 1-3 3-3 6 3 0 5-1 6-3"/>',
    package: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>'
  };
  U.icon = function (name, size) {
    return '<svg class="ico" width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[name] || P.spark) + '</svg>';
  };

  /* --------------------------------------------------------------- ZIP（store） */
  var crcTable = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  var ZIP = (LF.zip = {});
  /** 规范化包内路径：去掉盘符、绝对路径、.. 段与 shell/路径敏感字符 */
  function cleanZipName(name) {
    var s = String(name == null ? '' : name).replace(/\\/g, '/');
    s = s.replace(/^[A-Za-z]:/, '').replace(/^\/+/, '');
    s = s.split('/').filter(function (seg) { return seg && seg !== '.' && seg !== '..'; }).join('/');
    s = s.replace(/[^\w.\-\/\u4e00-\u9fa5]/g, '_');
    // 读侧拒绝任何含 '..' 的名字，写侧必须保证规范化结果读得回来（写读对称）。
    // 连续点（如文件名 '...' 或 '..' 残留）折叠为下划线，避免自产包被自己拒绝。
    while (s.indexOf('..') >= 0) s = s.replace(/\.\./g, '_');
    s = s.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
    // ZIP 本地头用 Uint16 存 nameLen，超长名字会截断成损坏包；截到 240 字符足够表达任意素材名。
    if (s.length > 240) s = s.slice(0, 240);
    return s || 'entry.bin';
  }
  ZIP.cleanName = cleanZipName; // 导出包里给音频等附加资源复用同一套路径规范
  function dosStamp(d) {
    var year = Math.max(1980, d.getFullYear());
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
      date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
    };
  }
  ZIP.write = function (files) {
    files = files || [];
    if (files.length > 65535) throw new Error('角色包条目过多（超过 65535）');
    var enc = new TextEncoder(), locals = [], centrals = [], offset = 0;
    var stamp = dosStamp(new Date()), seen = Object.create(null);
    files.forEach(function (f) {
      var name = cleanZipName(f.name);
      if (seen[name]) { // 重名条目必须各自保留，否则读取时后者覆盖前者
        var dot = name.lastIndexOf('.'), base = dot > 0 ? name.slice(0, dot) : name;
        var ext = dot > 0 ? name.slice(dot) : '', i = 2;
        while (seen[base + '-' + i + ext]) i++;
        name = base + '-' + i + ext;
      }
      seen[name] = 1;
      var data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      if (data && !ArrayBuffer.isView(data) && typeof data.byteLength === 'number') data = new Uint8Array(data);
      if (!ArrayBuffer.isView(data) || typeof data.length !== 'number') {
        throw new Error('角色包条目「' + name + '」的数据格式无效');
      }
      var bytes = new Uint8Array(data.length); bytes.set(data);
      var nameBytes = enc.encode(name);
      var crc = crc32(bytes), n = nameBytes.length, d = bytes.length;
      var lh = new Uint8Array(30 + n + d), v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
      v.setUint16(8, 0, true); v.setUint16(10, stamp.time, true); v.setUint16(12, stamp.date, true);
      v.setUint32(14, crc, true); v.setUint32(18, d, true); v.setUint32(22, d, true);
      v.setUint16(26, n, true); v.setUint16(28, 0, true);
      lh.set(nameBytes, 30); lh.set(bytes, 30 + n);
      locals.push(lh);
      var ch = new Uint8Array(46 + n), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, stamp.time, true); cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, d, true); cv.setUint32(24, d, true);
      cv.setUint16(28, n, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true); ch.set(nameBytes, 46);
      centrals.push(ch);
      offset += lh.length;
    });
    var cdSize = centrals.reduce(function (a, c) { return a + c.length; }, 0);
    if (offset > 0xFFFFFFFF || cdSize > 0xFFFFFFFF) throw new Error('角色包超过 4GB，请精简图层后重试');
    var eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    var all = locals.concat(centrals, [eocd]);
    var total = all.reduce(function (a, c) { return a + c.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return U.blob(out, 'application/zip');
  };
  function zipFail(msg) { throw new Error('角色包损坏：' + msg); }
  ZIP.read = function (buffer) {
    var b = new Uint8Array(buffer);
    if (b.length < 22) zipFail('文件过短（不足 ZIP 目录尾 22 字节）');
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), dec = new TextDecoder();
    function fits(off, size, what) {
      if (!isFinite(off) || off < 0 || off + size > b.length) zipFail(what + ' 越界');
    }
    // EOCD 只可能位于末尾 22 字节 + 至多 65535 字节注释之前
    var min = Math.max(0, b.length - 22 - 65535), eocd = -1;
    for (var i = b.length - 22; i >= min; i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) zipFail('缺少 ZIP 目录（不是有效的角色包）');
    fits(eocd, 22, '目录尾');
    var disk = v.getUint16(eocd + 4, true), cdDisk = v.getUint16(eocd + 6, true);
    var onDisk = v.getUint16(eocd + 8, true), count = v.getUint16(eocd + 10, true);
    var cdSize = v.getUint32(eocd + 12, true), cdOff = v.getUint32(eocd + 16, true);
    var commentLen = v.getUint16(eocd + 20, true);
    if (disk !== 0 || cdDisk !== 0 || onDisk !== count) zipFail('不支持分卷包');
    if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) zipFail('不支持 ZIP64');
    if (eocd + 22 + commentLen > b.length) zipFail('注释长度与文件大小不符');
    fits(cdOff, cdSize, '中央目录');
    if (cdOff + cdSize > eocd) zipFail('中央目录越过目录尾');
    var p = cdOff, out = {};
    for (var k = 0; k < count; k++) {
      fits(p, 46, '第 ' + (k + 1) + ' 个目录项');
      if (v.getUint32(p, true) !== 0x02014b50) zipFail('第 ' + (k + 1) + ' 个目录项签名错误');
      var method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
      var nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      fits(p, 46 + nlen + elen + clen, '目录项内容');
      var name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
      if (!name || name.charAt(0) === '/' || name.indexOf('..') >= 0 || name.indexOf('\\') >= 0) {
        zipFail('条目名不合法：' + name);
      }
      var lo = v.getUint32(p + 42, true);
      fits(lo, 30, '本地文件头（' + name + '）');
      if (v.getUint32(lo, true) !== 0x04034b50) zipFail('本地头签名错误：' + name);
      var ln = v.getUint16(lo + 26, true), le = v.getUint16(lo + 28, true);
      var start = lo + 30 + ln + le;
      fits(start, csize, '文件数据（' + name + '）');
      var data = b.subarray(start, start + csize);
      // 写侧会把 CRC 同时写进本地头与中央目录，读侧此前只按长度切片、从不比对：
      // 损坏 / 传输截断的包会静默导入乱码图层，用户还可能拿它覆盖完好的备份。
      // 只校验中央目录 CRC；填 0 的第三方包按「未提供校验和」放行，保证旧包兼容。
      var wantCrc = v.getUint32(p + 16, true);
      if (wantCrc !== 0 && method === 0 && crc32(data) !== wantCrc) {
        zipFail('「' + name + '」内容校验失败，文件可能损坏或被改动，请重新导出角色包');
      }
      if (method === 0) out[name] = data;
      else zipFail('条目使用压缩算法，请用本软件重新导出：' + name);
      p += 46 + nlen + elen + clen;
    }
    return out;
  };

  /* --------------------------------------------------------------- 默认数据 */
  var PARAM_DEFS = [
    ['ParamAngleX', '头部左右', '头部', -30, 30, 0, '°'],
    ['ParamAngleY', '头部上下', '头部', -30, 30, 0, '°'],
    ['ParamAngleZ', '头部倾斜', '头部', -30, 30, 0, '°'],
    ['ParamBodyAngleZ', '身体倾斜', '身体', -12, 12, 0, '°'],
    ['ParamBreath', '呼吸起伏', '身体', 0, 1, .35, ''],
    ['ParamEyeLOpen', '左眼开合', '眼睛', 0, 1, 1, ''],
    ['ParamEyeROpen', '右眼开合', '眼睛', 0, 1, 1, ''],
    ['ParamMouthOpen', '张嘴程度', '口型', 0, 1, 0, ''],
    ['ParamMouthForm', '口型 A / I / O', '口型', -1, 1, 0, ''],
    ['ParamBrow', '眉毛', '表情', -1, 1, 0, ''],
    ['ParamBlush', '腮红', '表情', 0, 1, .55, ''],
    ['ParamSway', '发丝摆动', '物理', -1, 1, 0, ''],
    ['ParamTail', '尾巴摆动', '物理', -1, 1, 0, ''],
    ['ParamGazeX', '视线 X', '视线', -1, 1, 0, ''],
    ['ParamGazeY', '视线 Y', '视线', -1, 1, 0, '']
  ];
  LF.defaultParams = function () {
    return PARAM_DEFS.map(function (d) {
      return { id: d[0], name: d[1], group: d[2], min: d[3], max: d[4], def: d[5], value: d[5], unit: d[6] };
    });
  };
  function lin(a, b) { return [{ p: 0, v: a }, { p: 1, v: b }]; }
  function binding(param, part, channel, gain, keys, easing) {
    return { id: U.uid('b'), param: param, part: part, channel: channel, gain: gain, keys: keys || lin(-1, 1), easing: easing || 'smooth' };
  }
  LF.defaultBindings = function (parts) {
    var out = [];
    parts.forEach(function (p) {
      var k = p.kind;
      if (k === 'eyeL' || k === 'eyeR') {
        var eye = k === 'eyeL' ? 'ParamEyeLOpen' : 'ParamEyeROpen';
        out.push(binding(eye, p.id, 'eyeOpen', 1, lin(0, 1), 'linear'));
        out.push(binding('ParamGazeX', p.id, 'x', 7, lin(-1, 1)));
        out.push(binding('ParamGazeY', p.id, 'y', 5, lin(-1, 1)));
      } else if (k === 'mouth') {
        out.push(binding('ParamMouthOpen', p.id, 'mouth', 1, lin(0, 1), 'linear'));
        out.push(binding('ParamMouthForm', p.id, 'mouthForm', 1, lin(0, 1), 'linear'));
      } else if (k === 'blush') {
        // alpha 通道：输出 -1→0 对应透明度 0→1，参数越大腮红越明显
        out.push(binding('ParamBlush', p.id, 'alpha', 1, lin(-1, 0), 'linear'));
      } else if (k === 'strand' || k === 'hairFront' || k === 'hairBack') {
        out.push(binding('ParamSway', p.id, 'warp', k === 'strand' ? 26 : 11, lin(-1, 1)));
      } else if (k === 'tail') {
        out.push(binding('ParamTail', p.id, 'rotate', 16, lin(-1, 1)));
      } else if (k === 'base' || k === 'body') {
        out.push(binding('ParamBreath', p.id, 'scaleY', .012, lin(0, 1), 'linear'));
      }
      // 眉毛参数保留给「独立眉毛图层」：用户圈选出眉毛部件后手动绑定即可
    });
    return out;
  };

  LF.defaultExpressions = function () {
    return [
      { id: 'ex_neutral', name: '自然', emoji: '🙂', values: { ParamEyeLOpen: 1, ParamEyeROpen: 1, ParamMouthOpen: 0, ParamMouthForm: 0, ParamBrow: 0, ParamBlush: .35, ParamAngleZ: 0 } },
      { id: 'ex_smile', name: '微笑', emoji: '😊', values: { ParamEyeLOpen: .85, ParamEyeROpen: .85, ParamMouthOpen: .25, ParamMouthForm: -.3, ParamBrow: .3, ParamBlush: .8, ParamAngleZ: 3 } },
      { id: 'ex_surprise', name: '惊讶', emoji: '😲', values: { ParamEyeLOpen: 1, ParamEyeROpen: 1, ParamMouthOpen: .8, ParamMouthForm: .7, ParamBrow: .9, ParamBlush: .3 } },
      { id: 'ex_angry', name: '生气', emoji: '😠', values: { ParamEyeLOpen: .7, ParamEyeROpen: .7, ParamMouthOpen: .15, ParamMouthForm: -.8, ParamBrow: -.9, ParamBlush: .6, ParamAngleZ: -5 } },
      { id: 'ex_sad', name: '难过', emoji: '😢', values: { ParamEyeLOpen: .55, ParamEyeROpen: .55, ParamMouthOpen: .12, ParamMouthForm: .1, ParamBrow: -.5, ParamBlush: .2, ParamAngleY: 8 } },
      { id: 'ex_shy', name: '害羞', emoji: '😳', values: { ParamEyeLOpen: .5, ParamEyeROpen: .5, ParamMouthOpen: .3, ParamMouthForm: .9, ParamBrow: .2, ParamBlush: 1, ParamAngleZ: 7 } }
    ];
  };
  function motion(id, name, duration, tracks) {
    return { id: id, name: name, duration: duration, fps: 30, loop: true, tracks: tracks };
  }
  LF.defaultMotions = function () {
    return [
      motion('mo_idle', '自然呼吸', 4, [{ param: 'ParamBreath', keys: [{ t: 0, v: .2 }, { t: 2, v: .8 }, { t: 4, v: .2 }] }, { param: 'ParamAngleZ', keys: [{ t: 0, v: -1.5 }, { t: 2, v: 1.5 }, { t: 4, v: -1.5 }] }]),
      motion('mo_nod', '点头', 1.6, [{ param: 'ParamAngleY', keys: [{ t: 0, v: 0 }, { t: .4, v: 14 }, { t: .9, v: -4 }, { t: 1.6, v: 0 }] }]),
      motion('mo_shake', '摇头', 2, [{ param: 'ParamAngleX', keys: [{ t: 0, v: 0 }, { t: .5, v: -18 }, { t: 1, v: 18 }, { t: 1.5, v: -12 }, { t: 2, v: 0 }] }]),
      motion('mo_tilt', '歪头', 2.4, [{ param: 'ParamAngleZ', keys: [{ t: 0, v: 0 }, { t: .7, v: 14 }, { t: 1.7, v: 14 }, { t: 2.4, v: 0 }] }]),
      motion('mo_jump', '跳一下', 1.4, [{ param: 'ParamBodyAngleZ', keys: [{ t: 0, v: 0 }, { t: .4, v: -5 }, { t: .9, v: 5 }, { t: 1.4, v: 0 }] }, { param: 'ParamBreath', keys: [{ t: 0, v: .2 }, { t: .35, v: 1 }, { t: 1.4, v: .2 }] }]),
      motion('mo_talk', '说话', 2, [{ param: 'ParamMouthOpen', keys: [{ t: 0, v: 0 }, { t: .25, v: .8 }, { t: .5, v: .15 }, { t: .75, v: .95 }, { t: 1, v: .2 }, { t: 1.25, v: .7 }, { t: 1.5, v: .1 }, { t: 2, v: 0 }] }])
    ];
  };

  /* --------------------------------------------------------------- 工程对象 */
  LF.createProject = function (built, name) {
    var now = Date.now();
    return {
      format: 'ruic-studio-project', version: 1,
      meta: { id: U.uid('avatar'), name: name || '我的形象', created: now, updated: now, note: '' },
      canvas: { w: built.canvas.w, h: built.canvas.h, background: 'checker' },
      source: built.source || null,
      anchors: built.anchors,
      parts: built.parts,
      params: LF.defaultParams(),
      bindings: LF.defaultBindings(built.parts),
      expressions: LF.defaultExpressions(),
      motions: LF.defaultMotions(),
      events: [
        { id: U.uid('ev'), t: 1.2, type: 'blink', duration: .28, value: 1 },
        { id: U.uid('ev'), t: 4.6, type: 'nod', duration: .6, value: 9 },
        { id: U.uid('ev'), t: 7.1, type: 'blink', duration: .28, value: 1 },
        { id: U.uid('ev'), t: 8.4, type: 'sway', duration: 1.2, value: .8 }
      ],
      settings: {
        idle: true, blink: true, breath: true, sway: true, gaze: true, mouse: true,
        lipSyncGain: 1.5, background: 'checker', loop: true, showGuides: true, grid: 0
      },
      audio: { name: null, dataUrl: null, packedName: null, peaks: [] },
      timeline: { duration: 10, motionId: null }
    };
  };
  LF.createDemoProject = function () {
    return LF.createProject(E.createDemo(), '星野小偶 · 示例');
  };

  /* --------------------------------------------------------------- 状态与事件 */
  var listeners = {};
  LF.bus = {
    on: function (evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
    emit: function (evt, payload) { (listeners[evt] || []).forEach(function (f) { try { f(payload); } catch (e) { console.error('[bus]', evt, e); } }); }
  };
  LF.state = {
    step: 1, selectedPart: null, tool: 'select', zoom: 1, panX: 0, panY: 0,
    view: 'animate', playing: false, time: 0, activeMotion: null, activeExpression: null,
    polygon: [], polygonClosed: false, showWarp: false, isolate: null,
    dirty: false, live: {}, pointer: { x: .5, y: .5 }, micLevel: 0, audioLevel: 0,
    paramsCollapsed: {}, bindingSelected: null, recording: null
  };
  LF.project = null;
  var undoStack = [], redoStack = [];
  /** 撤销快照：把配音 base64 从 JSON 载荷里摘出，仅以字符串引用单独保存。
   *  一段几分钟的 WAV 常有数 MB；旧实现每次编辑都完整复制一份，40 层栈会吃掉上百 MB，
   *  并让每次 mutate 退化成 O(音频长度) 的序列化。无损归档仍由 .yxavatar 角色包承担。 */
  function historySnapshot(p) {
    var au = p && p.audio;
    var data = au && typeof au.dataUrl === 'string' ? au.dataUrl : null;
    if (data == null) return { json: JSON.stringify(p), audio: null };
    au.dataUrl = null;
    var json;
    try { json = JSON.stringify(p); } finally { au.dataUrl = data; }
    return { json: json, audio: data };
  }
  function historyRestore(s) {
    var p = JSON.parse(s.json);
    if (s.audio != null) {
      if (!p.audio || typeof p.audio !== 'object') p.audio = {};
      p.audio.dataUrl = s.audio;
    }
    return p;
  }
  /** 供回归断言观测栈体积：jsonBytes 不应随配音长度线性增长 */
  LF.historyStats = function () {
    var bytes = 0, refs = 0, audioLen = 0;
    [undoStack, redoStack].forEach(function (stack) {
      stack.forEach(function (s) {
        bytes += s.json.length;
        if (s.audio != null) { refs++; audioLen = Math.max(audioLen, s.audio.length); }
      });
    });
    return { snapshots: undoStack.length + redoStack.length, jsonBytes: bytes, audioRefs: refs, audioBytes: audioLen };
  };

  LF.toast = function (msg, type) {
    var t = U.$('#toast'); if (!t) return;
    var d = document.createElement('div');
    d.className = 'toast-item ' + (type || 'info');
    d.textContent = msg; t.appendChild(d);
    setTimeout(function () { d.classList.add('out'); setTimeout(function () { d.remove(); }, 300); }, 2600);
  };

  /** 选中态守卫：删除部件、撤销、回导之后，所有引用必须指向现存对象。
   *  集中在这里处理，避免每个 UI 分支各自补漏（且刷新发生在赋值之前）。 */
  LF.ensureSelection = function (p) {
    p = p || LF.project;
    if (!p || !p.parts) return;
    var ids = {}, bids = {}, pids = {}, mids = {}, eids = {};
    (p.parts || []).forEach(function (q) { ids[q.id] = 1; });
    (p.bindings || []).forEach(function (b) { bids[b.id] = 1; });
    (p.params || []).forEach(function (q) { pids[q.id] = 1; });
    (p.motions || []).forEach(function (m) { mids[m.id] = 1; });
    (p.expressions || []).forEach(function (e) { eids[e.id] = 1; });
    if (!LF.state.selectedPart || !ids[LF.state.selectedPart]) LF.state.selectedPart = (p.parts[0] || {}).id || null;
    if (LF.state.isolate && !ids[LF.state.isolate]) LF.state.isolate = null;
    if (LF.state.bindingSelected && !bids[LF.state.bindingSelected]) LF.state.bindingSelected = null;
    if (LF.state.bindingParam && !pids[LF.state.bindingParam]) LF.state.bindingParam = null;
    if (LF.state.activeMotion && !mids[LF.state.activeMotion]) LF.state.activeMotion = null;
    if (LF.state.activeExpression && !eids[LF.state.activeExpression]) LF.state.activeExpression = null;
  };

  LF.setProject = function (p, label) {
    LF.project = p;
    E.invalidate(p);
    if (LF.renderer) LF.renderer.prepare(p);
    // 工程被整体替换后，旧工程的瞬时编辑状态没有语义：残留 isolate 会让新形象只画单层，
    // 残留圈选点 / 播放状态会让新手误判为「素材坏了」。集中在这里清空。
    var st = LF.state;
    st.view = 'animate'; st.isolate = null;
    st.polygon = []; st.polygonClosed = false;
    st.playing = false; st.time = 0;
    st.tool = 'select'; st.showWarp = false;
    st.activeExpression = null;
    st.selectedPart = (p.parts[0] || {}).id || null;
    st.activeMotion = null;
    LF.ensureSelection(p);
    st.dirty = true;
    LF.bus.emit('project:replace', label);
    LF.bus.emit('change', label);
    LF.toast(label || '工程已载入', 'ok');
  };
  LF.mutate = function (label, fn) {
    if (!LF.project) return;
    undoStack.push(historySnapshot(LF.project));
    if (undoStack.length > 40) undoStack.shift();
    redoStack.length = 0;
    fn(LF.project);
    E.invalidate(LF.project);
    LF.project.meta.updated = Date.now();
    LF.ensureSelection(LF.project);
    LF.state.dirty = true;
    LF.bus.emit('change', label || '修改');
  };
  LF.undo = function () {
    if (!undoStack.length) return LF.toast('没有可撤销的操作');
    redoStack.push(historySnapshot(LF.project));
    LF.project = historyRestore(undoStack.pop());
    E.invalidate(LF.project);
    if (LF.renderer) LF.renderer.prepare(LF.project);
    LF.ensureSelection(LF.project);
    LF.bus.emit('project:replace', '撤销'); LF.bus.emit('change', '撤销');
    LF.toast('已撤销', 'ok');
  };
  LF.redo = function () {
    if (!redoStack.length) return LF.toast('没有可重做的操作');
    undoStack.push(historySnapshot(LF.project));
    LF.project = historyRestore(redoStack.pop());
    E.invalidate(LF.project);
    if (LF.renderer) LF.renderer.prepare(LF.project);
    LF.ensureSelection(LF.project);
    LF.bus.emit('project:replace', '重做'); LF.bus.emit('change', '重做');
    LF.toast('已重做', 'ok');
  };
  LF.clearHistory = function () { undoStack.length = 0; redoStack.length = 0; };

  /** 视图偏好（网格 / 背景）在工程 settings 里，但不是「创作动作」：
   *  走 mutate 会让 Ctrl+Z 先撤掉绿幕而不是刚调好的参数；直接赋值又会漏掉持久化。
   *  这里只写入 + 标记脏 + 发一次事件，由 persistLocal 统一落盘，不占撤销栈。 */
  LF.setViewPref = function (key, value) {
    if (!LF.project || !LF.project.settings) return;
    if (key !== 'grid' && key !== 'background') return;
    LF.project.settings[key] = value;
    LF.state.dirty = true;
    LF.bus.emit('view-pref', key);
  };

  var STORE_KEY = 'ruic-studio-project-v1';
  /** 本机快照上限：超过这个长度的配音 base64 不写入 localStorage。
   *  原因：5MB 配额被音频吃满后，setItem 会连图层 / 参数 / 时间轴的改动一起丢，
   *  而自动保存原本静默吞掉异常。无损归档统一交给 .yxavatar 角色包。 */
  var LOCAL_AUDIO_LIMIT = 400 * 1024;
  LF.localSnapshot = function () {
    var p = U.deep(LF.project), a = p.audio;
    if (a && typeof a.dataUrl === 'string' && a.dataUrl.length > LOCAL_AUDIO_LIMIT) {
      a.dataUrl = null; a.packedName = null; a.omittedFromLocal = true;
    }
    return JSON.stringify(p);
  };
  /** 本机持久化的唯一入口：自动保存、关页保存、手动保存都走这里。
   *  统一使用剥离大配音的快照；成功后清 dirty 并通知 UI 刷新保存药丸，
   *  失败保持 dirty=true，让自动保存继续尝试而不是把「未保存」状态悄悄抹掉。 */
  LF.persistLocal = function (silent) {
    try {
      localStorage.setItem(STORE_KEY, LF.localSnapshot());
      LF.state.dirty = false;
      LF.state.localSaveWarned = false;
      LF.bus.emit('save');
      if (!silent) LF.toast('已保存到本机浏览器', 'ok');
      return true;
    } catch (e) {
      if (!silent) LF.toast('本机空间不足，请导出 .yxavatar 角色包备份（含配音与全部图层）', 'warn');
      return false;
    }
  };
  LF.saveLocal = function () { LF.persistLocal(false); };
  // 由 exporter.js 注入，避免 core.js 反向依赖导出模块；保证本机载入与「打开工程」同源修复
  LF.normalizeProject = null;
  LF.loadLocal = function () {
    LF.state.audioOmittedFromLocal = false;
    LF.state.loadWarnings = 0;
    try {
      var s = localStorage.getItem(STORE_KEY);
      if (!s) return null;
      var p = JSON.parse(s);
      if (!p || p.format !== 'ruic-studio-project') return null;
      if (p.audio && p.audio.omittedFromLocal) {
        LF.state.audioOmittedFromLocal = true;
        delete p.audio.omittedFromLocal; // 仅本机快照的临时标记，不进入工程 schema
      }
      if (typeof LF.normalizeProject === 'function')
        LF.state.loadWarnings = LF.normalizeProject(p).length;
      return p;
    } catch (e) { return null; }
  };
  LF.clearLocal = function () { try { localStorage.removeItem(STORE_KEY); } catch (e) { } };

  LF.setStep = function (n) {
    LF.state.step = U.clamp(Number(n) || 1, 1, 6);
    LF.bus.emit('step', LF.state.step);
  };
  LF.paramValue = function (id) {
    var p = (LF.project.params || []).filter(function (x) { return x.id === id; })[0];
    return p ? p.value : 0;
  };
  /** 参数值的唯一钳制入口：数值/字符串/NaN/越界都收敛为区间内的有限数 */
  LF.clampParam = function (p, raw) {
    var lo = Math.min(p.min, p.max), hi = Math.max(p.min, p.max);
    if (!isFinite(lo)) lo = -1;
    if (!isFinite(hi)) hi = 1;
    var def = isFinite(p.def) ? p.def : (lo + hi) / 2;
    var n = typeof raw === 'number' ? raw : Number(raw);
    if (!isFinite(n)) n = def;
    return U.clamp(n, lo, hi);
  };
  LF.setParam = function (id, v, silent) {
    var p = (LF.project.params || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    p.value = LF.clampParam(p, v);
    LF.state.dirty = true;
    if (!silent) LF.bus.emit('param', id);
  };
  LF.resetPose = function () {
    LF.mutate('回正', function (p) { p.params.forEach(function (x) { x.value = x.def; }); });
    LF.state.activeExpression = null; LF.state.activeMotion = null;
    LF.toast('已回到自然姿态', 'ok');
  };
})();
