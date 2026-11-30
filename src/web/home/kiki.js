/* 「陪 Kiki 打到告白那天」前端公共模块：存档、接口、段位、关系阶段、页面跳转。
 * 所有页面用 <script src="/web/home/kiki.js"></script> 引入，挂在 window.Kiki 上。
 * 约定见同目录 README.md。负责：主界面/段位/结局/存档线程。 */
(function () {
  "use strict";
  var SAVE_KEY = "kiki_save";          // 存档（API.md §2）
  var UI_KEY = "kiki_ui";              // 只给界面用：已播放的结局、已提示过的段位/阶段
  var LOG_KEY = "kiki_chatlog";        // 主界面聊天记录（只显示用，最多 60 条）
  var MATCH_KEY = "kiki_match";        // sessionStorage：赛前 → 对战 交接

  // 与 engine/cards.json rank_wins、engine.relation_stage 保持一致
  var RANK_WINS = [0, 3, 6, 10];
  var RANK_NAMES = ["", "新人", "新星", "王牌", "传奇"];
  var SERIES = {
    zhi: { name: "直球", color: "#ff4d3d" },
    ao: { name: "傲娇", color: "#4fb3ff" },
    sa: { name: "撒娇", color: "#ff6fb5" }
  };

  function defaultSave() {
    return {
      version: 1, player_name: "你",
      kiki: { affection: 0, trust: 0, mood: 60, prof: { zhi: 20, ao: 20, sa: 20 },
              memories: [], promises: [], details_known: [], details_hinted: [] },
      wins: 0, losses: 0, rank: 1, backdoor_used: false, endings_seen: [], chat_turns: 0
    };
  }

  function normalize(s) {
    var d = defaultSave();
    if (!s || typeof s !== "object") return d;
    for (var k in s) if (Object.prototype.hasOwnProperty.call(s, k)) {
      if (k === "kiki" && s.kiki && typeof s.kiki === "object") {
        for (var kk in s.kiki) d.kiki[kk] = s.kiki[kk];
        d.kiki.prof = Object.assign({ zhi: 20, ao: 20, sa: 20 }, s.kiki.prof || {});
      } else d[k] = s[k];
    }
    d.rank = Math.max(d.rank || 1, rankFromWins(d.wins || 0));   // 段位只升不降
    if (!Array.isArray(d.endings_seen)) d.endings_seen = [];
    return d;
  }

  function readJSON(st, key, fallback) {
    try { var v = st.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function writeJSON(st, key, v) {
    try { st.setItem(key, JSON.stringify(v)); } catch (e) { console.warn("存档写入失败", e); }
  }

  function load() { return normalize(readJSON(localStorage, SAVE_KEY, null)); }
  function store(save) {
    var old = readJSON(localStorage, SAVE_KEY, null);
    var s = normalize(save);
    if (old && old.rank) s.rank = Math.max(s.rank, old.rank);   // 防止旧响应把段位写低
    writeJSON(localStorage, SAVE_KEY, s);
    return s;
  }
  function hasSave() { return !!localStorage.getItem(SAVE_KEY); }
  function reset() {
    localStorage.removeItem(SAVE_KEY); localStorage.removeItem(UI_KEY); localStorage.removeItem(LOG_KEY);
    sessionStorage.removeItem(MATCH_KEY);
  }
  function exportText() { return btoa(unescape(encodeURIComponent(JSON.stringify(load())))); }
  function importText(t) {
    var s = JSON.parse(decodeURIComponent(escape(atob(String(t).trim()))));
    if (!s || !s.kiki) throw new Error("不是有效的存档");
    writeJSON(localStorage, SAVE_KEY, normalize(s));
    var played = (s.endings_seen || []).slice();
    writeJSON(localStorage, UI_KEY, { endings_played: played, rank_seen: s.rank || 1, stage_seen: "" });
    return load();
  }

  function ui() { return Object.assign({ endings_played: [], rank_seen: 0, stage_seen: "" }, readJSON(localStorage, UI_KEY, {})); }
  function setUi(patch) { var u = Object.assign(ui(), patch); writeJSON(localStorage, UI_KEY, u); return u; }

  function rankFromWins(w) { var r = 1; for (var i = 0; i < RANK_WINS.length; i++) if (w >= RANK_WINS[i]) r = i + 1; return r; }
  function rankName(r) { return RANK_NAMES[Math.max(1, Math.min(4, r | 0))]; }
  /** 下一段还差几胜；已到顶返回 null */
  function nextRank(save) {
    var r = save.rank; if (r >= 4) return null;
    var need = RANK_WINS[r];
    return { rank: r + 1, name: rankName(r + 1), need: need, from: RANK_WINS[r - 1], left: Math.max(0, need - save.wins) };
  }
  function stage(save) {
    if (save.endings_seen && save.endings_seen.length) return "恋人";
    var a = save.kiki.affection;
    return a >= 70 ? "心照不宣" : a >= 30 ? "暧昧" : "搭档";
  }
  function moodLabel(m) { return m >= 70 ? "自信" : m >= 30 ? "嘴硬" : "委屈"; }
  /** 告白类型：熟练度最高的系，并列按直球（同 engine.confession_type） */
  function confessionType(prof) {
    var best = Math.max(prof.zhi, prof.ao, prof.sa);
    return ["zhi", "ao", "sa"].filter(function (s) { return prof[s] === best; })[0];
  }
  /** 满足告白条件、还没告白过：等下一场胜利 */
  function confessionReady(save) {
    return save.kiki.affection >= 100 && save.rank >= 4 && save.endings_seen.length === 0;
  }

  /** POST JSON；失败抛 Error(message) */
  async function api(path, body) {
    var r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    var j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((j && j.detail) || ("请求失败 " + r.status));
    return j;
  }
  /** 带存档的请求：自动附上 save，响应里有 save 就存下 */
  async function apiWithSave(path, extra) {
    var j = await api(path, Object.assign({ save: load() }, extra || {}));
    if (j && j.save) store(j.save);
    if (j && j.result && j.result.save) store(j.result.save);
    return j;
  }

  /* ---------- 页面跳转 ---------- */
  var PAGES = { home: "/web/home/index.html", prematch: "/web/prematch/index.html", battle: "/web/battle/index.html", ending: "/web/home/ending.html" };
  function go(page, query) {
    var url = PAGES[page] || page;
    if (query) url += "?" + new URLSearchParams(query).toString();
    location.href = url;
  }
  /** 赛前页开局后调用：把 /api/match/start 的响应和对手交给对战页 */
  function toBattle(startResp, opponent) {
    writeJSON(sessionStorage, MATCH_KEY, { start: startResp, opponent: opponent, at: Date.now() });
    go("battle", { match: startResp.match_id });
  }
  function matchHandoff() { return readJSON(sessionStorage, MATCH_KEY, null); }
  /**
   * 对战页拿到 result（/api/match/round 响应里的 result）后调用：存档，返回下一步的地址。
   * 有新结局 → 结局页；否则 → 主界面（主界面会提示升段）。
   * 用法：const next = Kiki.finishMatch(res.result); 播完胜负演出后 location.href = next;
   */
  function finishMatch(result) {
    if (result && result.save) store(result.save);
    sessionStorage.removeItem(MATCH_KEY);
    var played = ui().endings_played;
    if (result && result.ending && played.indexOf(result.ending) < 0) return PAGES.ending + "?type=" + result.ending;
    return PAGES.home + (result && result.winner ? "?from=match&w=" + result.winner : "");
  }
  /** 存档里有结局还没播（比如对战页直接回了主界面） */
  function pendingEnding() {
    var s = load(), p = ui().endings_played;
    for (var i = 0; i < s.endings_seen.length; i++) if (p.indexOf(s.endings_seen[i]) < 0) return s.endings_seen[i];
    return null;
  }

  /* ---------- 美术素材（文件名以美术线程的 assets/出图记录.md 为准） ---------- */
  var EXPRS = ["normal", "happy", "shy", "angry", "sad", "proud", "nervous"];
  var EXPR_FILE = { normal: "neutral", happy: "happy", shy: "shy", angry: "angry", sad: "sad", proud: "smug", nervous: "nervous" };
  var SERIES_FILE = { zhi: "zhiqiu", ao: "aojiao", sa: "sajiao" };
  var FALLBACK_PORTRAIT = "/assets/kiki_full.png";
  var art = {
    expr: function (e) { return "/assets/kiki/expr_" + (EXPR_FILE[e] || "neutral") + ".webp"; },
    /** 牌 id（zhi3）→ 卡图 */
    /** who === "opp"：对手打出的牌用不带 Kiki 的通用图（cards/motif/），没有就退回 Kiki 版 */
    card: function (id, who) { var m = /^(zhi|ao|sa)([1-5])$/.exec(id || ""); return m ? "/assets/cards/" + (who === "opp" && art.motif ? "motif/" : "") + SERIES_FILE[m[1]] + "_" + m[2] + ".webp" : ""; },
    motif: false,
    /** 技能短片 / 告白动态 CG（视频线程出片，缺了就退回代码特效 / 静态 CG） */
    video: function (id) { var m = /^(zhi|ao|sa)([1-5])$/.exec(id || ""); return m ? "/assets/video/skill_" + SERIES_FILE[m[1]] + "_" + m[2] + ".webm" : ""; },
    cgVideo: function (type) { return "/assets/video/confess_" + (SERIES_FILE[type] || "zhiqiu") + ".webm"; },
    /** 短片在不在：HEAD 探一下，结果记住。cb(url|null) */
    hasVideo: function (url, cb) {
      var c = art._v || (art._v = {});
      if (url in c) return c[url].then(cb);
      c[url] = (url && document.createElement("video").canPlayType('video/webm; codecs="vp9"') ? fetch(url, { headers: { Range: "bytes=0-0" } }).then(function (r) { return r.ok && /video|octet/.test(r.headers.get("content-type") || "") ? url : null; }, function () { return null; }) : Promise.resolve(null));
      return c[url].then(cb);
    },
    cg: function (type) { return "/assets/cg/confess_" + (SERIES_FILE[type] || "zhiqiu") + ".webp"; },
    full: FALLBACK_PORTRAIT,
    /** 背景：按顺序试，第一张能加载的生效（新图没出时退回旧图/纯色） */
    bg: function (el, names) {
      var list = [].concat(names).map(function (n) { return "/assets/bg/" + n + ".webp"; }), i = 0;
      (function next() {
        if (i >= list.length) return;
        var u = list[i++], im = new Image();
        im.onload = function () { el.style.backgroundImage = "url('" + u + "')"; el.classList.add("has-bg"); };
        im.onerror = next; im.src = u;
      })();
    },
    /** 图片存在就回调 url，不存在回调 null */
    probe: function (url, cb) { var im = new Image(); im.onload = function () { cb(url); }; im.onerror = function () { cb(null); }; im.src = url; },
    preload: function (urls) { urls.forEach(function (u) { if (u) { var im = new Image(); im.src = u; } }); }
  };
  /** 把 <img> 换成某个表情；加载失败退回主立绘 */
  art.probe("/assets/cards/motif/zhiqiu_1.webp", function (u) { art.motif = !!u; });
  /** 音频线程的 KikiAudio（web/audio/kiki-audio.js）到位后才有声音；没到就什么都不做。audio("bgm","daily") */
  function audio(method) {
    var A = window.KikiAudio; if (!A || typeof A[method] !== "function") return false;
    try { A[method].apply(A, Array.prototype.slice.call(arguments, 1)); return true; } catch (e) { return false; }
  }
  function setPortrait(img, expr) {
    var f = EXPRS.indexOf(expr) >= 0 ? expr : "normal";
    var tries = [art.expr(f), art.expr("normal"), FALLBACK_PORTRAIT], i = 0;
    if (img.dataset.expr === f && img.getAttribute("src")) return;
    img.dataset.expr = f;
    img.onerror = function () { i++; if (i < tries.length) img.src = tries[i]; else img.onerror = null; };
    img.src = tries[0];
  }

  /* ---------- 语音输入（浏览器自带语音识别；不支持就隐藏按钮） ---------- */
  /** voice(按钮, 输入框, 识别完成回调可选)。返回是否支持。 */
  function voice(btn, input, onDone) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || !btn) { if (btn) btn.classList.add("hidden"); return false; }
    var rec = null, on = false;
    function stop() { on = false; btn.classList.remove("rec"); btn.setAttribute("aria-pressed", "false"); try { rec && rec.stop(); } catch (e) {} }
    btn.addEventListener("click", function () {
      if (on) return stop();
      try {
        rec = new SR(); rec.lang = "zh-CN"; rec.interimResults = true; rec.continuous = false;
        var base = input.value;
        rec.onresult = function (ev) {
          var t = ""; for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
          input.value = (base + t).slice(0, input.maxLength > 0 ? input.maxLength : 300);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        };
        rec.onerror = function (ev) {
          stop();
          var msg = ev.error === "not-allowed" || ev.error === "service-not-allowed" ? "没拿到麦克风权限，先打字吧" : ev.error === "network" ? "这个浏览器的语音识别连不上，先打字吧" : "";
          if (msg) { input.placeholder = msg; }
        };
        rec.onend = function () { var was = on; stop(); if (was && onDone && input.value.trim()) onDone(input.value.trim()); };
        rec.start(); on = true; btn.classList.add("rec"); btn.setAttribute("aria-pressed", "true");
      } catch (e) { stop(); }
    });
    return true;
  }

  window.Kiki = {
    SAVE_KEY: SAVE_KEY, SERIES: SERIES, RANK_WINS: RANK_WINS, RANK_NAMES: RANK_NAMES, PAGES: PAGES,
    defaultSave: defaultSave, load: load, store: store, hasSave: hasSave, reset: reset,
    exportText: exportText, importText: importText, ui: ui, setUi: setUi,
    rankFromWins: rankFromWins, rankName: rankName, nextRank: nextRank, stage: stage, moodLabel: moodLabel,
    confessionType: confessionType, confessionReady: confessionReady,
    api: api, apiWithSave: apiWithSave, go: go, toBattle: toBattle, matchHandoff: matchHandoff,
    finishMatch: finishMatch, pendingEnding: pendingEnding, setPortrait: setPortrait, art: art, voice: voice, audio: audio, EXPRS: EXPRS,
    chatLog: function () { return readJSON(localStorage, LOG_KEY, []); },
    pushChat: function (m) { var l = readJSON(localStorage, LOG_KEY, []); l.push(m); writeJSON(localStorage, LOG_KEY, l.slice(-60)); }
  };
})();
