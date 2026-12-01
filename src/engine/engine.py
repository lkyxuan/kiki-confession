"""「陪 Kiki 打到告白那天」规则引擎。

所有数值只在这里计算。AI 只能"提议"出哪些牌，由 validate_play() 校验，
不合法就由 rule_ai.choose() 兜底。纯 Python，无外部依赖，可序列化为 JSON。

（作品亮点索引见仓库根目录 HIGHLIGHTS.md · 所有数值只在这里计算；python -m sim.selfplay 跑 1 万局自测。）
"""
from __future__ import annotations

import json
import os
import random
from dataclasses import dataclass, field, asdict

_HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_HERE, "cards.json"), encoding="utf-8") as f:
    DATA = json.load(f)

CARDS = {c["id"]: c for c in DATA["cards"]}
SERIES = list(DATA["series"].keys())            # ["zhi", "ao", "sa"]
BEATS = {k: v["beats"] for k, v in DATA["series"].items()}
SERIES_NAME = {k: v["name"] for k, v in DATA["series"].items()}
STAR_TABLE = {int(k): v for k, v in DATA["star_table"].items()}
CARD_BY = {(c["series"], c["star"]): c["id"] for c in DATA["cards"]}

MAX_HP = 520
OPEN_HAND = 5
DRAW_PER_ROUND = 2
HAND_MAX = 8
SAFETY_ROUNDS = 200       # 防死循环；到了按剩余心防判
PITY_AFTER = 3
# 平衡旋钮（百分比，结果向下取到 5 的倍数，保证整数）。平衡线程只改这里。
# 2026-11-29 平衡线程调参（依据 sim/balance.py 1 万局，见 sim/平衡报告.md）
TUNE = {"ao_dmg_pct": 100, "ao_mood_div": 10, "sa_dmg_pct": 60, "sa_heal_pct": 50,
        "zhi2_bonus": 10, "zhi3_bonus": 10, "zhi4_per_card": 10}


def pct(v, p):
    return v * p // 100 // 5 * 5            # 连续 3 次抽牌没有风格系 → 下一张保底风格系


def mood_band(mood: int) -> str:
    """心态三档 → 偏向的系别。≥70 自信→直球；30–69 嘴硬→傲娇；<30 委屈→撒娇。"""
    if mood >= 70:
        return "zhi"
    if mood >= 30:
        return "ao"
    return "sa"


MOOD_LABEL = {"zhi": "自信", "ao": "嘴硬", "sa": "委屈"}


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


@dataclass
class Player:
    name: str
    is_kiki: bool = False
    hp: int = MAX_HP
    hand: list = field(default_factory=list)
    style: str = "zhi"                       # 赛前选的风格
    mood: int = 60                           # 心态 0–100
    prof: dict = field(default_factory=lambda: {"zhi": 0, "ao": 0, "sa": 0})  # 熟练度 0–100
    personality: str = ""                    # 性格（给 AI 的文字）
    affection: int = 0                       # 好感（只有 Kiki 用）
    trust: int = 0                           # 信任（只有 Kiki 用）
    # 回合间状态
    draw_mod: int = 0                        # 下回合抽牌数修正（打直球 +1 / 哼！ -1）
    max_play: int = 0                        # 0=不限；冷战后为 1
    guarantee_high: bool = False             # 抱抱：下次抽牌保底 3★+
    no_style_streak: int = 0                 # 保底计数
    peek: list = field(default_factory=list) # 才不是呢：看到的对手手牌（下回合给 AI）


@dataclass
class Match:
    kiki: Player
    opp: Player
    rank: int = 1                            # 段位 1–4
    round: int = 0
    history: list = field(default_factory=list)   # 每回合的结算记录
    winner: str | None = None                # "kiki" / "opp" / "draw"
    seed: int = 0

    # ---------- 序列化 ----------
    def to_dict(self):
        return asdict(self)

    @staticmethod
    def from_dict(d):
        m = Match(kiki=Player(**d["kiki"]), opp=Player(**d["opp"]),
                  rank=d["rank"], round=d["round"], history=d["history"],
                  winner=d["winner"], seed=d["seed"])
        return m

    def side(self, who):
        return self.kiki if who == "kiki" else self.opp

    def other(self, who):
        return self.opp if who == "kiki" else self.kiki


# ---------------- 抽牌 ----------------

def series_weights(p: Player) -> dict:
    w = {}
    band = mood_band(p.mood)
    for s in SERIES:
        x = 100 + p.prof.get(s, 0)
        if s == p.style:
            x += 30
            if p.is_kiki:
                x += p.affection // 2
        if s == band:
            x += 30
        w[s] = x
    return w


