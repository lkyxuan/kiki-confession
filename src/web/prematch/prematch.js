/* 赛前页：生成对手 → 看录像（和 Kiki 边看边聊，说中习惯解锁）→ 和对手聊一次 → 建议风格 → 开局。
 * 依赖 /web/home/kiki.js（window.Kiki）。对手存在 sessionStorage kiki_prematch，刷新不丢。 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var K = window.Kiki;
  var SN = { zhi: "直球", ao: "傲娇", sa: "撒娇" };
  var NAMES = { zhi1: "打直球", zhi2: "当面表白", zhi3: "深情告白", zhi4: "全垒打告白", zhi5: "命中注定",
    ao1: "哼！", ao2: "才不是呢", ao3: "口是心非", ao4: "冷战", ao5: "绝对零度",
    sa1: "拜托嘛", sa2: "委屈巴巴", sa3: "抱抱", sa4: "贴贴", sa5: "撒娇核爆" };
  var KEY = "kiki_prematch";
  var st = { opponent: null, reveals: [], suggest: null, talked: false, replayed: false, starting: false };

  function saveSt() { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
  function loadSt() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { return null; } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function toast(t) { var el = $("toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(function () { el.classList.add("hidden"); }, 2600); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function post(path, body) {
    var r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return r.json();
  }

  /* ---------- Kiki ---------- */
  var typeTimer = 0;
  function vn(who, text) {
    var isOpp = who !== "Kiki";
    $("vnBox").classList.toggle("opp", isOpp); $("vnName").textContent = who;
    var line = $("vnLine"), i = 0, chars = Array.from(text || "");
    clearInterval(typeTimer); line.textContent = "";
    typeTimer = setInterval(function () { i++; line.textContent = chars.slice(0, i).join(""); if (i >= chars.length) clearInterval(typeTimer); }, 24);
    var box = $(isOpp ? "oppBox" : "kikiBox"); box.classList.remove("bounce"); void box.offsetWidth; box.classList.add("bounce");
  }
  function kikiSay(text, expr) {
    vn("Kiki", text);
    if (expr && K && K.setPortrait) K.setPortrait($("kikiImg"), expr, K.talkMs ? K.talkMs(text) : undefined);
  }
  function oppSay(text) { vn(st.opponent ? st.opponent.name : "对手", text); }
  function logKiki(cls, html) {
    if (cls === "kiki") html = "Kiki：" + html;
    var d = document.createElement("div"); d.className = "msg " + cls; d.innerHTML = html;
    $("kikiLog").appendChild(d); $("kikiLog").scrollTop = 1e9;
  }

  /* ---------- 对手卡片 ---------- */
  function renderOpp(isNew) {
    var o = st.opponent; if (!o) return;
    $("oppName").textContent = o.name;
    $("rankTag").textContent = K.rankName(o.rank) + "赛的对手" + (o.temper ? " · " + o.temper : "");
    $("oppTags").innerHTML = (o.temper ? "<span>打法：" + esc(o.temper) + "</span>" : "") + (o.speech ? "<span>" + esc(o.speech) + "</span>" : "");
    $("persona").textContent = o.persona || "";
    if (o.greeting) { $("greet").classList.remove("hidden"); $("greet").textContent = o.greeting; } else $("greet").classList.add("hidden");
    $("oppMood").style.width = (o.mood | 0) + "%"; $("oppMoodNum").textContent = o.mood | 0;
    if (o.portrait) {
      var img = $("oppImg"); img.onerror = function () { img.classList.add("hidden"); $("oppSil").classList.remove("hidden"); };
      img.onload = function () { img.classList.remove("hidden"); $("oppSil").classList.add("hidden"); };
      var u = "/" + o.portrait.replace(/^\//, "");
      if (img.getAttribute("src") !== u) { img.src = u; var ob = $("oppBox"); ob.classList.remove("enter"); void ob.offsetWidth; ob.classList.add("enter"); }
    }
    var sEl = $("oppStyle");
    if (o.style_known) { sEl.textContent = SN[o.style]; sEl.className = ""; sEl.style.color = "var(--" + o.style + ")"; }
    else { sEl.textContent = "？？？"; sEl.className = "unk"; sEl.style.color = ""; }
    var un = o.unlocked || [];
    $("habitList").innerHTML = (o.habits || []).map(function (h, i) {
      var ok = un.indexOf(i) >= 0;
      return '<li class="' + (ok ? (isNew === i ? "new" : "") : "locked") + '">' + (ok ? esc(h) : "？？？（未解锁）") + "</li>";
    }).join("");
  }

  function applyOpponent(o, newIdx) {
    if (!o) return;
    var oldStyle = st.opponent && st.opponent.style_known;
    st.opponent = o; saveSt(); renderOpp(newIdx);
    if (o.style_known && !oldStyle) toast("情报：对手风格是" + SN[o.style]);
  }

  /* ---------- 生成对手 ---------- */
  async function newOpponent() {
    $("oppName").textContent = "正在匹配对手…";
    kikiSay("等等，我看看对手是谁……", "normal");
    var j;
    try { j = await post("/api/opponent/new", { save: K.load() }); }
    catch (e) { $("oppName").textContent = "匹配失败，点「换个对手」重试"; return; }
    st = { opponent: j.opponent, reveals: [], suggest: null, talked: false, replayed: false, starting: false };
    saveSt(); resetViews(); renderOpp();
    kikiSay(["哦？" + j.opponent.name + "。没听说过，应该不难。", "下一个对手：" + j.opponent.name + "。先看看录像再说。",
      j.opponent.name + "……名字倒挺唬人。"][Math.random() * 3 | 0], "proud");
    logKiki("unlock", "对手：" + esc(j.opponent.name));
  }
  function resetViews() {
    if (st.rounds && st.rounds.length) report(st.rounds); else { poster(); if ($("rpSay")) $("rpSay").remove(); }
    $("replayBtn").disabled = false; $("replayBtn").textContent = st.rounds ? "再看一遍" : "看录像";
    $("talkLog").innerHTML = ""; $("toOpp").disabled = false; setTarget("kiki");
    $("decision").classList.add("hidden"); $("goBtn").disabled = false; $("goBtn").textContent = "开打！";
    markStyle(null);
  }

  /* ---------- 看录像 ---------- */
  function chips(cards) {
    return cards.map(function (c) {
      var s = c.replace(/\d/, ""), n = +c.slice(-1);
      return '<span class="card ' + s + '" title="' + esc(NAMES[c] || c) + " " + n + '★" style="background-image:url(' + K.art.card(c) + ')"><i>' + n + "</i></span>";
    }).join("");
  }
  var skip = false, SVID = { zhi: "zhiqiu", ao: "aojiao", sa: "sajiao" }, SCH = { zhi: "直", ao: "傲", sa: "撒" };
  function bigCards(cards) {
    return cards.map(function (c, k) {
      var s = c.replace(/\d/, ""), n = +c.slice(-1);
      return '<span class="tc ' + s + '" style="background-image:url(' + K.art.card(c, "opp") + ');animation-delay:' + k * 90 + 'ms"><i>' + n + "★</i><b>" + esc(NAMES[c] || "") + "</b></span>";
    }).join("");
  }
  function oppNo() { var m = /(\d+)\.webp/.exec((st.opponent || {}).portrait || ""); return m ? +m[1] : 0; }
  function poster() {
    var o = st.opponent || {};
    $("replay").innerHTML = '<button type="button" class="rp-poster" id="rpPoster"><span class="rp-thumb" style="background-image:url(/' + esc((o.portrait || "").replace(/^\//, "")) + ')"></span>' +
      '<span class="rp-play">▶</span><span class="rp-meta"><b>' + esc(o.name || "对手") + ' 的比赛录像</b><em>2 局 · 约 30 秒 · 对手 AI 和陪练真打出来的</em>' +
      '<small>边看边记：他每回合出哪个系、出几张。看出规律就跟 Kiki 说，说中解锁情报。</small></span><span class="rp-rec">REC</span></button>';
    $("rpPoster").onclick = playReplay;
  }
  /* 看完后的侦察报告：出牌分布 + 每回合一格 */
  function report(rounds) {
    var o = st.opponent || {}, cnt = { zhi: 0, ao: 0, sa: 0 }, cards = 0, w = 0, g = 0, tiles = "", game = 0;
    rounds.forEach(function (r) {
      cnt[r.opp_series] = (cnt[r.opp_series] || 0) + 1; cards += r.opp_cards.length;
      if (r.game != null && r.game !== game) { game = r.game; tiles += '<span class="rt-sep">第' + game + "局</span>"; }
      tiles += '<span class="rt ' + r.opp_series + '" title="第 ' + r.round + " 回合：" + SN[r.opp_series] + " ×" + r.opp_cards.length + (r.line ? "｜" + esc(r.line) : "") + '"><b>' + SCH[r.opp_series] + "</b><i>" + r.opp_cards.map(function (c) { return c.slice(-1); }).join("·") + "★</i><u>" + r.round + "</u></span>";
      if (r.winner) { g++; if (r.winner === "opp") w++; }
    });
    var n = rounds.length || 1, bars = ["zhi", "ao", "sa"].map(function (k) {
      var pc = Math.round(cnt[k] / n * 100);
      return '<div class="rb ' + k + '"><span>' + SN[k] + '</span><div><i style="width:' + pc + '%"></i></div><em>' + cnt[k] + " 次</em></div>";
    }).join("");
    $("replay").innerHTML = '<div class="rp-report"><div class="rp-l"><h3>出牌分布 <small>' + n + " 回合</small></h3>" + bars +
      '<p>平均每回合出 <b>' + (cards / n).toFixed(1) + "</b> 张" + (g ? " · " + g + " 局 " + w + " 胜" : "") + "</p></div>" +
      '<div class="rp-r"><h3>逐回合出牌 <small>系别 + 每张牌的星级，停在格子上看解说</small></h3><div class="rp-tiles">' + tiles + "</div></div></div>";
    if (!$("rpSay")) $("replayBtn").insertAdjacentHTML("beforebegin", '<button type="button" class="btn alt sm" id="rpSay">我看出规律了，告诉 Kiki</button>');
    $("rpSay").onclick = function () { setTarget("kiki"); var i = $("sayInput"); i.placeholder = "写下你的结论，例如：他开局总出某个系 / 他被克之后会换系 / 他哪种时候一次出很多张"; i.focus(); };
  }
  async function playReplay() {
    var o = st.opponent; if (!o || playReplay.on) return;
    playReplay.on = true;
    $("replayBtn").disabled = true; $("replayBtn").textContent = "录像加载中…";
    kikiSay("录像调出来了，一起看。", "normal");
    var j;
    try { j = await post("/api/prematch/replay", { opponent: o }); }
    catch (e) { playReplay.on = false; $("replayBtn").disabled = false; $("replayBtn").textContent = "看录像"; toast("录像加载失败"); return; }
    skip = false; $("replayBtn").textContent = "播放中…";
    var no = oppNo(), tv = document.createElement("div"); tv.className = "theater";
    tv.innerHTML = '<div class="tv"><div class="tv-bg"></div>' +
      '<div class="tv-top"><span class="rec">REC</span><b id="tvTitle">对手录像</b><span class="spacer"></span><span id="tvTime">00:00</span><button class="btn alt sm" id="tvSkip">跳到最后</button></div>' +
      '<div class="tv-foe"><div class="dummy">陪练</div><div class="tv-score"><em>陪练</em><b id="tvFoeDmg">0</b><small>累计伤害</small></div></div>' +
      '<div class="tv-opp"><img id="tvOpp" alt="" data-static src="' + (no ? "/assets/opponents/full_0" + no + ".webp" : "/" + esc((o.portrait || "").replace(/^\//, ""))) + '"><div class="tv-score r"><em>' + esc(o.name) + '</em><b id="tvOppDmg">0</b><small>累计伤害</small></div></div>' +
      '<div class="tv-mid"><div class="tv-cards l" id="tvFoeCards"></div><span class="tv-vs">VS</span><div class="tv-cards r" id="tvOppCards"></div></div>' +
      '<div class="tv-banner" id="tvBanner"></div>' +
      '<div class="tv-cap"><span id="tvRound"></span><p id="tvLine"></p></div><div class="tv-dots" id="tvDots"></div><i class="tv-scan"></i></div>';
    document.body.appendChild(tv);
    var img = tv.querySelector("#tvOpp"); img.onerror = function () { img.onerror = null; img.src = "/" + (o.portrait || "").replace(/^\//, ""); };
    var act = no && K.actor ? K.actor(img) : null; if (act) act.play("opp" + no + "_idle");
    tv.querySelector("#tvSkip").onclick = function () { skip = true; };
    var dots = tv.querySelector("#tvDots"); dots.innerHTML = j.rounds.map(function (r) { return "<i class='" + r.opp_series + "'></i>"; }).join("");
    var t0 = Date.now(), tm = setInterval(function () { var s = (Date.now() - t0) / 1000 | 0; var e = tv.querySelector("#tvTime"); if (e) e.textContent = ("0" + (s / 60 | 0)).slice(-2) + ":" + ("0" + s % 60).slice(-2); }, 500);
    var Q = function (id) { return tv.querySelector(id); }, od = 0, fd = 0, game = 0;
    var banner = async function (t, ms) { var b = Q("#tvBanner"); b.textContent = t; b.classList.remove("on"); void b.offsetWidth; b.classList.add("on"); if (!skip) await sleep(ms || 1100); b.classList.remove("on"); };
    await sleep(350);
    for (var i = 0; i < j.rounds.length && !skip; i++) {
      var r = j.rounds[i];
      if (r.game != null && r.game !== game) { game = r.game; od = fd = 0; Q("#tvOppDmg").textContent = Q("#tvFoeDmg").textContent = "0"; Q("#tvOppCards").innerHTML = Q("#tvFoeCards").innerHTML = ""; await banner("第 " + game + " 局"); if (skip) break; }
      var full = r.foe_series != null, oppWon = (r.opp_damage | 0) >= (r.foe_damage | 0);
      Q("#tvTitle").textContent = "第 " + (game || 1) + " 局 · 第 " + r.round + " 回合";
      Q("#tvRound").innerHTML = '<b class="' + r.opp_series + '">' + esc(o.name) + " 出 " + SN[r.opp_series] + " ×" + r.opp_cards.length + "</b>" + (full ? "　陪练出 " + SN[r.foe_series] + " ×" + r.foe_cards.length : "");
      Q("#tvLine").textContent = r.line ? "解说：" + r.line : "";
      Q("#tvOppCards").className = "tv-cards r"; Q("#tvFoeCards").className = "tv-cards l";
      Q("#tvOppCards").innerHTML = bigCards(r.opp_cards); Q("#tvFoeCards").innerHTML = full ? bigCards(r.foe_cards) : "";
      dots.children[i].classList.add("on");
      if (act) act.play("opp" + no + "_skill_" + SVID[r.opp_series], { once: true, then: "opp" + no + "_idle", keep: true });
      try { K.audio("sfx", "card_throw"); } catch (e) {}
      if (!skip) await sleep(950);
      if (skip) break;
      od += r.opp_damage | 0; fd += r.foe_damage | 0;
      Q("#tvOppDmg").textContent = od; Q("#tvFoeDmg").textContent = fd;
      Q("#tvOppCards").insertAdjacentHTML("beforeend", '<span class="tv-dmg">' + (r.opp_damage != null ? r.opp_damage : "") + "</span>");
      if (full) Q("#tvFoeCards").insertAdjacentHTML("beforeend", '<span class="tv-dmg">' + r.foe_damage + "</span>");
      Q(oppWon ? "#tvOppCards" : "#tvFoeCards").classList.add("won"); Q(oppWon ? "#tvFoeCards" : "#tvOppCards").classList.add("lost");
      if (act && !oppWon) act.play("opp" + no + "_hit", { once: true, then: "opp" + no + "_idle", keep: true });
      if (!skip) await sleep(r.line ? 1500 : 1100);
      if (r.winner && !skip) await banner(r.winner === "opp" ? o.name + " 赢下这局" : "陪练赢下这局", 1300);
    }
    clearInterval(tm); if (act) act.stop();
    tv.classList.add("out"); await sleep(260); tv.remove();
    playReplay.on = false;
    $("replayBtn").disabled = false; $("replayBtn").textContent = "再看一遍";
    st.replayed = true; st.rounds = j.rounds; report(j.rounds);
    if (j.opponent) applyOpponent(j.opponent, j.kiki_notice ? j.kiki_notice.habit : null);
    if (j.kiki_notice) {
      kikiSay(j.kiki_notice.line, "proud");
      logKiki("kiki", esc(j.kiki_notice.line));
      logKiki("unlock", "解锁情报（Kiki 自己看出来的）：" + esc(j.kiki_notice.text)); toast("Kiki 自己看出了一条习惯！");
    } else {
      kikiSay("看出什么规律没？说给我听听。", "normal");
    }
    saveSt();
  }

  /* ---------- 和 Kiki 聊（猜习惯） ---------- */
  function localGuess(o, text) {
    var t = text.toLowerCase().replace(/\s/g, ""), un = o.unlocked || [];
    var codes = o.habit_codes || [];
    for (var i = 0; i < codes.length; i++) {
      if (un.indexOf(i) >= 0) continue;
      var g = codes[i].keys || [];
      if (g.length && g.every(function (grp) { return grp.some(function (k) { return t.indexOf(k.toLowerCase().replace(/\s/g, "")) >= 0; }); })) return i;
    }
    return null;
  }
  async function sayToKiki(text) {
    logKiki("me", esc(text));
    var o = st.opponent;
    var chatP = K.apiWithSave("/api/chat", { text: text }).catch(function () { return null; });
    var guessP = o ? post("/api/prematch/guess", { save: K.load(), opponent: o, text: text }).catch(function (e) {
      if (e.status === 404) { var i = localGuess(o, text); return { unlock_habit: i, local: true }; }
      return null;
    }) : Promise.resolve(null);
    var res = await Promise.all([chatP, guessP]), c = res[0], g = res[1];
    if (g && g.unlock_habit != null) {
      var o2 = g.opponent;
      if (!o2) { o2 = JSON.parse(JSON.stringify(o)); o2.unlocked = (o2.unlocked || []).concat([g.unlock_habit]).sort(); }
      applyOpponent(o2, g.unlock_habit);
      var txt = o2.habits[g.unlock_habit];
      var line = g.line || ("……你说得对，" + txt + "。算你有点眼光。");
      kikiSay(line, "happy"); logKiki("kiki", esc(line));
      logKiki("unlock", "解锁情报：" + esc(txt)); toast("说中了！解锁一条对手的习惯");
      return;
    }
    if (g && g.already != null && g.line) {
      kikiSay(g.line, "normal"); logKiki("kiki", esc(g.line)); return;
    }
    if (c && c.reply) {
      kikiSay(c.reply, c.expression); logKiki("kiki", esc(c.reply));
    } else {
      var fb = st.replayed ? "嗯……不太像。再盯盯对手的出牌？" : "先看录像，别光靠猜。";
      kikiSay(fb, "normal"); logKiki("kiki", fb);
    }
  }

  /* ---------- 和对手聊一次 ---------- */
  async function talkToOpp(text) {
    if (st.talked || !st.opponent) return;
    st.talked = true; saveSt();
    $("toOpp").disabled = true; setTarget("kiki");
    var L = $("talkLog"), name = st.opponent.name;
    logKiki("me", "（对" + esc(name) + "）" + esc(text));
    L.insertAdjacentHTML("beforeend", '<div class="me">你：' + esc(text) + "</div>");
    vn(name, "……");
    var j;
    try { j = await post("/api/prematch/talk", { save: K.load(), opponent: st.opponent, text: text }); }
    catch (e) { j = { reply: "……（对方没理你）", opp_mood_delta: 0 }; }
    oppSay(j.reply); logKiki("opp", esc(name) + "：" + esc(j.reply));
    L.insertAdjacentHTML("beforeend", '<div class="opp">' + esc(name) + "：" + esc(j.reply) + "</div>");
    var d = j.opp_mood_delta | 0;
    if (d) L.insertAdjacentHTML("beforeend", '<div class="rev">对手心态 ' + (d > 0 ? "+" : "") + d + (d < 0 ? "（有点动摇了）" : "（更来劲了）") + "</div>");
    if (j.reveal) { L.insertAdjacentHTML("beforeend", '<div class="rev">套到的话：' + esc(j.reveal) + "</div>"); st.reveals.push(j.reveal); logKiki("unlock", "套到的话：" + esc(j.reveal)); }
    if (j.opponent) applyOpponent(j.opponent, j.unlock_habit);
    saveSt();
    await sleep(Math.min(4200, 1400 + (j.reply || "").length * 70));
    if (j.reveal) kikiSay("可以啊，套出话来了。", "happy");
    else if (d < 0) kikiSay("把人家惹毛了？……干得漂亮。", "proud");
    else if (d > 0) kikiSay("你跟对手聊那么开心干嘛。", "angry");
    else kikiSay("嘴还挺严。算了，牌桌上见真章。", "normal");
  }
  var target = "kiki";
  function setTarget(t) {
    if (t === "opp" && st.talked) t = "kiki";
    target = t;
    $("toKiki").classList.toggle("on", t === "kiki"); $("toOpp").classList.toggle("on", t === "opp");
    $("sayInput").placeholder = t === "kiki" ? "和 Kiki 边看边聊：说中对手的习惯就能解锁情报" : "对对手说一句（只有一次）：激将，或者套套话……";
  }

  /* ---------- 风格建议 + 开局 ---------- */
  function markStyle(s) {
    st.suggest = s;
    [].forEach.call(document.querySelectorAll(".sb"), function (b) { b.classList.toggle("on", s !== null && b.dataset.s === (s || "")); });
  }
  async function start() {
    if (st.starting || !st.opponent) return;
    st.starting = true; $("goBtn").disabled = true; $("goBtn").textContent = "Kiki 在想……";
    var o = st.opponent;
    var known = (o.unlocked || []).map(function (i) { return o.habits[i]; });
    var body = { save: K.load(), opponent: o, suggest_style: st.suggest || null,
      known_habits: known, intel: st.reveals, opp_style_known: !!o.style_known };
    var j;
    try { j = await post("/api/match/start", body); }
    catch (e) { st.starting = false; $("goBtn").disabled = false; $("goBtn").textContent = "开打！"; toast("开局失败，再试一次"); return; }
    var dec = $("decision"); dec.classList.remove("hidden");
    dec.innerHTML = "Kiki 选了 <b style='color:var(--" + j.kiki_style + ")'>" + SN[j.kiki_style] + "</b>：「" + esc(j.kiki_line) + "」";
    kikiSay(j.kiki_line, st.suggest && j.kiki_style === st.suggest ? "shy" : "proud");
    logKiki("kiki", esc(j.kiki_line));
    $("goBtn").textContent = "进入赛场…";
    // 给对战页的交接：主界面约定的 kiki_match，再兼容对战页的 kiki_next_match
    try {
      sessionStorage.setItem("kiki_next_match", JSON.stringify({ opponent: o, suggest_style: st.suggest || null, start: j,
        known_habits: known, intel_list: st.reveals, opp_style_known: !!o.style_known,
        intel: { style: o.style_known ? o.style : null, habits: known, notes: st.reveals },
        stage: K.rankName(o.rank) + "赛 · 破防对决" }));
    } catch (e) {}
    sessionStorage.removeItem(KEY);
    await sleep(Math.min(3600, 1500 + (j.kiki_line || "").length * 60));
    var w = document.createElement("div"); w.style.cssText = "position:fixed;inset:0;z-index:99;background:var(--ink);clip-path:polygon(0 0,0 0,0 100%,0 100%);transition:clip-path .35s cubic-bezier(.6,0,.3,1)";
    document.body.appendChild(w); requestAnimationFrame(function () { w.style.clipPath = "polygon(0 0,130% 0,100% 100%,0 100%)"; });
    await sleep(360);
    K.toBattle(j, o);
  }

  /* ---------- 启动 ---------- */
  function boot() {
    var save = K.load();
    K.setPortrait($("kikiImg"), "normal", 0);
    $("stageName").textContent = K.rankName(save.rank) + "赛";
    var t = save.kiki.trust | 0;
    $("trustTip").textContent = t >= 60 ? "信任 " + t + "：风格建议她一定听" : "信任 " + t + "：风格建议她不一定听";
    K.art.bg($("bg"), ["manga_prematch", "manga_arena"]);
    [].forEach.call(document.querySelectorAll(".sb"), function (b) { b.onclick = function () { markStyle(b.dataset.s || ""); }; });
    $("replayBtn").onclick = playReplay;
    $("goBtn").onclick = start;
    $("reroll").onclick = function () { if (!st.starting) newOpponent(); };
    $("sayForm").onsubmit = function (e) { e.preventDefault(); var v = $("sayInput").value.trim(); if (!v) return; $("sayInput").value = ""; if (target === "opp") talkToOpp(v.slice(0, 200)); else sayToKiki(v.slice(0, 200)); };
    $("toKiki").onclick = function () { setTarget("kiki"); $("sayInput").focus(); };
    $("toOpp").onclick = function () { setTarget("opp"); $("sayInput").focus(); };
    K.voice($("mic"), $("sayInput"));
    $("btnLog").onclick = function () { $("drawer").classList.toggle("on"); };
    $("btnLogClose").onclick = function () { $("drawer").classList.remove("on"); };
    var old = loadSt();
    if (old && old.opponent && (old.opponent.rank | 0) === (save.rank | 0) && !/[?&]new=1/.test(location.search)) {
      st = old; st.starting = false; resetViews(); renderOpp(); markStyle(old.suggest);
      if (st.talked) { $("toOpp").disabled = true; $("talkLog").innerHTML = '<div class="rev">已经和对手聊过了。</div>' + (st.reveals || []).map(function (r) { return '<div class="rev">套到的话：' + esc(r) + "</div>"; }).join(""); }
      kikiSay("还是这个对手，" + st.opponent.name + "。准备好了就开打。", "normal");
    } else newOpponent();
  }
  boot();

  /* ---------- 第一场正式比赛的赛前引导：三步，只出现一次 ---------- */
  var GUIDE = [
    { el: "stepReplay", text: "这是对手和陪练打的录像。点「看录像」，留意他每回合出哪个系、出几张。看出规律了就在下面跟我说，说中了能解锁他的习惯。" },
    { el: "sayForm", text: "下面的输入框可以切换对象。「对对手说」每场只有一次机会，套他的话，套出来的情报会记进档案。" },
    { el: "stepStyle", text: "最后给我建议一个风格。出自己风格的牌值 ×2，克到对手再 ×2。信任不到 60 的时候我不一定听；到了 60，你说什么我打什么。选好就点「开打」。" }
  ];
  function runGuide() {
    var i = 0, tip = document.createElement("div"); tip.className = "guide-tip";
    tip.innerHTML = '<b>Kiki</b><p></p><div class="row"><span class="hint"></span><button class="btn sm"></button></div>';
    document.body.appendChild(tip);
    function show() {
      document.querySelectorAll(".guide-hl").forEach(function (e) { e.classList.remove("guide-hl"); });
      if (i >= GUIDE.length) { tip.remove(); K.setUi({ prematch_guide: true }); return; }
      var g = GUIDE[i], el = $(g.el); el.classList.add("guide-hl");
      tip.querySelector("p").textContent = g.text;
      tip.querySelector(".hint").textContent = (i + 1) + " / " + GUIDE.length;
      tip.querySelector("button").textContent = i === GUIDE.length - 1 ? "知道了" : "下一步";
      var b = el.getBoundingClientRect(), w = Math.min(360, innerWidth - 24);
      tip.style.width = w + "px";
      tip.style.left = Math.max(12, Math.min(innerWidth - w - 12, b.left + b.width / 2 - w / 2)) + "px";
      var below = b.bottom + 12, th = tip.offsetHeight;
      tip.style.top = (below + th < innerHeight - 8 ? below : Math.max(8, b.top - th - 12)) + "px";
    }
    tip.querySelector("button").onclick = function () { i++; show(); };
    show();
  }
  try { if (!K.ui().prematch_guide && !((K.load().wins | 0) + (K.load().losses | 0))) setTimeout(runGuide, 1800); } catch (e) {}
})();
