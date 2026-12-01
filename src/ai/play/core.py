"""出牌 AI：Kiki 和对手共用一套决策。

流程（总耗时 < 4 秒，app.py 的硬超时是 4 秒）：
  1. 从 view 里的手牌列出合法出法（编号菜单），每种出法按引擎同一套公式预估
     「对手出直球/傲娇/撒娇时」的伤害、回血、心态打击。
  2. 本地启发式先算好一个出法（保底答案，也作为「数值参考」告诉大模型）。
  3. 让大模型按人设、心态、情报选编号 + 写一句内心独白/台词，限时 PLAY_LLM_TIMEOUT 秒。
  4. 大模型超时/乱答 → 用第 2 步的出法 + 预写台词。永远返回合法出牌，thought 永不为空。

persona（app.py 传入）：
  Kiki：{"name","affection","trust","stage","sideline","style", 可选 "player_name", "intel": [str], "opp_style": "zhi|ao|sa", "opp_habits": [str]}
  对手：Opponent（"persona","habits","temper","style","name"...）
心态只影响性格和打法倾向（决策记录 03:08：心态不再决定能看到多少信息）；
信息只来自 view（基础信息 + 偷看）和 persona 里的情报。

（作品亮点索引见仓库根目录 HIGHLIGHTS.md · 大模型只能从程序列出的合法编号里选，杜绝非法出牌；超时或乱答走本地启发式。）
"""
from __future__ import annotations

import asyncio
import os
import random
from collections import Counter

from engine import engine as E
from ai import llm

LLM_BUDGET = float(os.getenv("PLAY_LLM_TIMEOUT", 3.3))   # 留余量给 app.py 的 4 秒
MAX_OPTIONS = 9
NAME = E.SERIES_NAME                                      # {"zhi":"直球",...}


def _star(c):
    return E.CARDS[c]["star"]


# ---------------- 出法菜单 ----------------

def options(view: dict) -> list[list[str]]:
    """合法出法（全部同系、受 max_play 限制）。去重后最多 MAX_OPTIONS 个，每系至少一个。"""
    hand = view["my_hand"]
    lim = view.get("max_play") or 99
    out, seen = [], set()

    def add(cs):
        cs = sorted(cs, key=lambda c: (-_star(c), c))[:lim]
        key = tuple(cs)
        if cs and key not in seen:
            seen.add(key)
            out.append(cs)

    for s in E.SERIES:
        cs = sorted([c for c in hand if E.CARDS[c]["series"] == s], key=lambda c: (-_star(c), c))
        if not cs:
            continue
        add(cs)                                       # 这一系全出
        for c in sorted(set(cs), key=lambda c: -_star(c)):
            grp = [x for x in cs if x == c]
            add(grp)                                  # 只出某个同名组
            if len(grp) > 1:
                add(grp[:1])                          # 只出一张（留牌/试探）
        add(cs[-1:])                                  # 最小一张
    if len(out) > MAX_OPTIONS:
        first = {}
        for o in out:
            first.setdefault(E.CARDS[o[0]]["series"], o)
        keep = list(first.values())
        rest = sorted([o for o in out if o not in keep], key=lambda o: -sum(_star(c) for c in o))
        out = keep + rest[: MAX_OPTIONS - len(keep)]
    return out


def estimate(view: dict, cards: list, opp_series: str) -> dict:
    """照抄 engine.compute_value + resolve_round 的分配规则，只用 view 里的信息。"""
    mc = E.main_card(cards)
    card = E.CARDS[mc]
    s, star, trait = card["series"], card["star"], card["trait"]
    same = sum(1 for c in cards if c == mc)
    misc = len(cards) - same
    v = same * star * 10 + misc * 10
    hist = view.get("history") or []
    if trait == "vs_ao_bonus" and hist and hist[-1]["opp"]["series"] == "ao":
        v += E.TUNE["zhi2_bonus"]
    elif trait == "chain_bonus" and hist and hist[-1]["me"]["series"] == "zhi":
        v += E.TUNE["zhi3_bonus"]
    elif trait == "all_in":
        v += E.TUNE["zhi4_per_card"] * (len(view["my_hand"]) - len(cards))
    countered = E.BEATS[opp_series] == s
    if s == view["my_style"]:
        v *= 2
    if E.BEATS[s] == opp_series or (trait == "fate" and countered):
        v *= 2
    if same >= 5:
        v *= 2
    T = E.TUNE
    dmg = heal = mood = 0
    if s == "zhi":
        dmg = v
    elif s == "sa":
        dmg, heal = E.pct(v, T["sa_dmg_pct"]), E.pct(v, T["sa_heal_pct"])
        if trait == "nuke" or (trait == "aggrieved" and countered):
            heal *= 2
        if trait != "overheal":
            heal = min(heal, max(0, E.MAX_HP - view["my_hp"]))
    else:
        dmg, mood = E.pct(v, T["ao_dmg_pct"]), v // T["ao_mood_div"]
    return {"dmg": dmg, "heal": heal, "mood": mood, "value": v, "series": s, "trait": trait}