def star_weights(p: Player, rank: int) -> list:
    t = list(STAR_TABLE[clamp(rank, 1, 4)])
    if p.is_kiki:
        b4, b5 = p.affection // 20, p.affection // 50
        take = min(t[0], b4 + b5)
        t[0] -= take
        t[3] += b4
        t[4] += b5
    return t


def draw_one(p: Player, rank: int, rng: random.Random, force_high=False) -> str:
    w = series_weights(p)
    if p.no_style_streak >= PITY_AFTER:
        s = p.style
    else:
        s = rng.choices(SERIES, [w[x] for x in SERIES])[0]
    p.no_style_streak = 0 if s == p.style else p.no_style_streak + 1
    sw = star_weights(p, rank)
    if force_high:
        sw = [0, 0] + sw[2:]
    star = rng.choices([1, 2, 3, 4, 5], sw)[0]
    return CARD_BY[(s, star)]


def draw(p: Player, n: int, rank: int, rng: random.Random) -> list:
    got = []
    n = max(0, min(n, HAND_MAX - len(p.hand)))
    for i in range(n):
        force = p.guarantee_high and i == 0
        c = draw_one(p, rank, rng, force_high=force)
        p.hand.append(c)
        got.append(c)
    if n > 0:
        p.guarantee_high = False
    return got


# ---------------- 对局流程 ----------------

def new_match(kiki: Player, opp: Player, rank: int = 1, seed: int | None = None) -> Match:
    seed = seed if seed is not None else random.randrange(1 << 30)
    m = Match(kiki=kiki, opp=opp, rank=rank, seed=seed)
    rng = _rng(m)
    for p in (kiki, opp):
        p.hp = MAX_HP
        p.hand = []
        p.draw_mod = p.max_play = 0
        p.guarantee_high = False
        p.no_style_streak = 0
        p.peek = []
        draw(p, OPEN_HAND, rank, rng)
    m.round = 1
    return m


def _rng(m: Match) -> random.Random:
    # 每回合用 seed+回合数 派生，保证可复现、可存档
    return random.Random(m.seed * 1000 + m.round)


def start_round_draws(m: Match) -> dict:
    """第 2 回合起，每人抽 2 张（含修正）。手牌空时保底 1 张。返回各自抽到的牌。"""
    rng = _rng(m)
    out = {}
    for who in ("kiki", "opp"):
        p = m.side(who)
        n = 0 if m.round == 1 else DRAW_PER_ROUND + p.draw_mod
        p.draw_mod = 0
        n = max(n, 0)
        if len(p.hand) + n == 0:
            n = 1
        out[who] = draw(p, n, m.rank, rng)
    return out


def last_shown_series(m: Match, who: str):
    """对手视角里，who 上回合出的系（口是心非会伪装成撒娇）。"""
    if not m.history:
        return None
    return m.history[-1][who]["shown_series"]


def last_real_series(m: Match, who: str):
    if not m.history:
        return None
    return m.history[-1][who]["series"]


def validate_play(p: Player, cards: list) -> str | None:
    """返回 None 表示合法，否则返回原因。"""
    if not cards:
        return "至少出 1 张"
    hand = list(p.hand)
    for c in cards:
        if c not in CARDS:
            return f"没有这张牌：{c}"
        if c not in hand:
            return f"手里没有：{CARDS[c]['name']}"
        hand.remove(c)
    if len({CARDS[c]["series"] for c in cards}) != 1:
        return "一回合只能出同一系"
    if p.max_play and len(cards) > p.max_play:
        return f"本回合最多出 {p.max_play} 张"
    return None


def main_card(cards: list) -> str:
    # 星级最高；同系同星必同名，所以星级最高者唯一
    return max(cards, key=lambda c: CARDS[c]["star"])


def compute_value(m: Match, who: str, cards: list, opp_series: str) -> dict:
    """算值和倍率，不改状态。返回结算明细（前端用来做链式弹字）。"""
    p = m.side(who)
    mc = main_card(cards)
    card = CARDS[mc]
    s, star = card["series"], card["star"]
    same = sum(1 for c in cards if c == mc)
    misc = len(cards) - same
    base = same * star * 10 + misc * 10
    steps = [{"label": f"{card['name']}×{same}" + (f" + 杂牌×{misc}" if misc else ""), "value": base}]
    v = base
    trait = card["trait"]
    discard = []
    if trait == "vs_ao_bonus" and last_shown_series(m, _o(who)) == "ao":
        v += TUNE["zhi2_bonus"]
        steps.append({"label": f"当面表白 +{TUNE['zhi2_bonus']}", "value": v})
    elif trait == "chain_bonus" and last_real_series(m, who) == "zhi":
        v += TUNE["zhi3_bonus"]
        steps.append({"label": f"深情告白 +{TUNE['zhi3_bonus']}", "value": v})
    elif trait == "all_in":
        rest = list(p.hand)
        for c in cards:
            rest.remove(c)
        discard = rest
        if rest:
            v += TUNE["zhi4_per_card"] * len(rest)
            steps.append({"label": f"全垒打 弃{len(rest)}张 +{TUNE['zhi4_per_card']*len(rest)}", "value": v})
    mult = []
    if s == p.style:
        mult.append("风格")
    countered = BEATS[opp_series] == s
    if BEATS[s] == opp_series or (trait == "fate" and countered):
        mult.append("克制")
    if same >= 5:
        mult.append("五连")
    for name in mult:
        v *= 2
        steps.append({"label": f"×2 {name}", "value": v})
    return {
        "series": s, "main": mc, "same": same, "value": v, "steps": steps,
        "countered": countered, "five": same >= 5,
        "legend": same >= 5 and star == 5, "discard": discard, "trait": trait,
    }


