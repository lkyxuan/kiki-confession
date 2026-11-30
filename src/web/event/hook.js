/* 恋爱小事件在主界面的入口：顶栏「小事件」按钮（列表 + 重温）和比赛之间的邀请卡。
 * 主界面只需在 kiki.js 之后、页面脚本之前引入本文件。剧本和触发条件在 events.json。
 * 触发规则：每打完一场比赛最多邀请一次；条件看好感、信任、段位、胜负场；不是分支路线，看过就进回忆。 */
(function () {
  "use strict";
  var K = window.Kiki; if (!K) return;
  var Q = new URLSearchParams(location.search);   // 先记下来：主界面脚本会把 ?from=match 抹掉
  var EVENTS = null;
  var css = document.createElement("style");
  css.textContent =
    ".ev-invite{position:fixed;z-index:60;left:50%;top:74px;transform:translate(-50%,-30px);opacity:0;pointer-events:none;transition:.45s cubic-bezier(.2,1.3,.4,1);width:min(560px,calc(100vw - 24px));background:linear-gradient(180deg,rgba(40,24,70,.95),rgba(14,14,44,.96));color:#fff;border:1px solid rgba(255,255,255,.6);border-radius:4px 20px 4px 20px;padding:16px 18px 14px;box-shadow:0 14px 40px rgba(8,14,40,.6),0 0 30px rgba(255,95,168,.35)}" +
    ".ev-invite.on{transform:translate(-50%,0);opacity:1;pointer-events:auto}" +
    ".ev-invite::before{content:'';position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,var(--sa),var(--kiki) 50%,transparent)}" +
    ".ev-invite .k{font:400 13px var(--title);letter-spacing:3px;color:#ff9ccb}" +
    ".ev-invite .l{font-size:17px;line-height:1.55;margin:4px 0 8px}" +
    ".ev-invite .t{font:400 15px var(--title);color:#ffd9a0;margin-bottom:10px}" +
    ".ev-invite .r{display:flex;gap:8px;justify-content:flex-end}" +
    ".ev-list{display:flex;flex-direction:column;gap:8px}" +
    ".ev-item{display:flex;align-items:center;gap:10px;border:1px solid rgba(20,32,60,.25);border-radius:3px 12px 3px 12px;padding:8px 10px;background:rgba(255,255,255,.75)}" +
    ".ev-item.lock{opacity:.6;background:rgba(20,32,60,.06);border-style:dashed}" +
    ".ev-item .th{width:84px;height:48px;flex:none;border-radius:2px 8px 2px 8px;background:#243060 center/cover;box-shadow:inset 0 0 0 1px rgba(255,255,255,.5)}" +
    ".ev-item.lock .th{filter:grayscale(1) brightness(.6)}" +
    ".ev-item .m{flex:1}.ev-item .m b{font:400 17px var(--title)}.ev-item .m div{font-size:12.5px;color:var(--dim)}" +
    ".ev-dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--sa);margin-left:6px;box-shadow:0 0 8px var(--sa);vertical-align:middle}";
  document.head.appendChild(css);

  function load() {
    return EVENTS ? Promise.resolve(EVENTS) : fetch("/web/event/events.json").then(function (r) { return r.json(); }).then(function (j) { return (EVENTS = j.events || []); });
  }
  function eligible(s, e) {
    var k = s.kiki, n = e.need || {};
    return k.affection >= (n.aff || 0) && k.trust >= (n.trust || 0) && s.rank >= (n.rank || 1) && s.wins >= (n.wins || 0) &&
      s.losses >= (n.losses || 0) && s.wins + s.losses >= (n.games || 0);
  }
  function seen(s, e) { return (s.events_seen || []).indexOf(e.id) >= 0; }
  function go(e) { location.href = "/web/event/index.html?id=" + encodeURIComponent(e.id); }
  /** 现在该邀请哪个事件（没有就 null）。w = 刚打完的比赛结果 kiki/opp/draw */
  function pick(s, list, w) {
    var games = s.wins + s.losses, last = s.event_last_at == null ? -1 : s.event_last_at;
    if (games <= last) return null;
    var c = list.filter(function (e) { return !seen(s, e) && eligible(s, e); });
    if (!c.length) return null;
    var want = w === "kiki" ? "win" : w === "opp" ? "lose" : "";
    return c.filter(function (e) { return want && e.after === want; })[0] || c.filter(function (e) { return e.after === "any"; })[0] || c[0];
  }

  function invite(e) {
    var d = document.createElement("div"); d.className = "ev-invite";
    d.innerHTML = '<div class="k">Kiki 发来消息</div><div class="l"></div><div class="t"></div><div class="r"><button class="btn alt sm" type="button">改天吧</button><button class="btn sm" type="button">一起去</button></div>';
    d.querySelector(".l").textContent = "「" + e.invite + "」";
    d.querySelector(".t").textContent = "小事件「" + e.title + "」 · " + e.place;
    var b = d.querySelectorAll("button");
    b[0].onclick = function () { d.classList.remove("on"); try { sessionStorage.setItem("kiki_ev_later", "1"); } catch (x) {} setTimeout(function () { d.remove(); }, 500); };
    b[1].onclick = function () { go(e); };
    document.body.appendChild(d);
    (function wait() {   // 升段 / 关系变化横幅、欢迎弹窗还开着就等一等
      if (document.querySelector(".banner.on,.modal.on")) return setTimeout(wait, 600);
      d.classList.add("on"); K.audio("sfx", "notify"); setTimeout(function () { K.audio("say", e.invite, "normal", e.invite); }, 450);
    })();
  }

  function openList() {
    var m = document.getElementById("mEvents");
    if (!m) {
      m = document.createElement("div"); m.className = "modal"; m.id = "mEvents";
      m.innerHTML = '<div class="panel" style="width:min(560px,100%)"><h3 style="font-size:26px">和 Kiki 的小事件</h3><div class="hint">比赛之间，她偶尔会约你出去。看过的会留在这里，可以随时重温（重温不再加数值）。</div><div class="ev-list"></div><div class="row"><div style="flex:1"></div><button class="btn" type="button">关闭</button></div></div>';
      document.body.appendChild(m);
      m.addEventListener("click", function (x) { if (x.target === m) m.classList.remove("on"); });
      m.querySelector(".row .btn").onclick = function () { m.classList.remove("on"); };
    }
    load().then(function (list) {
      var s = K.load(), box = m.querySelector(".ev-list"); box.innerHTML = "";
      list.forEach(function (e) {
        var sn = seen(s, e), ok = sn || eligible(s, e);
        var it = document.createElement("div"); it.className = "ev-item" + (ok ? "" : " lock");
        it.innerHTML = '<div class="th"></div><div class="m"><b></b><div></div></div>';
        it.querySelector("b").textContent = ok ? e.title : "？？？";
        it.querySelector(".m div").textContent = ok ? e.place + (sn ? " · 已经历" : " · 新") : "条件：" + e.need_text;
        K.art.bg(it.querySelector(".th"), e.bg || []);
        if (ok) { var b = document.createElement("button"); b.className = "btn sm" + (sn ? " alt" : ""); b.type = "button"; b.textContent = sn ? "重温" : "去看看"; b.onclick = function () { go(e); }; it.appendChild(b); }
        box.appendChild(it);
      });
      m.classList.add("on");
    });
  }


  /* ---------- 日常场景库：聊天时按话题换动态背景（scenes.json），深夜进来默认是关灯的房间 ---------- */
  var SCENES = null, curScene = null, GO = /去|到|逛|回|走吧|带你|一起|陪我|陪你|想看|想吃|想喝|来/;
  function loadScenes() {
    return SCENES ? Promise.resolve(SCENES) : fetch("/web/event/scenes.json").then(function (r) { return r.json(); }).then(function (j) { return (SCENES = j.scenes || []); });
  }
  function loadFx(cb) {
    if (window.KikiFx) return cb();
    var s = document.createElement("script"); s.src = "/web/event/fx.js"; s.onload = cb; document.head.appendChild(s);
  }
  function applyScene(sc, quiet) {
    var bg = document.getElementById("bg"), place = document.getElementById("place"); if (!bg || !sc) return;
    curScene = sc; try { sessionStorage.setItem("kiki_scene", sc.id); } catch (x) {}
    var layer = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;";
    var v = document.getElementById("evLoop"), cv = document.getElementById("evFx");
    if (!v) { v = document.createElement("video"); v.id = "evLoop"; v.muted = true; v.loop = true; v.playsInline = true; v.style.cssText = layer + "object-fit:cover;opacity:0;transition:opacity .8s"; bg.parentNode.insertBefore(v, bg.nextSibling); }
    if (!cv) { cv = document.createElement("canvas"); cv.id = "evFx"; cv.style.cssText = layer; bg.parentNode.insertBefore(cv, v.nextSibling); }
    v.style.opacity = 0; v.pause();
    bg.style.opacity = quiet ? 1 : .15;
    setTimeout(function () { K.art.bg(bg, sc.bg); bg.style.opacity = 1; }, quiet ? 0 : 320);
    if (place) place.textContent = sc.place;
    loadFx(function () { window.KikiFx.start(cv, sc.fx || "dust"); });
    K.art.hasVideo("/assets/video/" + sc.loop + ".webm", function (u) {
      if (!u || curScene !== sc) return; v.src = u;
      v.addEventListener("playing", function () { if (curScene === sc) { v.style.opacity = 1; cv.style.opacity = .35; } }, { once: true });
      cv.style.opacity = 1; v.play().catch(function () {});
    });
  }
  function inHours(s) { var h = new Date().getHours(); return s.hours[0] > s.hours[1] ? (h >= s.hours[0] || h < s.hours[1]) : (h >= s.hours[0] && h < s.hours[1]); }
  function matchScene(text) {
    if (!SCENES || !text) return null;
    for (var i = 0; i < SCENES.length; i++) {
      var sc = SCENES[i];
      if (sc.hours && !inHours(sc)) continue;   // 分时段的版本（清晨的房间、黄昏的天台、白天的便利店）只在那个时段出现
      for (var j = 0; j < sc.kw.length; j++) if (text.indexOf(sc.kw[j]) >= 0 && (sc.id === "home" || GO.test(text))) return sc;
    }
    return null;
  }
  function initScenes() {
    if (!document.getElementById("chatForm")) return;
    loadScenes().then(function (list) {
      var from = Q.get("from"), id = null;
      try { id = sessionStorage.getItem("kiki_scene"); } catch (x) {}
      if (from === "match") { try { sessionStorage.removeItem("kiki_scene"); } catch (x) {} return; }   // 赛后场景由主界面自己定
      var sc = list.filter(function (s) { return s.id === id; })[0];
      if (!sc) { sc = list.filter(function (s) { return s.hours && /^(home|room)_/.test(s.id) && inHours(s); })[0]; }
      if (sc && sc.id !== "home") applyScene(sc, true);
    }).catch(function () {});
    document.addEventListener("submit", function (ev) {
      if (!ev.target || ev.target.id !== "chatForm") return;
      var inp = document.getElementById("chatInput"), sc = matchScene(inp && inp.value);
      if (sc && sc !== curScene) setTimeout(function () { applyScene(sc); }, 900);
    }, true);
    var raw = K.apiWithSave;   // 聊天时告诉 Kiki 现在在哪（事件页自己已经带了 scene）
    K.apiWithSave = function (path, extra) {
      if (path === "/api/chat" && curScene && curScene.id !== "home" && !(extra && extra.scene)) extra = Object.assign({ scene: "s:" + curScene.id }, extra || {});
      return raw(path, extra);
    };
  }

  function init() {
    initScenes();
    var anchor = document.getElementById("btnSettings"); if (!anchor) return;
    var btn = document.createElement("button"); btn.className = "btn alt sm"; btn.id = "btnEvents"; btn.type = "button"; btn.textContent = "小事件";
    anchor.parentNode.insertBefore(btn, anchor); btn.onclick = openList;
    if (!K.hasSave()) return;
    load().then(function (list) {
      var s = K.load(), from = Q.get("from");
      var fresh = list.filter(function (e) { return !seen(s, e) && eligible(s, e); });
      if (fresh.length) { var dot = document.createElement("i"); dot.className = "ev-dot"; btn.appendChild(dot); }
      if (from === "event" || from === "ending" || K.pendingEnding()) return;
      var later = false; try { later = sessionStorage.getItem("kiki_ev_later") === "1" && from !== "match"; } catch (x) {}
      if (from === "match") try { sessionStorage.removeItem("kiki_ev_later"); } catch (x) {}
      if (later) return;
      var e = pick(s, list, Q.get("w"));
      if (e) setTimeout(function () { invite(e); }, 1600);
    }).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.KikiEvents = { applyScene: applyScene, loadScenes: loadScenes, load: load, eligible: eligible, pick: pick, openList: openList };
})();
