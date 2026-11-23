/* 灵偶工坊 · 与 EXE 启动器的心跳连接
 * 仅在通过本地服务（http://127.0.0.1 / localhost）打开时生效；file:// 与导出的独立播放器中什么也不做。
 * 作用：启动器据此判断还有没有窗口开着，最后一个窗口关闭后自动退出，不留后台进程。
 */
(function () {
  'use strict';
  var host = location.hostname;
  if (!/^https?:$/.test(location.protocol) || (host !== '127.0.0.1' && host !== 'localhost')) return;
  var id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  var q = '?id=' + id, alive = false, fails = 0, warned = false;
  function beat() {
    fetch('/__ruic/heartbeat' + q, { cache: 'no-store' }).then(function (r) {
      if (r.status === 204) { alive = true; fails = 0; }
    }, function () {
      // 只有确认连上过启动器、之后又连续失败，才提示（node server.mjs 开发模式没有心跳接口，不打扰）
      if (alive && ++fails >= 2 && !warned) {
        warned = true;
        var msg = '本地服务已退出：当前页面仍可编辑并保存到本机，但导出与播放器需重新双击桌面「灵偶工坊」启动';
        if (window.LF && typeof window.LF.toast === 'function') window.LF.toast(msg, 'warn');
      }
    });
  }
  beat();
  setInterval(beat, 20000);
  // 页面恢复可见时立刻补一次心跳（后台标签页的定时器会被浏览器降频）
  document.addEventListener('visibilitychange', function () { if (!document.hidden) beat(); });
  window.addEventListener('pagehide', function () {
    try { navigator.sendBeacon('/__ruic/bye' + q); } catch (e) { /* 忽略 */ }
  });
})();