def predict(view: dict, persona: dict, who: str) -> dict:
    """对手下回合出哪系的概率：最近 4 回合可见记录 + 已知风格 + 偷看。"""
    hist = view.get("history") or []
    c = Counter(r["opp"]["series"] for r in hist[-4:])
    p = {s: 1.0 + c[s] for s in E.SERIES}
    known = persona.get("opp_style") if who == "kiki" else None
    if known in p:
        p[known] += 1.5
    for card in view.get("peek") or []:
        p[E.CARDS[card]["series"]] += 1.0
    tot = sum(p.values())
    return {s: x / tot for s, x in p.items()}


def score(view, cards, pred) -> float:
    ev = 0.0
    for s, pr in pred.items():
        e = estimate(view, cards, s)
        ev += pr * (e["dmg"] + 0.7 * e["heal"] + 1.5 * e["mood"])
    # 留牌价值：对手心防还厚时，轻微惩罚「一次倒光一大把」
    if len(cards) > 2 and view["opp_hp"] > 250:
        ev -= 3 * sum(_star(c) for c in cards)
    return ev


def temper_of(who: str, view: dict, persona: dict) -> str:
    if who == "opp":
        return persona.get("temper") or "稳健"
    return {"zhi": "激进", "ao": "爱诈", "sa": "谨慎"}[E.mood_band(view["my_mood"])]


def heuristic(view, who, persona, opts, rng) -> int:
    # 斩杀：最坏情况也能打死就直接打
    for i, o in enumerate(opts):
        if min(estimate(view, o, s)["dmg"] for s in E.SERIES) >= view["opp_hp"]:
            return i
    pred = predict(view, persona, who)
    sc = [score(view, o, pred) for o in opts]
    idx = range(len(opts))
    best = max(idx, key=lambda i: sc[i])
    t = temper_of(who, view, persona)
    if t == "激进":
        return max(idx, key=lambda i: (sc[i] >= 0.8 * sc[best], len(opts[i]), sc[i]))
    if t == "谨慎" and view["my_hp"] > 300:
        good = [i for i in idx if sc[i] >= 0.7 * sc[best]]
        return min(good, key=lambda i: (len(opts[i]), -sc[i]))
    if t == "爱诈" and rng.random() < 0.25:
        return rng.choice([i for i in idx if sc[i] >= 0.5 * sc[best]])
    return best


# ---------------- 对手习惯（与 ai/opponent/habits.py 同一套规则，只用 view） ----------------

HABIT_FOLLOW = 0.85
_BEATEN_BY = {v: k for k, v in E.BEATS.items()}


def _habit_want(h, view):
    hist = view.get("history") or []
    last = hist[-1] if hist else None
    hand = view["my_hand"]
    code, rnd = h.get("code"), view["round"]
    countered = bool(last) and E.BEATS[last["opp"]["series"]] == last["me"]["series"]
    if code == "open_series" and rnd <= 2:
        return h.get("x"), None
    if code == "style_loyal":
        return h.get("x"), None
    if code == "probe_first" and rnd == 1:
        return None, "one"
    if code == "counter_switch" and countered:
        return _BEATEN_BY[last["opp"]["series"]], None
    if code == "stubborn" and countered:
        return last["me"]["series"], None
    if code == "allin_low" and view["my_hp"] < 200:
        return max(E.SERIES, key=lambda x: sum(E.CARDS[c]["series"] == x for c in hand)), "max"
    if code == "hoard":
        return (None, "one") if len(hand) < 6 else (None, "max")
    if code == "heal_after_hit" and last and last["opp"]["damage"] >= 100:
        return "sa", None
    if code == "mirror" and last:
        return last["opp"]["series"], None
    if code == "burst_every3" and rnd % 3 == 0:
        return None, "big"
    return None


def habit_pick(view, persona, opts, base, rng):
    """按对手习惯改出法。返回 (opts 下标, 习惯文字) 或 None。"""
    codes = persona.get("habit_codes") or []
    texts = persona.get("habits") or []
    lim = view.get("max_play") or 99
    for i, h in enumerate(codes):
        w = _habit_want(h, view) if isinstance(h, dict) else None
        if not w or rng.random() > HABIT_FOLLOW:
            continue
        ser, count = w
        ser = ser or E.CARDS[opts[base][0]]["series"]
        cs = sorted([c for c in view["my_hand"] if E.CARDS[c]["series"] == ser], key=lambda c: (-_star(c), c))
        if not cs:
            continue
        if count == "one":
            play = cs[-1:]
        elif count == "big":
            play = cs[:lim] if len(cs[:lim]) >= 3 else None
        elif count == "max":
            play = cs[:lim]
        else:
            play = opts[base] if E.CARDS[opts[base][0]]["series"] == ser else cs[:lim]
        if not play:
            continue
        play = sorted(play, key=lambda c: (-_star(c), c))
        if play not in opts:
            opts.append(play)
        txt = texts[i] if i < len(texts) and isinstance(texts[i], str) else h.get("text", "")
        return opts.index(play), txt
    return None


