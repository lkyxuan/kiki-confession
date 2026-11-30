/* 存档兜底（部署层注入，所有页面最先加载）。
 * 游戏跑在魔搭页面的 iframe 里；浏览器「阻止第三方 Cookie」时，iframe 里的 localStorage/sessionStorage 会直接抛错，
 * 存档写不进去、刷新就没。这里检测到存储不可用时，换成内存版存储，并通过分区 Cookie（CHIPS）认人、把内容同步到服务器。
 * 存储可用时什么都不做。 */
(function () {
  "use strict";
  function usable(name) {
    try { var s = window[name]; var k = "__kiki_t"; s.setItem(k, "1"); s.removeItem(k); return true; } catch (e) { return false; }
  }
  var needLocal = !usable("localStorage"), needSession = !usable("sessionStorage");
  if (!needLocal && !needSession) return;

  var API = "/deploy/save";
  var data = { local: {}, session: {} }, cookieOk = true;
  try {
    var x = new XMLHttpRequest();
    x.open("GET", API, false);           // 同步：必须在游戏脚本读档之前拿到
    x.send(null);
    if (x.status === 200) {
      var r = JSON.parse(x.responseText || "{}");
      data.local = r.local || {}; data.session = r.session || {}; cookieOk = !!r.had_cookie;
    }
  } catch (e) { cookieOk = false; }

  var timer = null;
  function flush(beacon) {
    var body = JSON.stringify(data);
    try {
      if (beacon && navigator.sendBeacon) { navigator.sendBeacon(API, new Blob([body], { type: "application/json" })); return; }
      fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: body.length < 60000, credentials: "same-origin" });
    } catch (e) {}
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(function () { flush(false); }, 300); }
  window.addEventListener("pagehide", function () { clearTimeout(timer); flush(true); });

  function makeStore(bucket) {
    var m = data[bucket];
    var api = {
      getItem: function (k) { k = String(k); return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[String(k)] = String(v); schedule(); },
      removeItem: function (k) { delete m[String(k)]; schedule(); },
      clear: function () { for (var k in m) delete m[k]; schedule(); },
      key: function (i) { var ks = Object.keys(m); return i < ks.length ? ks[i] : null; }
    };
    Object.defineProperty(api, "length", { get: function () { return Object.keys(m).length; } });
    return api;
  }
  function install(name, bucket) {
    try { Object.defineProperty(window, name, { value: makeStore(bucket), configurable: true, writable: true }); }
    catch (e) { console.warn("[savesync] 无法替换", name, e); }
  }
  if (needLocal) install("localStorage", "local");
  if (needSession) install("sessionStorage", "session");
  window.KIKI_SAVE_FALLBACK = { active: true, server: cookieOk };
  console.info("[savesync] 浏览器存储不可用，已改用服务器存档", cookieOk ? "" : "（Cookie 也被拦截）");

  if (!cookieOk && data._warned !== true) {
    var show = function () {
      if (document.getElementById("kiki-save-warn")) return;
      var d = document.createElement("div");
      d.id = "kiki-save-warn";
      d.setAttribute("style", "position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:99999;max-width:92vw;" +
        "background:#fff3cd;color:#5c4400;border:2px solid #222;border-radius:10px;padding:8px 36px 8px 12px;font:14px/1.5 system-ui,sans-serif;box-shadow:3px 3px 0 #222");
      d.innerHTML = "你的浏览器拦截了这个页面的存储，<b>刷新后进度会丢失</b>。建议在地址栏右侧允许本站的第三方 Cookie，或换用 Chrome / Edge 默认设置。" +
        "<span style=\"position:absolute;right:10px;top:6px;cursor:pointer;font-weight:bold\">×</span>";
      d.lastChild.onclick = function () { d.remove(); };
      document.body.appendChild(d);
    };
    if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
  }
})();
