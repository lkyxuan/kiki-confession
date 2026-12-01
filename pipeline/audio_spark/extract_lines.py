"""从游戏里抽出所有固定台词（事件剧本、选项回应、邀请语、告白旁白），生成 story_lines.json。
id = fnv1a32(原文模板)，前端用同一个函数算，所以按文本就能找到对应语音。"""
import json, re, sys
SRC = sys.argv[1]  # kiki-studio/src
def fnv(s):
    h = 0x811c9dc5
    for b in s.encode('utf-8'):
        h ^= b; h = (h * 0x01000193) & 0xffffffff
    return f"{h:08x}"
out = {}
def add(who, text, expr, where):
    t = str(text).strip()
    if not t or who not in ("k", "n"): return
    if not re.search(r'[一-龥A-Za-z]', t): return
    out.setdefault(fnv(t), {"who": who, "text": t, "expr": expr or "normal", "where": where})
ev = json.load(open(f"{SRC}/web/event/events.json"))["events"]
def walk(items, eid):
    for st in items:
        if isinstance(st, list): add(st[0], st[1], st[2] if len(st) > 2 else None, eid)
        elif isinstance(st, dict) and st.get("choice"):
            for o in st["choice"]: walk(o.get("r", []), eid)
for e in ev:
    walk(e["script"], e["id"])
    if e.get("invite"): add("k", e["invite"], "normal", e["id"] + ":invite")
# 事件结束时的系统旁白（event/index.html finish()）
add("n", "回忆重温完了。可以在这里和她再聊一会儿。", None, "event:finish")
# 告白结局旁白（ending.html SCRIPTS 里说话人为 0 的句子）
html = open(f"{SRC}/web/home/ending.html").read()
for m in re.finditer(r'\[0,"([^"]+)"\]', html): add("n", m.group(1), None, "ending")
# 对战结算台词（battle.js WIN_LINES / LOSE_LINES）、主页赛后和打招呼的固定台词
bj = open(f"{SRC}/web/battle/battle.js").read()
for name, ex in (("WIN_LINES", "happy"), ("LOSE_LINES", "sad")):
    m = re.search(name + r"\s*=\s*\[(.*?)\];", bj)
    for t in re.findall(r"'([^']+)'", m.group(1)): add("k", t, ex, "battle:result")
add("k", "Bug，绝对是 bug。再来一局。", "normal", "battle:draw")
hj = open(f"{SRC}/web/home/index.html").read()
m = re.search(r'if\(w==="kiki"\)\{setScene\("win"\);var l=\[(.*?)\]', hj)
for t in re.findall(r'"([^"]+)"', m.group(1)): add("k", t, "proud", "home:after")
add("k", "……Bug，绝对是 bug。", "sad", "home:after"); add("k", "平局？下次我要赢回来。", "normal", "home:after")
for t in ["来了？先说好，只聊牌。", "今天练哪一系？别浪费我时间。", "哦，是你。正好，陪我复盘。"]: add("k", t, "normal", "home:greet")
for t in ["哟，今天也来当我的教练？", "等你好久了……才没有，刚好在。", "你来啦。……我是说，正好要找你复盘。",
          "今天也想和你一起打。哼，就今天。", "今天打几局？打完一起去天台。", "我的教练兼……那个，你懂的。"]: add("k", t, "happy", "home:greet")
json.dump(out, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
from collections import Counter
print(len(out), Counter(v["who"] for v in out.values()), sum(len(v["text"]) for v in out.values()), "chars")