# ---------------- 提示词 ----------------

def _rules() -> str:
    """规则说明按 engine.TUNE 现算，平衡线程改数值后提示词自动跟上。"""
    T = E.TUNE
    ao = "全额伤害" if T["ao_dmg_pct"] == 100 else f"{T['ao_dmg_pct']}% 伤害"
    return ("规则：双方同时暗出同一系的牌（直球/傲娇/撒娇），直球克傲娇、傲娇克撒娇、撒娇克直球，克制时值 ×2；"
            "出自己风格那一系值 ×2；五张同名再 ×2。"
            f"直球：值全部是伤害。撒娇：{T['sa_dmg_pct']}% 伤害，另外按值的 {T['sa_heal_pct']}% 回自己的心防。"
            f"傲娇：{ao}，同时让对手心态下降（值 ÷ {T['ao_mood_div']}）。心防先归零的输。")


RULES = _rules()

KIKI_SYS = """你是 Kiki：嘴硬心软、毒舌、爱玩梗的天才少女黑客，职业卡牌选手。口头禅「哼，又不是为了你。」「Bug，绝对是 bug。」
你正在打「破防对决」。""" + RULES + """
场边教练{player}是你最在意的人，你们现在的关系：{stage}（好感 {aff}/100，信任 {trust}/100）。
你现在的心态：{mood}/100（{band_label}）。{band_style}
从出法菜单里选一个编号，再写一句此刻的内心独白（第一人称，不超过 28 字，符合人设和心态，可以吐槽、嘴硬、想到教练；不要提编号和数字）。
只输出 JSON：{{"pick": 编号, "thought": "内心独白"}}"""

KIKI_BAND = {
    "zhi": "你很自信，想正面压制、打出大伤害。",
    "ao": "你在嘴硬，喜欢藏牌、诈对手、出其不意。",
    "sa": "你有点委屈，打法偏保守，想回心防稳住局面。",
}

OPP_SYS = """你是卡牌选手「{name}」。人设：{persona}
性格：{temper}。说话风格：{speech}
你的出牌习惯（按这些习惯出牌，这是你的风格）：{habits}
你正在和 Kiki 打「破防对决」。""" + RULES + """
你现在的心态：{mood}/100（{band_label}）。
从出法菜单里选一个编号，再写一句出牌时对 Kiki 说的台词（不超过 24 字，符合人设，可以挑衅；不要提编号和数字）。
只输出 JSON：{{"pick": 编号, "thought": "台词"}}"""


def _cards_text(cards):
    c = Counter(cards)
    return "+".join(f"{E.CARDS[k]['name']}{E.CARDS[k]['star']}★" + (f"×{n}" if n > 1 else "")
                    for k, n in sorted(c.items(), key=lambda kv: -_star(kv[0])))


def _menu(view, opts) -> str:
    lines = []
    for i, o in enumerate(opts, 1):
        es = {s: estimate(view, o, s) for s in E.SERIES}
        ser = es["zhi"]["series"]
        main = E.CARDS[E.main_card(o)]
        part = "/".join(f"{NAME[s]}{es[s]['dmg']}" for s in E.SERIES)
        extra = ""
        if ser == "sa":
            extra = f"，回血至多{max(es[s]['heal'] for s in E.SERIES)}"
        elif ser == "ao":
            extra = f"，打击心态至多{max(es[s]['mood'] for s in E.SERIES)}"
        lines.append(f"{i}. {NAME[ser]}{len(o)}张 {_cards_text(o)}｜对手出{part}时的伤害{extra}｜特性：{main['text']}")
    return "\n".join(lines)


def _history(view) -> str:
    hist = (view.get("history") or [])[-5:]
    if not hist:
        return "（第一回合，还没有记录）"
    return "；".join(f"R{r['round']} 我出{NAME[r['me']['series']]}伤害{r['me']['damage']}，对手出{NAME[r['opp']['series']]}{r['opp']['n']}张伤害{r['opp']['damage']}"
                    for r in hist)