def _o(who):
    return "opp" if who == "kiki" else "kiki"


def resolve_round(m: Match, plays: dict, sideline_mood: int = 0) -> dict:
    """plays = {"kiki": [card ids], "opp": [card ids]}，必须已通过 validate_play。
    sideline_mood：场边说话对 Kiki 心态的影响（已由聊天层算好，这里卡 ±10）。
    返回本回合结算记录，并追加到 m.history。"""
    assert m.winner is None
    for who in ("kiki", "opp"):
        err = validate_play(m.side(who), plays[who])
        if err:
            raise ValueError(f"{who}: {err}")

    k, o = m.kiki, m.opp
    k.mood = clamp(k.mood + clamp(sideline_mood, -10, 10), 0, 100)
    ser = {w: CARDS[main_card(plays[w])]["series"] for w in ("kiki", "opp")}
    calc = {w: compute_value(m, w, plays[w], ser[_o(w)]) for w in ("kiki", "opp")}

    # 移除打出的牌 + 全垒打弃牌
    for w in ("kiki", "opp"):
        p = m.side(w)
        for c in plays[w]:
            p.hand.remove(c)
        for c in calc[w]["discard"]:
            p.hand.remove(c)
        # 本回合的限制用完即清
        p.max_play = 0

    dmg = {"kiki": 0, "opp": 0}     # w 对对手造成的伤害
    heal = {"kiki": 0, "opp": 0}
    mood_hit = {"kiki": 0, "opp": 0}  # w 对对手心态的打击
    effects = {"kiki": [], "opp": []}

    for w in ("kiki", "opp"):
        c = calc[w]
        v, s, t = c["value"], c["series"], c["trait"]
        if s == "zhi":
            dmg[w] = v
        elif s == "sa":
            dmg[w] = pct(v, TUNE["sa_dmg_pct"])
            h = pct(v, TUNE["sa_heal_pct"])
            if t == "aggrieved" and c["countered"]:
                h *= 2
                effects[w].append("委屈巴巴：被克制，回血翻倍")
            if t == "nuke":
                h *= 2
                effects[w].append("撒娇核爆：回血翻倍")
            heal[w] = h
        else:  # ao
            dmg[w] = pct(v, TUNE["ao_dmg_pct"])
            mood_hit[w] = v // TUNE["ao_mood_div"]

    # 结算心防
    for w in ("kiki", "opp"):
        me, you = m.side(w), m.other(w)
        you.hp -= dmg[w]
    healed = {"kiki": 0, "opp": 0}
    for w in ("kiki", "opp"):
        me = m.side(w)
        if heal[w]:
            # 同时结算：回血在死亡判定之前，撒娇可以续命
            cap = 10 ** 6 if calc[w]["trait"] == "overheal" else MAX_HP
            new_hp = max(me.hp, min(cap, me.hp + heal[w]))
            healed[w] = new_hp - me.hp
            me.hp = new_hp
            if calc[w]["trait"] == "overheal":
                effects[w].append("贴贴：回血可超过 520")

    # 传说（5 张 5★ 同名）：直接终结比赛。放在回血之后，对手这回合的撒娇回血救不回来。
    legend_hp = {w: m.other(w).hp for w in ("kiki", "opp")}
    for w in ("kiki", "opp"):
        if calc[w]["legend"]:
            dmg[w] = max(dmg[w], legend_hp[w] + dmg[w] if legend_hp[w] > 0 else dmg[w])
            m.other(w).hp = -10 ** 6
            effects[w].append("传说：直接终结比赛")

    # 心态
    mood_before = {w: m.side(w).mood for w in ("kiki", "opp")}
    for w in ("kiki", "opp"):
        you = m.other(w)
        if mood_hit[w]:
            you.mood -= mood_hit[w]
        if dmg[w] >= 100:
            m.side(w).mood += 5
            you.mood -= 10

    # 主牌特效（每回合只触发一次）
    for w in ("kiki", "opp"):
        me, you, t = m.side(w), m.other(w), calc[w]["trait"]
        if t == "draw_plus":
            me.draw_mod += 1
            effects[w].append("打直球：下回合多抽 1 张")
        elif t == "draw_minus":
            you.draw_mod -= 1
            effects[w].append("哼！：对手下回合少抽 1 张")
        elif t == "peek":
            rng = _rng(m)
            me.peek = rng.sample(you.hand, min(2, len(you.hand)))
            effects[w].append("才不是呢：偷看了对手 2 张手牌")
        elif t == "disguise":
            effects[w].append("口是心非：记录里显示成撒娇")
        elif t == "cold_war":
            you.max_play = 1
            effects[w].append("冷战：对手下回合只能出 1 张")
        elif t == "zero":
            you.mood = 0
            effects[w].append("绝对零度：对手心态归零")
        elif t == "mood_up":
            me.mood += 10
            effects[w].append("拜托嘛：自己心态 +10")
        elif t == "hug":
            me.guarantee_high = True
            effects[w].append("抱抱：下次抽牌保底 3★ 以上")
        elif t == "fate" and calc[w]["countered"]:
            effects[w].append("命中注定：被克制也拿克制 ×2")
        elif t == "all_in" and calc[w]["discard"]:
            effects[w].append("全垒打告白：弃掉剩余手牌")
    for p in (k, o):
        p.mood = clamp(p.mood, 0, 100)
    # 偷看信息只保留一回合
    for w in ("kiki", "opp"):
        if calc[w]["trait"] != "peek":
            m.side(w).peek = []

    rec = {"round": m.round}
    for w in ("kiki", "opp"):
        c = calc[w]
        rec[w] = {
            "cards": plays[w], "series": c["series"],
            "shown_series": "sa" if c["trait"] == "disguise" else c["series"],
            "main": c["main"], "steps": c["steps"], "value": c["value"],
            "damage": dmg[w], "heal": healed[w],
            "mood_hit": mood_hit[w], "countered": c["countered"],
            "five": c["five"], "legend": c["legend"], "discard": c["discard"],
            "effects": effects[w],
            "hp": m.side(w).hp, "mood": m.side(w).mood,
            "mood_delta": m.side(w).mood - mood_before[w],
        }
    m.history.append(rec)

    # 胜负
    kh, oh = k.hp, o.hp
    if kh <= 0 or oh <= 0:
        if kh <= 0 and oh <= 0:
            m.winner = "kiki" if kh > oh else "opp" if oh > kh else "draw"
        else:
            m.winner = "opp" if kh <= 0 else "kiki"
    elif m.round >= SAFETY_ROUNDS:
        m.winner = "kiki" if kh > oh else "opp" if oh > kh else "draw"
    rec["winner"] = m.winner
    k.hp, o.hp = max(k.hp, 0), max(o.hp, 0)
    rec["kiki"]["hp"], rec["opp"]["hp"] = k.hp, o.hp
    if m.winner is None:
        m.round += 1
    return rec


