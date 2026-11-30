/* Kiki 的小本本：把聊天模块记下的账展示给玩家（承诺、她记得的事、细节收集进度）。
 * 用法（任意页面，先引入 /web/home/kiki.js 更好，没有也行）：
 *   <script src="/web/chat/notebook.js"></script>
 *   KikiNotebook.open();                 // 弹出小本本
 *   KikiNotebook.button(parentEl);       // 在 parentEl 里放一个「小本本」按钮
 *   KikiNotebook.eggText("detail:13")    // 彩蛋提示文案，给 toast 用
 * 数据全部来自存档 kiki_save（API.md §2），只读不写。负责：和 Kiki 聊天线程。 */
(function () {
  "use strict";
  // 与 ai/chat/persona.py 的 DETAILS 编号一致（玩家视角的短句）
  var DETAILS = {
    1: "深夜关东煮，一定要有萝卜", 2: "凌晨泡面加溏心蛋", 3: "奶茶三分糖加椰果", 4: "赢了奖励自己炸鸡配冰可乐",
    5: "草莓味的一切", 6: "打牌前一口冰美式「开机仪式」", 7: "想事情时按暂停键发夹", 8: "凌晨三点写代码最清醒",
    9: "紧张时会转笔", 10: "开心会哼歌，被发现就停", 11: "赢了偷偷比个小小的耶", 12: "下雨天的雨声适合写代码",
    13: "手机里几百张猫图", 14: "一张从不给人看的宝贝闪卡", 15: "天台看夜景", 16: "会背老港片台词",
    17: "摩天轮最高点许愿会灵", 18: "能认出好几个星座", 19: "喜欢你认真听她讲技术", 20: "喜欢你记得她说过的小事",
    21: "喜欢你叫她名字的语气", 22: "输了以后，你先说「辛苦了」", 23: "喜欢你夸她聪明", 24: "偷偷截图存你说的好话",
    25: "给你的备注名改过好几次", 26: "生日 3 月 14 日，圆周率日", 27: "第一副牌是爷爷送的", 28: "发夹是第一次赢比赛时买的",
    29: "一直想和你看一次流星雨"
  };
  var TOTAL = Object.keys(DETAILS).length;
  var EGG_LINES = {
    22: "你先说了「辛苦了」。她没说话，但心态回来了。",
    20: "你记得她随口说过的事。她假装没在意。",
    23: "你夸的是她聪明。她嘴角压不住了。"
  };

  function save() {
    if (window.Kiki && Kiki.load) return Kiki.load();
    try { return JSON.parse(localStorage.getItem("kiki_save")) || {}; } catch (e) { return {}; }
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function eggText(egg) {
    if (!egg) return "";
    if (egg === "promise_kept") return "说到做到。她把这条承诺划了个勾。";
    if (egg === "backdoor") return "制作者模式已开启。";
    if (egg.indexOf("detail:") === 0) {
      var n = +egg.slice(7);
      return EGG_LINES[n] || ("你记得「" + (DETAILS[n] || "那件小事") + "」。她愣了一下。");
    }
    return "";
  }

  var CSS = ".knb-mask{position:fixed;inset:0;background:rgba(14,24,56,.55);display:flex;align-items:center;justify-content:center;z-index:900;padding:12px}" +
    ".knb{background:#fffdf5;color:#1b1420;border:3px solid #1b1420;border-radius:6px 16px 16px 6px;border-left:14px solid #ff8a1f;box-shadow:7px 7px 0 #1b1420;width:min(560px,94vw);max-height:86vh;overflow:auto;padding:18px 22px;font-size:14px;line-height:1.7;background-image:repeating-linear-gradient(#fffdf5 0 27px,#f0dcc0 27px 28px)}" +
    ".knb h3{margin:0 0 6px;font:400 26px var(--title,sans-serif)}.knb h4{margin:14px 0 6px;font:400 18px var(--title,sans-serif);display:inline-block;background:#ffd84d;border:2px solid #1b1420;border-radius:6px;padding:0 10px;transform:rotate(-1.5deg)}" +
    ".knb ul{margin:0;padding-left:18px}.knb li{margin:2px 0}.knb .dim{color:#6b5d6e}" +
    ".knb .ok{color:#128a45}.knb .bad{color:#d92b2b;text-decoration:line-through}" +
    ".knb .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}" +
    ".knb .cell{border:2px solid #1b1420;border-radius:8px;padding:6px 8px;font-size:12.5px;background:#fff}" +
    ".knb .cell.known{background:#ffe2b8}.knb .cell.lock{color:#a497a6;border-style:dashed;border-color:#c9bdb0}" +
    ".knb .close{float:right;background:#fff;border:2px solid #1b1420;border-radius:8px;width:34px;height:34px;font-size:20px;line-height:1;cursor:pointer;box-shadow:2px 2px 0 #1b1420}" +
    ".knb-btn{font:400 15px/1 var(--title,sans-serif);background:#fff;border:2px solid #1b1420;color:#1b1420;border-radius:10px;padding:8px 12px;min-height:36px;cursor:pointer;box-shadow:3px 3px 0 #1b1420}";

  function ensureCss() {
    if (document.getElementById("knb-css")) return;
    var st = document.createElement("style"); st.id = "knb-css"; st.textContent = CSS; document.head.appendChild(st);
  }

  function html(s) {
    var k = s.kiki || {}, prom = k.promises || [], mem = k.memories || [];
    var known = k.details_known || [], hinted = k.details_hinted || [];
    var p = prom.length ? "<ul>" + prom.slice().reverse().map(function (x) {
      var cls = x.kept === true ? "ok" : x.kept === false ? "bad" : "";
      var tag = x.kept === true ? " ✓ 兑现了" : x.kept === false ? " ✗ 食言" : " <span class=dim>（还没兑现）</span>";
      return "<li class='" + cls + "'>" + esc(x.text) + tag + "</li>";
    }).join("") + "</ul>" : "<div class=dim>你还没答应过她什么。</div>";
    var m = mem.length ? "<ul>" + mem.slice().reverse().map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>"
      : "<div class=dim>她还没记住你什么。多聊聊。</div>";
    var cells = Object.keys(DETAILS).map(function (id) {
      id = +id;
      if (known.indexOf(id) >= 0) return "<div class='cell known'>✓ " + esc(DETAILS[id]) + "</div>";
      if (hinted.indexOf(id) >= 0) return "<div class='cell'>她提过：" + esc(DETAILS[id]) + "</div>";
      return "<div class='cell lock'>？？？</div>";
    }).join("");
    return "<button class=close aria-label=关闭>×</button><h3>Kiki 的小本本</h3>" +
      "<div class=dim>她嘴上不说，其实全记着。</div>" +
      "<h4>你的承诺</h4>" + p + "<h4>她记得的你</h4>" + m +
      "<h4>她的小事 " + known.length + " / " + TOTAL + "</h4>" +
      "<div class=dim style='margin-bottom:6px'>她提过的小事，之后你主动提起或照着做，就会点亮。</div><div class=grid>" + cells + "</div>";
  }

  function open() {
    ensureCss();
    var mask = document.createElement("div"); mask.className = "knb-mask";
    var box = document.createElement("div"); box.className = "knb"; box.setAttribute("role", "dialog");
    box.innerHTML = html(save()); mask.appendChild(box); document.body.appendChild(mask);
    function close() { mask.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    mask.addEventListener("click", function (e) { if (e.target === mask) close(); });
    box.querySelector(".close").onclick = close;
    document.addEventListener("keydown", onKey);
  }

  function button(parent, label) {
    ensureCss();
    var b = document.createElement("button"); b.type = "button"; b.className = "knb-btn"; b.textContent = label || "小本本";
    b.onclick = open; parent.appendChild(b); return b;
  }

  window.KikiNotebook = { open: open, button: button, eggText: eggText, DETAILS: DETAILS };
})();