def build_messages(view, who, persona, opts, hint, forced=None) -> list:
    band = E.mood_band(view["my_mood"])
    label = E.MOOD_LABEL[band]
    if who == "kiki":
        sys = KIKI_SYS.format(player=("「%s」" % persona["player_name"]) if persona.get("player_name") and persona.get("player_name") != "你" else "", stage=persona.get("stage", "搭档"),
                              aff=persona.get("affection", 0), trust=persona.get("trust", 0),
                              mood=view["my_mood"], band_label=label, band_style=KIKI_BAND[band])
    else:
        habits = "；".join(persona.get("habits") or []) or "无特别习惯"
        sys = OPP_SYS.format(name=persona.get("name", "对手"), persona=(persona.get("persona") or "")[:200],
                             temper=persona.get("temper", "稳健"), habits=habits[:200],
                             speech=(persona.get("speech") or "符合人设")[:60],
                             mood=view["my_mood"], band_label=label)
    info = [
        f"第 {view['round']} 回合。我的心防 {view['my_hp']}，对手心防 {view['opp_hp']}；对手心态 {view['opp_mood']}，手牌 {view['opp_hand_count']} 张。",
        f"我的风格：{NAME[view['my_style']]}（出这一系伤害 ×2）。",
        f"记录：{_history(view)}",
    ]
    if view.get("max_play"):
        info.append(f"本回合被冷战，最多出 {view['max_play']} 张。")
    if view.get("peek"):
        info.append(f"偷看到对手手牌：{_cards_text(view['peek'])}")
    if who == "kiki":
        if persona.get("opp_style") in NAME:
            info.append(f"情报：对手的风格是{NAME[persona['opp_style']]}。")
        intel = list(persona.get("opp_habits") or []) + list(persona.get("intel") or [])
        if intel:
            info.append("情报：" + "；".join(intel)[:240])
        say = (persona.get("sideline") or "").strip()
        if say:
            trust_note = "（你很信任教练，会认真照做）" if persona.get("trust", 0) >= 60 else "（听不听看你心情）"
            info.append(f"教练在场边说：「{say[:80]}」{trust_note}")
    info.append("出法菜单：\n" + _menu(view, opts))
    if forced:
        info.append(f"本回合你按习惯「{forced}」出 {hint + 1} 号，pick 填 {hint + 1}，只需写台词。")
    else:
        info.append(f"数值参考：{hint + 1} 号期望收益最高（可以按性格、心态和情报改选）。")
    return [{"role": "system", "content": sys}, {"role": "user", "content": "\n".join(info)}]


# ---------------- 兜底台词 ----------------

KIKI_LINES = {
    "zhi": ["这把稳了，正面打穿。", "看好了，这才叫实力。", "冲就完事了。", "这波伤害，记下来。"],
    "ao": ["哼，先陪你玩玩。", "Bug，绝对是 bug……再来。", "才不告诉你我在想什么。", "猜吧，猜错了别哭。"],
    "sa": ["……先稳住，别慌。", "有点疼，但还能打。", "再撑一回合就好。", "哼，又不是为了你才撑住的。"],
}
OPP_LINES = ["这回合是我的。", "就这点本事？", "别眨眼。", "你猜得到吗？", "游戏才刚开始。"]


def canned(who, view, rng) -> str:
    if who == "opp":
        return rng.choice(OPP_LINES)
    return rng.choice(KIKI_LINES[E.mood_band(view["my_mood"])])


# ---------------- 入口 ----------------

def _clean(t, n):
    return str(t or "").strip().strip("「」\"' ")[:n]


async def propose_play(view: dict, who: str, persona: dict) -> dict | None:
    persona = persona or {}
    rng = random.Random()
    opts = options(view)
    if not opts:
        return None
    hint = heuristic(view, who, persona, opts, rng)
    forced = None
    if who == "opp":
        hp = habit_pick(view, persona, opts, hint, rng)
        if hp:
            hint, forced = hp
    res = None
    if llm.enabled():
        try:
            msgs = build_messages(view, who, persona, opts, hint, forced)
            res = await asyncio.wait_for(
                llm.chat_json(msgs, fast=True, timeout=LLM_BUDGET, temperature=0.8, max_tokens=120),
                LLM_BUDGET + 0.2)
        except Exception as e:  # noqa  超时/网络错误都走兜底
            print("[play] llm", who, repr(e)[:120])
    pick, thought, src = hint, "", ("habit" if forced else "rule")
    if isinstance(res, dict):
        try:
            i = int(res.get("pick")) - 1
            if 0 <= i < len(opts) and not forced:
                pick, src = i, "llm"
            elif forced:
                src = "habit+llm"
        except Exception:
            pass
        thought = _clean(res.get("thought"), 40)
    if not thought:
        thought = canned(who, view, rng)
    return {"cards": list(opts[pick]), "thought": thought, "source": src}