def rank_from_wins(wins: int) -> int:
    th = DATA["rank_wins"]
    return max(i + 1 for i, t in enumerate(th) if wins >= t)


def relation_stage(affection: int) -> str:
    if affection >= 70:
        return "心照不宣"
    if affection >= 30:
        return "暧昧"
    return "搭档"


def confession_type(prof: dict) -> str:
    """告白结局类型：熟练度最高的系；并列按直球。"""
    best = max(prof.values())
    for s in ("zhi", "ao", "sa"):
        if prof[s] == best:
            return s


def public_view(m: Match, viewer: str) -> dict:
    """给 viewer（kiki/opp）的 AI 看的信息：自己的手牌、双方心防/心态/手牌数、
    对手视角的完整历史（口是心非伪装）、偷看到的牌。不含对手手牌。"""
    me, you = m.side(viewer), m.other(viewer)
    other = _o(viewer)
    hist = []
    for r in m.history:
        hist.append({
            "round": r["round"],
            "me": {"series": r[viewer]["series"], "cards": r[viewer]["cards"], "damage": r[viewer]["damage"]},
            "opp": {"series": r[other]["shown_series"], "n": len(r[other]["cards"]), "damage": r[other]["damage"]},
        })
    return {
        "round": m.round, "my_hand": list(me.hand), "my_hp": me.hp, "opp_hp": you.hp,
        "my_mood": me.mood, "opp_mood": you.mood, "my_style": me.style,
        "opp_hand_count": len(you.hand), "max_play": me.max_play,
        "peek": list(me.peek), "history": hist,
    }
